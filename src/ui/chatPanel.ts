import * as vscode from 'vscode';
import { OrchestratorAgent, PromptRequest, ResponseSummary } from '../agents/orchestrator';
import { TaskType, ComplexityTier } from '../utils/types';
import { PinnedFilesManager } from './pinnedFiles';

// ─── Chat Panel ───────────────────────────────────────────────────────────────
//
// VS Code WebviewPanel providing a Copilot-style chat interface with:
//   • Real-time streaming with inline markdown rendering
//   • Stop generation button (AbortController)
//   • "Thinking…" placeholder before first token
//   • Per-file context pinning tray

const PARTICIPANT_MODES: Record<string, TaskType> = {
  '@research':  'brainstorm',
  '@plan':      'architecture',
  '@build':     'feature_build',
  '@fix':       'bug_fix',
  '@review':    'review',
};

export class ChatPanel implements vscode.WebviewViewProvider {
  static readonly viewType = 'smartroute.chatView';

  private panel: vscode.WebviewPanel | undefined;
  private view: vscode.WebviewView | undefined;
  private lastUsageRecordId = -1;
  private lastTier: ComplexityTier = 2;
  private lastRequest: PromptRequest | null = null;
  private pinnedFiles: PinnedFilesManager;
  /** AbortController for the current in-progress stream. Null when idle. */
  private currentAbort: AbortController | null = null;

  constructor(
    private readonly ctx: vscode.ExtensionContext,
    private readonly orchestrator: OrchestratorAgent,
    pinnedFiles: PinnedFilesManager
  ) {
    this.pinnedFiles = pinnedFiles;
  }

  // ── WebviewViewProvider (sidebar) ─────────────────────────────────────────

  resolveWebviewView(
    webviewView: vscode.WebviewView,
    _context: vscode.WebviewViewResolveContext,
    _token: vscode.CancellationToken,
  ): void {
    this.view = webviewView;

    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [this.ctx.extensionUri],
    };

    webviewView.webview.html = this.buildHtml();
    webviewView.webview.onDidReceiveMessage(this.handleMessage.bind(this), undefined, this.ctx.subscriptions);
    webviewView.onDidDispose(() => { this.view = undefined; }, undefined, this.ctx.subscriptions);

