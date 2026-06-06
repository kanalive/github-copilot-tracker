import * as vscode from 'vscode';
import * as fs from 'fs';
import { Config } from './config';
import { UsageStore } from './store/usageStore';
import { todayTotals } from './store/aggregate';
import { repriceEvent, withCost } from './cost/costEngine';
import { mergeRateOverrides } from './cost/rates';
import { RemoteRates } from './cost/remoteRates';
import { OtlpReceiver } from './ingest/otlpReceiver';
import type { NormalizeResult, RawUsage } from './ingest/normalize';
import type { ToolUse } from './types';
import { GitHubQuota } from './ingest/githubQuota';
import { enableDeepMode, enableTelemetry, isTelemetryConfigured } from './ingest/enableTelemetry';
import { StatusBar } from './ui/statusBar';
import { DashboardPanel, type DashboardProvider } from './ui/dashboard/panel';
import { buildDashboardData } from './buildDashboard';
import type { DisplayUnit, QuotaSnapshot } from './types';

const UNIT_KEY = 'copilotTracker.unit';
const CURRENCY_KEY = 'copilotTracker.currency';
const FIRSTRUN_KEY = 'copilotTracker.firstRunDone';

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  vscode.commands.executeCommand('setContext', 'copilotTracker.devMode', true);

  const storageDir = context.globalStorageUri.fsPath;
  if (!fs.existsSync(storageDir)) fs.mkdirSync(storageDir, { recursive: true });

  const store = new UsageStore(storageDir);
  store.load();

  const remoteRates = new RemoteRates(storageDir);
  remoteRates.load();

  let unit: DisplayUnit = context.globalState.get<DisplayUnit>(UNIT_KEY) ?? Config.defaultUnit();
  let currency: 'usd' | 'credits' =
    context.globalState.get<'usd' | 'credits'>(CURRENCY_KEY) ?? Config.currency();
  let quota: QuotaSnapshot | undefined;

  const output = vscode.window.createOutputChannel('Copilot Tracker');
  const statusBar = new StatusBar();
  const quotaClient = new GitHubQuota(context.secrets, () => Config.githubApiBaseUrl());

  const overrides = () =>
    mergeRateOverrides(remoteRates.models, Config.modelRateOverrides());
  const pricedEvents = () => store.all().map((e) => repriceEvent(e, overrides()));

  // ---- ingest pipeline -----------------------------------------------------
  const ingest = (batch: NormalizeResult) => {
    const events = batch.events.map((e) => withCost(e, overrides()));
    const added = store.add(events);
    const addedTools = store.addTools(batch.tools);
    if (added || addedTools) {
      output.appendLine(`Ingested ${added} event(s), ${addedTools} tool call(s).`);
    }
  };

  const receiver = new OtlpReceiver(Config.receiverPort(), {
    onUsage: ingest,
    onLog: (m) => output.appendLine(m),
    onError: (e) => output.appendLine(`[error] ${e.message}`)
  });
  let ownsReceiver = false;
  receiver
    .start()
    .then((owned) => {
      ownsReceiver = owned;
      if (!owned) {
        output.appendLine(
          'Another VS Code window already owns the receiver. This window shows the ' +
            'same shared usage data (read-only) and will refresh as new events arrive.'
        );
      }
    })
    .catch((err) => {
      vscode.window.showWarningMessage(
        `Copilot Tracker: OTLP receiver couldn't start on port ${Config.receiverPort()} ` +
          `(${err.message}). Change copilotTracker.receiverPort and reload.`
      );
    });

  // ---- UI refresh ----------------------------------------------------------
  const refreshUi = () => {
    const events = pricedEvents();
    statusBar.update(todayTotals(events), unit, currency, quota, Config.statusBarEnabled());
    DashboardPanel.refreshIfOpen();
  };
  context.subscriptions.push({ dispose: store.onChange(refreshUi) });

  // Pick up events written by the receiver-owning window (multi-window sync).
  const reloadTimer = setInterval(() => store.reloadIfChanged(), 4000);
  context.subscriptions.push({ dispose: () => clearInterval(reloadTimer) });

  // ---- quota polling -------------------------------------------------------
  const pollQuota = async () => {
    quota = await quotaClient.fetch();
    refreshUi();
  };
  pollQuota();
  const quotaTimer = setInterval(pollQuota, Config.quotaRefreshSeconds() * 1000);
  context.subscriptions.push({ dispose: () => clearInterval(quotaTimer) });

  // ---- remote rate card (daily auto-pull) ----------------------------------
  const DAY_MS = 86_400_000;
  const refreshRates = async (force = false) => {
    const url = Config.rateCardUrl();
    if (!url) return;
    if (!force && !Config.rateCardAutoUpdate()) return;
    if (!force && !remoteRates.needsUpdate(url, DAY_MS)) return;
    const res = await remoteRates.update(url);
    if (res.ok) {
      output.appendLine(`Rate card: pulled ${res.count} models from ${url}`);
      refreshUi();
    } else {
      output.appendLine(`Rate card update failed: ${res.error}`);
    }
  };
  refreshRates();
  const ratesTimer = setInterval(() => refreshRates(), DAY_MS);
  context.subscriptions.push({ dispose: () => clearInterval(ratesTimer) });

  // ---- dashboard provider --------------------------------------------------
  const provider: DashboardProvider = {
    getData: () =>
      buildDashboardData(pricedEvents(), store.allTools(), {
        unit,
        currency,
        overrides: overrides(),
        quota
      }),
    setUnit: (u) => {
      unit = u;
      context.globalState.update(UNIT_KEY, u);
      refreshUi();
    },
    setCurrency: (c) => {
      currency = c;
      context.globalState.update(CURRENCY_KEY, c);
      refreshUi();
    },
    runCommand: (cmd) => vscode.commands.executeCommand(cmd)
  };

  // ---- commands ------------------------------------------------------------
  context.subscriptions.push(
    vscode.commands.registerCommand('copilotTracker.openDashboard', () =>
      DashboardPanel.createOrShow(context, provider)
    ),
    vscode.commands.registerCommand('copilotTracker.enableTelemetry', () =>
      enableTelemetry(Config.receiverPort())
    ),
    vscode.commands.registerCommand('copilotTracker.enableDeepMode', () => enableDeepMode()),
    vscode.commands.registerCommand('copilotTracker.refresh', () => pollQuota()),
    vscode.commands.registerCommand('copilotTracker.toggleUnit', () => {
      provider.setUnit(unit === 'tokens' ? 'amount' : 'tokens');
    }),
    vscode.commands.registerCommand('copilotTracker.exportData', () => exportData(store)),
    vscode.commands.registerCommand('copilotTracker.setToken', () => setToken(quotaClient, pollQuota)),
    vscode.commands.registerCommand('copilotTracker.simulateEvent', () => {
      ingest(syntheticBatch());
      vscode.window.setStatusBarMessage('Copilot Tracker: simulated event added', 2000);
    }),
    vscode.commands.registerCommand('copilotTracker.clearData', () => clearData(store)),
    vscode.commands.registerCommand('copilotTracker.showDiagnostics', () =>
      showDiagnostics(output, receiver, store, remoteRates, ownsReceiver)
    ),
    vscode.commands.registerCommand('copilotTracker.updateRates', async () => {
      const url = Config.rateCardUrl();
      if (!url) {
        vscode.window.showWarningMessage(
          'Copilot Tracker: set copilotTracker.rateCardUrl to a JSON rate card URL first.'
        );
        return;
      }
      const res = await remoteRates.update(url);
      if (res.ok) {
        refreshUi();
        vscode.window.showInformationMessage(
          `Copilot Tracker: rate card updated (${res.count} models).`
        );
      } else {
        vscode.window.showWarningMessage(
          `Copilot Tracker: rate card update failed — ${res.error}`
        );
      }
    }),
    Config.onChange(() => {
      refreshUi();
      refreshRates();
    }),
    statusBar,
    receiver,
    output
  );

  refreshUi();
  maybePromptFirstRun(context);
}

