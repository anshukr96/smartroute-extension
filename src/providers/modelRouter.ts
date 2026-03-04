import * as vscode from 'vscode';
import Anthropic from '@anthropic-ai/sdk';
import OpenAI from 'openai';
import { GoogleGenerativeAI } from '@google/generative-ai';
import {
  ModelProvider,
  ComplexityTier,
  TaskType,
  RoutingDecision,
  ConversationTurn,
} from '../utils/types';

// ─── Routing Table ────────────────────────────────────────────────────────────

const TIER_MODELS: Record<
  ComplexityTier,
  Record<ModelProvider, string>
> = {
  1: {
    anthropic:  'claude-haiku-4-5-20251001',
    openai:     'gpt-4o-mini',
    google:     'gemini-1.5-flash',
    openrouter: 'anthropic/claude-haiku-4-5',
  },
  2: {
    anthropic:  'claude-sonnet-4-6',
    openai:     'gpt-4o',
    google:     'gemini-1.5-pro',
    openrouter: 'anthropic/claude-sonnet-4-5',
  },
  3: {
    anthropic:  'claude-opus-4-5-20251101',
    openai:     'o3',
    google:     'gemini-ultra',
    openrouter: 'anthropic/claude-opus-4-5',
  },
};

const TIER_TASK_MAP: Record<ComplexityTier, TaskType[]> = {
  1: ['boilerplate', 'explain', 'docs', 'bug_fix'],
  2: ['feature_build', 'refactor', 'review', 'test_write'],
  3: ['architecture', 'brainstorm'],
};

// ─── Types ────────────────────────────────────────────────────────────────────

export interface StreamCallbacks {
  onToken: (token: string) => void;
  onDone: (usage: { promptTokens: number; completionTokens: number }) => void;
  onError: (err: Error) => void;
}

export interface ModelCallOptions {
  routing: RoutingDecision;
  systemPrompt: string;
  userMessage: string;
  history: ConversationTurn[];
  callbacks: StreamCallbacks;
  /** Optional AbortSignal — checked before each streaming iteration. */
  signal?: AbortSignal;
}

// ─── ModelRouter ─────────────────────────────────────────────────────────────

const OPENROUTER_BASE_URL = 'https://openrouter.ai/api/v1';

export class ModelRouter {
  private anthropicClient: Anthropic | null = null;
  private openaiClient: OpenAI | null = null;
  private openrouterClient: OpenAI | null = null;
  private googleClient: GoogleGenerativeAI | null = null;

  constructor(private readonly ctx: vscode.ExtensionContext) {}

  // ── Key Management ──────────────────────────────────────────────────────────

  async setApiKey(provider: ModelProvider, key: string): Promise<void> {
    await this.ctx.secrets.store(`smartroute.${provider}.apiKey`, key);
    this.invalidateClient(provider);
  }

  async getApiKey(provider: ModelProvider): Promise<string | undefined> {
    return this.ctx.secrets.get(`smartroute.${provider}.apiKey`);
  }

  private invalidateClient(provider: ModelProvider): void {
    if (provider === 'anthropic')  { this.anthropicClient  = null; }
    if (provider === 'openai')     { this.openaiClient     = null; }
    if (provider === 'openrouter') { this.openrouterClient = null; }
    if (provider === 'google')     { this.googleClient     = null; }
  }

  private async getAnthropicClient(): Promise<Anthropic> {
    if (!this.anthropicClient) {
      const key = await this.getApiKey('anthropic');
      if (!key) { throw new Error('Anthropic API key not configured. Run SmartRoute: Admin Settings.'); }
      this.anthropicClient = new Anthropic({ apiKey: key });
    }
    return this.anthropicClient;
  }

  private async getOpenAIClient(): Promise<OpenAI> {
    if (!this.openaiClient) {
      const key = await this.getApiKey('openai');
      if (!key) { throw new Error('OpenAI API key not configured. Run SmartRoute: Admin Settings.'); }
      this.openaiClient = new OpenAI({ apiKey: key });
    }
    return this.openaiClient;
  }

  private async getOpenRouterClient(): Promise<OpenAI> {
    if (!this.openrouterClient) {
      const key = await this.getApiKey('openrouter');
      if (!key) { throw new Error('OpenRouter API key not configured. Run SmartRoute: Admin Settings.'); }
      this.openrouterClient = new OpenAI({
        apiKey: key,
        baseURL: OPENROUTER_BASE_URL,
        defaultHeaders: { 'HTTP-Referer': 'vscode://smartroute', 'X-Title': 'SmartRoute' },
      });
    }
    return this.openrouterClient;
  }

