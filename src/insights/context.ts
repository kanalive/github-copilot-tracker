import type {
  ContextInsight,
  ModelRate,
  PromptComposition,
  Tip,
  ToolUse,
  UsageEvent
} from '../types';
import { resolveRate } from '../cost/rates';
import { byModel, eventsInLastDays } from '../store/aggregate';

const LARGE_INPUT = 8_000; // tokens/request above which context is "large"

function median(xs: number[]): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function looksMcp(t: ToolUse): boolean {
  return t.type !== 'function' || /mcp|^b_|server/i.test(t.name);
}

function avgComposition(events: UsageEvent[]): PromptComposition | undefined {
  const withComp = events.filter((e) => e.composition);
  if (withComp.length === 0) return undefined;
  const acc: PromptComposition = {
    toolDefTokens: 0,
    systemTokens: 0,
    historyTokens: 0,
    latestTokens: 0
  };
  for (const e of withComp) {
    acc.toolDefTokens += e.composition!.toolDefTokens;
    acc.systemTokens += e.composition!.systemTokens;
    acc.historyTokens += e.composition!.historyTokens;
    acc.latestTokens += e.composition!.latestTokens;
  }
  const n = withComp.length;
  return {
    toolDefTokens: Math.round(acc.toolDefTokens / n),
    systemTokens: Math.round(acc.systemTokens / n),
    historyTokens: Math.round(acc.historyTokens / n),
    latestTokens: Math.round(acc.latestTokens / n)
  };
}

/** First-turn vs later-turn input medians, grouped by conversation. */
function turnSplit(events: UsageEvent[]): { baseline: number; later: number } {
  const byConv = new Map<string, UsageEvent[]>();
  for (const e of events) {
    if (!e.conversationId) continue;
    const arr = byConv.get(e.conversationId) ?? [];
    arr.push(e);
    byConv.set(e.conversationId, arr);
  }
  const firsts: number[] = [];
  const laters: number[] = [];
  for (const arr of byConv.values()) {
    arr.sort((a, b) => a.ts - b.ts);
    firsts.push(arr[0].inputTokens);
    for (let i = 1; i < arr.length; i++) laters.push(arr[i].inputTokens);
  }
  const avgInput = median(events.map((e) => e.inputTokens));
  return {
    baseline: firsts.length ? median(firsts) : avgInput,
    later: laters.length ? median(laters) : avgInput
  };
}

/** Analyze why request input is large over the last `days`. */
export function analyzeContext(
  allEvents: UsageEvent[],
  allTools: ToolUse[],
  overrides: Record<string, Partial<ModelRate>> = {},
  now = Date.now(),
  days = 30
): ContextInsight {
  const events = eventsInLastDays(allEvents, days, now);
  const cutoff = now - days * 86400000;
  const tools = allTools.filter((t) => t.ts >= cutoff);

  const avgInputTokens = events.length
    ? events.reduce((s, e) => s + e.inputTokens, 0) / events.length
    : 0;
  const { baseline, later } = turnSplit(events);

  const inputLike = events.reduce(
    (s, e) => s + e.inputTokens + e.cacheReadTokens + e.cacheCreationTokens,
    0
  );
  const cacheRead = events.reduce((s, e) => s + e.cacheReadTokens, 0);
  const cacheHitRate = inputLike > 0 ? cacheRead / inputLike : 0;

  const distinct = new Set(tools.map((t) => t.name));
  const mcp = new Set(tools.filter(looksMcp).map((t) => t.name));
  const composition = avgComposition(events);

  let primaryCause: ContextInsight['primaryCause'] = 'none';
  if (avgInputTokens >= LARGE_INPUT) {
    if (composition) {
      // Measured: pick the largest non-"latest" component.
      const { toolDefTokens, historyTokens, latestTokens } = composition;
      const max = Math.max(toolDefTokens, historyTokens, latestTokens);
      if (cacheHitRate >= 0.6 && max !== historyTokens) primaryCause = 'cached';
      else if (max === toolDefTokens) primaryCause = 'tools';
      else if (max === historyTokens) primaryCause = 'history';
      else primaryCause = 'context';
    } else if (cacheHitRate >= 0.6) {
      primaryCause = 'cached';
    } else if (later > baseline * 1.4) {
      primaryCause = 'history';
    } else if (mcp.size >= 5) {
      primaryCause = 'tools';
    } else {
      primaryCause = 'context';
    }
  }

  return {
    avgInputTokens,
    baselineInputTokens: baseline,
    laterInputTokens: later,
    cacheHitRate,
    distinctTools: distinct.size,
    mcpTools: mcp.size,
    composition,
    primaryCause
  };
}

