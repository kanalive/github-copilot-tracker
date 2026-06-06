import * as fs from 'fs';
import * as path from 'path';
import type { ToolUse, UsageEvent } from '../types';

/**
 * Append-only JSONL store for usage events (`events.jsonl`) and tool-call
 * records (`tools.jsonl`). Dedups by span id, both in memory and on append.
 */
export class UsageStore {
  private readonly dir: string;
  private readonly file: string;
  private readonly toolsFile: string;
  private events: UsageEvent[] = [];
  private tools: ToolUse[] = [];
  private ids = new Set<string>();
  private toolIds = new Set<string>();
  private listeners: Array<() => void> = [];
  private lastMtimeMs = 0;
  private lastToolsMtimeMs = 0;

  constructor(storageDir: string) {
    this.dir = storageDir;
    this.file = path.join(storageDir, 'events.jsonl');
    this.toolsFile = path.join(storageDir, 'tools.jsonl');
  }

  /** Re-read files if another window has appended since last load. */
  reloadIfChanged(): boolean {
    try {
      const eMtime = fs.existsSync(this.file) ? fs.statSync(this.file).mtimeMs : 0;
      const tMtime = fs.existsSync(this.toolsFile) ? fs.statSync(this.toolsFile).mtimeMs : 0;
      if (eMtime === this.lastMtimeMs && tMtime === this.lastToolsMtimeMs) return false;
      this.load();
      this.emit();
      return true;
    } catch {
      return false;
    }
  }

  load(): void {
    this.events = readJsonl<UsageEvent>(this.file, (e) => !!e?.id);
    this.tools = readJsonl<ToolUse>(this.toolsFile, (t) => !!t?.id);
    this.ids = new Set(this.events.map((e) => e.id));
    this.toolIds = new Set(this.tools.map((t) => t.id));
    this.events.sort((a, b) => a.ts - b.ts);
    this.tools.sort((a, b) => a.ts - b.ts);
    this.lastMtimeMs = mtimeOf(this.file);
    this.lastToolsMtimeMs = mtimeOf(this.toolsFile);
  }

  /** Add events, skipping ids already seen. Returns number actually added. */
  add(incoming: UsageEvent[]): number {
    const fresh = incoming.filter((e) => e && e.id && !this.ids.has(e.id));
    if (fresh.length === 0) return 0;
    this.append(this.file, fresh);
    for (const e of fresh) {
      this.ids.add(e.id);
      this.events.push(e);
    }
    this.events.sort((a, b) => a.ts - b.ts);
    this.lastMtimeMs = mtimeOf(this.file);
    this.emit();
    return fresh.length;
  }

  /** Add tool records, skipping ids already seen. Returns number added. */
  addTools(incoming: ToolUse[]): number {
    const fresh = incoming.filter((t) => t && t.id && !this.toolIds.has(t.id));
    if (fresh.length === 0) return 0;
    this.append(this.toolsFile, fresh);
    for (const t of fresh) {
      this.toolIds.add(t.id);
      this.tools.push(t);
    }
    this.tools.sort((a, b) => a.ts - b.ts);
    this.lastToolsMtimeMs = mtimeOf(this.toolsFile);
    this.emit();
    return fresh.length;
  }

  all(): UsageEvent[] {
    return this.events;
  }

  allTools(): ToolUse[] {
    return this.tools;
  }

  count(): number {
    return this.events.length;
  }

  exportJson(): string {
    return JSON.stringify({ events: this.events, tools: this.tools }, null, 2);
  }

  clear(): void {
    this.events = [];
    this.tools = [];
    this.ids.clear();
    this.toolIds.clear();
    for (const f of [this.file, this.toolsFile]) if (fs.existsSync(f)) fs.rmSync(f);
    this.emit();
  }

  onChange(listener: () => void): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }

  private append(file: string, rows: object[]): void {
    if (!fs.existsSync(this.dir)) fs.mkdirSync(this.dir, { recursive: true });
    fs.appendFileSync(file, rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  }

  private emit(): void {
    for (const l of this.listeners) l();
  }
}

function mtimeOf(file: string): number {
  try {
    return fs.existsSync(file) ? fs.statSync(file).mtimeMs : 0;
  } catch {
    return 0;
  }
}

function readJsonl<T>(file: string, valid: (x: T) => boolean): T[] {
  if (!fs.existsSync(file)) return [];
  const out: T[] = [];
  const seen = new Set<string>();
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const x = JSON.parse(trimmed) as T & { id?: string };
      if (valid(x) && x.id && !seen.has(x.id)) {
        seen.add(x.id);
        out.push(x);
      }
    } catch {
      /* skip malformed line */
    }
  }
  return out;
}
