import * as vscode from 'vscode';

import { ModelRouter }       from './providers/modelRouter';
import { ClassifierAgent }    from './agents/classifier';
import { PromptEngineerAgent } from './agents/promptEngineer';
import { ContextManagerAgent } from './agents/contextManager';
import { UsageLoggerAgent }   from './agents/usageLogger';
import { FeedbackAgent }      from './agents/feedbackAgent';
import { OrchestratorAgent }  from './agents/orchestrator';

import { ChatPanel }          from './ui/chatPanel';
import { DashboardPanel }     from './ui/dashboard';
import { AdminPanel }         from './ui/adminPanel';
import { PinnedFilesManager } from './ui/pinnedFiles';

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

  // ── Pinned files — per-workspace state ──────────────────────────────────────
  const pinnedFiles = new PinnedFilesManager(ctx.workspaceState);

  // ── Wire up UI panels ───────────────────────────────────────────────────────
  const chatPanel      = new ChatPanel(ctx, orchestrator, pinnedFiles);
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

    // Pin file: called from command palette or Explorer context menu.
    // When invoked from Explorer, the first arg is the file URI.
    vscode.commands.registerCommand('smartroute.pinFile', (uri?: vscode.Uri) => {
      const filePath = uri?.fsPath ?? vscode.window.activeTextEditor?.document.uri.fsPath;
      if (!filePath) {
        vscode.window.showWarningMessage('SmartRoute: No file selected or open in the editor.');
        return;
      }
      pinnedFiles.pin(filePath);
      chatPanel.sendPinnedFilesUpdate();
      vscode.window.showInformationMessage(`SmartRoute: Pinned ${filePath.split('/').pop()}`);
    }),

    // Unpin file: opens a QuickPick list of pinned files to remove.
    vscode.commands.registerCommand('smartroute.unpinFile', async () => {
      const pins = pinnedFiles.get();
      if (pins.length === 0) {
        vscode.window.showInformationMessage('SmartRoute: No files are currently pinned.');
        return;
      }
      const items = pins.map(p => ({
        label: p.split('/').pop() ?? p,
        description: p,
        filePath: p,
      }));
      const selected = await vscode.window.showQuickPick(items, {
        placeHolder: 'Select a file to unpin',
        matchOnDescription: true,
      });
      if (selected) {
        pinnedFiles.unpin(selected.filePath);
        chatPanel.sendPinnedFilesUpdate();
        vscode.window.showInformationMessage(`SmartRoute: Unpinned ${selected.label}`);
      }
    }),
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
