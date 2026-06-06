/** A single normalized Copilot request, derived from one OTel span. */
export interface UsageEvent {
  /** Span id — dedup key. */
  id: string;
  /** Span start time, epoch ms. */
  ts: number;
  /** Model id, e.g. "gpt-4o", "claude-sonnet-4.5". */
  model: string;
  /** Non-cached input tokens. */
  inputTokens: number;
  /** Output (completion) tokens. */
  outputTokens: number;
  /** Cached input tokens that were read back (cheap). */
  cacheReadTokens: number;
  /** Input tokens written to the cache (premium). */
  cacheCreationTokens: number;
  /** Wall-clock duration of the LLM call, ms. */
  durationMs: number;
  /** Which kind of span produced this. */
  source: 'chat' | 'agent';
  /** Copilot conversation/thread id, used to detect history growth. */
  conversationId?: string;
  /**
   * Token-composition estimate for this request's prompt. Present only when
   * Copilot content capture is enabled (deep mode). Token counts are apportioned
   * from the real prompt size by character share of each component.
   */
  composition?: PromptComposition;
  /** Estimated cost in USD (computed by the cost engine). */
  costUsd: number;
}

/** Estimated breakdown of a prompt's tokens (deep mode only). */
export interface PromptComposition {
  /** Tool/MCP schema definitions sent with the request. */
  toolDefTokens: number;
  /** System prompt + custom instructions. */
  systemTokens: number;
  /** Prior conversation turns (everything but the latest message). */
  historyTokens: number;
  /** The latest user message + freshly attached context. */
  latestTokens: number;
}

/** A single tool invocation (from an execute_tool span). */
export interface ToolUse {
  /** Span id — dedup key. */
  id: string;
  ts: number;
  conversationId?: string;
  /** Tool name, e.g. "read_file" or an MCP tool id. */
  name: string;
  /** OTel gen_ai.tool.type — "function" or "extension" (extension ≈ MCP/3rd-party). */
  type: string;
}

/** USD-per-1,000,000-tokens rates for a model. */
export interface ModelRate {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

/** Aggregated totals over an arbitrary set of events. */
export interface UsageTotals {
  requests: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
  /** inputTokens + outputTokens + cacheReadTokens + cacheCreationTokens. */
  totalTokens: number;
  costUsd: number;
  durationMs: number;
}

/** Totals for a single calendar day (local time). */
export interface DailyBucket extends UsageTotals {
  /** ISO date, YYYY-MM-DD (local). */
  date: string;
}

/** Per-model totals across a window. */
export interface ModelBucket extends UsageTotals {
  model: string;
}

/** Cache efficiency analysis. */
export interface CacheInsight {
  /** cacheRead / (input + cacheRead + cacheCreation). */
  hitRate: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
  /** Estimated $ saved vs. paying full input price for the cached reads. */
  savedUsd: number;
  /**
   * Estimated $ that *could* have been saved if non-cached input had been
   * served from cache at typical cache-read rates.
   */
  potentialUsd: number;
}

/** An actionable optimization tip. */
export interface Tip {
  id: string;
  title: string;
  detail: string;
  /** Estimated monthly savings in USD if applied. */
  estMonthlySavingsUsd: number;
  /** Higher = show first. */
  severity: number;
}

/** GitHub quota / credits snapshot. */
export interface QuotaSnapshot {
  used: number;
  limit: number;
  /** ISO date the quota resets. */
  resetDate?: string;
  /** Free text label for unknown / unlimited plans. */
  label?: string;
  fetchedAt: number;
}

/** Diagnostic for why request input is large. */
export interface ContextInsight {
  avgInputTokens: number;
  /** Median input on the first turn of each conversation (baseline upfront context). */
  baselineInputTokens: number;
  /** Median input on later turns (turn ≥ 2) — growth above baseline = history. */
  laterInputTokens: number;
  /** cacheRead ÷ all input-side tokens — high means the big context is cached. */
  cacheHitRate: number;
  /** Distinct tools seen in execute_tool spans. */
  distinctTools: number;
  /** How many of those are extension/MCP-type tools. */
  mcpTools: number;
  /** Token-composition estimate, averaged over events that had it (deep mode). */
  composition?: PromptComposition;
  /** The single most likely driver of large context. */
  primaryCause: 'history' | 'tools' | 'context' | 'cached' | 'none';
}

/** Window selector for the dashboard. */
export type WindowKind = 'today' | 'last7' | 'thisMonth' | 'lastMonth' | 'trend';
export type DisplayUnit = 'tokens' | 'amount';

/** Full payload sent to the webview. */
export interface DashboardData {
  unit: DisplayUnit;
  currency: 'usd' | 'credits';
  generatedAt: number;
  today: UsageTotals;
  thisMonth: DailyBucket[];
  lastMonth: DailyBucket[];
  /** Full daily series (first event → today, capped), sliced by range in the UI. */
  daily: DailyBucket[];
  byModel: ModelBucket[];
  cache: CacheInsight;
  context: ContextInsight;
  tips: Tip[];
  quota?: QuotaSnapshot;
}
