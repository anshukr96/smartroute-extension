import * as vscode from 'vscode';
import { UsageLoggerAgent } from '../agents/usageLogger';

// ─── Usage Dashboard Panel ────────────────────────────────────────────────────

export class DashboardPanel {
  static readonly viewType = 'smartroute.dashboard';
  private panel: vscode.WebviewPanel | undefined;
  private refreshInterval: NodeJS.Timeout | undefined;

  constructor(
    private readonly ctx: vscode.ExtensionContext,
    private readonly logger: UsageLoggerAgent
  ) {}

  show(): void {
    if (this.panel) { this.panel.reveal(); return; }

    this.panel = vscode.window.createWebviewPanel(
      DashboardPanel.viewType,
      'SmartRoute Dashboard',
      vscode.ViewColumn.One,
      { enableScripts: true, retainContextWhenHidden: true }
    );

    this.panel.webview.html = this.buildHtml();

    // Push data immediately, then every 30s
    this.pushData();
    this.refreshInterval = setInterval(() => this.pushData(), 30_000);

    this.panel.webview.onDidReceiveMessage(
      (msg: { type: string }) => {
        if (msg.type === 'refresh') { this.pushData(); }
      },
      undefined,
      this.ctx.subscriptions
    );

    this.panel.onDidDispose(() => {
      if (this.refreshInterval) { clearInterval(this.refreshInterval); }
      this.panel = undefined;
    }, undefined, this.ctx.subscriptions);
  }

  private pushData(): void {
    if (!this.panel) { return; }
    const summary = this.logger.getSummary();
    this.panel.webview.postMessage({ type: 'data', payload: summary });
  }

