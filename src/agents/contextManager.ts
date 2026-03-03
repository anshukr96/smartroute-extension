import * as crypto from 'crypto';
import * as vscode from 'vscode';
import {
  ContextBlock,
  ConversationTurn,
  ComplexityTier,
  OptimizedRequest,
} from '../utils/types';

// ─── Context Manager Agent ────────────────────────────────────────────────────
//
// Manages what file and conversation context is included in each request,
// eliminating the single biggest source of token waste in agentic sessions.

const WINDOW_BY_TIER: Record<ComplexityTier, number> = {
  1: 3,
  2: 6,
  3: 10,
};

// Rough token estimate: 1 token ≈ 4 characters
const tokensOf = (s: string) => Math.ceil(s.length / 4);

export class ContextManagerAgent {
  /** Files sent in this session, keyed by file path (id) */
  private registry: Map<string, ContextBlock> = new Map();
  /** Full conversation history */
  private history: ConversationTurn[] = [];

  // ── Session Lifecycle ────────────────────────────────────────────────────────

  resetSession(): void {
    this.registry.clear();
    this.history = [];
  }

  // ── History ──────────────────────────────────────────────────────────────────

  appendTurn(role: 'user' | 'assistant', content: string): void {
    this.history.push({ role, content, tokenEstimate: tokensOf(content) });
  }

  getHistory(tier: ComplexityTier): ConversationTurn[] {
    const window = WINDOW_BY_TIER[tier];
    return this.history.slice(-window * 2); // *2 because each exchange is 2 turns
  }

  // ── File Context ─────────────────────────────────────────────────────────────

  /**
   * Given a set of file contexts, determine which ones to include in this
   * request (new or changed) and return compressed versions.
   */
  processFileContexts(
    files: Array<{ id: string; content: string }>,
    tier: ComplexityTier,
    taskType: string
  ): { chunks: string[]; tokensSaved: number } {
    const cfg = vscode.workspace.getConfiguration('smartroute');
    const compressionEnabled = cfg.get<boolean>('compressionEnabled', true);

    const chunks: string[] = [];
    let tokensSaved = 0;

    for (const file of files) {
      const hash = this.sha256(file.content);
      const existing = this.registry.get(file.id);

      if (existing && existing.hash === hash) {
        // File unchanged — skip, it's already in the model's context window
        tokensSaved += tokensOf(file.content);
        continue;
      }

      let content = file.content;
      if (compressionEnabled) {
        const before = content.length;
        content = this.compress(content, taskType);
        tokensSaved += Math.max(0, tokensOf(file.content) - tokensOf(content));
        if (content.length < before) {
          // Annotate so the model knows context was trimmed
          content = `// [SmartRoute: comments stripped, whitespace normalized]\n` + content;
        }
      }

      chunks.push(`<file path="${file.id}">\n${content}\n</file>`);
      this.registry.set(file.id, { id: file.id, content: file.content, hash, sentAt: Date.now() });
    }

    return { chunks, tokensSaved };
  }

  // ── Compression ──────────────────────────────────────────────────────────────

  private compress(code: string, taskType: string): string {
    // Don't strip comments when task is explain or docs
    const keepComments = taskType === 'explain' || taskType === 'docs';
    let result = code;

    if (!keepComments) {
      // Strip single-line comments (// …)
      result = result.replace(/\/\/[^\n]*/g, '');
      // Strip block comments (/* … */)
      result = result.replace(/\/\*[\s\S]*?\*\//g, '');
    }

    // Normalize multiple blank lines → single blank line
    result = result.replace(/\n{3,}/g, '\n\n');
    // Normalize indentation (replace tabs with 2 spaces, trim trailing spaces)
    result = result.split('\n').map((l) => l.replace(/\t/g, '  ').trimEnd()).join('\n');

    return result.trim();
  }

  // ── Full Request Assembly ────────────────────────────────────────────────────

  assembleRequest(opts: {
    userMessage: string;
    systemPrompt: string;
    files: Array<{ id: string; content: string }>;
    tier: ComplexityTier;
    taskType: string;
  }): OptimizedRequest & { trimmedIndicator: string | null } {
    const { userMessage, systemPrompt, files, tier, taskType } = opts;

    const { chunks, tokensSaved: fileSavings } = this.processFileContexts(files, tier, taskType);
    const history = this.getHistory(tier);

    // History windowing savings
    const allHistoryTokens = this.history.reduce((s, t) => s + t.tokenEstimate, 0);
    const windowedTokens   = history.reduce((s, t) => s + t.tokenEstimate, 0);
    const historySavings   = allHistoryTokens - windowedTokens;

    const totalSaved = fileSavings + historySavings;

    const trimmedIndicator = totalSaved > 0
      ? `Context trimmed: saved ~${totalSaved.toLocaleString()} tokens`
      : null;

    return {
      systemPrompt,
      userMessage,
      contextChunks: chunks,
      history,
      tokensSaved: totalSaved,
      trimmedIndicator,
    };
  }

  // ── Utilities ────────────────────────────────────────────────────────────────

  private sha256(content: string): string {
    return crypto.createHash('sha256').update(content).digest('hex');
  }

  get historyLength(): number { return this.history.length; }

  clearFileRegistry(): void { this.registry.clear(); }
}
