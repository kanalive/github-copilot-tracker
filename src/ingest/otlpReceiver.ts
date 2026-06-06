import * as http from 'http';
import * as zlib from 'zlib';
import { decodeTraceBody } from './otlpDecode';
import { normalizeTracePayload, type NormalizeResult } from './normalize';

export interface ReceiverHandlers {
  onUsage: (batch: NormalizeResult) => void;
  onLog?: (msg: string) => void;
  onError?: (err: Error) => void;
}

export interface ReceiverStatus {
  listening: boolean;
  /** Set when the port was already taken (another window owns the receiver). */
  portInUse: boolean;
  requestCount: number;
  traceRequestCount: number;
  lastRequestAt?: number;
  lastEventAt?: number;
  lastError?: string;
}

/**
 * Local OTLP/HTTP receiver. Copilot's OTel exporter posts trace/metric exports
 * here; we decode traces into usage events and hand them to `onUsage`.
 */
export class OtlpReceiver {
  private server?: http.Server;
  private status: ReceiverStatus = {
    listening: false,
    portInUse: false,
    requestCount: 0,
    traceRequestCount: 0
  };

  constructor(
    private readonly port: number,
    private readonly handlers: ReceiverHandlers
  ) {}

  get endpoint(): string {
    return `http://127.0.0.1:${this.port}`;
  }

  getStatus(): ReceiverStatus {
    return { ...this.status };
  }

  /**
   * Try to bind. Resolves true if we own the port, false if it's already in use
   * (another window of this extension owns it — we run read-only). Rejects only
   * on unexpected errors.
   */
  start(): Promise<boolean> {
    return new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => this.handle(req, res));
      server.on('error', (err: NodeJS.ErrnoException) => {
        if (err.code === 'EADDRINUSE') {
          this.status.portInUse = true;
          this.status.lastError = `port ${this.port} already in use`;
          this.handlers.onLog?.(
            `Port ${this.port} already in use — another window owns the receiver. ` +
              `Running in read-only mode (shared usage data is still shown).`
          );
          resolve(false);
          return;
        }
        this.status.lastError = err.message;
        this.handlers.onError?.(err);
        reject(err);
      });
      server.listen(this.port, '127.0.0.1', () => {
        this.status.listening = true;
        this.handlers.onLog?.(`OTLP receiver listening on ${this.endpoint}`);
        resolve(true);
      });
      this.server = server;
    });
  }

  dispose(): void {
    this.server?.close();
    this.server = undefined;
    this.status.listening = false;
  }

  private handle(req: http.IncomingMessage, res: http.ServerResponse): void {
    const url = req.url ?? '';
    if (req.method !== 'POST') {
      res.writeHead(405).end();
      return;
    }

    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c as Buffer));
    req.on('end', () => {
      const respond = () => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{}');
      };

      this.status.requestCount++;
      this.status.lastRequestAt = Date.now();
      const ct = (req.headers['content-type'] ?? '').toString();
      const enc = (req.headers['content-encoding'] ?? '').toString().toLowerCase();
      this.handlers.onLog?.(
        `POST ${url} (${ct || 'no-ct'}${enc ? `, ${enc}` : ''}, ${Buffer.concat(chunks).length}B)`
      );

      try {
        // Only metrics/logs endpoints are skipped; everything else is tried as a trace
        // so we're robust to path differences across Copilot versions.
        if (url.includes('/v1/metrics') || url.includes('/v1/logs')) {
          respond();
          return;
        }
        this.status.traceRequestCount++;

        let body = Buffer.concat(chunks);
        if (enc.includes('gzip')) body = zlib.gunzipSync(body);
        else if (enc.includes('deflate')) body = zlib.inflateSync(body);

        const payload = decodeTraceBody(body, req.headers['content-type']);
        const batch = normalizeTracePayload(payload);
        const spanCount = (payload.resourceSpans ?? [])
          .flatMap((rs) => rs.scopeSpans ?? [])
          .flatMap((ss) => ss.spans ?? []).length;

        if (batch.events.length || batch.tools.length) {
          if (batch.events.length) this.status.lastEventAt = Date.now();
          this.handlers.onUsage(batch);
          this.handlers.onLog?.(
            `  → ${batch.events.length} usage event(s), ${batch.tools.length} tool call(s) from ${spanCount} span(s)`
          );
        } else if (spanCount > 0) {
          this.handlers.onLog?.(
            `  → ${spanCount} span(s) but none carried token usage (not an LLM call?)`
          );
        }
        respond();
      } catch (err) {
        this.status.lastError = (err as Error).message;
        this.handlers.onLog?.(`  → decode error: ${(err as Error).message}`);
        this.handlers.onError?.(err as Error);
        respond();
      }
    });
    req.on('error', (err) => this.handlers.onError?.(err));
  }
}
