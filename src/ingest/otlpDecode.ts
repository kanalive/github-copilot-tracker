import protobuf from 'protobufjs';
import type { OtlpTracePayload } from './normalize';

/**
 * Minimal subset of the OTLP trace proto — field numbers match the official
 * opentelemetry-proto definitions, so a tag-based decode reads real payloads
 * and silently ignores the fields we don't model.
 */
const OTLP_PROTO = `
syntax = "proto3";
package otlpmin;

message ExportTraceServiceRequest {
  repeated ResourceSpans resource_spans = 1;
}
message ResourceSpans {
  repeated ScopeSpans scope_spans = 2;
}
message ScopeSpans {
  repeated Span spans = 2;
}
message Span {
  bytes  span_id = 2;
  string name = 5;
  fixed64 start_time_unix_nano = 7;
  fixed64 end_time_unix_nano = 8;
  repeated KeyValue attributes = 9;
}
message KeyValue {
  string key = 1;
  AnyValue value = 2;
}
message AnyValue {
  string string_value = 1;
  bool   bool_value = 2;
  int64  int_value = 3;
  double double_value = 4;
}
`;

const root = protobuf.parse(OTLP_PROTO).root;
const ExportTraceServiceRequest = root.lookupType('otlpmin.ExportTraceServiceRequest');

function bytesToHex(b: unknown): string {
  if (Array.isArray(b)) {
    return b.map((n: number) => (n & 0xff).toString(16).padStart(2, '0')).join('');
  }
  if (b && typeof (b as Uint8Array).length === 'number') {
    return Array.from(b as Uint8Array)
      .map((n) => (n & 0xff).toString(16).padStart(2, '0'))
      .join('');
  }
  return '';
}

/** Decode a protobuf OTLP trace export into our JSON payload shape. */
export function decodeProtobufTrace(buf: Uint8Array): OtlpTracePayload {
  const msg = ExportTraceServiceRequest.decode(buf);
  const obj = ExportTraceServiceRequest.toObject(msg, {
    longs: String,
    bytes: Array,
    defaults: false,
    arrays: true
  }) as any;

  const resourceSpans = (obj.resourceSpans ?? []).map((rs: any) => ({
    scopeSpans: (rs.scopeSpans ?? []).map((ss: any) => ({
      spans: (ss.spans ?? []).map((sp: any) => ({
        spanId: bytesToHex(sp.spanId),
        name: sp.name,
        startTimeUnixNano: sp.startTimeUnixNano,
        endTimeUnixNano: sp.endTimeUnixNano,
        attributes: (sp.attributes ?? []).map((kv: any) => ({
          key: kv.key,
          value: kv.value
        }))
      }))
    }))
  }));

  return { resourceSpans };
}

/** Decode an OTLP trace request body by content type. */
export function decodeTraceBody(
  body: Uint8Array,
  contentType: string | undefined
): OtlpTracePayload {
  const ct = (contentType ?? '').toLowerCase();
  if (ct.includes('application/json')) {
    return JSON.parse(Buffer.from(body).toString('utf8')) as OtlpTracePayload;
  }
  if (ct.includes('protobuf') || ct.includes('octet-stream')) {
    return decodeProtobufTrace(body);
  }
  // Unknown: try JSON, fall back to protobuf.
  try {
    return JSON.parse(Buffer.from(body).toString('utf8')) as OtlpTracePayload;
  } catch {
    return decodeProtobufTrace(body);
  }
}
