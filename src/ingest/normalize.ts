import type { PromptComposition, ToolUse, UsageEvent } from '../types';

/** Raw usage = a normalized event before cost is attached. */
export type RawUsage = Omit<UsageEvent, 'costUsd'>;

/** Result of normalizing a trace payload. */
export interface NormalizeResult {
  events: RawUsage[];
  tools: ToolUse[];
}

// ---- Minimal OTLP/JSON shapes (only the fields we read) -------------------

interface OtlpAnyValue {
  stringValue?: string;
  intValue?: string | number;
  doubleValue?: number;
  boolValue?: boolean;
}
interface OtlpKeyValue {
  key: string;
  value?: OtlpAnyValue;
}
interface OtlpSpan {
  spanId?: string;
  traceId?: string;
  name?: string;
  startTimeUnixNano?: string | number;
  endTimeUnixNano?: string | number;
  attributes?: OtlpKeyValue[];
}
interface OtlpScopeSpans {
  spans?: OtlpSpan[];
}
interface OtlpResourceSpans {
  scopeSpans?: OtlpScopeSpans[];
}
export interface OtlpTracePayload {
  resourceSpans?: OtlpResourceSpans[];
}

// ---- Attribute helpers -----------------------------------------------------

function num(v?: OtlpAnyValue): number | undefined {
  if (!v) return undefined;
  if (typeof v.intValue === 'string') return Number(v.intValue);
  if (typeof v.intValue === 'number') return v.intValue;
  if (typeof v.doubleValue === 'number') return v.doubleValue;
  if (typeof v.stringValue === 'string' && v.stringValue.trim() !== '') {
    const n = Number(v.stringValue);
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}

function str(v?: OtlpAnyValue): string | undefined {
  if (!v) return undefined;
  if (typeof v.stringValue === 'string') return v.stringValue;
  return undefined;
}

function attrMap(span: OtlpSpan): Map<string, OtlpAnyValue> {
  const m = new Map<string, OtlpAnyValue>();
  for (const kv of span.attributes ?? []) {
    if (kv && kv.key && kv.value) m.set(kv.key, kv.value);
  }
  return m;
}

function nanoToMs(v: string | number | undefined): number {
  if (v === undefined || v === null) return 0;
  try {
    return Number(BigInt(String(v).split('.')[0]) / 1_000_000n);
  } catch {
    const n = Number(v);
    return Number.isFinite(n) ? Math.round(n / 1e6) : 0;
  }
}

function tokensOf(a: Map<string, OtlpAnyValue>) {
  const input =
    num(a.get('gen_ai.usage.input_tokens')) ??
    num(a.get('gen_ai.usage.prompt_tokens')) ??
    0;
  const output =
    num(a.get('gen_ai.usage.output_tokens')) ??
    num(a.get('gen_ai.usage.completion_tokens')) ??
    0;
  const cacheRead =
    num(a.get('gen_ai.usage.cache_read.input_tokens')) ??
    num(a.get('gen_ai.usage.cache_read_input_tokens')) ??
    0;
  const cacheCreation =
    num(a.get('gen_ai.usage.cache_creation.input_tokens')) ??
    num(a.get('gen_ai.usage.cache_creation_input_tokens')) ??
    0;
  return { input, output, cacheRead, cacheCreation };
}

function modelOf(a: Map<string, OtlpAnyValue>): string {
  return (
    str(a.get('gen_ai.response.model')) ??
    str(a.get('gen_ai.request.model')) ??
    str(a.get('gen_ai.model')) ??
    'unknown'
  );
}

// ---- Composition (deep mode) ----------------------------------------------

function charsOfMessages(raw: string | undefined): { history: number; latest: number } {
  if (!raw) return { history: 0, latest: 0 };
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      const latest = JSON.stringify(parsed[parsed.length - 1]).length;
      const history = parsed
        .slice(0, -1)
        .reduce((s, m) => s + JSON.stringify(m).length, 0);
      return { history, latest };
    }
  } catch {
    /* not JSON — treat whole blob as history */
  }
  return { history: raw.length, latest: 0 };
}

/**
 * Apportion the real prompt size (input + cache) across content components by
 * their character share. Returns undefined when no content was captured.
 */
