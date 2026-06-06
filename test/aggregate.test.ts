import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allDaily } from '../src/store/aggregate';
import type { UsageEvent } from '../src/types';

const NOW = 1_750_000_000_000;

function ev(ts: number): UsageEvent {
  return {
    id: `${ts}`,
    ts,
    model: 'gpt-5.4',
    inputTokens: 1000,
    outputTokens: 100,
    cacheReadTokens: 0,
    cacheCreationTokens: 0,
    durationMs: 0,
    source: 'chat',
    costUsd: 1
  };
}

test('allDaily spans at least the min window even with one day of data', () => {
  const series = allDaily([ev(NOW)], NOW); // single event "today"
  assert.ok(series.length >= 90, `expected >= 90 days, got ${series.length}`);
  // last bucket is today and carries the event
  const last = series[series.length - 1];
  assert.equal(last.requests, 1);
  // earlier buckets are zero-filled (so 90d/all charts have a full axis)
  assert.equal(series[0].requests, 0);
});

test('allDaily extends back to the earliest event for the "all" range', () => {
  const old = NOW - 200 * 86400000;
  const series = allDaily([ev(old), ev(NOW)], NOW);
  assert.ok(series.length >= 200, `expected >= 200 days, got ${series.length}`);
  assert.ok(series.length <= 365, 'capped at maxDays');
});
