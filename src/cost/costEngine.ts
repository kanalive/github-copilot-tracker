import type { ModelRate, UsageEvent, UsageTotals } from '../types';
import { resolveRate } from './rates';

const PER = 1_000_000;

/** Cost in USD for a token count at a per-1M rate. */
function lineCost(tokens: number, ratePerM: number): number {
  return (tokens * ratePerM) / PER;
}

/**
 * Estimated USD cost of one event given its rate. Token fields are treated as:
 *  - inputTokens         → input rate
 *  - cacheReadTokens     → cacheRead rate (discounted)
 *  - cacheCreationTokens → cacheWrite rate (premium)
 *  - outputTokens        → output rate
 */
export function eventCost(e: Omit<UsageEvent, 'costUsd'>, rate: ModelRate): number {
  return (
    lineCost(e.inputTokens, rate.input) +
    lineCost(e.cacheReadTokens, rate.cacheRead) +
    lineCost(e.cacheCreationTokens, rate.cacheWrite) +
    lineCost(e.outputTokens, rate.output)
  );
}

/** Convenience: compute and attach cost using resolved rates. */
export function withCost(
  e: Omit<UsageEvent, 'costUsd'>,
  overrides: Record<string, Partial<ModelRate>> = {}
): UsageEvent {
  const rate = resolveRate(e.model, overrides);
  return { ...e, costUsd: eventCost(e, rate) };
}

export function repriceEvent(
  e: UsageEvent,
  overrides: Record<string, Partial<ModelRate>> = {}
): UsageEvent {
  return { ...e, costUsd: eventCost(e, resolveRate(e.model, overrides)) };
}

/** USD → GitHub AI Credits (1 credit = $0.01). */
export function usdToCredits(usd: number): number {
  return usd * 100;
}

export function emptyTotals(): UsageTotals {
  return {
    requests: 0,
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheCreationTokens: 0,
    totalTokens: 0,
    costUsd: 0,
    durationMs: 0
  };
}

/** Fold a single event into a totals accumulator (mutates and returns it). */
export function addEvent(acc: UsageTotals, e: UsageEvent): UsageTotals {
  acc.requests += 1;
  acc.inputTokens += e.inputTokens;
  acc.outputTokens += e.outputTokens;
  acc.cacheReadTokens += e.cacheReadTokens;
  acc.cacheCreationTokens += e.cacheCreationTokens;
  acc.totalTokens +=
    e.inputTokens + e.outputTokens + e.cacheReadTokens + e.cacheCreationTokens;
  acc.costUsd += e.costUsd;
  acc.durationMs += e.durationMs;
  return acc;
}

export function totalsOf(events: UsageEvent[]): UsageTotals {
  return events.reduce((acc, e) => addEvent(acc, e), emptyTotals());
}