/** Turn a ContextInsight into a ranked, actionable tip (or null if nothing to say). */
export function buildContextTip(
  ctx: ContextInsight,
  events: UsageEvent[],
  overrides: Record<string, Partial<ModelRate>> = {},
  now = Date.now(),
  days = 30
): Tip | null {
  if (ctx.primaryCause === 'none' || ctx.primaryCause === 'cached') return null;

  const window = eventsInLastDays(events, days, now);
  if (window.length < 3) return null;
  const reqs = window.length;
  const distinctDays = new Set(window.map((e) => new Date(e.ts).toDateString())).size;
  const monthly = 30 / Math.max(1, distinctDays);
  const rate = resolveRate(byModel(window)[0]?.model ?? 'gpt-5.4', overrides);

  const comp = ctx.composition;
  const pct = (n: number) =>
    comp ? ` (~${Math.round((n / Math.max(1, sumComp(comp))) * 100)}% of your prompt)` : '';

  let title: string;
  let detail: string;
  let reducibleTokens: number;

  switch (ctx.primaryCause) {
    case 'history':
      title = 'Context grows with conversation length';
      reducibleTokens = comp
        ? comp.historyTokens
        : Math.max(0, ctx.laterInputTokens - ctx.baselineInputTokens);
      detail =
        `Later turns average ${Math.round(ctx.laterInputTokens).toLocaleString()} input tokens vs ` +
        `${Math.round(ctx.baselineInputTokens).toLocaleString()} on the first turn${pct(
          comp?.historyTokens ?? 0
        )} — the whole thread is re-sent every message. ` +
        `Start a new chat for unrelated tasks instead of continuing one long thread.`;
      break;
    case 'tools':
      title = 'Tool definitions dominate your prompt';
      reducibleTokens = comp ? comp.toolDefTokens * 0.5 : ctx.avgInputTokens * 0.2;
      detail =
        `You have ${ctx.mcpTools} MCP/extension tool(s) active (${ctx.distinctTools} tools total)${pct(
          comp?.toolDefTokens ?? 0
        )}. Every enabled tool's schema is sent on each request. ` +
        `Disable idle MCP servers, scope active tools with a VS Code tool set, and keep the ` +
        `tool list stable between turns so it stays cached.`;
      break;
    default: // 'context'
      title = 'Large file / workspace context per request';
      reducibleTokens = Math.max(0, ctx.avgInputTokens - LARGE_INPUT);
      detail =
        `Requests average ${Math.round(ctx.avgInputTokens).toLocaleString()} input tokens with little ` +
        `from history or tools — you're pulling in a lot of file/workspace context. ` +
        `Prefer \`#file:exact/path\` over \`#codebase\`, close unrelated editors, and add Copilot ` +
        `content-exclusions for large or irrelevant files.`;
      break;
  }

  const estMonthlySavingsUsd = (reducibleTokens * reqs * monthly * rate.input) / 1_000_000;
  return {
    id: `context-${ctx.primaryCause}`,
    title,
    detail,
    estMonthlySavingsUsd,
    severity: 85
  };
}

function sumComp(c: PromptComposition): number {
  return c.toolDefTokens + c.systemTokens + c.historyTokens + c.latestTokens;
}
