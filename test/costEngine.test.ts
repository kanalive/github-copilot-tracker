import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eventCost, repriceEvent, withCost, usdToCredits, totalsOf } from '../src/cost/costEngine';
import { resolveRate, BUILTIN_RATES } from '../src/cost/rates';
import { cacheInsight } from '../src/insights/caching';
import { normalizeTracePayload } from '../src/ingest/normalize';
import { CHAT_TRACE } from './fixtures/chatSpan';
import type { ModelRate, UsageEvent } from '../src/types';

const close = (a: number, b: number, eps = 1e-9) =>
  assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);

// Derive the expected cost from the resolved rate so these tests stay valid as
// the rate table changes — they verify the math, not specific dollar figures.
function expectedCost(
  e: { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheCreationTokens: number },
  rate: ModelRate
): number {
  return (
    (e.inputTokens * rate.input +
      e.outputTokens * rate.output +
      e.cacheReadTokens * rate.cacheRead +
      e.cacheCreationTokens * rate.cacheWrite) /
    1_000_000
  );
}

test('resolveRate matches by substring, longest first', () => {
  assert.deepEqual(resolveRate('gpt-5.4-mini'), BUILTIN_RATES['gpt-5.4-mini']);
  assert.deepEqual(resolveRate('gpt-5.4-2026-01-01'), BUILTIN_RATES['gpt-5.4']);
  assert.deepEqual(resolveRate('claude-sonnet-4.6'), BUILTIN_RATES['claude-sonnet']);
  assert.deepEqual(resolveRate('claude-opus-4.8'), BUILTIN_RATES['claude-opus']);
});

test('resolveRate applies partial overrides over the base', () => {
  const r = resolveRate('gpt-5.4', { 'gpt-5.4': { input: 99 } });
  assert.equal(r.input, 99);
  assert.equal(r.output, BUILTIN_RATES['gpt-5.4'].output);
});

test('eventCost sums each token class at its rate', () => {
  const [raw] = normalizeTracePayload(CHAT_TRACE).events;
  const rate = resolveRate(raw.model);
  close(eventCost(raw, rate), expectedCost(raw, rate));
});

test('withCost attaches cost; usdToCredits scales by 100', () => {
  const [raw] = normalizeTracePayload(CHAT_TRACE).events;
  const e = withCost(raw);
  const expected = expectedCost(raw, resolveRate(raw.model));
  close(e.costUsd, expected);
  close(usdToCredits(e.costUsd), expected * 100);
});

test('repriceEvent recomputes cost with current overrides', () => {
  const [raw] = normalizeTracePayload(CHAT_TRACE).events;
  const e = withCost(raw);
  const override = { [raw.model]: { input: 50 } };
  const repriced = repriceEvent(e, override);
  close(repriced.costUsd, expectedCost(raw, resolveRate(raw.model, override)));
});

test('cacheInsight computes hit rate and savings', () => {
  const [raw] = normalizeTracePayload(CHAT_TRACE).events;
  const rate = resolveRate(raw.model);
  const events: UsageEvent[] = [withCost(raw)];
  const c = cacheInsight(events);
  // hit = cacheRead / (input + cacheRead + cacheCreation) = 2000 / 5500
  close(c.hitRate, raw.cacheReadTokens / (raw.inputTokens + raw.cacheReadTokens + raw.cacheCreationTokens));
  // saved = cacheRead * (input - cacheRead rate) / 1e6
  close(c.savedUsd, (raw.cacheReadTokens * (rate.input - rate.cacheRead)) / 1_000_000);
});

test('totalsOf folds multiple events', () => {
  const events: UsageEvent[] = normalizeTracePayload(CHAT_TRACE).events.map((e) => withCost(e));
  const t = totalsOf([...events, ...events]);
  assert.equal(t.requests, 2);
  assert.equal(t.inputTokens, 6000);
  assert.equal(t.totalTokens, (3000 + 800 + 2000 + 500) * 2);
});