export function deactivate(): void {
  /* receiver + timers disposed via subscriptions */
}

// ---- command helpers -------------------------------------------------------

/** A synthetic conversation (1–4 turns, input grows with history) plus tools. */
function syntheticBatch(): NormalizeResult {
  const models = ['gpt-5.5', 'gpt-5.4', 'claude-sonnet-4.6', 'claude-opus-4.8', 'gemini-3.1-pro'];
  const toolNames = ['read_file', 'run_in_terminal', 'semantic_search', 'mcp_github_search'];
  const r = Math.random;
  const model = models[Math.floor(r() * models.length)];
  const convId = `sim-conv-${Date.now()}-${Math.floor(r() * 1e6)}`;
  const turns = 1 + Math.floor(r() * 4);
  const start = Date.now() - Math.floor(r() * 6 * 86400000);
  const baseInput = 4000 + Math.floor(r() * 6000);
  const agent = turns > 1;

  const events: RawUsage[] = [];
  for (let i = 0; i < turns; i++) {
    const input = baseInput + i * (2500 + Math.floor(r() * 4000)); // grows → history
    events.push({
      id: `sim-${Date.now()}-${Math.floor(r() * 1e6)}-${i}`,
      ts: start + i * 90_000,
      model,
      inputTokens: input,
      outputTokens: 300 + Math.floor(r() * 3000),
      cacheReadTokens: Math.floor(input * r() * 0.6),
      cacheCreationTokens: Math.floor(r() * 1500),
      durationMs: 500 + Math.floor(r() * 4000),
      source: agent ? 'agent' : 'chat',
      conversationId: convId
    });
  }

  const tools: ToolUse[] = [];
  if (agent) {
    const n = 1 + Math.floor(r() * 4);
    for (let i = 0; i < n; i++) {
      const name = toolNames[Math.floor(r() * toolNames.length)];
      tools.push({
        id: `sim-tool-${Date.now()}-${Math.floor(r() * 1e6)}-${i}`,
        ts: start + i * 30_000,
        conversationId: convId,
        name,
        type: name.startsWith('mcp_') ? 'extension' : 'function'
      });
    }
  }

  return { events, tools };
}

