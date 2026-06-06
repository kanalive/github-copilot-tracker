import type { DailyBucket, ModelBucket, UsageEvent, UsageTotals } from '../types';
import { addEvent, emptyTotals } from '../cost/costEngine';

/** Local YYYY-MM-DD key for a timestamp. */
export function localDateKey(ts: number): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function dayBucket(date: string): DailyBucket {
  return { date, ...emptyTotals() };
}

/** Add/subtract whole days from a YYYY-MM-DD key (local). */
function shiftDay(key: string, deltaDays: number): string {
  const [y, m, d] = key.split('-').map(Number);
  const dt = new Date(y, m - 1, d + deltaDays);
  return localDateKey(dt.getTime());
}

function enumerateDays(fromKey: string, toKey: string): string[] {
  const out: string[] = [];
  let cur = fromKey;
  // guard against pathological ranges
  for (let i = 0; i < 800 && cur <= toKey; i++) {
    out.push(cur);
    cur = shiftDay(cur, 1);
  }
  return out;
}

/** Group events into daily buckets keyed by local date, filling empty days. */
export function dailyBuckets(
  events: UsageEvent[],
  fromKey: string,
  toKey: string
): DailyBucket[] {
  const map = new Map<string, DailyBucket>();
  for (const key of enumerateDays(fromKey, toKey)) map.set(key, dayBucket(key));

  for (const e of events) {
    const key = localDateKey(e.ts);
    const b = map.get(key);
    if (b) addEvent(b, e);
  }
  return [...map.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export function totalsForDay(events: UsageEvent[], dayKey: string): UsageTotals {
  const acc = emptyTotals();
  for (const e of events) if (localDateKey(e.ts) === dayKey) addEvent(acc, e);
  return acc;
}

export function todayTotals(events: UsageEvent[], now = Date.now()): UsageTotals {
  return totalsForDay(events, localDateKey(now));
}

export function last7(events: UsageEvent[], now = Date.now()): DailyBucket[] {
  const today = localDateKey(now);
  return dailyBuckets(events, shiftDay(today, -6), today);
}

export function thisMonth(events: UsageEvent[], now = Date.now()): DailyBucket[] {
  const today = localDateKey(now);
  const first = today.slice(0, 8) + '01';
  return dailyBuckets(events, first, today);
}

export function lastMonth(events: UsageEvent[], now = Date.now()): DailyBucket[] {
  const d = new Date(now);
  const firstOfThis = new Date(d.getFullYear(), d.getMonth(), 1);
  const lastOfPrev = new Date(firstOfThis.getTime() - 86400000);
  const firstOfPrev = new Date(lastOfPrev.getFullYear(), lastOfPrev.getMonth(), 1);
  return dailyBuckets(
    events,
    localDateKey(firstOfPrev.getTime()),
    localDateKey(lastOfPrev.getTime())
  );
}

export function trend(events: UsageEvent[], days = 30, now = Date.now()): DailyBucket[] {
  const today = localDateKey(now);
  return dailyBuckets(events, shiftDay(today, -(days - 1)), today);
}

/**
 * Daily series ending today, gaps filled with zero days. Spans at least
 * `minSpanDays` back (so the 7/30/90 ranges always have a full window even with
 * little data) and as far back as the first event for the "all" range, capped at
 * `maxDays`. The UI slices this to the selected range.
 */
export function allDaily(
  events: UsageEvent[],
  now = Date.now(),
  maxDays = 365,
  minSpanDays = 90
): DailyBucket[] {
  const today = localDateKey(now);
  const earliest = events.length ? localDateKey(Math.min(...events.map((e) => e.ts))) : today;
  const minStart = shiftDay(today, -(minSpanDays - 1));
  let from = earliest < minStart ? earliest : minStart;
  const cap = shiftDay(today, -(maxDays - 1));
  if (from < cap) from = cap;
  return dailyBuckets(events, from, today);
}

/** Per-model totals over the given events, sorted by cost descending. */
export function byModel(events: UsageEvent[]): ModelBucket[] {
  const map = new Map<string, ModelBucket>();
  for (const e of events) {
    let b = map.get(e.model);
    if (!b) {
      b = { model: e.model, ...emptyTotals() };
      map.set(e.model, b);
    }
    addEvent(b, e);
  }
  return [...map.values()].sort((a, b) => b.costUsd - a.costUsd);
}

/** Events within the last N days (inclusive of today). */
export function eventsInLastDays(
  events: UsageEvent[],
  days: number,
  now = Date.now()
): UsageEvent[] {
  const cutoff = localDateKey(new Date(now).getTime());
  const from = (() => {
    const [y, m, d] = cutoff.split('-').map(Number);
    return new Date(y, m - 1, d - (days - 1)).getTime();
  })();
  return events.filter((e) => e.ts >= from);
}
