import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

// Holds/drops a real response only AFTER the application completed it. Never
// supplies a successful business response or changes browser cancellation.
export function responseBarrier() {
  let armed;
  const observations = [];
  const requests = [];
  return {
    observations,
    requests,
    arm(method, pathname, mode = 'hold') {
      assert.equal(armed, undefined, 'One local barrier at a time');
      assert.ok(['GET', 'POST'].includes(method));
      assert.ok(pathname.startsWith('/api/paper/trades') || pathname === '/api/backtest/run');
      assert.ok(['hold', 'drop'].includes(mode));
      let ready, release;
      const held = new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('Real response barrier capture timeout')), 15000);
        ready = value => { clearTimeout(timeout); resolve(value); };
      });
      const released = new Promise(resolve => { release = resolve; });
      const entry = { method, pathname, mode, held, released, ready, release };
      armed = entry;
      return { held, release };
    },
    intercept(request, response, upstream, headers) {
      if ((request.url === '/api/backtest/run' || request.url.startsWith('/api/paper/trades')) && request.method === 'POST') requests.push({ path: request.url, method: request.method, at: new Date().toISOString() });
      if (!armed || request.method !== armed.method || request.url !== armed.pathname) return false;
      const entry = armed; armed = undefined;
      const chunks = []; let size = 0;
      upstream.on('data', chunk => { size += chunk.length; assert.ok(size < 5 * 1024 * 1024); chunks.push(chunk); });
      upstream.on('end', async () => {
        const body = Buffer.concat(chunks);
        const record = { method: entry.method, path: entry.pathname, status: upstream.statusCode,
          mode: entry.mode, outcome: 'HELD', bytes: body.length, capturedAt: new Date().toISOString(),
          bodySha256: createHash('sha256').update(body).digest('hex') };
        observations.push(record); entry.ready({ status: upstream.statusCode, body: JSON.parse(body.toString('utf8')) });
        if (entry.mode === 'drop') {
          // Deliver the real status and only a prefix, then sever the body.
          // Dropping before headers lets browsers transparently retry a POST,
          // which does not exercise the application's uncertain-result UI.
          record.outcome = 'TRUNCATED_AFTER_APPLICATION_RESPONSE';
          response.writeHead(upstream.statusCode, { ...headers, 'content-length': body.length });
          response.write(body.subarray(0, 1));
          setTimeout(() => response.destroy(), 50);
          return;
        }
        await entry.released;
        record.releasedAt = new Date().toISOString();
        if (response.destroyed) { record.outcome = 'CANCELLED_BEFORE_DELIVERY'; return; }
        response.writeHead(upstream.statusCode, headers); response.end(body);
        record.outcome = 'DELIVERED_AFTER_RELEASE';
      });
      return true;
    },
  };
}
