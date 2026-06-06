import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as http from 'http';
import * as zlib from 'zlib';
import { OtlpReceiver } from '../src/ingest/otlpReceiver';
import type { RawUsage } from '../src/ingest/normalize';
import { CHAT_TRACE } from './fixtures/chatSpan';

const PORT = 41937;

function post(path: string, body: Buffer, headers: Record<string, string>): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port: PORT, path, method: 'POST', headers },
      (res) => {
        res.resume();
        res.on('end', () => resolve(res.statusCode ?? 0));
      }
    );
    req.on('error', reject);
    req.end(body);
  });
}

test('receiver ingests JSON and gzipped JSON traces', async () => {
  const received: RawUsage[] = [];
  const receiver = new OtlpReceiver(PORT, { onUsage: (b) => received.push(...b.events) });
  await receiver.start();

  try {
    const json = Buffer.from(JSON.stringify(CHAT_TRACE), 'utf8');
    let status = await post('/v1/traces', json, { 'Content-Type': 'application/json' });
    assert.equal(status, 200);

    const gz = zlib.gzipSync(json);
    status = await post('/v1/traces', gz, {
      'Content-Type': 'application/json',
      'Content-Encoding': 'gzip'
    });
    assert.equal(status, 200);

    // metrics endpoint is accepted and ignored
    status = await post('/v1/metrics', Buffer.from('{}'), {
      'Content-Type': 'application/json'
    });
    assert.equal(status, 200);

    assert.equal(received.length, 2, 'one event per traces POST');
    assert.equal(received[0].model, 'gpt-5.4');
    assert.equal(received[1].inputTokens, 3000);
  } finally {
    receiver.dispose();
  }
});
