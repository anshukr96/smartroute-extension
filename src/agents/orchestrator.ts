import * as os from 'os';
import * as crypto from 'crypto';
import * as vscode from 'vscode';
import { ClassifierAgent } from './classifier';
import { PromptEngineerAgent } from './promptEngineer';
import { ContextManagerAgent } from './contextManager';
import { UsageLoggerAgent } from './usageLogger';
import { FeedbackAgent, FeedbackResult } from './feedbackAgent';
import { ModelRouter } from '../providers/modelRouter';
import {
  TaskType,
  ComplexityTier,
  RoutingDecision,
  TokenUsageRecord,
} from '../utils/types';

// ─── Orchestrator Agent ───────────────────────────────────────────────────────
//
// Central coordinator. Receives raw user input, invokes downstream agents in
// sequence, assembles the final optimized prompt, and dispatches to the
// selected model.

export interface PromptRequest {
  userMessage: string;
  files: Array<{ id: string; content: string }>;
  projectContext: string;
  taskHint?: TaskType;
  forceRerouteTier?: ComplexityTier;
  /** Optional AbortSignal to cancel an in-progress stream. */
  signal?: AbortSignal;
}

export interface PromptResponse {
  usageRecordId: number;
  routing: RoutingDecision;
  tokensSaved: number;
  trimmedIndicator: string | null;
  onToken: (cb: (token: string) => void) => void;
  onDone: (cb: (summary: ResponseSummary) => void) => void;
  onError: (cb: (err: Error) => void) => void;
}

export interface ResponseSummary {
  usageRecordId: number;
  routing: RoutingDecision;
  promptTokens: number;
  completionTokens: number;
  tokensSaved: number;
  label: string; // e.g. "Routed to: Sonnet 4.6 | Tokens: 1,240 | Saved: ~800"
}

export class OrchestratorAgent {
  private readonly sessionId: string;
  private readonly developer: string;

  constructor(
    private readonly classifier:    ClassifierAgent,
    private readonly promptEngineer: PromptEngineerAgent,
    private readonly contextManager: ContextManagerAgent,
    private readonly usageLogger:    UsageLoggerAgent,
    private readonly feedbackAgent:  FeedbackAgent,
    private readonly router:         ModelRouter
  ) {
    this.sessionId  = crypto.randomUUID();
    this.developer  = os.userInfo().username;
  }

  // ── Main Entry Point ─────────────────────────────────────────────────────────

