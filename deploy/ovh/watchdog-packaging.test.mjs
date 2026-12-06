import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { posix } from 'node:path';

test('the final image explicitly contains every relative import of its three workers', () => {
  const dockerfile = readFileSync(new URL('../../Dockerfile', import.meta.url), 'utf8');
  const copies = new Map([...dockerfile.matchAll(
    /^COPY --from=builder --chown=nextjs:nodejs \/workspace\/source\/(\S+\.mjs) (\/app\/\S+\.mjs)$/gm,
  )].map(([, source, target]) => [target, source]));
  const pending = ['/app/watchdog.mjs', '/app/live-worker.mjs', '/app/analysis-worker.mjs'];
  const visited = new Set();
  while (pending.length) {
    const target = pending.pop();
    if (visited.has(target)) continue;
    visited.add(target);
    const source = copies.get(target);
    assert.ok(source, `Runtime module is not copied into the image: ${target}`);
    const code = readFileSync(new URL(`../../${source}`, import.meta.url), 'utf8');
    for (const [, dependency] of code.matchAll(/(?:from\s*|import\s*)['"](\.[^'"]+)['"]/g)) {
      pending.push(posix.resolve(posix.dirname(target), dependency));
    }
  }
  assert.ok(visited.has('/app/watchdog-probe.mjs'));
  assert.ok(visited.has('/app/watchdog-supervision.mjs'));
  assert.ok(visited.has('/app/supervision-core.mjs'));
});