  private async getGoogleClient(): Promise<GoogleGenerativeAI> {
    if (!this.googleClient) {
      const key = await this.getApiKey('google');
      if (!key) { throw new Error('Google AI API key not configured. Run SmartRoute: Admin Settings.'); }
      this.googleClient = new GoogleGenerativeAI(key);
    }
    return this.googleClient;
  }

  // ── Routing Decision ────────────────────────────────────────────────────────

  resolveRouting(tier: ComplexityTier, taskType: TaskType): RoutingDecision {
    const cfg = vscode.workspace.getConfiguration('smartroute');
    const overrides: Record<string, string> = cfg.get('routingOverrides', {});
    const defaultProvider = cfg.get<ModelProvider>('defaultProvider', 'anthropic');

    // Check admin overrides first
    if (overrides[taskType]) {
      const model = overrides[taskType];
      const provider = this.providerFromModel(model);
      return { provider, model, tier, taskType };
    }

    const provider = defaultProvider;
    const model = TIER_MODELS[tier][provider];
    return { provider, model, tier, taskType };
  }

  private providerFromModel(model: string): ModelProvider {
    if (model.includes('/')) { return 'openrouter'; }       // e.g. anthropic/claude-opus-4-5
    if (model.startsWith('claude')) { return 'anthropic'; }
    if (model.startsWith('gpt') || model.startsWith('o3')) { return 'openai'; }
    return 'google';
  }

  /** Estimated cost savings vs routing everything to Tier 3 */
  estimateSavings(
    tier: ComplexityTier,
    promptTokens: number,
    completionTokens: number
  ): number {
    // Rough multipliers relative to Tier 3 cost
    const costMultiplier: Record<ComplexityTier, number> = { 1: 0.05, 2: 0.25, 3: 1.0 };
    const saved = Math.round(
      (promptTokens + completionTokens) * (1 - costMultiplier[tier])
    );
    return Math.max(0, saved);
  }

  // ── Call Dispatch ───────────────────────────────────────────────────────────

  async callModel(opts: ModelCallOptions): Promise<void> {
    const { routing } = opts;
    try {
      switch (routing.provider) {
        case 'anthropic':
          await this.callAnthropic(opts);
          break;
        case 'openai':
          await this.callOpenAI(opts);
          break;
        case 'openrouter':
          await this.callOpenRouter(opts);
          break;
        case 'google':
          await this.callGoogle(opts);
          break;
        default:
          throw new Error(`Unknown provider: ${routing.provider}`);
      }
    } catch (err) {
      opts.callbacks.onError(err instanceof Error ? err : new Error(String(err)));
    }
  }

  // ── Anthropic ───────────────────────────────────────────────────────────────

  private async callAnthropic(opts: ModelCallOptions): Promise<void> {
    const client = await this.getAnthropicClient();
    const messages = this.buildAnthropicMessages(opts);

    let promptTokens = 0;
    let completionTokens = 0;

    const stream = await client.messages.create({
      model: opts.routing.model,
      max_tokens: 8192,
      system: opts.systemPrompt,
      messages,
      stream: true,
    });

    for await (const event of stream) {
      if (opts.signal?.aborted) { break; }
      if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
        opts.callbacks.onToken(event.delta.text);
      }
      if (event.type === 'message_delta' && event.usage) {
        completionTokens = event.usage.output_tokens;
      }
      if (event.type === 'message_start' && event.message.usage) {
        promptTokens = event.message.usage.input_tokens;
      }
    }

