import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTracePayload } from '../src/ingest/normalize';
import { CHAT_TRACE, AGENT_TRACE } from './fixtures/chatSpan';

test('chat span → usage event with cache fields, ignoring tool spans', () => {
  const { events } = normalizeTracePayload(CHAT_TRACE);
  assert.equal(events.length, 1, 'only the token-bearing span is kept');

  const e = events[0];
  assert.equal(e.id, 'aabbccdd11223344');
  assert.equal(e.model, 'gpt-5.4');
  assert.equal(e.inputTokens, 3000);
  assert.equal(e.outputTokens, 800);
  assert.equal(e.cacheReadTokens, 2000);
  assert.equal(e.cacheCreationTokens, 500);
  assert.equal(e.source, 'chat');
  assert.equal(e.durationMs, 1500);
  assert.equal(e.ts, 1749124800000);
});

test('agent span → agent source, zero cache', () => {
  const [e] = normalizeTracePayload(AGENT_TRACE).events;
  assert.equal(e.model, 'claude-sonnet-4.5');
  assert.equal(e.source, 'agent');
  assert.equal(e.cacheReadTokens, 0);
  assert.equal(e.cacheCreationTokens, 0);
  assert.equal(e.durationMs, 2000);
});

test('empty payload yields no events', () => {
  assert.deepEqual(normalizeTracePayload({}), { events: [], tools: [] });
  assert.deepEqual(normalizeTracePayload({ resourceSpans: [] }), { events: [], tools: [] });
});
