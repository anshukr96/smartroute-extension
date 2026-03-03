// ─── Shared Types ────────────────────────────────────────────────────────────

export type TaskType =
  | 'feature_build'
  | 'bug_fix'
  | 'refactor'
  | 'architecture'
  | 'brainstorm'
  | 'explain'
  | 'boilerplate'
  | 'review'
  | 'test_write'
  | 'docs';

export type ComplexityTier = 1 | 2 | 3;

export type ModelProvider = 'anthropic' | 'openai' | 'google' | 'openrouter';

export interface ClassificationResult {
  taskType: TaskType;
  complexityTier: ComplexityTier;
  confidence: number; // 0‒1
  rationale: string;
}

export interface RoutingDecision {
  provider: ModelProvider;
  model: string;
  tier: ComplexityTier;
  taskType: TaskType;
}

export interface ContextBlock {
  id: string;            // e.g. file path
  content: string;
  hash: string;          // SHA-256 of raw content
  sentAt?: number;       // epoch ms when last sent
}

export interface ConversationTurn {
  role: 'user' | 'assistant';
  content: string;
  tokenEstimate: number;
}

export interface OptimizedRequest {
  systemPrompt: string;
  userMessage: string;
  contextChunks: string[];
  history: ConversationTurn[];
  tokensSaved: number;
}

export interface TokenUsageRecord {
  id?: number;
  timestamp: number;
  developer: string;
  taskType: TaskType;
  tier: ComplexityTier;
  provider: ModelProvider;
  model: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  saved: number;
  feedbackRating?: number; // 1=thumbsUp, -1=thumbsDown
  sessionId: string;
}

export interface UsageSummary {
  todayTotal: number;
  weekTotal: number;
  monthTotal: number;
  totalSaved: number;
  modelDistribution: Record<string, number>;
  topTaskTypes: Array<{ taskType: string; tokens: number }>;
  routingAccuracy: number; // % positive feedback
}

export interface FeedbackEvent {
  usageRecordId: number;
  rating: 1 | -1;
  comment?: string;
  timestamp: number;
  reroutedToTier?: ComplexityTier;
}

export interface KnowledgeBase {
  fetchedAt: number; // epoch ms
  anthropicBestPractices: string;
  openAIBestPractices: string;
  googleBestPractices: string;
}

export interface AgentMessage {
  type: string;
  payload: unknown;
}
