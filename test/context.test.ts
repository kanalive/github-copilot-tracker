import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTracePayload, type OtlpTracePayload } from '../src/ingest/normalize';
import { analyzeContext } from '../src/insights/context';
import type { PromptComposition, UsageEvent } from '../src/types';

function ev(p: Partial<UsageEvent>): UsageEvent {
  return {
    id: Math.random().toString(36).slice(2),
    ts: 0,
    model: 'gpt-5.4',
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheCreationTokens: 0,
    durationMs: 0,
    source: 'chat',
    costUsd: 0,
    ...p
  };
}

const NOW = 1_750_000_000_000;

// An agent turn: invoke_agent (aggregate tokens) + chat (real call) + execute_tool + content.
const AGENT_PAYLOAD: OtlpTracePayload = {
  resourceSpans: [
    {
      scopeSpans: [
        {
          spans: [
            {
              spanId: 'agent1',
              name: 'invoke_agent',
              startTimeUnixNano: '1749124800000000000',
              endTimeUnixNano: '1749124803000000000',
              attributes: [
                { key: 'gen_ai.conversation.id', value: { stringValue: 'c1' } },
                { key: 'gen_ai.usage.input_tokens', value: { intValue: '10000' } },
                { key: 'gen_ai.tool.definitions', value: { stringValue: 'X'.repeat(4000) } }
              ]
            },
            {
              spanId: 'chat1',
              name: 'chat',
              startTimeUnixNano: '1749124800000000000',
              endTimeUnixNano: '1749124802000000000',
              attributes: [
                { key: 'gen_ai.request.model', value: { stringValue: 'gpt-5.4' } },
                { key: 'gen_ai.conversation.id', value: { stringValue: 'c1' } },
                { key: 'gen_ai.usage.input_tokens', value: { intValue: '8000' } },
                { key: 'gen_ai.usage.output_tokens', value: { intValue: '500' } },
                { key: 'gen_ai.usage.cache_read.input_tokens', value: { intValue: '2000' } },
                { key: 'gen_ai.system_instructions', value: { stringValue: 'Y'.repeat(1000) } },
                {
                  key: 'gen_ai.input.messages',
                  value: { stringValue: JSON.stringify([{ a: 'Z'.repeat(500) }, { b: 'W'.repeat(500) }]) }
                }
              ]
            },
            {
              spanId: 'tool1',
              name: 'execute_tool',
              startTimeUnixNano: '1749124801000000000',
              endTimeUnixNano: '1749124801100000000',
              attributes: [
                { key: 'gen_ai.tool.name', value: { stringValue: 'mcp_github_search' } },
                { key: 'gen_ai.tool.type', value: { stringValue: 'extension' } }
              ]
            }
          ]
        }
      ]
    }
  ]
};

test('agent turn bills chat once (no double-count), captures tool + composition', () => {
  const { events, tools } = normalizeTracePayload(AGENT_PAYLOAD);

  // billed the chat span (8000), NOT the invoke_agent aggregate (10000)
  assert.equal(events.length, 1);
  assert.equal(events[0].inputTokens, 8000);
  assert.equal(events[0].source, 'agent');
  assert.equal(events[0].conversationId, 'c1');

  // tool record from execute_tool
  assert.equal(tools.length, 1);
  assert.equal(tools[0].name, 'mcp_github_search');
  assert.equal(tools[0].type, 'extension');

  // composition apportioned across the real prompt size (8000+2000 = 10000)
  const comp = events[0].composition as PromptComposition;
  assert.ok(comp, 'composition present');
  assert.ok(comp.toolDefTokens > 0, 'tool defs measured');
  const sum = comp.toolDefTokens + comp.systemTokens + comp.historyTokens + comp.latestTokens;
  assert.ok(Math.abs(sum - 10000) <= 4, `composition sums to prompt size (${sum})`);
});

test('history growth across turns → primaryCause "history"', () => {
  const events = [
    // conversation A: first small, later large
    ev({ conversationId: 'a', ts: NOW - 5000, inputTokens: 4000 }),
    ev({ conversationId: 'a', ts: NOW - 4000, inputTokens: 14000 }),
    ev({ conversationId: 'a', ts: NOW - 3000, inputTokens: 20000 }),
    ev({ conversationId: 'b', ts: NOW - 2000, inputTokens: 4500 }),
    ev({ conversationId: 'b', ts: NOW - 1000, inputTokens: 16000 })
  ];
  const ctx = analyzeContext(events, [], {}, NOW);
  assert.ok(ctx.laterInputTokens > ctx.baselineInputTokens * 1.4);
  assert.equal(ctx.primaryCause, 'history');
});

test('measured tool-def-dominant composition → primaryCause "tools"', () => {
  const comp: PromptComposition = {
    toolDefTokens: 9000,
    systemTokens: 500,
    historyTokens: 1000,
    latestTokens: 1000
  };
  const events = [
    ev({ ts: NOW - 3000, inputTokens: 11500, cacheReadTokens: 0, composition: comp }),
    ev({ ts: NOW - 2000, inputTokens: 11500, cacheReadTokens: 0, composition: comp }),
    ev({ ts: NOW - 1000, inputTokens: 11500, cacheReadTokens: 0, composition: comp })
  ];
  const ctx = analyzeContext(events, [], {}, NOW);
  assert.equal(ctx.primaryCause, 'tools');
  assert.equal(ctx.composition?.toolDefTokens, 9000);
});