  private buildHtml(): string {
    return /* html */`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' https://cdnjs.cloudflare.com; style-src 'unsafe-inline';">
  <title>SmartRoute Dashboard</title>
  <script src="https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.1/chart.umd.min.js"></script>
  <style>
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: var(--vscode-font-family);
      font-size: var(--vscode-font-size);
      color: var(--vscode-editor-foreground);
      background: var(--vscode-editor-background);
      padding: 20px;
    }
    h1 { font-size: 18px; margin-bottom: 20px; opacity: 0.9; }
    h2 { font-size: 13px; font-weight: 600; margin-bottom: 10px; opacity: 0.7; text-transform: uppercase; letter-spacing: 0.05em; }

    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
      gap: 12px;
      margin-bottom: 24px;
    }
    .card {
      background: var(--vscode-sideBar-background);
      border: 1px solid var(--vscode-widget-border);
      border-radius: 6px;
      padding: 14px 16px;
    }
    .card .value { font-size: 22px; font-weight: 700; margin-bottom: 4px; }
    .card .label { font-size: 11px; opacity: 0.6; }
    .card.green .value { color: #4CAF50; }
    .card.blue  .value { color: #2196F3; }
    .card.orange.value { color: #FF9800; }

    .charts {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 20px;
      margin-bottom: 24px;
    }
    .chart-box {
      background: var(--vscode-sideBar-background);
      border: 1px solid var(--vscode-widget-border);
      border-radius: 6px;
      padding: 16px;
    }
    canvas { max-height: 220px; }

    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th { text-align: left; padding: 6px 10px; opacity: 0.6; font-weight: 600; border-bottom: 1px solid var(--vscode-widget-border); }
    td { padding: 6px 10px; border-bottom: 1px solid var(--vscode-widget-border, rgba(128,128,128,0.15)); }
    tr:last-child td { border-bottom: none; }

    .refresh-btn {
      float: right;
      background: var(--vscode-button-background);
      color: var(--vscode-button-foreground);
      border: none; border-radius: 4px;
      padding: 5px 12px; font-size: 12px; cursor: pointer;
      margin-bottom: 16px;
    }
    .refresh-btn:hover { background: var(--vscode-button-hoverBackground); }
  </style>
</head>
<body>
  <button class="refresh-btn" id="refreshBtn">↺ Refresh</button>
  <h1>⚡ SmartRoute Dashboard</h1>

  <!-- KPI Cards -->
  <div class="grid">
    <div class="card blue"><div class="value" id="todayTotal">—</div><div class="label">Tokens today</div></div>
    <div class="card blue"><div class="value" id="weekTotal">—</div><div class="label">Tokens this week</div></div>
    <div class="card blue"><div class="value" id="monthTotal">—</div><div class="label">Tokens this month</div></div>
    <div class="card green"><div class="value" id="totalSaved">—</div><div class="label">Total tokens saved (vs Tier 3)</div></div>
    <div class="card"><div class="value" id="routingAccuracy">—%</div><div class="label">Routing accuracy (👍 rate)</div></div>
  </div>

  <!-- Charts -->
  <div class="charts">
    <div class="chart-box">
      <h2>Model Distribution (this week)</h2>
      <canvas id="modelChart"></canvas>
    </div>
    <div class="chart-box">
      <h2>Top Task Types by Token Spend</h2>
      <canvas id="taskChart"></canvas>
    </div>
  </div>

  <!-- Top task types table -->
  <div class="card" style="margin-bottom: 16px;">
    <h2 style="margin-bottom:12px;">Top 5 Most Expensive Task Types</h2>
    <table>
      <thead><tr><th>Task Type</th><th>Tokens (week)</th></tr></thead>
      <tbody id="taskTable"></tbody>
    </table>
  </div>

  <script>
    const vscode = acquireVsCodeApi();
    document.getElementById('refreshBtn').addEventListener('click', () => {
      vscode.postMessage({ type: 'refresh' });
    });

    let modelChart, taskChart;

    function fmt(n) {
      if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + 'M';
      if (n >= 1_000)     return (n / 1_000).toFixed(1) + 'K';
      return String(n);
    }

    window.addEventListener('message', ({ data: msg }) => {
      if (msg.type !== 'data') return;
      const d = msg.payload;

      document.getElementById('todayTotal').textContent = fmt(d.todayTotal);
      document.getElementById('weekTotal').textContent  = fmt(d.weekTotal);
      document.getElementById('monthTotal').textContent = fmt(d.monthTotal);
      document.getElementById('totalSaved').textContent = fmt(d.totalSaved);
      document.getElementById('routingAccuracy').textContent = d.routingAccuracy + '%';

      // Model distribution pie
      const modelLabels = Object.keys(d.modelDistribution);
      const modelData   = Object.values(d.modelDistribution);
      if (modelChart) { modelChart.destroy(); }
      modelChart = new Chart(document.getElementById('modelChart'), {
        type: 'doughnut',
        data: {
          labels: modelLabels,
          datasets: [{ data: modelData, backgroundColor: ['#2196F3','#4CAF50','#FF9800','#9C27B0','#F44336'] }]
        },
        options: {
          plugins: { legend: { labels: { color: getComputedStyle(document.body).getPropertyValue('--vscode-editor-foreground') } } },
          responsive: true,
        }
      });

      // Task type bar chart
      const taskLabels = d.topTaskTypes.map(t => t.taskType);
      const taskData   = d.topTaskTypes.map(t => t.tokens);
      if (taskChart) { taskChart.destroy(); }
      taskChart = new Chart(document.getElementById('taskChart'), {
        type: 'bar',
        data: {
          labels: taskLabels,
          datasets: [{ label: 'Tokens', data: taskData, backgroundColor: '#2196F3' }]
        },
        options: {
          plugins: { legend: { display: false } },
          scales: {
            y: { ticks: { color: getComputedStyle(document.body).getPropertyValue('--vscode-editor-foreground') } },
            x: { ticks: { color: getComputedStyle(document.body).getPropertyValue('--vscode-editor-foreground') } }
          },
          responsive: true,
        }
      });

      // Task table
      const tbody = document.getElementById('taskTable');
      tbody.innerHTML = d.topTaskTypes.map(t =>
        \`<tr><td>\${t.taskType}</td><td>\${fmt(t.tokens)}</td></tr>\`
      ).join('');
    });
  </script>
</body>
</html>`;
  }
}
