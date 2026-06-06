import { Chart, registerables } from 'chart.js';
import type {
  DashboardData,
  DisplayUnit,
  ModelBucket,
  UsageTotals
} from '../../types';
import { formatMoney, formatTokens, formatUsd } from '../../format';

Chart.register(...registerables);

declare function acquireVsCodeApi(): { postMessage(msg: unknown): void };
const vscode = acquireVsCodeApi();

let data: DashboardData | undefined;
let range: '7' | '30' | '90' | 'all' = '30';
const charts: Record<string, Chart> = {};

const PALETTE = [
  '#4e79a7', '#f28e2b', '#59a14f', '#e15759', '#76b7b2',
  '#edc948', '#b07aa1', '#ff9da7', '#9c755f', '#bab0ac'
];

function cssVar(name: string): string {
  return getComputedStyle(document.body).getPropertyValue(name).trim();
}

// ---- value selection by unit ----------------------------------------------

function val(t: UsageTotals): number {
  if (!data) return 0;
  if (data.unit === 'tokens') return t.totalTokens;
  return data.currency === 'credits' ? t.costUsd * 100 : t.costUsd;
}

function fmtVal(t: UsageTotals): string {
  if (!data) return '';
  return data.unit === 'tokens'
    ? `${formatTokens(t.totalTokens)} tok`
    : formatMoney(t.costUsd, data.currency);
}

function unitLabel(): string {
  if (!data) return '';
  if (data.unit === 'tokens') return 'tokens';
  return data.currency === 'credits' ? 'credits' : 'USD';
}

function shortDate(iso: string): string {
  return iso.slice(5); // MM-DD
}

// ---- rendering -------------------------------------------------------------

function render(): void {
  if (!data) return;
  syncToggles();
  renderCards();
  renderTimeline();
  renderRunRate();
  renderModelChart();
  renderModelTable();
  renderCache();
  renderContext();
  renderCoach();
}

const CAUSE_HEADLINE: Record<string, string> = {
  history: 'Mostly conversation history',
  tools: 'Mostly tool / MCP definitions',
  context: 'Mostly file / workspace context',
  cached: 'Large — but cached, so cheap',
  none: 'Context size looks healthy'
};

function renderContext(): void {
  const c = data!.context;
  const el = document.getElementById('contextBody')!;
  const tok = (n: number) => `${formatTokens(n)} tok`;

  const metrics = `
    <div class="kv">
      <div>Avg input / request</div><div class="v">${tok(c.avgInputTokens)}</div>
      <div>First turn vs later turns</div><div class="v">${tok(c.baselineInputTokens)} → ${tok(c.laterInputTokens)}</div>
      <div>Cache hit rate</div><div class="v">${(c.cacheHitRate * 100).toFixed(0)}%</div>
      <div>Tools used (MCP/extension)</div><div class="v">${c.distinctTools} (${c.mcpTools})</div>
    </div>`;

  let breakdown: string;
  if (c.composition) {
    const comp = c.composition;
    const parts = [
      { label: 'Tool defs', v: comp.toolDefTokens, color: PALETTE[1] },
      { label: 'System', v: comp.systemTokens, color: PALETTE[4] },
      { label: 'History', v: comp.historyTokens, color: PALETTE[0] },
      { label: 'This turn', v: comp.latestTokens, color: PALETTE[2] }
    ];
    const total = parts.reduce((s, p) => s + p.v, 0) || 1;
    const seg = parts
      .map((p) => `<div title="${p.label}" style="width:${(p.v / total) * 100}%;background:${p.color}"></div>`)
      .join('');
    const legend = parts
      .map(
        (p) =>
          `<span class="lgd"><i style="background:${p.color}"></i>${p.label} ${(
            (p.v / total) * 100
          ).toFixed(0)}%</span>`
      )
      .join('');
    breakdown = `
      <div class="stack">${seg}</div>
      <div class="legend">${legend}</div>
      <p class="note">Measured from captured prompt content (deep mode).</p>`;
  } else {
    breakdown = `<p class="note">Enable <b>Deep Mode</b> (command: “Copilot Tracker: Enable Deep Mode”) to measure the exact split of tool definitions vs system prompt vs history vs this turn. Without it, the cause below is inferred from token patterns.</p>`;
  }

  el.innerHTML = `
    <div class="cause">${escapeHtml(CAUSE_HEADLINE[c.primaryCause] ?? '')}</div>
    ${metrics}
    ${breakdown}`;
}

