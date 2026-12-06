// Resolves the MIDAS proof runtime without changing the parent environment.
// Other PURAMA projects keep whatever `node` their own PATH selects.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const HTTPS_ARGUMENTS = 'tests/midasquota/local-https.mjs';

function versionOf(bin) {
  const result = spawnSync(bin, ['-p', 'process.versions.node'], { encoding: 'utf8' });
  if (result.status !== 0) return '';
  return result.stdout.trim();
}

export function resolveNode24() {
  if (process.versions.node.split('.')[0] === '24') {
    return { bin: process.execPath, version: process.versions.node };
  }
  const candidates = [];
  if (process.env.MIDAS_NODE24) candidates.push(process.env.MIDAS_NODE24);
  candidates.push('/opt/homebrew/opt/node@24/bin/node', '/usr/local/opt/node@24/bin/node');
  for (const bin of candidates) {
    if (!bin || !bin.startsWith('/') || /\s/.test(bin) || !existsSync(bin)) continue;
    const version = versionOf(bin);
    if (version.split('.')[0] === '24') return { bin, version };
  }
  throw new Error('MIDAS proof requires Node 24. Set MIDAS_NODE24 to an absolute Node 24 binary, or install the keg-only node@24 formula. The process PATH is left unchanged.');
}

export function officialHttpsCommand(bin = resolveNode24().bin) {
  if (typeof bin !== 'string' || !bin.startsWith('/') || /\s/.test(bin)) {
    throw new Error('The Node 24 binary path must be absolute and must not contain spaces');
  }
  return `${bin} ${HTTPS_ARGUMENTS}`;
}

export function isOfficialProductionCommand(command) {
  try {
    return command === officialHttpsCommand();
  } catch {
    return false;
  }
}

export function relaunchIfNotNode24() {
  if (process.versions.node.split('.')[0] === '24') return false;
  const { bin, version } = resolveNode24();
  process.stderr.write(`MIDAS_NODE24_RELAUNCH ${version} ${bin}\n`);
  const child = spawn(bin, process.argv.slice(1), { stdio: 'inherit' });
  for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => child.kill(signal));
  child.on('exit', (code, signal) => { process.exit(code ?? (signal ? 1 : 0)); });
  return true;
}