    // Populate the pinned files tray on first load
    this.sendPinnedFilesUpdate();
  }

  // ── Lifecycle ────────────────────────────────────────────────────────────────

  show(): void {
    if (this.panel) {
      this.panel.reveal();
      return;
    }

    this.panel = vscode.window.createWebviewPanel(
      ChatPanel.viewType,
      'SmartRoute Chat',
      vscode.ViewColumn.Beside,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [this.ctx.extensionUri],
      }
    );

    this.panel.iconPath = vscode.Uri.joinPath(this.ctx.extensionUri, 'media', 'icon.svg');
    this.panel.webview.html = this.buildHtml();
    this.panel.webview.onDidReceiveMessage(this.handleMessage.bind(this), undefined, this.ctx.subscriptions);
    this.panel.onDidDispose(() => { this.panel = undefined; }, undefined, this.ctx.subscriptions);

    // Populate the pinned files tray on first load
    this.sendPinnedFilesUpdate();
  }

  // ── Message Handler ──────────────────────────────────────────────────────────

  private async handleMessage(msg: { type: string; payload?: unknown }): Promise<void> {
    switch (msg.type) {
      case 'sendMessage': {
        const { text } = msg.payload as { text: string };
        await this.handleUserMessage(text);
        break;
      }
      case 'stopGeneration': {
        if (this.currentAbort) {
          this.currentAbort.abort();
          this.currentAbort = null;
        }
        break;
      }
      case 'feedback': {
        const { rating, comment } = msg.payload as { rating: 1 | -1; comment?: string };
        await this.handleFeedback(rating, comment);
        break;
      }
      case 'retryStronger': {
        await this.handleRetryStronger();
        break;
      }
      case 'newSession': {
        this.orchestrator.resetSession();
        this.post({ type: 'sessionReset' });
        break;
      }
      case 'pinCurrentFile': {
        const editor = vscode.window.activeTextEditor;
        if (editor) {
          this.pinnedFiles.pin(editor.document.uri.fsPath);
          this.sendPinnedFilesUpdate();
        } else {
          vscode.window.showWarningMessage('SmartRoute: No file is currently open in the editor.');
        }
        break;
      }
      case 'unpinFile': {
        const { path: filePath } = msg.payload as { path: string };
        this.pinnedFiles.unpin(filePath);
        this.sendPinnedFilesUpdate();
        break;
      }
    }
  }

  /** Broadcast the current pinned files list to the webview. */
  sendPinnedFilesUpdate(): void {
    this.post({ type: 'pinnedFilesUpdated', payload: { files: this.pinnedFiles.get() } });
  }

  private async handleUserMessage(text: string): Promise<void> {
    // Parse participant mode hints
    let taskHint: TaskType | undefined;
    let cleanText = text;
    for (const [mode, hint] of Object.entries(PARTICIPANT_MODES)) {
      if (text.startsWith(mode + ' ') || text === mode) {
        taskHint = hint;
        cleanText = text.slice(mode.length).trim();
        break;
      }
    }

    // Collect workspace file contexts
    const files = await this.collectActiveFiles();
    const projectContext = this.buildProjectContext();

    const abort = new AbortController();
    this.currentAbort = abort;

    const req: PromptRequest = {
      userMessage:    cleanText,
      files,
      projectContext,
      taskHint,
      signal:         abort.signal,
    };
    this.lastRequest = req;

    this.orchestrator.appendUserTurn(cleanText);
    this.post({ type: 'userMessage', payload: { text } });
    this.post({ type: 'assistantStart' });

    try {
      const resp = await this.orchestrator.processPrompt(req);
      this.lastTier = resp.routing.tier;

      if (resp.trimmedIndicator) {
        this.post({ type: 'trimIndicator', payload: { text: resp.trimmedIndicator } });
      }

      let fullResponse = '';

      resp.onToken((token) => {
        fullResponse += token;
        this.post({ type: 'token', payload: { text: token } });
      });

      resp.onDone((summary: ResponseSummary) => {
        this.currentAbort = null;
        this.lastUsageRecordId = summary.usageRecordId;
        this.orchestrator.appendAssistantTurn(fullResponse);
        this.post({
          type: 'assistantDone',
          payload: {
            label:          summary.label,
            usageRecordId:  summary.usageRecordId,
            tier:           summary.routing.tier,
          },
        });
      });

      resp.onError((err) => {
        this.currentAbort = null;
        this.post({ type: 'error', payload: { message: err.message } });
      });

    } catch (err) {
      this.currentAbort = null;
      const errMsg = err instanceof Error ? err.message : String(err);
      this.post({ type: 'error', payload: { message: errMsg } });
    }
  }

  private async handleFeedback(rating: 1 | -1, comment?: string): Promise<void> {
    if (this.lastUsageRecordId < 0 || !this.lastRequest) { return; }

    const { result, rerouted } = await this.orchestrator.handleFeedback({
      usageRecordId: this.lastUsageRecordId,
      rating,
      currentTier:   this.lastTier,
      originalRequest: this.lastRequest,
      comment,
    });

    this.post({ type: 'feedbackAck', payload: { message: result.message } });

    if (rerouted) {
      this.lastTier = (this.lastTier + 1) as ComplexityTier;
      this.post({ type: 'assistantStart' });

      let fullResponse = '';
      rerouted.onToken((token) => {
        fullResponse += token;
        this.post({ type: 'token', payload: { text: token } });
      });
      rerouted.onDone((summary: ResponseSummary) => {
        this.lastUsageRecordId = summary.usageRecordId;
        this.orchestrator.appendAssistantTurn(fullResponse);
        this.post({
          type: 'assistantDone',
          payload: { label: summary.label, usageRecordId: summary.usageRecordId, tier: summary.routing.tier },
        });
      });
      rerouted.onError((err) => {
        this.post({ type: 'error', payload: { message: err.message } });
      });
    }
  }

  private async handleRetryStronger(): Promise<void> {
    if (!this.lastRequest) { return; }
    await this.handleFeedback(-1);
  }

  // ── Helpers ──────────────────────────────────────────────────────────────────

  private async collectActiveFiles(): Promise<Array<{ id: string; content: string }>> {
    const files: Array<{ id: string; content: string }> = [];
    const seen = new Set<string>();

    // Always include pinned files first
    for (const filePath of this.pinnedFiles.get()) {
      try {
        const uri = vscode.Uri.file(filePath);
        const doc = await vscode.workspace.openTextDocument(uri);
        files.push({ id: filePath, content: doc.getText() });
        seen.add(filePath);
      } catch {
        // File may have been deleted — skip silently
      }
    }

    // Add active editor file if not already included
    const editor = vscode.window.activeTextEditor;
    if (editor && !seen.has(editor.document.uri.fsPath)) {
      files.push({
        id:      editor.document.uri.fsPath,
        content: editor.document.getText(),
      });
    }

    return files;
  }

  private buildProjectContext(): string {
    const ws = vscode.workspace.workspaceFolders?.[0];
    const name = ws ? ws.name : 'unknown';
    const lang = vscode.window.activeTextEditor?.document.languageId ?? 'unknown';
    return `Workspace: ${name}\nActive language: ${lang}`;
  }

  private post(msg: { type: string; payload?: unknown }): void {
    this.panel?.webview.postMessage(msg);
    this.view?.webview.postMessage(msg);
  }

  // ── HTML ─────────────────────────────────────────────────────────────────────

  private buildHtml(): string {
    return /* html */`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline';">
  <title>SmartRoute Chat</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

    body {
      font-family: var(--vscode-font-family);
      font-size: var(--vscode-font-size);
      color: var(--vscode-editor-foreground);
      background: var(--vscode-sideBar-background);
      display: flex;
      flex-direction: column;
      height: 100vh;
      overflow: hidden;
    }

    /* ── Header ── */
    .header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 8px 12px;
      border-bottom: 1px solid var(--vscode-sideBarSectionHeader-border);
      background: var(--vscode-sideBarSectionHeader-background);
      flex-shrink: 0;
    }
    .header-title { font-weight: 600; font-size: 13px; opacity: 0.85; }
    .header-btn {
      background: none; border: none; cursor: pointer;
      color: var(--vscode-icon-foreground); opacity: 0.7;
      font-size: 16px; padding: 2px 4px;
    }
    .header-btn:hover { opacity: 1; }

    /* ── Pinned Files Tray ── */
    #pinnedTray {
      display: none;
      flex-direction: column;
      gap: 4px;
      padding: 6px 12px;
      border-bottom: 1px solid var(--vscode-widget-border);
      background: var(--vscode-sideBar-background);
      flex-shrink: 0;
    }
    #pinnedTray.has-pins { display: flex; }
    .pinned-label {
      font-size: 11px; opacity: 0.6; font-weight: 600;
      text-transform: uppercase; letter-spacing: 0.04em;
    }
    .pinned-chips {
      display: flex; flex-wrap: wrap; gap: 4px; align-items: center;
    }
    .pin-chip {
      display: inline-flex; align-items: center; gap: 3px;
      background: var(--vscode-badge-background);
      color: var(--vscode-badge-foreground);
      border-radius: 3px; padding: 2px 6px;
      font-size: 11px; max-width: 140px;
    }
    .pin-chip-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .pin-chip-remove {
      background: none; border: none; cursor: pointer;
      color: var(--vscode-badge-foreground); opacity: 0.7;
      font-size: 12px; padding: 0; line-height: 1; flex-shrink: 0;
    }
    .pin-chip-remove:hover { opacity: 1; }
    .pin-add-btn {
      background: none; border: 1px dashed var(--vscode-widget-border);
      cursor: pointer; color: var(--vscode-textLink-foreground);
      font-size: 11px; border-radius: 3px; padding: 2px 6px;
    }
    .pin-add-btn:hover { background: var(--vscode-list-hoverBackground); }

    /* ── Messages ── */
    #messages {
      flex: 1; overflow-y: auto; padding: 12px;
      display: flex; flex-direction: column; gap: 16px;
    }

    .msg { display: flex; flex-direction: column; gap: 4px; max-width: 100%; }
    .msg.user .bubble {
      background: var(--vscode-button-background);
      color: var(--vscode-button-foreground);
      border-radius: 8px 8px 2px 8px;
      padding: 8px 12px; align-self: flex-end; max-width: 85%; white-space: pre-wrap;
    }
    .msg.assistant .bubble {
      background: var(--vscode-editor-background);
      border: 1px solid var(--vscode-widget-border);
      border-radius: 2px 8px 8px 8px;
      padding: 8px 12px; font-size: 13px; line-height: 1.6; overflow-x: auto;
    }

    /* ── Markdown Rendering ── */
    .bubble h1, .bubble h2, .bubble h3 { margin: 0.6em 0 0.3em; line-height: 1.3; }
    .bubble h1 { font-size: 1.25em; }
    .bubble h2 { font-size: 1.1em; }
    .bubble h3 { font-size: 1em; }
    .bubble p { margin: 0.4em 0; }
    .bubble ul { margin: 0.4em 0 0.4em 1.4em; padding: 0; }
    .bubble li { margin: 0.15em 0; }
    .bubble pre {
      background: var(--vscode-textCodeBlock-background, #1e1e1e);
      border: 1px solid var(--vscode-widget-border);
      border-radius: 4px; padding: 10px 12px; margin: 0.5em 0;
      overflow-x: auto;
      font-family: var(--vscode-editor-font-family, monospace);
      font-size: 12px; line-height: 1.5; white-space: pre;
    }
    .bubble code {
      font-family: var(--vscode-editor-font-family, monospace);
      font-size: 0.9em;
      background: var(--vscode-textCodeBlock-background, #1e1e1e);
      padding: 1px 4px; border-radius: 3px;
    }
    .bubble pre code { background: none; padding: 0; border-radius: 0; font-size: inherit; }
    .bubble strong { font-weight: 600; }
    .bubble em { font-style: italic; }
    .bubble a { color: var(--vscode-textLink-foreground); text-decoration: none; }
    .bubble a:hover { text-decoration: underline; }
    .thinking-text { opacity: 0.5; font-style: italic; }
    .stopped-indicator { font-size: 11px; opacity: 0.45; font-style: italic; }

    /* ── Status bar under each assistant response ── */
    .status-bar {
      display: flex; align-items: center; gap: 8px;
      font-size: 11px; opacity: 0.65; padding: 0 2px;
    }
    .status-label { flex: 1; }
    .feedback-btns { display: flex; gap: 4px; }
    .fb-btn {
      background: none; border: none; cursor: pointer;
      color: var(--vscode-icon-foreground); font-size: 14px; opacity: 0.6; padding: 0;
    }
    .fb-btn:hover { opacity: 1; }
    .retry-btn {
      background: none; border: none; cursor: pointer;
      color: var(--vscode-textLink-foreground);
      font-size: 11px; text-decoration: underline; padding: 0;
    }
    .retry-btn:hover { opacity: 0.8; }

    .trim-indicator { font-size: 11px; color: var(--vscode-textLink-foreground); padding: 2px 4px; opacity: 0.8; }

    .error-msg {
      color: var(--vscode-errorForeground); font-size: 12px;
      padding: 6px 10px; border-left: 3px solid var(--vscode-errorForeground);
      background: var(--vscode-inputValidation-errorBackground); border-radius: 2px;
    }

    /* Cursor blink for streaming */
    .streaming::after { content: '\\u25ae'; animation: blink 0.7s infinite; display: inline; }
    @keyframes blink { 0%,100%{opacity:1} 50%{opacity:0} }

    /* ── Input Area ── */
    .input-area {
      border-top: 1px solid var(--vscode-widget-border);
      padding: 10px 12px; flex-shrink: 0;
      background: var(--vscode-sideBar-background);
    }
    .input-row { display: flex; gap: 6px; align-items: flex-end; }
    #input {
      flex: 1; resize: none;
      background: var(--vscode-input-background);
      color: var(--vscode-input-foreground);
      border: 1px solid var(--vscode-input-border);
      border-radius: 4px; padding: 7px 10px;
      font-family: inherit; font-size: 13px; line-height: 1.4;
      max-height: 120px; overflow-y: auto;
    }
    #input:focus { outline: 1px solid var(--vscode-focusBorder); border-color: transparent; }
    #sendBtn {
      background: var(--vscode-button-background);
      color: var(--vscode-button-foreground);
      border: none; border-radius: 4px; padding: 7px 14px;
      cursor: pointer; font-size: 13px; white-space: nowrap; min-width: 60px;
    }
    #sendBtn:hover { background: var(--vscode-button-hoverBackground); }
    #sendBtn:disabled { opacity: 0.5; cursor: not-allowed; }
    #sendBtn.stop-mode {
      background: var(--vscode-inputValidation-errorBackground, #5a1d1d);
      color: var(--vscode-errorForeground, #f48771);
      border: 1px solid var(--vscode-errorForeground, #f48771);
    }
    #sendBtn.stop-mode:hover { opacity: 0.85; }

    .hint { font-size: 11px; opacity: 0.45; margin-top: 5px; }
  </style>
</head>
<body>
  <div class="header">
    <span class="header-title">&#9889; SmartRoute</span>
    <button class="header-btn" id="newSessionBtn" title="New Session">&#8635;</button>
  </div>

  <!-- Pinned files tray — hidden when empty, shown when has-pins class is present -->
  <div id="pinnedTray">
    <span class="pinned-label">Pinned</span>
    <div class="pinned-chips" id="pinnedChips">
      <button class="pin-add-btn" id="pinCurrentBtn" title="Pin the currently open file">+ Pin current file</button>
    </div>
  </div>

  <div id="messages"></div>

  <div class="input-area">
    <div class="input-row">
      <textarea id="input" rows="1" placeholder="Ask anything&#8230; try @build, @fix, @review, @plan, @research"></textarea>
      <button id="sendBtn">Send</button>
    </div>
    <div class="hint">Enter to send &middot; Shift+Enter for new line</div>
  </div>

  <script>
    const vscode       = acquireVsCodeApi();
    const messagesEl   = document.getElementById('messages');
    const inputEl      = document.getElementById('input');
    const sendBtn      = document.getElementById('sendBtn');
    const pinnedTray   = document.getElementById('pinnedTray');
    const pinnedChips  = document.getElementById('pinnedChips');
    const pinCurrentBtn = document.getElementById('pinCurrentBtn');

    let currentBubble   = null;
    let streamBuffer    = '';
    let currentStatus   = null;
    let currentRecordId = -1;
    let currentTier     = 2;
    let isBusy          = false;

    // ── Markdown Renderer ──────────────────────────────────────────────────────
    // Minimal inline renderer: fenced code blocks, inline code, bold, italic,
    // h1-h3 headers, unordered lists, links, paragraphs.
    // All non-code content is HTML-escaped before markdown transforms are
    // applied to prevent XSS from model output.
    // Regex literals use \\x60 (hex escape for backtick) to avoid embedding
    // literal backtick chars that would break the enclosing TS template literal.

    function escapeHtml(str) {
      return str
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    function safeUrl(url) {
      // Only allow http/https; block javascript:, data:, vbscript:, etc.
      return /^https?:\\/\\//.test(url) ? url : '#';
    }

    function formatInline(text) {
      const saved = [];

      // 1. Extract inline code — protect content from escaping and bold/italic
      text = text.replace(/\x60([^\x60]+)\x60/g, function(_, c) {
        const idx = saved.length;
        saved.push('<code>' + escapeHtml(c) + '</code>');
        return '\\x00' + idx + '\\x00';
      });

      // 2. Extract Markdown links — protect URL from HTML-escaping
      text = text.replace(/\\[([^\\]]+)\\]\\(([^)]+)\\)/g, function(_, t, url) {
        const idx = saved.length;
        saved.push('<a href="' + safeUrl(url) + '">' + escapeHtml(t) + '</a>');
        return '\\x00' + idx + '\\x00';
      });

      // 3. HTML-escape the remaining text
      text = escapeHtml(text);

      // 4. Bold (**...**) then italic (*...*)
      text = text.replace(/\\*\\*([^*]+)\\*\\*/g, '<strong>$1</strong>');
      text = text.replace(/\\*([^*]+)\\*/g, '<em>$1</em>');

      // 5. Restore saved items
      text = text.replace(/\\x00(\\d+)\\x00/g, function(_, i) { return saved[parseInt(i)]; });

      return text;
    }

    function renderInlineMarkdown(text) {
      const lines = text.split('\\n');
      const out = [];
      let listItems = [];

function flushList() {
        if (listItems.length > 0) {
          out.push('<ul>' + listItems.join('') + '</ul>');
          listItems = [];
        }
      }

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const h3 = line.match(/^### (.*)/);
        const h2 = line.match(/^## (.*)/);
        const h1 = line.match(/^# (.*)/);
        const li = line.match(/^[-*] (.*)/);

        if (h3)      { flushList(); out.push('<h3>' + formatInline(h3[1]) + '</h3>'); }
        else if (h2) { flushList(); out.push('<h2>' + formatInline(h2[1]) + '</h2>'); }
        else if (h1) { flushList(); out.push('<h1>' + formatInline(h1[1]) + '</h1>'); }
        else if (li) { listItems.push('<li>' + formatInline(li[1]) + '</li>'); }
        else {
          flushList();
          out.push(line.trim() === '' ? '<p></p>' : '<p>' + formatInline(line) + '</p>');
        }
      }
      flushList();
      return out.join('');
    }

    function renderMarkdown(raw) {
      // Regex matches fenced code blocks: \`\`\`lang\\ncode\`\`\`
      const fenceRe = /\x60{3}(\\w*)\\n?([\\s\\S]*?)(?:\x60{3}|$)/g;
      let result = '';
      let lastIndex = 0;
      let match;

      while ((match = fenceRe.exec(raw)) !== null) {
        if (match.index > lastIndex) {
          result += renderInlineMarkdown(raw.slice(lastIndex, match.index));
        }
        const code = escapeHtml(match[2].replace(/\\n$/, ''));
        result += '<pre><code>' + code + '</code></pre>';
        lastIndex = fenceRe.lastIndex;
      }

      if (lastIndex < raw.length) {
        result += renderInlineMarkdown(raw.slice(lastIndex));
      }
      return result;
    }

    // ── Pinned Files ──────────────────────────────────────────────────────────

    pinCurrentBtn.addEventListener('click', function() {
      vscode.postMessage({ type: 'pinCurrentFile' });
    });

    function renderPinnedFiles(files) {
      // Remove existing chips (all but the "+ Pin current file" button)
      pinnedChips.querySelectorAll('.pin-chip').forEach(function(c) { c.remove(); });

      if (files.length > 0) {
        pinnedTray.classList.add('has-pins');
        files.forEach(function(filePath) {
          const baseName = filePath.replace(/\\\\/g, '/').split('/').pop() || filePath;
          const chip = document.createElement('div');
          chip.className = 'pin-chip';
          chip.title = filePath;
          const nameSpan = document.createElement('span');
          nameSpan.className = 'pin-chip-name';
          nameSpan.textContent = baseName;
          const removeBtn = document.createElement('button');
          removeBtn.className = 'pin-chip-remove';
          removeBtn.title = 'Unpin ' + baseName;
          removeBtn.textContent = 'x';
          removeBtn.addEventListener('click', function() {
            vscode.postMessage({ type: 'unpinFile', payload: { path: filePath } });
          });
          chip.appendChild(nameSpan);
          chip.appendChild(removeBtn);
          pinnedChips.insertBefore(chip, pinCurrentBtn);
        });
      } else {
        pinnedTray.classList.remove('has-pins');
      }
    }

    // ── Send / Stop ───────────────────────────────────────────────────────────

    function sendMessage() {
      const text = inputEl.value.trim();
      if (!text || isBusy) { return; }
      vscode.postMessage({ type: 'sendMessage', payload: { text: text } });
      inputEl.value = '';
      autoResize();
      setBusy(true);
    }

    function stopGeneration() {
      vscode.postMessage({ type: 'stopGeneration' });
      if (currentBubble) {
        currentBubble.classList.remove('streaming');
        const stoppedEl = document.createElement('span');
        stoppedEl.className = 'stopped-indicator';
        stoppedEl.textContent = ' [stopped]';
        currentBubble.appendChild(stoppedEl);
        currentBubble = null;
      }
      streamBuffer = '';
      setBusy(false);
    }

    sendBtn.addEventListener('click', function() {
      if (isBusy) { stopGeneration(); } else { sendMessage(); }
    });
    inputEl.addEventListener('keydown', function(e) {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); }
    });
    inputEl.addEventListener('input', autoResize);
    document.getElementById('newSessionBtn').addEventListener('click', function() {
      vscode.postMessage({ type: 'newSession' });
    });

    function autoResize() {
      inputEl.style.height = 'auto';
      inputEl.style.height = Math.min(inputEl.scrollHeight, 120) + 'px';
    }

    function setBusy(v) {
      isBusy = v;
      inputEl.disabled = v;
      if (v) {
        sendBtn.textContent = 'Stop';
        sendBtn.classList.add('stop-mode');
        sendBtn.disabled = false;
      } else {
        sendBtn.textContent = 'Send';
        sendBtn.classList.remove('stop-mode');
        sendBtn.disabled = false;
      }
    }

    // ── Receive ───────────────────────────────────────────────────────────────

    window.addEventListener('message', function(event) {
      const msg = event.data;
      switch (msg.type) {
        case 'userMessage':
          appendUserMsg(msg.payload.text);
          break;

        case 'trimIndicator':
          appendTrimIndicator(msg.payload.text);
          break;

        case 'assistantStart':
          streamBuffer = '';
          currentBubble = appendAssistantMsg('');
          // Show Thinking placeholder before first token arrives
          currentBubble.dataset.thinking = 'true';
          currentBubble.innerHTML = '<span class="thinking-text">Thinking\\u2026</span>';
          break;

        case 'token':
          if (currentBubble) {
            if (currentBubble.dataset.thinking) {
              delete currentBubble.dataset.thinking;
              currentBubble.innerHTML = '';
            }
            streamBuffer += msg.payload.text;
            currentBubble.innerHTML = renderMarkdown(streamBuffer);
            scrollToBottom();
          }
          break;

        case 'assistantDone':
          if (currentBubble) {
            currentBubble.innerHTML = renderMarkdown(streamBuffer);
            currentBubble.classList.remove('streaming');
            currentBubble = null;
          }
          streamBuffer = '';
          currentRecordId = msg.payload.usageRecordId;
          currentTier     = msg.payload.tier;
          appendStatusBar(msg.payload.label, currentRecordId, currentTier);
          setBusy(false);
          scrollToBottom();
          break;

        case 'feedbackAck':
          appendFeedbackAck(msg.payload.message);
          break;

        case 'error':
          if (currentBubble) {
            currentBubble.classList.remove('streaming');
            currentBubble = null;
          }
          streamBuffer = '';
          appendError(msg.payload.message);
          setBusy(false);
          break;

        case 'sessionReset':
          messagesEl.innerHTML = '';
          streamBuffer = '';
          currentBubble = null;
          break;

        case 'pinnedFilesUpdated':
          renderPinnedFiles(msg.payload.files);
          break;
      }
    });

    // ── DOM Helpers ───────────────────────────────────────────────────────────

    function appendUserMsg(text) {
      const div = document.createElement('div');
      div.className = 'msg user';
      const bubble = document.createElement('div');
      bubble.className = 'bubble';
bubble.textContent = text;
      div.appendChild(bubble);
      messagesEl.appendChild(div);
      scrollToBottom();
    }

    function appendAssistantMsg(text) {
      const div = document.createElement('div');
      div.className = 'msg assistant';
      const bubble = document.createElement('div');
      bubble.className = 'bubble streaming';
      if (text) { bubble.innerHTML = renderMarkdown(text); }
      div.appendChild(bubble);
      messagesEl.appendChild(div);
      scrollToBottom();
      return bubble;
    }

    function appendTrimIndicator(text) {
      const el = document.createElement('div');
      el.className = 'trim-indicator';
      el.textContent = '\\u2702 ' + text;
      messagesEl.appendChild(el);
    }

    function appendStatusBar(label, recordId, tier) {
      const bar = document.createElement('div');
      bar.className = 'status-bar';
      bar.innerHTML =
        '<span class="status-label">' + escapeHtml(label) + '</span>' +
        '<div class="feedback-btns">' +
          '<button class="fb-btn" title="Helpful" data-rating="1">\\uD83D\\uDC4D</button>' +
          '<button class="fb-btn" title="Not helpful" data-rating="-1">\\uD83D\\uDC4E</button>' +
        '</div>' +
        (tier < 3 ? '<button class="retry-btn">\\u21A9 Retry with stronger model</button>' : '');
      bar.querySelectorAll('.fb-btn').forEach(function(btn) {
        btn.addEventListener('click', function() {
          const rating = parseInt(btn.dataset.rating);
          vscode.postMessage({ type: 'feedback', payload: { rating: rating } });
        });
      });
      const retryBtn = bar.querySelector('.retry-btn');
      if (retryBtn) {
        retryBtn.addEventListener('click', function() {
          vscode.postMessage({ type: 'retryStronger' });
          setBusy(true);
        });
      }
      messagesEl.appendChild(bar);
      currentStatus = bar;
    }

    function appendFeedbackAck(message) {
      const el = document.createElement('div');
      el.className = 'trim-indicator';
      el.textContent = message;
      messagesEl.appendChild(el);
      scrollToBottom();
    }

    function appendError(message) {
      const el = document.createElement('div');
      el.className = 'error-msg';
      el.textContent = '\\u26A0 ' + message;
      messagesEl.appendChild(el);
      scrollToBottom();
    }

    function scrollToBottom() {
      messagesEl.scrollTop = messagesEl.scrollHeight;
    }
  </script>
</body>
</html>`;
  }
}