function syncToggles(): void {
  document.querySelectorAll('#unitToggle button').forEach((b) => {
    b.classList.toggle('active', (b as HTMLElement).dataset.unit === data!.unit);
  });
  document.querySelectorAll('#currencyToggle button').forEach((b) => {
    b.classList.toggle('active', (b as HTMLElement).dataset.currency === data!.currency);
  });
  document.querySelectorAll('#rangeToggle button').forEach((b) => {
    b.classList.toggle('active', (b as HTMLElement).dataset.range === range);
  });
}

function card(label: string, value: string, sub: string): string {
  return `<div class="card"><div class="label">${label}</div><div class="value">${value}</div><div class="sub">${sub}</div></div>`;
}

function sumTotals(buckets: { costUsd: number; totalTokens: number; requests: number }[]): UsageTotals {
  const acc = { requests: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheCreationTokens: 0, totalTokens: 0, costUsd: 0, durationMs: 0 };
  for (const b of buckets) {
    acc.requests += b.requests;
    acc.totalTokens += b.totalTokens;
    acc.costUsd += b.costUsd;
  }
  return acc;
}

function renderCards(): void {
  const d = data!;
  const month = sumTotals(d.thisMonth);
  const el = document.getElementById('cards')!;
  const quota =
    d.quota && d.quota.limit > 0
      ? card('Quota', `${d.quota.used}/${d.quota.limit}`, d.quota.resetDate ? `resets ${d.quota.resetDate}` : (d.quota.label ?? ''))
      : '';
  el.innerHTML = [
    card('Today', fmtVal(d.today), `${d.today.requests} requests`),
    card('This month', fmtVal(month), `${month.requests} requests`),
    card('Cache hit rate', `${(d.cache.hitRate * 100).toFixed(0)}%`, `${formatUsd(d.cache.savedUsd)} saved`),
    quota
  ].join('');
}

function baseOptions(): any {
  const grid = cssVar('--vscode-panel-border') || 'rgba(127,127,127,.2)';
  const fg = cssVar('--vscode-foreground') || '#ccc';
  return {
    responsive: true,
    maintainAspectRatio: false,
    plugins: { legend: { display: false } },
    scales: {
      x: { ticks: { color: fg }, grid: { color: grid } },
      y: { ticks: { color: fg }, grid: { color: grid }, beginAtZero: true }
    }
  };
}

function renderTimeline(): void {
  const series =
    range === 'all' ? data!.daily : data!.daily.slice(-Number(range));
  const labels = series.map((b) => shortDate(b.date));
  const values = series.map(val);
  const useBar = range === '7' || range === '30';

  charts['timeline']?.destroy();
  const ctx = document.getElementById('chartTimeline') as HTMLCanvasElement;
  charts['timeline'] = new Chart(ctx, {
    type: useBar ? 'bar' : 'line',
    data: {
      labels,
      datasets: [
        {
          label: unitLabel(),
          data: values,
          backgroundColor: useBar
            ? cssVar('--vscode-button-background') || PALETTE[0]
            : 'transparent',
          borderColor: PALETTE[0],
          borderRadius: 4,
          tension: 0.25,
          pointRadius: useBar ? 0 : 1.5,
          borderWidth: 2
        }
      ]
    },
    options: baseOptions()
  });
}

