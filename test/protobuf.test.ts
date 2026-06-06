import { test } from 'node:test';
import assert from 'node:assert/strict';
import protobuf from 'protobufjs';
import { decodeTraceBody } from '../src/ingest/otlpDecode';
import { normalizeTracePayload } from '../src/ingest/normalize';

// Same field numbers as the official OTLP trace proto — encode a payload the
// way a real exporter would, then ensure our protobuf fallback reads it.
const ENC_PROTO = `
syntax = "proto3";
package enc;
message ExportTraceServiceRequest { repeated ResourceSpans resource_spans = 1; }
message ResourceSpans { repeated ScopeSpans scope_spans = 2; }
message ScopeSpans { repeated Span spans = 2; }
message Span {
  bytes span_id = 2;
  string name = 5;
  fixed64 start_time_unix_nano = 7;
  fixed64 end_time_unix_nano = 8;
  repeated KeyValue attributes = 9;
}
message KeyValue { string key = 1; AnyValue value = 2; }
message AnyValue { string string_value = 1; int64 int_value = 3; }
`;

test('protobuf OTLP export decodes into a usage event', () => {
  const root = protobuf.parse(ENC_PROTO).root;
  const Req = root.lookupType('enc.ExportTraceServiceRequest');

  const buf = Req.encode(
    Req.create({
      resourceSpans: [
        {
          scopeSpans: [
            {
              spans: [
                {
                  spanId: new Uint8Array([0xde, 0xad, 0xbe, 0xef]),
                  name: 'chat',
                  startTimeUnixNano: '1749124800000000000',
                  endTimeUnixNano: '1749124801000000000',
                  attributes: [
                    { key: 'gen_ai.request.model', value: { stringValue: 'gpt-4o' } },
                    { key: 'gen_ai.usage.input_tokens', value: { intValue: 1234 } },
                    { key: 'gen_ai.usage.output_tokens', value: { intValue: 567 } }
                  ]
                }
              ]
            }
          ]
        }
      ]
    })
  ).finish();

  const payload = decodeTraceBody(buf, 'application/x-protobuf');
  const [e] = normalizeTracePayload(payload).events;

  assert.equal(e.id, 'deadbeef');
  assert.equal(e.model, 'gpt-4o');
  assert.equal(e.inputTokens, 1234);
  assert.equal(e.outputTokens, 567);
  assert.equal(e.ts, 1749124800000);
  assert.equal(e.durationMs, 1000);
});
