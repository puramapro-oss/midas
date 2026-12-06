// Test-only HTTP encoding bridge. Every Redis command/Lua script executes on
// real, disposable Valkey; no lock, TTL, transaction or rate-limit emulation.
import assert from 'node:assert/strict';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import path from 'node:path';
import { assertFreePorts } from './backend.mjs';

const exec = promisify(execFile);
export async function startValkey(directory, workingDirectory) {
  assert.ok(path.isAbsolute(directory ?? ''), 'Verified local Valkey directory required');
  await assertFreePorts([5644]);
  const env = { PATH: '/usr/bin:/bin' };
  const server = path.join(directory, 'valkey-server');
  const cli = path.join(directory, 'valkey-cli');
  const version = (await exec(server, ['--version'], { env })).stdout.trim();
  assert.match(version, /v=8\.1\.10\b/);
  const child = spawn(server, ['--bind', '127.0.0.1', '--port', '5644', '--save', '', '--appendonly', 'no', '--protected-mode', 'yes', '--dir', workingDirectory], { env, stdio: 'ignore' });
  const command = async args => {
    assert.ok(Array.isArray(args) && args.length && args.length < 1000);
    const { stdout } = await exec(cli, ['-h', '127.0.0.1', '-p', '5644', '--json', ...args.map(String)], { env, timeout: 10000, maxBuffer: 2 * 1024 * 1024 });
    // valkey-cli uses error:"..." for RESP errors, not valid JSON.
    if (stdout.startsWith('error:')) throw new Error(stdout.slice(6).trim());
    return JSON.parse(stdout);
  };
  async function stop() {
    if (child.exitCode === null && child.signalCode === null) { const exited = once(child, 'exit'); child.kill('SIGTERM'); await exited; }
  }
  try {
    let ready = false;
    for (let retry = 0; retry < 100; retry++) {
      try { ready = await command(['PING']) === 'PONG'; } catch { /* bounded readiness */ }
      if (ready) break;
      if (child.exitCode !== null) throw new Error('Local Valkey exited');
      await delay(50);
    }
    assert.equal(ready, true);
  } catch (error) { await stop(); throw error; }
  const stats = { commands: 0, errors: [], rejectedRequests: 0 };
  const allowed = new Set(['get', 'set', 'del', 'exists', 'incr', 'incrby', 'expire', 'pexpire', 'ttl', 'pttl', 'eval', 'evalsha', 'script', 'ping', 'mget', 'mset', 'time', 'zincrby']);
  async function handle(request, response) {
    if (request.method !== 'POST' || request.headers.authorization !== 'Bearer local-proof-synthetic-not-a-credential') { response.writeHead(403).end(); return; }
    try {
      let body = ''; for await (const chunk of request) { body += chunk; assert.ok(body.length < 2 * 1024 * 1024); }
      const pipeline = request.url === '/redis/pipeline';
      assert.ok(pipeline || request.url === '/redis');
      const parsed = JSON.parse(body); const commands = pipeline ? parsed : [parsed];
      assert.ok(Array.isArray(commands) && commands.length <= 100);
      const encode = value => Array.isArray(value) ? value.map(encode) : typeof value === 'string' && value !== 'OK' ? Buffer.from(value).toString('base64') : value;
      const results = [];
      for (const args of commands) {
        assert.ok(Array.isArray(args) && allowed.has(String(args[0]).toLowerCase()), 'Redis command outside local contract');
        stats.commands++;
        try { const result = await command(args); results.push({ result: request.headers['upstash-encoding'] === 'base64' ? encode(result) : result }); }
        catch (error) { stats.errors.push({ command: String(args[0]), message: error.message }); results.push({ error: error.message }); }
      }
      response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(pipeline ? results : results[0]));
    } catch { stats.rejectedRequests++; response.writeHead(400).end(JSON.stringify({ error: 'Invalid local Redis request' })); }
  }
  return { stop, command, handle, stats, version };
}