/** Display-format a value already in the selected unit (tokens / usd / credits). */
function fmtDisplay(v: number): string {
  if (data!.unit === 'tokens') return `${formatTokens(v)} tok`;
  if (data!.currency === 'credits') return `${v >= 100 ? Math.round(v).toLocaleString() : v.toFixed(1)} cr`;
  return formatUsd(v);
}

function renderRunRate(): void {
  const d = data!;
  const gen = new Date(d.generatedAt);
  const daysInMonth = new Date(gen.getFullYear(), gen.getMonth() + 1, 0).getDate();
  const daysElapsed = Math.max(1, d.thisMonth.length);

  // Cumulative actual over month-to-date.
  let run = 0;
  const cumulative = d.thisMonth.map((b) => (run += val(b)));
  const mtd = run;
  const projectedEom = (mtd / daysElapsed) * daysInMonth;
  const lastMonthTotal = d.lastMonth.reduce((s, b) => s + val(b), 0);

  const labels = Array.from({ length: daysInMonth }, (_, i) => String(i + 1));
  const actual = labels.map((_, i) => (i < daysElapsed ? cumulative[i] : null));
  const projection = labels.map((_, i) => {
    const day = i + 1;
    if (day < daysElapsed) return null;
    const t = (day - daysElapsed) / Math.max(1, daysInMonth - daysElapsed);
    return mtd + (projectedEom - mtd) * t;
  });
  const lastRef = labels.map(() => lastMonthTotal);

  const fg = cssVar('--vscode-foreground') || '#ccc';
  charts['runrate']?.destroy();
  const ctx = document.getElementById('chartRunRate') as HTMLCanvasElement;
  charts['runrate'] = new Chart(ctx, {
    type: 'line',
    data: {
      labels,
      datasets: [
        {
          label: 'Actual (MTD)',
          data: actual,
          borderColor: PALETTE[2],
          backgroundColor: 'transparent',
          tension: 0.2,
          pointRadius: 0,
          borderWidth: 2,
          spanGaps: false
        },
        {
          label: 'Projected',
          data: projection,
          borderColor: PALETTE[1],
          borderDash: [6, 4],
          backgroundColor: 'transparent',
          tension: 0,
          pointRadius: 0,
          borderWidth: 2,
          spanGaps: false
        },
        {
          label: 'Last month',
          data: lastRef,
          borderColor: cssVar('--vscode-descriptionForeground') || '#888',
          borderDash: [2, 3],
          backgroundColor: 'transparent',
          pointRadius: 0,
          borderWidth: 1
        }
      ]
    },
    options: {
      ...baseOptions(),
      plugins: { legend: { display: true, labels: { color: fg, boxWidth: 12, font: { size: 11 } } } }
    }
  });

  const delta = lastMonthTotal > 0 ? ((projectedEom - lastMonthTotal) / lastMonthTotal) * 100 : 0;
  const arrow = projectedEom >= lastMonthTotal ? '▲' : '▼';
  const vs =
    lastMonthTotal > 0
      ? ` · ${arrow} ${Math.abs(delta).toFixed(0)}% vs last month (${fmtDisplay(lastMonthTotal)})`
      : '';
  document.getElementById('runRateNote')!.innerHTML =
    `At today's pace, end of month ≈ <b>${fmtDisplay(projectedEom)}</b> — ` +
    `${fmtDisplay(mtd)} so far (day ${daysElapsed} of ${daysInMonth})${vs}`;
}

function renderModelChart(): void {
  const d = data!;
  charts['chartModel']?.destroy();
  const ctx = document.getElementById('chartModel') as HTMLCanvasElement;
  const models = d.byModel.slice(0, 8);
  charts['chartModel'] = new Chart(ctx, {
    type: 'doughnut',
    data: {
      labels: models.map((m) => m.model),
      datasets: [{ data: models.map(val), backgroundColor: models.map((_, i) => PALETTE[i % PALETTE.length]) }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { position: 'right', labels: { color: cssVar('--vscode-foreground') || '#ccc', boxWidth: 12 } } }
    }
  });
}

