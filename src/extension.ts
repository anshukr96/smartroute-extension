import * as vscode from 'vscode';

import { ModelRouter }       from './providers/modelRouter';
import { ClassifierAgent }    from './agents/classifier';
import { PromptEngineerAgent } from './agents/promptEngineer';
import { ContextManagerAgent } from './agents/contextManager';
import { UsageLoggerAgent }   from './agents/usageLogger';
import { FeedbackAgent }      from './agents/feedbackAgent';
import { OrchestratorAgent }  from './agents/orchestrator';

import { ChatPanel }      from './ui/chatPanel';
import { DashboardPanel } from './ui/dashboard';
import { AdminPanel }     from './ui/adminPanel';

// ─── Activation ───────────────────────────────────────────────────────────────

export function activate(ctx: vscode.ExtensionContext): void {
  const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? ctx.globalStorageUri.fsPath;

  // ── Wire up agents ──────────────────────────────────────────────────────────
  const router         = new ModelRouter(ctx);
  const classifier     = new ClassifierAgent(router);
  const promptEngineer = new PromptEngineerAgent(workspaceRoot);
  const contextManager = new ContextManagerAgent();
  const usageLogger    = new UsageLoggerAgent(workspaceRoot);
  const feedbackAgent  = new FeedbackAgent(usageLogger);

  const orchestrator = new OrchestratorAgent(
    classifier,
    promptEngineer,
    contextManager,
    usageLogger,
    feedbackAgent,
    router
  );

  // ── Wire up UI panels ───────────────────────────────────────────────────────
  const chatPanel      = new ChatPanel(ctx, orchestrator);
  const dashboardPanel = new DashboardPanel(ctx, usageLogger);
  const adminPanel     = new AdminPanel(ctx, router, promptEngineer, orchestrator);

  // ── Register sidebar webview provider ──────────────────────────────────────
  ctx.subscriptions.push(
    vscode.window.registerWebviewViewProvider(ChatPanel.viewType, chatPanel),
  );

  // ── Register commands ───────────────────────────────────────────────────────
  ctx.subscriptions.push(
    vscode.commands.registerCommand('smartroute.openChat',      () => chatPanel.show()),
    vscode.commands.registerCommand('smartroute.openDashboard', () => dashboardPanel.show()),
    vscode.commands.registerCommand('smartroute.openAdmin',     () => adminPanel.show()),
    vscode.commands.registerCommand('smartroute.refreshKB',     () => promptEngineer.forceRefresh()),
  );

  // ── Cleanup ─────────────────────────────────────────────────────────────────
  ctx.subscriptions.push({
    dispose: () => usageLogger.dispose(),
  });

  console.log('[SmartRoute] Extension activated.');
}

export function deactivate(): void {
  console.log('[SmartRoute] Extension deactivated.');
}