function composition(
  chatAttrs: Map<string, OtlpAnyValue>,
  toolDefs: string | undefined,
  totalPromptTokens: number
): PromptComposition | undefined {
  const system = str(chatAttrs.get('gen_ai.system_instructions'))?.length ?? 0;
  const { history, latest } = charsOfMessages(str(chatAttrs.get('gen_ai.input.messages')));
  const tools = toolDefs?.length ?? 0;
  const totalChars = system + history + latest + tools;
  if (totalChars === 0 || totalPromptTokens === 0) return undefined;

  const share = (c: number) => Math.round((c / totalChars) * totalPromptTokens);
  return {
    toolDefTokens: share(tools),
    systemTokens: share(system),
    historyTokens: share(history),
    latestTokens: share(latest)
  };
}

// ---- Span classification ---------------------------------------------------

function isAgentSpan(name: string): boolean {
  return name === 'invoke_agent' || name.includes('agent');
}

/**
 * Convert an OTLP trace payload into billable usage events plus tool records.
 *
 * Token accounting bills `chat` spans (one per LLM call). `invoke_agent` spans
 * carry the SAME tokens as an aggregate, so they are NOT billed unless a batch
 * has an agent span with tokens but no chat span (a safety fallback). This
 * avoids double-counting agent turns.
 */
export function normalizeTracePayload(payload: OtlpTracePayload): NormalizeResult {
  const events: RawUsage[] = [];
  const tools: ToolUse[] = [];

  for (const rs of payload.resourceSpans ?? []) {
    for (const ss of rs.scopeSpans ?? []) {
      const spans = ss.spans ?? [];

      const chatSpans: OtlpSpan[] = [];
      const agentSpans: OtlpSpan[] = [];
      const toolSpans: OtlpSpan[] = [];
      for (const sp of spans) {
        const name = (sp.name ?? '').toLowerCase();
        if (name === 'execute_tool') toolSpans.push(sp);
        else if (isAgentSpan(name)) agentSpans.push(sp);
        else chatSpans.push(sp);
      }

      const hasAgentContext = agentSpans.length > 0;

      // Tool-definitions blob (deep mode) lives on the agent span; pick the first.
      const toolDefs = agentSpans
        .map((sp) => str(attrMap(sp).get('gen_ai.tool.definitions')))
        .find(Boolean);

      // Dominant conversation id for backfilling tool records.
      const convIds = [...chatSpans, ...agentSpans]
        .map((sp) => str(attrMap(sp).get('gen_ai.conversation.id')))
        .filter(Boolean) as string[];
      const dominantConv = convIds[0];

      // Bill chat spans (the LLM-call unit).
      let billed = 0;
      for (const sp of chatSpans) {
        const ev = spanToUsage(sp, hasAgentContext, toolDefs);
        if (ev) {
          events.push(ev);
          billed++;
        }
      }
      // Fallback: agent span with tokens but no chat span in this batch.
      if (billed === 0) {
        for (const sp of agentSpans) {
          const ev = spanToUsage(sp, true, toolDefs);
          if (ev) events.push(ev);
        }
      }

      // Tool records.
      for (const sp of toolSpans) {
        const a = attrMap(sp);
        const name = str(a.get('gen_ai.tool.name'));
        if (!name) continue;
        tools.push({
          id: sp.spanId || `${nanoToMs(sp.startTimeUnixNano)}-${name}`,
          ts: nanoToMs(sp.startTimeUnixNano) || Date.now(),
          conversationId: str(a.get('gen_ai.conversation.id')) ?? dominantConv,
          name,
          type: str(a.get('gen_ai.tool.type')) ?? 'function'
        });
      }
    }
  }

  return { events, tools };
}

export function spanToUsage(
  span: OtlpSpan,
  agentContext: boolean,
  toolDefs?: string
): RawUsage | undefined {
  const a = attrMap(span);
  const { input, output, cacheRead, cacheCreation } = tokensOf(a);

  const hasTokens = input + output + cacheRead + cacheCreation > 0;
  if (!hasTokens) return undefined;

  const start = nanoToMs(span.startTimeUnixNano);
  const end = nanoToMs(span.endTimeUnixNano);
  const totalPrompt = input + cacheRead + cacheCreation;

  return {
    id: span.spanId || `${start}-${input}-${output}`,
    ts: start || Date.now(),
    model: modelOf(a),
    inputTokens: input,
    outputTokens: output,
    cacheReadTokens: cacheRead,
    cacheCreationTokens: cacheCreation,
    durationMs: Math.max(0, end - start),
    source: agentContext ? 'agent' : 'chat',
    conversationId: str(a.get('gen_ai.conversation.id')),
    composition: composition(a, toolDefs, totalPrompt)
  };
}
