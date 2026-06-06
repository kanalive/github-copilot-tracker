import type {
  DashboardData,
  DisplayUnit,
  ModelRate,
  QuotaSnapshot,
  ToolUse,
  UsageEvent
} from './types';
import {
  allDaily,
  byModel,
  eventsInLastDays,
  lastMonth,
  thisMonth,
  todayTotals
} from './store/aggregate';
import { cacheInsight } from './insights/caching';
import { buildTips } from './insights/coach';
import { analyzeContext } from './insights/context';

export interface BuildOpts {
  unit: DisplayUnit;
  currency: 'usd' | 'credits';
  overrides: Record<string, Partial<ModelRate>>;
  quota?: QuotaSnapshot;
  now?: number;
}

export function buildDashboardData(
  events: UsageEvent[],
  tools: ToolUse[],
  opts: BuildOpts
): DashboardData {
  const now = opts.now ?? Date.now();
  const recent = eventsInLastDays(events, 30, now);
  return {
    unit: opts.unit,
    currency: opts.currency,
    generatedAt: now,
    today: todayTotals(events, now),
    thisMonth: thisMonth(events, now),
    lastMonth: lastMonth(events, now),
    daily: allDaily(events, now),
    byModel: byModel(recent),
    cache: cacheInsight(recent, opts.overrides),
    context: analyzeContext(events, tools, opts.overrides, now),
    tips: buildTips(events, tools, opts.overrides, now),
    quota: opts.quota
  };
}
