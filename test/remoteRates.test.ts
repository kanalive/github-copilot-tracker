import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRateCard } from '../src/cost/remoteRates';
import { mergeRateOverrides, resolveRate } from '../src/cost/rates';

test('parseRateCard accepts { models } and sanitizes bad values', () => {
  const card = {
    version: 1,
    models: {
      'gpt-5.5': { input: 6, output: 36, cacheRead: 0.6, cacheWrite: 6 },
      'bad-1': { input: 'free', output: -5 }, // non-number / negative dropped
      'bad-2': 'nope'
    }
  };
  const parsed = parseRateCard(card);
  assert.deepEqual(parsed['gpt-5.5'], { input: 6, output: 36, cacheRead: 0.6, cacheWrite: 6 });
  assert.ok(!('bad-1' in parsed), 'invalid numeric fields dropped → empty entry omitted');
  assert.ok(!('bad-2' in parsed));
});

test('parseRateCard also accepts a bare model map', () => {
  const parsed = parseRateCard({ 'claude-opus': { input: 4 } });
  assert.deepEqual(parsed['claude-opus'], { input: 4 });
});

test('precedence: user overrides win over remote, remote over built-in', () => {
  const remote = { 'gpt-5.5': { input: 6, output: 40 } };
  const user = { 'gpt-5.5': { input: 99 } };
  const merged = mergeRateOverrides(remote, user);

  const rate = resolveRate('gpt-5.5', merged);
  assert.equal(rate.input, 99, 'user input wins');
  assert.equal(rate.output, 40, 'remote output applies where user is silent');
  // cacheRead untouched by either → falls back to built-in gpt-5.5 value
  assert.equal(rate.cacheRead, 0.5);
});
