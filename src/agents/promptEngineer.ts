import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import fetch from 'node-fetch';
import * as cheerio from 'cheerio';
import {
  TaskType,
  ComplexityTier,
  ModelProvider,
  KnowledgeBase,
} from '../utils/types';

// ─── Constants ────────────────────────────────────────────────────────────────

const KB_STALE_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

const SOURCES: Record<ModelProvider, string> = {
  anthropic:  'https://docs.anthropic.com/en/docs/build-with-claude/prompt-engineering/overview',
  openai:     'https://platform.openai.com/docs/guides/prompt-engineering',
  google:     'https://ai.google.dev/gemini-api/docs/prompting-strategies',
  openrouter: 'https://openrouter.ai/docs/prompt-engineering',
};

// ─── System Prompt Engineer Agent ────────────────────────────────────────────

export class PromptEngineerAgent {
  private kbPath: string;
  private kb: KnowledgeBase | null = null;

  constructor(private readonly workspaceRoot: string) {
    const smartrouteDir = path.join(workspaceRoot, '.smartroute');
    if (!fs.existsSync(smartrouteDir)) {
      fs.mkdirSync(smartrouteDir, { recursive: true });
    }
    this.kbPath = path.join(smartrouteDir, 'prompt-knowledge-base.json');
  }

  // ── Public API ───────────────────────────────────────────────────────────────

  async generateSystemPrompt(opts: {
    taskType: TaskType;
    complexityTier: ComplexityTier;
    provider: ModelProvider;
    projectContext: string;
  }): Promise<string> {
    const kb = await this.getKnowledgeBase();
    const bestPractices = this.selectBestPractices(kb, opts.provider);
    return this.buildPrompt(opts, bestPractices);
  }

  async forceRefresh(): Promise<void> {
    this.kb = null;
    await this.loadKnowledgeBase(/* forceRefresh */ true);
  }

  // ── Knowledge Base ───────────────────────────────────────────────────────────

  private async getKnowledgeBase(): Promise<KnowledgeBase> {
    if (this.kb && !this.isStale(this.kb)) { return this.kb; }

    if (fs.existsSync(this.kbPath)) {
      try {
        const raw = fs.readFileSync(this.kbPath, 'utf-8');
        const stored: KnowledgeBase = JSON.parse(raw);
        if (!this.isStale(stored)) {
          this.kb = stored;
          return this.kb;
        }
      } catch { /* stale or corrupt, fall through */ }
    }

    return this.loadKnowledgeBase();
  }

  private isStale(kb: KnowledgeBase): boolean {
    const cfg = vscode.workspace.getConfiguration('smartroute');
    const enabled = cfg.get<boolean>('researchAgentEnabled', true);
    if (!enabled) { return false; } // Never auto-refresh if disabled
    return Date.now() - kb.fetchedAt > KB_STALE_MS;
  }

  private async loadKnowledgeBase(forceRefresh = false): Promise<KnowledgeBase> {
    const cfg = vscode.workspace.getConfiguration('smartroute');
    const researchEnabled = cfg.get<boolean>('researchAgentEnabled', true);

    if (!researchEnabled && !forceRefresh) {
      return this.fallbackKB();
    }

    vscode.window.setStatusBarMessage('$(sync~spin) SmartRoute: Refreshing prompt knowledge base…', 8000);

    const [anthropicPractices, openAIPractices, googlePractices] = await Promise.all([
      this.fetchPractices('anthropic').catch(() => FALLBACK_PRACTICES.anthropic),
      this.fetchPractices('openai').catch(()    => FALLBACK_PRACTICES.openai),
      this.fetchPractices('google').catch(()    => FALLBACK_PRACTICES.google),
    ]);

    const kb: KnowledgeBase = {
      fetchedAt: Date.now(),
      anthropicBestPractices: anthropicPractices,
      openAIBestPractices:    openAIPractices,
      googleBestPractices:    googlePractices,
    };

    try {
      fs.writeFileSync(this.kbPath, JSON.stringify(kb, null, 2), 'utf-8');
    } catch { /* non-fatal */ }

    this.kb = kb;
    return kb;
  }

  private async fetchPractices(provider: ModelProvider): Promise<string> {
    const url = SOURCES[provider];
    const resp = await fetch(url, {
      headers: { 'User-Agent': 'SmartRoute-VSCode-Extension/0.1' },
      timeout: 10_000,
    } as Parameters<typeof fetch>[1]);

    if (!resp.ok) { throw new Error(`HTTP ${resp.status}`); }

    const html = await resp.text();
    const $ = cheerio.load(html);

    // Remove nav, header, footer noise
    $('nav, header, footer, script, style, .nav, .sidebar, .toc').remove();

    // Extract main content text
    const text = $('main, article, .content, body').first().text();
    return this.compressText(text);
  }

