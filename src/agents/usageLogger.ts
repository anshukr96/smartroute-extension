import * as path from 'path';
import * as fs from 'fs';
import fetch from 'node-fetch';
import * as vscode from 'vscode';
import { TokenUsageRecord, UsageSummary, FeedbackEvent } from '../utils/types';

// ─── Usage Logger Agent ───────────────────────────────────────────────────────
//
// Records every API call's token usage locally and feeds the Usage Dashboard
// with real-time and historical data.
// All data stays on the developer's machine — only anonymised aggregates can be
// posted to an optional org telemetry endpoint.

interface UsageRow {
  id: number;
  timestamp: number;
  developer: string;
  taskType: string;
  tier: number;
  provider: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  saved: number;
  feedbackRating?: number;
  sessionId: string;
}

interface FeedbackRow {
  id: number;
  usageId: number;
  rating: number;
  comment?: string;
  timestamp: number;
  reroutedToTier?: number;
}

interface Store {
  usage: UsageRow[];
  feedback: FeedbackRow[];
  nextUsageId: number;
  nextFeedbackId: number;
}

export class UsageLoggerAgent {
  private dbPath: string;
  private store: Store;

  constructor(workspaceRoot: string) {
    const dir = path.join(workspaceRoot, '.smartroute');
    if (!fs.existsSync(dir)) { fs.mkdirSync(dir, { recursive: true }); }
    this.dbPath = path.join(dir, 'usage.json');
    this.store = this.load();
  }

  // ── Persistence ──────────────────────────────────────────────────────────────

  private load(): Store {
    if (fs.existsSync(this.dbPath)) {
      try {
        return JSON.parse(fs.readFileSync(this.dbPath, 'utf8')) as Store;
      } catch { /* fall through to default */ }
    }
    return { usage: [], feedback: [], nextUsageId: 1, nextFeedbackId: 1 };
  }

  private save(): void {
    fs.writeFileSync(this.dbPath, JSON.stringify(this.store), 'utf8');
  }

  // ── Write ────────────────────────────────────────────────────────────────────

  log(record: Omit<TokenUsageRecord, 'id'>): number {
    const id = this.store.nextUsageId++;
    this.store.usage.push({
      id,
      timestamp:        record.timestamp,
      developer:        record.developer,
      taskType:         record.taskType,
      tier:             record.tier,
      provider:         record.provider,
      model:            record.model,
      promptTokens:     record.promptTokens,
      completionTokens: record.completionTokens,
      totalTokens:      record.totalTokens,
      saved:            record.saved,
      sessionId:        record.sessionId,
    });
    this.save();
    this.maybePostTelemetry();
    return id;
  }

  logFeedback(event: FeedbackEvent): void {
    const id = this.store.nextFeedbackId++;
    this.store.feedback.push({
      id,
      usageId:         event.usageRecordId,
      rating:          event.rating,
      comment:         event.comment,
      timestamp:       event.timestamp,
      reroutedToTier:  event.reroutedToTier,
    });
    const row = this.store.usage.find(u => u.id === event.usageRecordId);
    if (row) { row.feedbackRating = event.rating; }
    this.save();
  }

  // ── Query ────────────────────────────────────────────────────────────────────

