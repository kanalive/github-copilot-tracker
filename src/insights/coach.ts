import type { ModelRate, Tip, ToolUse, UsageEvent } from '../types';
import { Config } from '../config';
import { resolveRate } from '../cost/rates';
import { byModel, eventsInLastDays, localDateKey } from '../store/aggregate';
import { totalsOf } from '../cost/costEngine';
import { cacheInsight } from './caching';
import { analyzeContext, buildContextTip } from './context';

function distinctDays(events: UsageEvent[]): number {
  const s = new Set(events.map((e) => localDateKey(e.ts)));
  return Math.max(1, s.size);
}

/** Check if a model matches any expensive model substring (case-insensitive, longest-first). */
function isExpensiveModel(model: string): boolean {
  const expensiveList = Config.expensiveModels()
    .slice()
    .sort((a, b) => b.length - a.length);
  const modelLower = model.toLowerCase();
  return expensiveList.some((exp) => modelLower.includes(exp.toLowerCase()));
}

/**
 * Turn recent usage (last 30 days) into ranked, actionable tips with rough
 * monthly-savings estimates. All figures are estimates and labelled as such in
 * the UI. Returns [] when there isn't enough data to say anything useful.
 */
export function buildTips(
  events: UsageEvent[],
  tools: ToolUse[] = [],
  overrides: Record<string, Partial<ModelRate>> = {},
  now = Date.now()
): Tip[] {
  const window = eventsInLastDays(events, 30, now);
  if (window.length < 3) return [];

  const tips: Tip[] = [];
  const totals = totalsOf(window);
  const days = distinctDays(window);
  const monthly = 30 / days; // scale observed window up to a month

  // 1) Low cache hit rate.
  const cache = cacheInsight(window, overrides);
  if (cache.hitRate < 0.3 && totals.inputTokens > 50_000) {
    const multipliers = Config.coachSavingsMultipliers();
    tips.push({
      id: 'low-cache-hit',
      title: 'Low prompt-cache hit rate',
      detail:
        `Only ${(cache.hitRate * 100).toFixed(0)}% of your input tokens are served ` +
        `from cache. Keep the stable parts of your context (system instructions, ` +
        `pinned files) at the front and unchanged between turns so Copilot can ` +
        `reuse them at the discounted cache-read rate.`,
      estMonthlySavingsUsd: cache.potentialUsd * multipliers.cacheAdoptionRate * monthly,
      severity: 90
    });
  }

  // 2) Large context — diagnose the cause (history / tools / files / cached).
  const ctxTip = buildContextTip(
    analyzeContext(events, tools, overrides, now),
    events,
    overrides,
    now
  );
  if (ctxTip) tips.push(ctxTip);

  // 3) Expensive model carrying routine load.
  const models = byModel(window);
  const top = models[0];
  if (top && isExpensiveModel(top.model)) {
    const share = top.costUsd / Math.max(totals.costUsd, 1e-9);
    if (share > 0.5) {
      const multipliers = Config.coachSavingsMultipliers();
      tips.push({
        id: 'model-downshift',
        title: `Most spend is on ${top.model}`,
        detail:
          `${(share * 100).toFixed(0)}% of your cost is ${top.model}. For routine ` +
          `edits, explanations, and boilerplate, a smaller/cheaper model is often ` +
          `enough — reserve the premium model for hard reasoning. Moving ~${(multipliers.modelDownshiftPercentage * 100).toFixed(0)}% of ` +
          `those requests down a tier captures most of the saving.`,
        estMonthlySavingsUsd: top.costUsd * multipliers.modelDownshiftPercentage * multipliers.modelSavingsTier * monthly,
        severity: 75
      });
    }
  }

  // 4) Output-heavy responses.
  const avgOutput = totals.outputTokens / totals.requests;
  if (avgOutput > 2_000) {
    const topModel = models[0]?.model ?? 'gpt-4o';
    const rate = resolveRate(topModel, overrides);
    const excess = avgOutput - 2_000;
    const monthlyReqs = totals.requests * monthly;
    tips.push({
      id: 'verbose-output',
      title: 'Verbose responses',
      detail:
        `Responses average ${Math.round(avgOutput).toLocaleString()} output tokens — ` +
        `the most expensive token class. Asking for concise answers, diffs instead ` +
        `of full files, or "no explanation" where you don't need it cuts output cost.`,
      estMonthlySavingsUsd: (excess * monthlyReqs * rate.output) / 1_000_000,
      severity: 60
    });
  }

  return tips
    .filter((t) => t.estMonthlySavingsUsd >= 0.01)
    .sort((a, b) => b.severity - a.severity || b.estMonthlySavingsUsd - a.estMonthlySavingsUsd);
}
