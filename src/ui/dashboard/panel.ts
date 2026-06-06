import * as vscode from 'vscode';
import type { DashboardData, DisplayUnit } from '../../types';

export interface DashboardProvider {
  getData(): DashboardData;
  setUnit(unit: DisplayUnit): void;
  setCurrency(currency: 'usd' | 'credits'): void;
  runCommand(command: string): void;
}

function nonce(): string {
  let s = '';
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  for (let i = 0; i < 32; i++) s += chars.charAt(Math.floor(Math.random() * chars.length));
  return s;
}

/** Singleton dashboard webview panel. */
export class DashboardPanel {
  private static current: DashboardPanel | undefined;
  private readonly panel: vscode.WebviewPanel;
  private readonly disposables: vscode.Disposable[] = [];

  static createOrShow(
    context: vscode.ExtensionContext,
    provider: DashboardProvider
  ): DashboardPanel {
    const column = vscode.window.activeTextEditor?.viewColumn ?? vscode.ViewColumn.One;
    if (DashboardPanel.current) {
      DashboardPanel.current.panel.reveal(column);
      DashboardPanel.current.refresh();
      return DashboardPanel.current;
    }
    const panel = vscode.window.createWebviewPanel(
      'copilotTracker.dashboard',
      'Copilot Usage',
      column,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'dist')]
      }
    );
    DashboardPanel.current = new DashboardPanel(panel, context, provider);
    return DashboardPanel.current;
  }

  private constructor(
    panel: vscode.WebviewPanel,
    context: vscode.ExtensionContext,
    private readonly provider: DashboardProvider
  ) {
    this.panel = panel;
    this.panel.webview.html = this.html(context);

    this.panel.webview.onDidReceiveMessage(
      (msg) => this.onMessage(msg),
      undefined,
      this.disposables
    );
    this.panel.onDidDispose(() => this.dispose(), undefined, this.disposables);
  }

  /** Push the latest data to the webview. */
  refresh(): void {
    this.panel.webview.postMessage({ type: 'data', data: this.provider.getData() });
  }

  /** Refresh the dashboard if it is currently open. */
  static refreshIfOpen(): void {
    DashboardPanel.current?.refresh();
  }

  private onMessage(msg: any): void {
    switch (msg?.type) {
      case 'ready':
        this.refresh();
        break;
      case 'setUnit':
        this.provider.setUnit(msg.unit);
        this.refresh();
        break;
      case 'setCurrency':
        this.provider.setCurrency(msg.currency);
        this.refresh();
        break;
      case 'command':
        this.provider.runCommand(msg.command);
        break;
    }
  }

  private html(context: vscode.ExtensionContext): string {
    const w = this.panel.webview;
    const scriptUri = w.asWebviewUri(
      vscode.Uri.joinPath(context.extensionUri, 'dist', 'webview.js')
    );
    const n = nonce();
    const csp = [
      `default-src 'none'`,
      `img-src ${w.cspSource} data:`,
      `style-src ${w.cspSource} 'unsafe-inline'`,
      `script-src 'nonce-${n}'`,
      `font-src ${w.cspSource}`
    ].join('; ');

    return /* html */ `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="${csp}" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <style nonce="${n}">${STYLES}</style>
  <title>Copilot Usage</title>
</head>
<body>
  <header class="toolbar">
    <div class="title">Copilot Usage</div>
    <div class="spacer"></div>
    <div class="seg" id="unitToggle">
      <button data-unit="amount" class="active">Amount</button>
      <button data-unit="tokens">Tokens</button>
    </div>
    <div class="seg" id="currencyToggle">
      <button data-currency="usd" class="active">USD</button>
      <button data-currency="credits">Credits</button>
    </div>
    <button class="ghost" id="refreshBtn" title="Refresh">⟳</button>
  </header>

  <section class="cards" id="cards"></section>

  <section class="panel">
    <div class="panelHead">
      <h3>Usage over time</h3>
      <div class="seg" id="rangeToggle">
        <button data-range="7">7d</button>
        <button data-range="30" class="active">30d</button>
        <button data-range="90">90d</button>
        <button data-range="all">All</button>
      </div>
    </div>
    <canvas id="chartTimeline"></canvas>
  </section>

  <section class="grid">
    <div class="panel">
      <h3>Month run-rate — projected to end of month</h3>
      <canvas id="chartRunRate"></canvas>
      <div id="runRateNote" class="note"></div>
    </div>
    <div class="panel"><h3>By model</h3><canvas id="chartModel"></canvas></div>
  </section>

  <section class="panel">
    <h3>By model</h3>
    <table id="modelTable"><thead><tr>
      <th>Model</th><th>Requests</th><th>Input</th><th>Output</th>
      <th>Cached</th><th>Cost</th><th>% spend</th>
    </tr></thead><tbody></tbody></table>
  </section>

  <section class="panel" id="cachePanel">
    <h3>Prompt caching</h3>
    <div id="cacheBody"></div>
  </section>

  <section class="panel" id="contextPanel">
    <h3>Why is my context large?</h3>
    <div id="contextBody"></div>
  </section>

  <section class="panel" id="coachPanel">
    <h3>Optimization coach</h3>
    <div id="coachBody"></div>
  </section>

  <footer class="note">
    Token data comes from Copilot's OpenTelemetry export (Chat &amp; agent requests).
    Costs are estimates from a model rate table and may differ from your bill.
  </footer>

  <script nonce="${n}" src="${scriptUri}"></script>
</body>
</html>`;
  }

  dispose(): void {
    DashboardPanel.current = undefined;
    this.panel.dispose();
    while (this.disposables.length) this.disposables.pop()?.dispose();
  }
}