  private compressText(raw: string): string {
    return raw
      .replace(/\s+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
      .slice(0, 4000); // Cap at 4k chars to keep it token-efficient
  }

  private fallbackKB(): KnowledgeBase {
    return {
      fetchedAt: Date.now(),
      anthropicBestPractices: FALLBACK_PRACTICES.anthropic,
      openAIBestPractices:    FALLBACK_PRACTICES.openai,
      googleBestPractices:    FALLBACK_PRACTICES.google,
    };
  }

  private selectBestPractices(kb: KnowledgeBase, provider: ModelProvider): string {
    switch (provider) {
      case 'anthropic':  return kb.anthropicBestPractices;
      case 'openai':     return kb.openAIBestPractices;
      case 'google':     return kb.googleBestPractices;
      case 'openrouter': return kb.anthropicBestPractices; // fallback to Anthropic guide
    }
  }

  // ── Prompt Construction ──────────────────────────────────────────────────────

  private buildPrompt(
    opts: {
      taskType: TaskType;
      complexityTier: ComplexityTier;
      provider: ModelProvider;
      projectContext: string;
    },
    bestPractices: string
  ): string {
    const { taskType, complexityTier, provider, projectContext } = opts;

    // Task-specific instructions
    const taskInstructions = TASK_INSTRUCTIONS[taskType] ?? TASK_INSTRUCTIONS.feature_build;

    // Tier-specific depth
    const tierGuidance: Record<ComplexityTier, string> = {
      1: 'Be concise. Prefer short, direct answers. No unnecessary elaboration.',
      2: 'Balance depth with brevity. Explain your reasoning briefly.',
      3: 'Think step-by-step. Consider trade-offs, edge cases, and architectural implications.',
    };

    // Format guidance per provider
    const formatGuidance = provider === 'anthropic'
      ? 'Use XML tags to structure complex output where helpful (e.g. <analysis>, <code>, <summary>).'
      : provider === 'openai'
      ? 'Use Markdown headers and code blocks to structure output.'
      : 'Use clear paragraphs and code blocks.';

    // Build the system prompt
    const parts: string[] = [
      `You are an expert software engineering assistant embedded in VS Code.`,
      ``,
      `<task_context>`,
      `Task type: ${taskType}`,
      `Complexity tier: ${complexityTier} (${['', 'Simple/Fast', 'Medium', 'Complex/Novel'][complexityTier]})`,
      `</task_context>`,
      ``,
      `<instructions>`,
      taskInstructions,
      tierGuidance[complexityTier],
      formatGuidance,
      `</instructions>`,
    ];

    // Inject project context only when relevant
    const projectContextRelevant: TaskType[] = [
      'feature_build', 'refactor', 'architecture', 'review', 'test_write',
    ];
    if (projectContextRelevant.includes(taskType) && projectContext.trim()) {
      parts.push(
        ``,
        `<project_context>`,
        projectContext.slice(0, 1000), // Cap to avoid bloat
        `</project_context>`
      );
    }

    return parts.join('\n');
  }
}

// ─── Task-Specific Instructions ───────────────────────────────────────────────

const TASK_INSTRUCTIONS: Partial<Record<TaskType, string>> & { feature_build: string } = {
  feature_build: `Implement the requested feature. Include necessary imports, types, and error handling. Follow existing code patterns from the project context.`,
  bug_fix:       `Diagnose the bug, explain the root cause in one sentence, then provide the fix. Show only changed code with surrounding context.`,
  refactor:      `Improve code quality without changing behavior. Focus on readability, maintainability, and performance. Note any breaking changes.`,
  architecture:  `Provide a clear architectural recommendation. Consider scalability, maintainability, and team conventions. Use diagrams in text form (ASCII or Mermaid) where helpful.`,
  brainstorm:    `Generate multiple creative options with brief pros/cons for each. Do not commit to a single answer — the goal is ideation.`,
  explain:       `Explain clearly for an intermediate developer. Use concrete analogies and examples. Avoid unnecessary jargon.`,
  boilerplate:   `Generate complete, production-ready boilerplate. Include all imports, types, and basic error handling. No placeholder comments.`,
  review:        `Review the code for correctness, security, performance, and readability. Group feedback by severity: Critical / Warning / Suggestion.`,
  test_write:    `Write comprehensive tests covering happy paths, edge cases, and error conditions. Use the testing framework evident in the project context.`,
  docs:          `Write clear, accurate documentation. Use the documentation style present in the codebase (JSDoc, TSDoc, etc.).`,
};

// ─── Fallback Practices (used when fetch fails or research agent is disabled) ──

const FALLBACK_PRACTICES = {
  anthropic: `Use XML tags to delineate sections (e.g. <thinking>, <answer>). Be explicit about task constraints. Prefer structured output. Chain-of-thought improves accuracy for complex tasks.`,
  openai:    `Use Markdown for structure. System prompts should define persona and constraints clearly. Few-shot examples improve consistency for structured output tasks.`,
  google:    `Use clear, direct instructions. Structured output (JSON mode) improves reliability. Multi-turn prompts benefit from concise turn summaries.`,
};