async function exportData(store: UsageStore): Promise<void> {
  const uri = await vscode.window.showSaveDialog({
    filters: { JSON: ['json'] },
    saveLabel: 'Export usage data'
  });
  if (!uri) return;
  await vscode.workspace.fs.writeFile(uri, Buffer.from(store.exportJson(), 'utf8'));
  vscode.window.showInformationMessage(`Exported ${store.count()} events.`);
}

async function setToken(quota: GitHubQuota, after: () => void): Promise<void> {
  const token = await vscode.window.showInputBox({
    prompt: 'GitHub token (read-only "Plan" scope) for quota — leave empty to clear',
    password: true,
    ignoreFocusOut: true
  });
  if (token === undefined) return;
  await quota.setToken(token.trim() || undefined);
  vscode.window.showInformationMessage('Copilot Tracker: token updated.');
  after();
}

async function clearData(store: UsageStore): Promise<void> {
  const ok = await vscode.window.showWarningMessage(
    'Delete all recorded Copilot usage data? This cannot be undone.',
    { modal: true },
    'Delete'
  );
  if (ok === 'Delete') {
    store.clear();
    vscode.window.showInformationMessage('Copilot Tracker: usage data cleared.');
  }
}

function showDiagnostics(
  output: vscode.OutputChannel,
  receiver: OtlpReceiver,
  store: UsageStore,
  remoteRates: RemoteRates,
  ownsReceiver: boolean
): void {
  const s = receiver.getStatus();
  const cfg = vscode.workspace.getConfiguration();
  const otelEnabled = cfg.get('github.copilot.chat.otel.enabled');
  const exporter = cfg.get('github.copilot.chat.otel.exporterType');
  const endpoint = cfg.get<string>('github.copilot.chat.otel.otlpEndpoint') ?? '';
  const dbExporter = cfg.get('github.copilot.chat.otel.dbSpanExporter.enabled');
  const port = Config.receiverPort();
  const endpointMatches = endpoint.includes(`:${port}`);
  const ts = (n?: number) => (n ? new Date(n).toLocaleTimeString() : 'never');

  const problems: string[] = [];
  if (otelEnabled !== true) problems.push('Copilot OTel is OFF → run "Enable Telemetry".');
  if (exporter && exporter !== 'otlp-http')
    problems.push(`exporterType is "${exporter}" → must be "otlp-http".`);
  if (!endpointMatches)
    problems.push(`otlpEndpoint "${endpoint}" does not point at port ${port}.`);
  if (s.listening && s.requestCount === 0)
    problems.push('Receiver is up but Copilot has sent nothing yet — send a Copilot *Chat* message (inline completions are free and emit no token data), and reload the window after enabling telemetry.');
  if (s.traceRequestCount > 0 && store.count() === 0)
    problems.push('Traces arrived but none carried token usage — likely non-LLM spans.');

  const lines = [
    '──────── Copilot Tracker diagnostics ────────',
    `Receiver: ${s.listening ? `listening on 127.0.0.1:${port} (this window owns it)` : ownsReceiver ? 'starting…' : `read-only (port ${port} owned by another window)`}`,
    `Requests received: ${s.requestCount} (traces: ${s.traceRequestCount})`,
    `Last request: ${ts(s.lastRequestAt)} · last usage event: ${ts(s.lastEventAt)}`,
    `Stored events: ${store.count()}`,
    s.lastError ? `Last error: ${s.lastError}` : '',
    '',
    'Copilot settings:',
    `  github.copilot.chat.otel.enabled = ${otelEnabled}`,
    `  github.copilot.chat.otel.exporterType = ${exporter ?? '(default otlp-http)'}`,
    `  github.copilot.chat.otel.otlpEndpoint = ${endpoint || '(default)'} ${endpointMatches ? '✓' : '✗'}`,
    `  github.copilot.chat.otel.dbSpanExporter.enabled = ${dbExporter}`,
    `  GitHub API base (quota) = ${Config.githubApiBaseUrl()}`,
    '',
    'Rate card:',
    `  url = ${Config.rateCardUrl() || '(built-in only)'}`,
    `  auto-update = ${Config.rateCardAutoUpdate()}`,
    `  cached = ${remoteRates.count} models${
      remoteRates.lastFetched ? `, fetched ${ts(remoteRates.lastFetched)}` : ' (never)'
    }`,
    '',
    problems.length ? 'Likely issues:' : 'No obvious problems detected.',
    ...problems.map((p) => `  • ${p}`),
    '─────────────────────────────────────────────'
  ].filter(Boolean);

  output.appendLine(lines.join('\n'));
  output.show(true);
  vscode.window.showInformationMessage(
    problems.length
      ? `Copilot Tracker: ${problems.length} possible issue(s) — see the Copilot Tracker output.`
      : 'Copilot Tracker: receiver healthy — see the Copilot Tracker output for details.'
  );
}

async function maybePromptFirstRun(context: vscode.ExtensionContext): Promise<void> {
  if (context.globalState.get<boolean>(FIRSTRUN_KEY)) return;
  context.globalState.update(FIRSTRUN_KEY, true);
  if (isTelemetryConfigured(Config.receiverPort())) return;

  const choice = await vscode.window.showInformationMessage(
    'Copilot Usage Tracker: enable Copilot telemetry so per-request tokens can be tracked?',
    'Enable',
    'Open Dashboard',
    'Not now'
  );
  if (choice === 'Enable') {
    await enableTelemetry(Config.receiverPort());
  } else if (choice === 'Open Dashboard') {
    vscode.commands.executeCommand('copilotTracker.openDashboard');
  }
}
