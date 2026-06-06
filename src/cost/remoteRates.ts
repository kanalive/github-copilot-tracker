import * as fs from 'fs';
import * as path from 'path';
import * as https from 'https';
import type { ModelRate } from '../types';

interface CachedCard {
  fetchedAt: number;
  url: string;
  models: Record<string, Partial<ModelRate>>;
}

export interface UpdateResult {
  ok: boolean;
  count: number;
  error?: string;
}

const RATE_FIELDS = ['input', 'output', 'cacheRead', 'cacheWrite'] as const;

/** Validate + sanitize a fetched rate card into a clean override map. */
export function parseRateCard(json: unknown): Record<string, Partial<ModelRate>> {
  const root = json as { models?: unknown } | undefined;
  const models =
    root && typeof root === 'object' && root.models && typeof root.models === 'object'
      ? (root.models as Record<string, unknown>)
      : ((json as Record<string, unknown>) ?? {});

  const out: Record<string, Partial<ModelRate>> = {};
  for (const [key, raw] of Object.entries(models)) {
    if (!raw || typeof raw !== 'object') continue;
    const entry: Partial<ModelRate> = {};
    for (const f of RATE_FIELDS) {
      const v = (raw as Record<string, unknown>)[f];
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0) entry[f] = v;
    }
    if (Object.keys(entry).length) out[key] = entry;
  }
  return out;
}

function httpGet(url: string, redirects = 3): Promise<string> {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      { headers: { 'User-Agent': 'copilot-usage-tracker', Accept: 'application/json' } },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400 && res.headers.location && redirects > 0) {
          res.resume();
          const next = new URL(res.headers.location, url).toString();
          httpGet(next, redirects - 1).then(resolve, reject);
          return;
        }
        if (status !== 200) {
          res.resume();
          reject(new Error(`HTTP ${status}`));
          return;
        }
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c as Buffer));
        res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      }
    );
    req.on('error', reject);
    req.setTimeout(10_000, () => req.destroy(new Error('timeout')));
  });
}

/**
 * Fetches a remote rate card (e.g. a raw GitHub JSON file) and caches it locally
 * so it survives restarts and offline launches. Returns sanitized overrides that
 * sit ABOVE the built-in rates but BELOW the user's local overrides.
 */
export class RemoteRates {
  private readonly file: string;
  private state: CachedCard = { fetchedAt: 0, url: '', models: {} };

  constructor(storageDir: string) {
    this.file = path.join(storageDir, 'remote-rates.json');
  }

  load(): void {
    try {
      if (fs.existsSync(this.file)) {
        this.state = JSON.parse(fs.readFileSync(this.file, 'utf8')) as CachedCard;
      }
    } catch {
      /* ignore corrupt cache */
    }
  }

  get models(): Record<string, Partial<ModelRate>> {
    return this.state.models ?? {};
  }
  get lastFetched(): number {
    return this.state.fetchedAt;
  }
  get cachedUrl(): string {
    return this.state.url;
  }
  get count(): number {
    return Object.keys(this.models).length;
  }

  /** True if the cache is older than maxAgeMs or was fetched from a different url. */
  needsUpdate(url: string, maxAgeMs: number): boolean {
    return this.state.url !== url || Date.now() - this.state.fetchedAt > maxAgeMs;
  }

  async update(url: string): Promise<UpdateResult> {
    try {
      const text = await httpGet(url);
      const models = parseRateCard(JSON.parse(text));
      if (Object.keys(models).length === 0) {
        return { ok: false, count: 0, error: 'no valid model rates in card' };
      }
      this.state = { fetchedAt: Date.now(), url, models };
      try {
        fs.writeFileSync(this.file, JSON.stringify(this.state), 'utf8');
      } catch {
        /* cache write best-effort */
      }
      return { ok: true, count: this.count };
    } catch (e) {
      return { ok: false, count: 0, error: (e as Error).message };
    }
  }
}