  async processPrompt(req: PromptRequest): Promise<PromptResponse> {
    // ── 1. Classify ──────────────────────────────────────────────────────────
    const classification = await this.classifier.classify(
      req.userMessage,
      req.taskHint
    );

    let tier = req.forceRerouteTier ?? classification.complexityTier;

    // ── 2. Resolve routing ───────────────────────────────────────────────────
    const routing = this.router.resolveRouting(tier, classification.taskType);

    // ── 3. Generate optimized system prompt ──────────────────────────────────
    const systemPrompt = await this.promptEngineer.generateSystemPrompt({
      taskType:       classification.taskType,
      complexityTier: tier,
      provider:       routing.provider,
      projectContext: req.projectContext,
    });

    // ── 4. Compress context ──────────────────────────────────────────────────
    const assembled = this.contextManager.assembleRequest({
      userMessage:   req.userMessage,
      systemPrompt,
      files:         req.files,
      tier,
      taskType:      classification.taskType,
    });

    // Fold context chunks into user message
    const fullUserMessage = assembled.contextChunks.length > 0
      ? `${assembled.contextChunks.join('\n\n')}\n\n${req.userMessage}`
      : req.userMessage;

    // ── 5. Check budget ──────────────────────────────────────────────────────
    this.checkBudget();

    // ── 6. Dispatch to model (streaming) ─────────────────────────────────────
    let usageRecordId = -1;
    const tokenCallbacks: {
      onToken: Array<(t: string) => void>;
      onDone:  Array<(s: ResponseSummary) => void>;
      onError: Array<(e: Error) => void>;
    } = { onToken: [], onDone: [], onError: [] };

    this.router.callModel({
      routing,
      systemPrompt,
      userMessage: fullUserMessage,
      history:     assembled.history,
      signal:      req.signal,
      callbacks: {
        onToken: (token) => { tokenCallbacks.onToken.forEach((cb) => cb(token)); },

        onDone: ({ promptTokens, completionTokens }) => {
          const saved = this.router.estimateSavings(tier, promptTokens, completionTokens)
                      + assembled.tokensSaved;

          const record: Omit<TokenUsageRecord, 'id'> = {
            timestamp:        Date.now(),
            developer:        this.developer,
            taskType:         classification.taskType,
            tier,
            provider:         routing.provider,
            model:            routing.model,
            promptTokens,
            completionTokens,
            totalTokens:      promptTokens + completionTokens,
            saved,
            sessionId:        this.sessionId,
          };
          usageRecordId = this.usageLogger.log(record);

          const label =
            `Routed to: ${ModelRouter.modelLabel(routing)} | ` +
            `Tokens: ${(promptTokens + completionTokens).toLocaleString()} | ` +
            `Saved: ~${saved.toLocaleString()} vs Opus`;

          const summary: ResponseSummary = {
            usageRecordId,
            routing,
            promptTokens,
            completionTokens,
            tokensSaved: saved,
            label,
          };

          tokenCallbacks.onDone.forEach((cb) => cb(summary));
        },

        onError: (err) => { tokenCallbacks.onError.forEach((cb) => cb(err)); },
      },
    }).catch((err) => {
      tokenCallbacks.onError.forEach((cb) => cb(err instanceof Error ? err : new Error(String(err))));
    });

    return {
      usageRecordId,
      routing,
      tokensSaved: assembled.tokensSaved,
      trimmedIndicator: assembled.trimmedIndicator,
      onToken: (cb) => tokenCallbacks.onToken.push(cb),
      onDone:  (cb) => tokenCallbacks.onDone.push(cb),
      onError: (cb) => tokenCallbacks.onError.push(cb),
    };
  }

  // ── Feedback & Re-routing ─────────────────────────────────────────────────

  async handleFeedback(opts: {
    usageRecordId: number;
    rating: 1 | -1;
    currentTier: ComplexityTier;
    originalRequest: PromptRequest;
    comment?: string;
  }): Promise<{ result: FeedbackResult; rerouted?: PromptResponse }> {
    const result = await this.feedbackAgent.processFeedback({
      usageRecordId: opts.usageRecordId,
      rating:        opts.rating,
      currentTier:   opts.currentTier,
      comment:       opts.comment,
    });

    if (result.shouldReroute && result.rerouteTier) {
      const rerouted = await this.processPrompt({
        ...opts.originalRequest,
        forceRerouteTier: result.rerouteTier,
      });
      return { result, rerouted };
    }

    return { result };
  }

  // ── Budget Check ─────────────────────────────────────────────────────────

  private checkBudget(): void {
    const cfg = vscode.workspace.getConfiguration('smartroute');
    const budget = cfg.get<number>('dailyTokenBudget', 0);
    if (!budget) { return; }

    const summary = this.usageLogger.getSummary(this.developer);
    const pct = (summary.todayTotal / budget) * 100;

    if (pct >= 90 && pct < 100) {
      vscode.window.showWarningMessage(
        `SmartRoute: You've used ${Math.round(pct)}% of your daily token budget.`
      );
    } else if (pct >= 100) {
      vscode.window.showErrorMessage(
        `SmartRoute: Daily token budget exceeded. Requests may be blocked by your org policy.`
      );
    }
  }

  // ── Session Management ────────────────────────────────────────────────────

  resetSession(): void {
    this.contextManager.resetSession();
  }

  appendAssistantTurn(content: string): void {
    this.contextManager.appendTurn('assistant', content);
  }

  appendUserTurn(content: string): void {
    this.contextManager.appendTurn('user', content);
  }

  getCalibrationReport(): string {
    return this.feedbackAgent.getCalibrationReport();
  }
}