const STYLES = /* css */ `
:root { color-scheme: light dark; }
body {
  font-family: var(--vscode-font-family);
  color: var(--vscode-foreground);
  background: var(--vscode-editor-background);
  padding: 0 16px 32px;
  font-size: 13px;
}
.toolbar {
  position: sticky; top: 0; z-index: 10;
  display: flex; align-items: center; gap: 8px;
  padding: 12px 0; background: var(--vscode-editor-background);
  border-bottom: 1px solid var(--vscode-panel-border);
}
.toolbar .title { font-size: 15px; font-weight: 600; }
.spacer { flex: 1; }
.seg { display: inline-flex; border: 1px solid var(--vscode-panel-border); border-radius: 6px; overflow: hidden; }
.seg button {
  background: transparent; color: var(--vscode-foreground);
  border: 0; padding: 4px 10px; cursor: pointer; font-size: 12px;
}
.seg button.active { background: var(--vscode-button-background); color: var(--vscode-button-foreground); }
.ghost { background: transparent; color: var(--vscode-foreground); border: 1px solid var(--vscode-panel-border); border-radius: 6px; cursor: pointer; padding: 4px 8px; }
.cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; margin: 16px 0; }
.card { background: var(--vscode-editorWidget-background); border: 1px solid var(--vscode-panel-border); border-radius: 8px; padding: 12px 14px; }
.card .label { font-size: 11px; text-transform: uppercase; opacity: .7; letter-spacing: .04em; }
.card .value { font-size: 22px; font-weight: 600; margin-top: 4px; }
.card .sub { font-size: 11px; opacity: .7; margin-top: 2px; }
.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 16px; margin-bottom: 16px; }
.panel { background: var(--vscode-editorWidget-background); border: 1px solid var(--vscode-panel-border); border-radius: 8px; padding: 14px; margin-bottom: 16px; }
.panel h3 { margin: 0 0 10px; font-size: 13px; font-weight: 600; }
.panelHead { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; }
.panelHead h3 { margin: 0; }
canvas { max-height: 260px; }
table { width: 100%; border-collapse: collapse; font-size: 12px; }
th, td { text-align: right; padding: 6px 8px; border-bottom: 1px solid var(--vscode-panel-border); }
th:first-child, td:first-child { text-align: left; }
.bar { height: 8px; border-radius: 4px; background: var(--vscode-button-background); }
.barTrack { height: 8px; border-radius: 4px; background: var(--vscode-panel-border); overflow: hidden; }
.tip { border-left: 3px solid var(--vscode-button-background); padding: 8px 12px; margin: 10px 0; background: var(--vscode-textBlockQuote-background); border-radius: 0 6px 6px 0; }
.tip .h { display: flex; justify-content: space-between; gap: 12px; font-weight: 600; }
.tip .save { color: var(--vscode-charts-green, #4caf50); white-space: nowrap; }
.tip .d { opacity: .85; margin-top: 4px; }
.note { opacity: .6; font-size: 11px; margin-top: 16px; }
.empty { opacity: .6; padding: 8px 0; }
.cause { font-size: 14px; font-weight: 600; margin-bottom: 10px; }
.stack { display: flex; height: 14px; border-radius: 4px; overflow: hidden; margin: 12px 0 8px; background: var(--vscode-panel-border); }
.stack > div { height: 100%; }
.legend { display: flex; flex-wrap: wrap; gap: 12px; font-size: 11px; }
.legend .lgd { display: inline-flex; align-items: center; gap: 5px; }
.legend i { width: 10px; height: 10px; border-radius: 2px; display: inline-block; }
.kv { display: grid; grid-template-columns: auto 1fr; gap: 4px 16px; align-items: center; }
.kv .v { text-align: right; font-variant-numeric: tabular-nums; }
`;