  getSummary(developer?: string): UsageSummary {
    const now        = Date.now();
    const dayStart   = now - 24 * 60 * 60 * 1000;
    const weekStart  = now -  7 * 24 * 60 * 60 * 1000;
    const monthStart = now - 30 * 24 * 60 * 60 * 1000;

    const rows = developer
      ? this.store.usage.filter(u => u.developer === developer)
      : this.store.usage;

    const todayTotal  = rows.filter(u => u.timestamp >= dayStart)  .reduce((s, u) => s + u.totalTokens, 0);
    const weekTotal   = rows.filter(u => u.timestamp >= weekStart) .reduce((s, u) => s + u.totalTokens, 0);
    const monthTotal  = rows.filter(u => u.timestamp >= monthStart).reduce((s, u) => s + u.totalTokens, 0);
    const totalSaved  = rows.reduce((s, u) => s + u.saved, 0);

    // Model distribution (last 7 days)
    const weekRows = rows.filter(u => u.timestamp >= weekStart);
    const modelCounts: Record<string, number> = {};
    for (const u of weekRows) { modelCounts[u.model] = (modelCounts[u.model] ?? 0) + 1; }
    const totalReqs = weekRows.length || 1;
    const modelDistribution: Record<string, number> = {};
    for (const [model, cnt] of Object.entries(modelCounts)) {
      modelDistribution[model] = Math.round((cnt / totalReqs) * 100);
    }

    // Top task types by token spend (last 7 days)
    const taskTokens: Record<string, number> = {};
    for (const u of weekRows) { taskTokens[u.taskType] = (taskTokens[u.taskType] ?? 0) + u.totalTokens; }
    const topTaskTypes = Object.entries(taskTokens)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([taskType, tokens]) => ({ taskType, tokens }));

    // Routing accuracy
    const rated    = rows.filter(u => u.feedbackRating !== undefined);
    const positive = rated.filter(u => u.feedbackRating === 1).length;
    const routingAccuracy = rated.length > 0 ? Math.round((positive / rated.length) * 100) : 0;

    return { todayTotal, weekTotal, monthTotal, totalSaved, modelDistribution, topTaskTypes, routingAccuracy };
  }

  getRecords(sinceMs: number, developer?: string): TokenUsageRecord[] {
    return this.store.usage
      .filter(u => u.timestamp >= sinceMs && (!developer || u.developer === developer))
      .sort((a, b) => b.timestamp - a.timestamp) as unknown as TokenUsageRecord[];
  }

  calibrationReport(): string {
    const rated = this.store.usage.filter(u => u.feedbackRating !== undefined);
    if (rated.length < 50) {
      return 'Not enough feedback events yet (need 50+). Keep routing!';
    }

    const grouped: Record<string, { pos: number; neg: number }> = {};
    for (const u of rated) {
      const key = `${u.taskType}:${u.tier}`;
      if (!grouped[key]) { grouped[key] = { pos: 0, neg: 0 }; }
      if (u.feedbackRating === 1)  { grouped[key].pos++; }
      if (u.feedbackRating === -1) { grouped[key].neg++; }
    }

    const issues = Object.entries(grouped)
      .filter(([, { pos, neg }]) => neg > pos)
      .map(([key, { neg }]) => `  • ${key} — ${neg} negative ratings (may need higher tier)`);

    if (issues.length === 0) {
      return '✅ Routing calibration looks healthy — no under-routed task types detected.';
    }

    return `⚠️ Routing Calibration Report\n\nPotential under-routing detected:\n${issues.join('\n')}\n\nConsider pinning these task types to a higher tier in Admin Settings.`;
  }

  // ── Telemetry ────────────────────────────────────────────────────────────────

  private telemetryTimer: NodeJS.Timeout | null = null;

  private maybePostTelemetry(): void {
    if (this.telemetryTimer) { return; }
    this.telemetryTimer = setTimeout(() => {
      this.telemetryTimer = null;
      this.postTelemetry().catch(() => { /* non-fatal */ });
    }, 60_000);
  }

  private async postTelemetry(): Promise<void> {
    const cfg = vscode.workspace.getConfiguration('smartroute');
    const endpoint = cfg.get<string>('telemetryEndpoint', '');
    if (!endpoint) { return; }

    const summary = this.getSummary();
    await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        todayTotal:  summary.todayTotal,
        totalSaved:  summary.totalSaved,
        modelDist:   summary.modelDistribution,
        accuracy:    summary.routingAccuracy,
        reportedAt:  Date.now(),
      }),
    } as Parameters<typeof fetch>[1]);
  }

  dispose(): void {
    if (this.telemetryTimer) { clearTimeout(this.telemetryTimer); }
  }
}
