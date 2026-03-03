import * as vscode from 'vscode';
import { ModelRouter } from '../providers/modelRouter';
import { PromptEngineerAgent } from '../agents/promptEngineer';
import { OrchestratorAgent } from '../agents/orchestrator';

// ─── Admin Panel ──────────────────────────────────────────────────────────────
//
// Admin settings: API keys, routing overrides, budget, telemetry.
// Only workspace owners/admins should have access in a real deployment.

export class AdminPanel {
  static readonly viewType = 'smartroute.admin';
  private panel: vscode.WebviewPanel | undefined;

  constructor(
    private readonly ctx: vscode.ExtensionContext,
    private readonly router: ModelRouter,
    private readonly promptEngineer: PromptEngineerAgent,
    private readonly orchestrator: OrchestratorAgent
  ) {}

  show(): void {
    if (this.panel) { this.panel.reveal(); return; }

    this.panel = vscode.window.createWebviewPanel(
      AdminPanel.viewType,
      'SmartRoute Admin',
      vscode.ViewColumn.One,
      { enableScripts: true }
    );

    this.panel.webview.html = this.buildHtml();
    this.panel.webview.onDidReceiveMessage(
      this.handleMessage.bind(this),
      undefined,
      this.ctx.subscriptions
    );
    this.panel.onDidDispose(() => { this.panel = undefined; }, undefined, this.ctx.subscriptions);

    // Push current settings on open
    this.pushSettings();
  }

  private async handleMessage(msg: { type: string; payload: unknown }): Promise<void> {
    const p = msg.payload as Record<string, unknown>;
    switch (msg.type) {
      case 'saveApiKey': {
        await this.router.setApiKey(p.provider as 'anthropic' | 'openai' | 'google' | 'openrouter', p.key as string);
        this.reply({ type: 'saved', payload: { message: `✅ ${p.provider} API key saved securely.` } });
        break;
      }
      case 'saveSetting': {
        const cfg = vscode.workspace.getConfiguration('smartroute');
        await cfg.update(p.key as string, p.value, vscode.ConfigurationTarget.Workspace);
        this.reply({ type: 'saved', payload: { message: `✅ Setting "${p.key}" updated.` } });
        break;
      }
      case 'refreshKB': {
        this.reply({ type: 'saved', payload: { message: '⏳ Refreshing knowledge base…' } });
        await this.promptEngineer.forceRefresh();
        this.reply({ type: 'saved', payload: { message: '✅ Prompt knowledge base refreshed.' } });
        break;
      }
      case 'calibrationReport': {
        const report = this.orchestrator.getCalibrationReport();
        this.reply({ type: 'calibrationResult', payload: { report } });
        break;
      }
      case 'getSettings': {
        await this.pushSettings();
        break;
      }
    }
  }

  private async pushSettings(): Promise<void> {
    const cfg = vscode.workspace.getConfiguration('smartroute');
    this.reply({
      type: 'settings',
      payload: {
        defaultProvider:       cfg.get('defaultProvider', 'anthropic'),
        compressionEnabled:    cfg.get('compressionEnabled', true),
        dailyTokenBudget:      cfg.get('dailyTokenBudget', 0),
        telemetryEndpoint:     cfg.get('telemetryEndpoint', ''),
        researchAgentEnabled:  cfg.get('researchAgentEnabled', true),
        routingOverrides:      JSON.stringify(cfg.get('routingOverrides', {}), null, 2),
        // Don't surface actual API keys — just show whether they're set
        anthropicKeySet:   !!(await this.router.getApiKey('anthropic')),
        openaiKeySet:      !!(await this.router.getApiKey('openai')),
        googleKeySet:      !!(await this.router.getApiKey('google')),
        openrouterKeySet:  !!(await this.router.getApiKey('openrouter')),
      },
    });
  }

  private reply(msg: { type: string; payload?: unknown }): void {
    this.panel?.webview.postMessage(msg);
  }

