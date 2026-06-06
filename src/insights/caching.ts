import type { CacheInsight, ModelRate, UsageEvent } from '../types';
import { resolveRate } from '../cost/rates';

const PER = 1_000_000;

/**
 * Cache efficiency across a set of events.
 *  - hitRate: cached reads as a share of all input-side tokens.
 *  - savedUsd: what those cached reads would have cost at full input price,
 *    minus what they actually cost at the cache-read price.
 *  - potentialUsd: theoretical max additional savings if *all* fresh input had
 *    instead been served from cache (an upper bound — not all input is cacheable).
 */
export function cacheInsight(
  events: UsageEvent[],
  overrides: Record<string, Partial<ModelRate>> = {}
): CacheInsight {
  let cacheRead = 0;
  let cacheCreation = 0;
  let input = 0;
  let savedUsd = 0;
  let potentialUsd = 0;

  for (const e of events) {
    const rate = resolveRate(e.model, overrides);
    cacheRead += e.cacheReadTokens;
    cacheCreation += e.cacheCreationTokens;
    input += e.inputTokens;
    savedUsd += (e.cacheReadTokens * (rate.input - rate.cacheRead)) / PER;
    potentialUsd += (e.inputTokens * (rate.input - rate.cacheRead)) / PER;
  }

  const inputLike = input + cacheRead + cacheCreation;
  const hitRate = inputLike > 0 ? cacheRead / inputLike : 0;

  return {
    hitRate,
    cacheReadTokens: cacheRead,
    cacheCreationTokens: cacheCreation,
    savedUsd,
    potentialUsd
  };
}