function renderModelTable(): void {
  const d = data!;
  const tbody = document.querySelector('#modelTable tbody')!;
  const totalCost = d.byModel.reduce((s, m) => s + m.costUsd, 0) || 1;
  if (!d.byModel.length) {
    tbody.innerHTML = `<tr><td colspan="7" class="empty">No usage in the last 30 days yet.</td></tr>`;
    return;
  }
  tbody.innerHTML = d.byModel
    .map((m: ModelBucket) => `<tr>
      <td>${escapeHtml(m.model)}</td>
      <td>${m.requests}</td>
      <td>${formatTokens(m.inputTokens)}</td>
      <td>${formatTokens(m.outputTokens)}</td>
      <td>${formatTokens(m.cacheReadTokens)}</td>
      <td>${formatMoney(m.costUsd, d.currency)}</td>
      <td>${((m.costUsd / totalCost) * 100).toFixed(0)}%</td>
    </tr>`)
    .join('');
}

function renderCache(): void {
  const d = data!;
  const c = d.cache;
  const pct = (c.hitRate * 100).toFixed(0);
  document.getElementById('cacheBody')!.innerHTML = `
    <div class="kv">
      <div>Cache hit rate</div><div class="v">${pct}%</div>
      <div>Cached reads</div><div class="v">${formatTokens(c.cacheReadTokens)} tok</div>
      <div>Cache writes (premium)</div><div class="v">${formatTokens(c.cacheCreationTokens)} tok</div>
      <div>Saved by caching</div><div class="v">${formatUsd(c.savedUsd)}</div>
      <div>Potential left on the table</div><div class="v">${formatUsd(c.potentialUsd)}</div>
    </div>
    <div style="margin-top:10px" class="barTrack"><div class="bar" style="width:${Math.min(100, c.hitRate * 100)}%"></div></div>
    <p class="note">Higher hit rate = more input served from the discounted cache. Keep stable context (system prompt, pinned files) unchanged and at the front of your prompts.</p>`;
}

function renderCoach(): void {
  const d = data!;
  const body = document.getElementById('coachBody')!;
  if (!d.tips.length) {
    body.innerHTML = `<div class="empty">No optimization tips yet — use Copilot a bit more and check back.</div>`;
    return;
  }
  body.innerHTML = d.tips
    .map((t) => `<div class="tip">
      <div class="h"><span>${escapeHtml(t.title)}</span><span class="save">~${formatUsd(t.estMonthlySavingsUsd)}/mo</span></div>
      <div class="d">${escapeHtml(t.detail)}</div>
    </div>`)
    .join('');
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
}

// ---- wiring ---------------------------------------------------------------

document.getElementById('unitToggle')!.addEventListener('click', (e) => {
  const unit = (e.target as HTMLElement).dataset.unit as DisplayUnit | undefined;
  if (unit) vscode.postMessage({ type: 'setUnit', unit });
});
document.getElementById('currencyToggle')!.addEventListener('click', (e) => {
  const currency = (e.target as HTMLElement).dataset.currency as 'usd' | 'credits' | undefined;
  if (currency) vscode.postMessage({ type: 'setCurrency', currency });
});
document.getElementById('rangeToggle')!.addEventListener('click', (e) => {
  const r = (e.target as HTMLElement).dataset.range as typeof range | undefined;
  if (r && data) {
    range = r;
    syncToggles();
    renderTimeline();
  }
});
document.getElementById('refreshBtn')!.addEventListener('click', () => {
  vscode.postMessage({ type: 'ready' });
});

window.addEventListener('message', (ev) => {
  const msg = ev.data;
  if (msg?.type === 'data') {
    data = msg.data as DashboardData;
    render();
  }
});

vscode.postMessage({ type: 'ready' });