    opts.callbacks.onDone({ promptTokens, completionTokens });
  }

  private buildAnthropicMessages(
    opts: ModelCallOptions
  ): Anthropic.MessageParam[] {
    const msgs: Anthropic.MessageParam[] = [];
    for (const turn of opts.history) {
      msgs.push({ role: turn.role, content: turn.content });
    }
    msgs.push({ role: 'user', content: opts.userMessage });
    return msgs;
  }

  // ── OpenAI ──────────────────────────────────────────────────────────────────

  private async callOpenAI(opts: ModelCallOptions): Promise<void> {
    const client = await this.getOpenAIClient();
    const messages: OpenAI.ChatCompletionMessageParam[] = [
      { role: 'system', content: opts.systemPrompt },
      ...opts.history.map((t) => ({
        role: t.role as 'user' | 'assistant',
        content: t.content,
      })),
      { role: 'user', content: opts.userMessage },
    ];

    let promptTokens = 0;
    let completionTokens = 0;

    const stream = await client.chat.completions.create({
      model: opts.routing.model,
      messages,
      stream: true,
      stream_options: { include_usage: true },
    });

    for await (const chunk of stream) {
      if (opts.signal?.aborted) { break; }
      const delta = chunk.choices[0]?.delta?.content;
      if (delta) { opts.callbacks.onToken(delta); }
      if (chunk.usage) {
        promptTokens     = chunk.usage.prompt_tokens;
        completionTokens = chunk.usage.completion_tokens;
      }
    }

    opts.callbacks.onDone({ promptTokens, completionTokens });
  }

  // ── OpenRouter ──────────────────────────────────────────────────────────────

  private async callOpenRouter(opts: ModelCallOptions): Promise<void> {
    const client = await this.getOpenRouterClient();
    const messages: OpenAI.ChatCompletionMessageParam[] = [
      { role: 'system', content: opts.systemPrompt },
      ...opts.history.map((t) => ({
        role: t.role as 'user' | 'assistant',
        content: t.content,
      })),
      { role: 'user', content: opts.userMessage },
    ];

    let promptTokens = 0;
    let completionTokens = 0;

    const stream = await client.chat.completions.create({
      model: opts.routing.model,
      messages,
      stream: true,
      stream_options: { include_usage: true },
    });

    for await (const chunk of stream) {
      if (opts.signal?.aborted) { break; }
      const delta = chunk.choices[0]?.delta?.content;
      if (delta) { opts.callbacks.onToken(delta); }
      if (chunk.usage) {
        promptTokens     = chunk.usage.prompt_tokens;
        completionTokens = chunk.usage.completion_tokens;
      }
    }

    opts.callbacks.onDone({ promptTokens, completionTokens });
  }

  // ── Google ──────────────────────────────────────────────────────────────────

  private async callGoogle(opts: ModelCallOptions): Promise<void> {
    const client = await this.getGoogleClient();
    const genModel = client.getGenerativeModel({
      model: opts.routing.model,
      systemInstruction: opts.systemPrompt,
    });

    const history = opts.history.map((t) => ({
      role: t.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: t.content }],
    }));

    const chat = genModel.startChat({ history });
    const result = await chat.sendMessageStream(opts.userMessage);

    let promptTokens = 0;
    let completionTokens = 0;

    for await (const chunk of result.stream) {
      if (opts.signal?.aborted) { break; }
      const text = chunk.text();
      if (text) { opts.callbacks.onToken(text); }
    }

    const finalResp = await result.response;
    const meta = finalResp.usageMetadata;
    if (meta) {
      promptTokens     = meta.promptTokenCount     ?? 0;
      completionTokens = meta.candidatesTokenCount ?? 0;
    }

    opts.callbacks.onDone({ promptTokens, completionTokens });
  }

  // ── Helpers ─────────────────────────────────────────────────────────────────

  /** Call a cheap model synchronously (non-streaming) for agent classification. */
  async callCheapSync(
    provider: ModelProvider,
    systemPrompt: string,
    userMessage: string
  ): Promise<string> {
    switch (provider) {
      case 'anthropic':  return this.callAnthropicSync(systemPrompt, userMessage);
      case 'openai':     return this.callOpenAISync(systemPrompt, userMessage);
      case 'openrouter': return this.callOpenRouterSync(systemPrompt, userMessage);
      case 'google':     return this.callGoogleSync(systemPrompt, userMessage);
    }
  }

  private async callAnthropicSync(system: string, user: string): Promise<string> {
    const client = await this.getAnthropicClient();
    const resp = await client.messages.create({
      model: TIER_MODELS[1].anthropic,
      max_tokens: 512,
      system,
      messages: [{ role: 'user', content: user }],
    });
    return (resp.content[0] as { text: string }).text;
  }

  private async callOpenAISync(system: string, user: string): Promise<string> {
    const client = await this.getOpenAIClient();
    const resp = await client.chat.completions.create({
      model: TIER_MODELS[1].openai,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      max_tokens: 512,
    });
    return resp.choices[0].message.content ?? '';
  }

  private async callOpenRouterSync(system: string, user: string): Promise<string> {
    const client = await this.getOpenRouterClient();
    const resp = await client.chat.completions.create({
      model: TIER_MODELS[1].openrouter,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      max_tokens: 512,
    });
    return resp.choices[0].message.content ?? '';
  }

  private async callGoogleSync(system: string, user: string): Promise<string> {
    const client = await this.getGoogleClient();
    const genModel = client.getGenerativeModel({
      model: TIER_MODELS[1].google,
      systemInstruction: system,
    });
    const result = await genModel.generateContent(user);
    return result.response.text();
  }

  static tierForTask(taskType: TaskType): ComplexityTier {
    for (const [tier, tasks] of Object.entries(TIER_TASK_MAP)) {
      if ((tasks as TaskType[]).includes(taskType)) {
        return Number(tier) as ComplexityTier;
      }
    }
    return 2;
  }

  static modelLabel(routing: RoutingDecision): string {
    return `${routing.provider.charAt(0).toUpperCase() + routing.provider.slice(1)} / ${routing.model}`;
  }
}