  private buildHtml(): string {
    return /* html */`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline';">
  <title>SmartRoute Admin</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); color: var(--vscode-editor-foreground); background: var(--vscode-editor-background); padding: 24px; max-width: 700px; }
    h1 { font-size: 18px; margin-bottom: 6px; }
    .subtitle { font-size: 12px; opacity: 0.55; margin-bottom: 24px; }
    section { margin-bottom: 28px; }
    h2 { font-size: 13px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; opacity: 0.6; margin-bottom: 12px; padding-bottom: 6px; border-bottom: 1px solid var(--vscode-widget-border); }
    .row { display: flex; flex-direction: column; gap: 4px; margin-bottom: 14px; }
    label { font-size: 12px; opacity: 0.75; }
    input[type=text], input[type=password], input[type=number], textarea, select {
      background: var(--vscode-input-background); color: var(--vscode-input-foreground);
      border: 1px solid var(--vscode-input-border); border-radius: 4px;
      padding: 6px 10px; font-family: inherit; font-size: 13px; width: 100%;
    }
    input[type=text]:focus, input[type=password]:focus, input[type=number]:focus, textarea:focus, select:focus {
      outline: 1px solid var(--vscode-focusBorder); border-color: transparent;
    }
    textarea { resize: vertical; min-height: 80px; font-family: var(--vscode-editor-font-family, monospace); }
    .inline { display: flex; gap: 8px; align-items: center; }
    .inline input { flex: 1; }
    .btn {
      background: var(--vscode-button-background); color: var(--vscode-button-foreground);
      border: none; border-radius: 4px; padding: 6px 14px; font-size: 12px; cursor: pointer;
      white-space: nowrap;
    }
    .btn:hover { background: var(--vscode-button-hoverBackground); }
    .btn.secondary {
      background: var(--vscode-button-secondaryBackground, rgba(128,128,128,0.2));
      color: var(--vscode-button-secondaryForeground, inherit);
    }
    .btn.secondary:hover { background: var(--vscode-button-secondaryHoverBackground, rgba(128,128,128,0.3)); }
    .key-status { font-size: 11px; }
    .key-set   { color: #4CAF50; }
    .key-unset { color: var(--vscode-errorForeground); }
    .toast { font-size: 12px; padding: 8px 12px; border-radius: 4px; margin-bottom: 14px; display: none; background: var(--vscode-inputValidation-infoBackground); border-left: 3px solid var(--vscode-focusBorder); }
    .report-box { background: var(--vscode-sideBar-background); border: 1px solid var(--vscode-widget-border); border-radius: 4px; padding: 12px; font-size: 12px; white-space: pre-wrap; display: none; margin-top: 10px; line-height: 1.5; }
    input[type=checkbox] { width: auto; margin-right: 6px; }
  </style>
</head>
<body>
  <h1>⚙ SmartRoute Admin Settings</h1>
  <div class="subtitle">Changes apply to this workspace. API keys are stored in VS Code encrypted SecretStorage.</div>

  <div class="toast" id="toast"></div>

  <!-- API Keys -->
  <section>
    <h2>API Keys</h2>
    <div class="row">
      <label>Anthropic API Key <span class="key-status" id="anthropicStatus"></span></label>
      <div class="inline">
        <input type="password" id="anthropicKey" placeholder="sk-ant-…">
        <button class="btn" onclick="saveKey('anthropic')">Save</button>
      </div>
    </div>
    <div class="row">
      <label>OpenAI API Key <span class="key-status" id="openaiStatus"></span></label>
      <div class="inline">
        <input type="password" id="openaiKey" placeholder="sk-…">
        <button class="btn" onclick="saveKey('openai')">Save</button>
      </div>
    </div>
    <div class="row">
      <label>Google AI API Key <span class="key-status" id="googleStatus"></span></label>
      <div class="inline">
        <input type="password" id="googleKey" placeholder="AIza…">
        <button class="btn" onclick="saveKey('google')">Save</button>
      </div>
    </div>
    <div class="row">
      <label>OpenRouter API Key <span class="key-status" id="openrouterStatus"></span></label>
      <div class="inline">
        <input type="password" id="openrouterKey" placeholder="sk-or-…">
        <button class="btn" onclick="saveKey('openrouter')">Save</button>
      </div>
      <span style="font-size:11px;opacity:0.55;margin-top:4px;">One key for Claude, GPT, Mistral, Llama and more — <a href="https://openrouter.ai/keys" style="color:inherit">openrouter.ai/keys</a></span>
    </div>
  </section>

  <!-- Routing -->
  <section>
    <h2>Routing</h2>
    <div class="row">
      <label>Default Provider</label>
      <select id="defaultProvider" onchange="saveSetting('defaultProvider', this.value)">
        <option value="anthropic">Anthropic (Claude)</option>
        <option value="openai">OpenAI (GPT / o3)</option>
        <option value="google">Google (Gemini)</option>
        <option value="openrouter">OpenRouter (any model, one key)</option>
      </select>
    </div>
    <div class="row">
      <label>Routing Overrides (JSON object: taskType → model)</label>
      <textarea id="routingOverrides" placeholder='{ "architecture": "claude-opus-4-5-20251101" }'></textarea>
      <button class="btn secondary" style="margin-top:6px;width:fit-content" onclick="saveOverrides()">Apply Overrides</button>
    </div>
  </section>

  <!-- Context & Compression -->
  <section>
    <h2>Context & Compression</h2>
    <div class="row">
      <label>
        <input type="checkbox" id="compressionEnabled" onchange="saveSetting('compressionEnabled', this.checked)">
        Enable prompt compression (strip comments, normalize whitespace)
      </label>
    </div>
  </section>

  <!-- Budget -->
  <section>
    <h2>Token Budget</h2>
    <div class="row">
      <label>Daily token budget per developer (0 = unlimited)</label>
      <input type="number" id="dailyTokenBudget" min="0" step="10000" onchange="saveSetting('dailyTokenBudget', parseInt(this.value)||0)">
    </div>
  </section>

  <!-- Telemetry -->
  <section>
    <h2>Telemetry</h2>
    <div class="row">
      <label>Org-level telemetry endpoint (aggregates only, no prompt content)</label>
      <input type="text" id="telemetryEndpoint" placeholder="https://your-server.example.com/telemetry">
      <button class="btn secondary" style="margin-top:6px;width:fit-content" onclick="saveSetting('telemetryEndpoint', document.getElementById('telemetryEndpoint').value)">Save</button>
    </div>
  </section>

  <!-- Research Agent -->
  <section>
    <h2>System Prompt Research Agent</h2>
    <div class="row">
      <label>
        <input type="checkbox" id="researchAgentEnabled" onchange="saveSetting('researchAgentEnabled', this.checked)">
        Allow online fetch of Anthropic/OpenAI/Google prompt best-practices (refreshes weekly)
      </label>
      <button class="btn secondary" style="margin-top:8px;width:fit-content" onclick="refreshKB()">↺ Force Refresh Knowledge Base Now</button>
    </div>
  </section>

  <!-- Calibration -->
  <section>
    <h2>Routing Calibration</h2>
    <button class="btn secondary" onclick="getCalibration()">Generate Calibration Report</button>
    <div class="report-box" id="calibrationReport"></div>
  </section>

  <script>
    const vscode = acquireVsCodeApi();

    // Request settings on load
    vscode.postMessage({ type: 'getSettings' });

    function saveKey(provider) {
      const key = document.getElementById(provider + 'Key').value.trim();
      if (!key) { showToast('Please enter a key first.'); return; }
      vscode.postMessage({ type: 'saveApiKey', payload: { provider, key } });
      document.getElementById(provider + 'Key').value = '';
    }

    function saveSetting(key, value) {
      vscode.postMessage({ type: 'saveSetting', payload: { key, value } });
    }

    function saveOverrides() {
      try {
        const val = JSON.parse(document.getElementById('routingOverrides').value || '{}');
        saveSetting('routingOverrides', val);
      } catch {
        showToast('⚠ Invalid JSON in routing overrides.');
      }
    }

    function refreshKB() { vscode.postMessage({ type: 'refreshKB' }); }

    function getCalibration() {
      vscode.postMessage({ type: 'calibrationReport' });
    }

    function showToast(msg) {
      const el = document.getElementById('toast');
      el.textContent = msg;
      el.style.display = 'block';
      setTimeout(() => { el.style.display = 'none'; }, 4000);
    }

    window.addEventListener('message', ({ data: msg }) => {
      if (msg.type === 'saved') { showToast(msg.payload.message); }

      if (msg.type === 'settings') {
        const s = msg.payload;
        document.getElementById('defaultProvider').value         = s.defaultProvider;
        document.getElementById('compressionEnabled').checked    = s.compressionEnabled;
        document.getElementById('dailyTokenBudget').value        = s.dailyTokenBudget;
        document.getElementById('telemetryEndpoint').value       = s.telemetryEndpoint;
        document.getElementById('researchAgentEnabled').checked  = s.researchAgentEnabled;
        document.getElementById('routingOverrides').value        = s.routingOverrides;

        const setStatus = (id, isSet) => {
          const el = document.getElementById(id + 'Status');
          el.textContent  = isSet ? '● Set' : '○ Not set';
          el.className    = 'key-status ' + (isSet ? 'key-set' : 'key-unset');
        };
        setStatus('anthropic',   s.anthropicKeySet);
        setStatus('openai',      s.openaiKeySet);
        setStatus('google',      s.googleKeySet);
        setStatus('openrouter',  s.openrouterKeySet);
      }

      if (msg.type === 'calibrationResult') {
        const el = document.getElementById('calibrationReport');
        el.textContent  = msg.payload.report;
        el.style.display = 'block';
      }
    });
  </script>
</body>
</html>`;
  }
}
