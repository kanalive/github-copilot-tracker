import type { OtlpTracePayload } from '../../src/ingest/normalize';

/** A representative OTLP/JSON trace export: one `chat` span with cache fields. */
export const CHAT_TRACE: OtlpTracePayload = {
  resourceSpans: [
    {
      scopeSpans: [
        {
          spans: [
            {
              spanId: 'aabbccdd11223344',
              name: 'chat',
              // 2026-06-05T12:00:00.000Z in ns / +1.5s end
              startTimeUnixNano: '1749124800000000000',
              endTimeUnixNano: '1749124801500000000',
              attributes: [
                { key: 'gen_ai.request.model', value: { stringValue: 'gpt-5.4' } },
                { key: 'gen_ai.usage.input_tokens', value: { intValue: '3000' } },
                { key: 'gen_ai.usage.output_tokens', value: { intValue: '800' } },
                {
                  key: 'gen_ai.usage.cache_read.input_tokens',
                  value: { intValue: '2000' }
                },
                {
                  key: 'gen_ai.usage.cache_creation.input_tokens',
                  value: { intValue: '500' }
                }
              ]
            },
            {
              // a non-LLM span that must be ignored
              spanId: 'eeff00112233',
              name: 'execute_tool',
              startTimeUnixNano: '1749124800000000000',
              endTimeUnixNano: '1749124800100000000',
              attributes: [{ key: 'tool.name', value: { stringValue: 'read_file' } }]
            }
          ]
        }
      ]
    }
  ]
};

/** An agent span with no cache usage. */
export const AGENT_TRACE: OtlpTracePayload = {
  resourceSpans: [
    {
      scopeSpans: [
        {
          spans: [
            {
              spanId: '99887766',
              name: 'invoke_agent',
              startTimeUnixNano: '1749124900000000000',
              endTimeUnixNano: '1749124902000000000',
              attributes: [
                { key: 'gen_ai.response.model', value: { stringValue: 'claude-sonnet-4.5' } },
                { key: 'gen_ai.usage.input_tokens', value: { intValue: '5000' } },
                { key: 'gen_ai.usage.output_tokens', value: { intValue: '1200' } }
              ]
            }
          ]
        }
      ]
    }
  ]
};
