import type { ModelRate } from '../types';

/**
 * Built-in model pricing, USD per 1,000,000 tokens.
 *
 * These mirror the public list API rates that GitHub's usage-based billing
 * (effective 2026-06-01) uses to convert token consumption into AI Credits
 * (1 credit = $0.01). They are ESTIMATES and may drift — users can override
 * any of them via the `copilotTracker.modelRates` setting.
 *
 * Keys are matched case-insensitively as substrings of the reported model id,
 * longest key first, so "claude-sonnet-4.5" matches "claude-sonnet".
 */
export const BUILTIN_RATES: Record<string, ModelRate> = {
  // OpenAI GPT-5 family — cached input is a discounted read; no write premium
  // (cacheWrite = input). Keys ordered specific-first via length sort below.
  'gpt-5.4-nano': { input: 0.2, output: 1.25, cacheRead: 0.02, cacheWrite: 0.2 },
  'gpt-5.4-mini': { input: 0.75, output: 4.5, cacheRead: 0.075, cacheWrite: 0.75 },
  'gpt-5.4': { input: 2.5, output: 15, cacheRead: 0.25, cacheWrite: 2.5 },
  'gpt-5.3-codex': { input: 2.5, output: 15, cacheRead: 0.25, cacheWrite: 2.5 }, // estimate
  'gpt-5.5': { input: 5, output: 30, cacheRead: 0.5, cacheWrite: 5 },
  'gpt-5-mini': { input: 0.25, output: 2, cacheRead: 0.025, cacheWrite: 0.25 },
  'gpt-5': { input: 2.5, output: 15, cacheRead: 0.25, cacheWrite: 2.5 }, // generic GPT-5 fallback

  // Anthropic — Copilot offers Opus 4.5–4.8, Sonnet 4.5/4.6, Haiku 4.5.
  // Pricing is per tier (same across versions). cacheRead = 0.1x input,
  // cacheWrite = 1.25x input (5-min TTL).
  'claude-opus': { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  'claude-sonnet': { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 },
  'claude-haiku': { input: 1.0, output: 5, cacheRead: 0.1, cacheWrite: 1.25 },
  // Bare-name fallbacks for ids that don't carry the "claude-" prefix.
  opus: { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  sonnet: { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 },
  haiku: { input: 1.0, output: 5, cacheRead: 0.1, cacheWrite: 1.25 },

  // Google Gemini — cacheRead ~0.1x input; no write premium (cacheWrite = input).
  'gemini-3.5-flash': { input: 1.5, output: 9, cacheRead: 0.15, cacheWrite: 1.5 },
  'gemini-3.1-pro': { input: 2.0, output: 12, cacheRead: 0.2, cacheWrite: 2.0 },
  'gemini-3-flash': { input: 0.5, output: 3, cacheRead: 0.05, cacheWrite: 0.5 },
  'gemini-2.5-pro': { input: 1.25, output: 10, cacheRead: 0.31, cacheWrite: 1.25 },
  gemini: { input: 2.0, output: 12, cacheRead: 0.2, cacheWrite: 2.0 },

  // Microsoft / specialized small-tier models. Public per-token pricing not
  // published as of 2026-06 — conservative low estimates; override if needed.
  'mai-code': { input: 0.15, output: 0.6, cacheRead: 0.015, cacheWrite: 0.15 }, // estimate
  raptor: { input: 0.15, output: 0.6, cacheRead: 0.015, cacheWrite: 0.15 } // estimate
};

/** Used when no built-in key and no override matches the model. */
export const FALLBACK_RATE: ModelRate = {
  input: 2.5,
  output: 15,
  cacheRead: 0.25,
  cacheWrite: 2.5
};

/**
 * Merge two override maps per-model, with `top` winning field-by-field over
 * `base`. Used to layer local user overrides on top of a remote rate card.
 */
export function mergeRateOverrides(
  base: Record<string, Partial<ModelRate>>,
  top: Record<string, Partial<ModelRate>>
): Record<string, Partial<ModelRate>> {
  const out: Record<string, Partial<ModelRate>> = {};
  for (const [k, v] of Object.entries(base)) out[k] = { ...v };
  for (const [k, v] of Object.entries(top)) out[k] = { ...(out[k] ?? {}), ...v };
  return out;
}

const SORTED_KEYS = Object.keys(BUILTIN_RATES).sort((a, b) => b.length - a.length);

/**
 * Resolve the effective rate for a model id, applying user overrides on top of
 * the matched built-in (or fallback). Override values are partial — only the
 * provided fields replace the base.
 */
export function resolveRate(
  model: string,
  overrides: Record<string, Partial<ModelRate>> = {}
): ModelRate {
  const id = (model || '').toLowerCase();

  let base: ModelRate = FALLBACK_RATE;
  for (const key of SORTED_KEYS) {
    if (id.includes(key)) {
      base = BUILTIN_RATES[key];
      break;
    }
  }

  // Exact override first, then substring override (longest match).
  let override: Partial<ModelRate> | undefined = overrides[model] ?? overrides[id];
  if (!override) {
    const ovKeys = Object.keys(overrides).sort((a, b) => b.length - a.length);
    for (const key of ovKeys) {
      if (id.includes(key.toLowerCase())) {
        override = overrides[key];
        break;
      }
    }
  }

  return override ? { ...base, ...override } : base;
}
