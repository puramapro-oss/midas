// Compile only this dependency closure into memory; no installs or source copies to production.
import ts from 'typescript';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const name = `midas-t01-account-test-${Date.now()}`;
const image = 'sha256:af083ef64d0408c8f098ee6f5c364a59b26f36fbc0f3a334a62c5c1d57362e9b';
const app = 'sha256:b9c754fb5c5fbe1ca6217967f33a5285f69512d48c9704be60a208a216165ab3';
const resultPath = path.join(root, 'audits/midas-t1-mt5-demo-scope-20261026/account-native-acl-final-result.json');
if (fs.existsSync(resultPath)) throw new Error('RECEIPT_EXISTS');
function ssh(command, input) {
  const result = spawnSync('ssh', ['-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', '-o', 'ConnectTimeout=10', 'purama-ovh', command],
    { input, encoding: 'utf8', maxBuffer: 4_000_000, timeout: 60000 });
  if (result.status !== 0) throw new Error(result.stderr || result.stdout || `SSH_FAILED status=${result.status} signal=${result.signal} code=${result.error?.code ?? 'none'}`);
  return result.stdout.trim();
}
const modules = {};
function compile(file) {
  file = file.replaceAll('\\', '/');
  if (modules[file]) return;
  const code = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
  }).outputText;
  modules[file] = code;
  for (const [, specifier] of code.matchAll(/require\("([^"\n]+)"\)/g)) {
    if (specifier.startsWith('.') || specifier.startsWith('@/')) {
      const relative = specifier.startsWith('@/') ? `src/${specifier.slice(2)}` : path.posix.join(path.posix.dirname(file), specifier);
      compile(`${relative}.ts`);
    }
  }
}
const entry = 'audits/midas-t1-mt5-demo-scope-20261026/account-isolation-native.ts';
compile(entry);
const migration = fs.readFileSync(path.join(root, 'supabase/migrations/20261026210000_demo_account_isolation.sql'), 'utf8');
const payload = `const modules=${JSON.stringify(modules)},cache={};const path=require('node:path');
function load(file){if(cache[file])return cache[file].exports;const m={exports:{}};cache[file]=m;
const r=s=>s.startsWith('.')?load(path.posix.join(path.posix.dirname(file),s)+'.ts'):s.startsWith('@/')?load('src/'+s.slice(2)+'.ts'):require(s);
new Function('require','module','exports',modules[file])(r,m,m.exports);return m.exports;}
load(${JSON.stringify(entry)}).run(${JSON.stringify(migration)}).then(r=>console.log(JSON.stringify(r))).catch(e=>{console.error(e);process.exitCode=1;});`;
const before = ssh("df -B1 --output=avail / | tail -1");
if (Number(before) < 8 * 1024 ** 3 + 32 * 1024 ** 2) throw new Error('DISK_RESERVE_REQUIRED');
const servicesBefore = ssh("docker ps --format '{{.Names}}|{{.Image}}|{{.Status}}'").split('\n').filter(line => /^purama-midas(\||-(watchdog|live-worker|analysis-worker)\|)/.test(line));
let created = false;
try {
  ssh(`docker run -d --name ${name} --network none --read-only --memory 512m --cpus 1 --log-driver none --security-opt no-new-privileges --tmpfs /tmp:rw,nosuid,nodev,size=256m,mode=1777 --entrypoint /bin/sh ${image} -c 'exec sleep infinity'`);
  created = true;
  ssh(`docker exec --user postgres ${name} initdb -D /tmp/pg -A trust -U postgres --no-locale`);
  ssh(`docker exec --user postgres ${name} pg_ctl -D /tmp/pg -l /tmp/pg.log -w -t 15 -o "-c listen_addresses=127.0.0.1 -c unix_socket_directories=/tmp -c shared_buffers=16MB -c max_connections=20" start`);
  const output = ssh(`docker run --rm -i --network container:${name} --read-only --memory 512m --cpus 0.5 --log-driver none --entrypoint node ${app} -`, payload);
  const result = JSON.parse(output.split('\n').at(-1));
  const after = Number(ssh("df -B1 --output=avail / | tail -1"));
  if (after < 8 * 1024 ** 3) throw new Error('RESERVE_VIOLATED');
  result.fixture = { postgresImage: image, nodeImage: app, network: 'none (shared fixture namespace)', volumes: [], tmpfs: true };
  result.rootAvailableBefore = Number(before); result.rootAvailableAfter = after;
  result.servicesBefore = servicesBefore;
  result.servicesAfter = ssh("docker ps --format '{{.Names}}|{{.Image}}|{{.Status}}'").split('\n').filter(line => /^purama-midas(\||-(watchdog|live-worker|analysis-worker)\|)/.test(line));
  result.timestamp = new Date().toISOString();
  fs.writeFileSync(resultPath, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
} finally { if (created) ssh(`docker rm -f ${name}`); }
