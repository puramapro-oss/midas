import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const subjects = new Set([
  'tests/midasquota/build-guard.cjs',
  'src/lib/brokers/reconciliation.ts',
]);

// These opt-in reproductions inspect committed objects, never another owner's WIP.
// No default to HEAD: every execution must identify its subject explicitly.
export function committedSource(subject) {
  const sha = process.env.MIDAS_QA_SOURCE_SHA;
  if (!/^[a-f0-9]{40}$/.test(sha ?? '')) {
    throw new Error('MIDAS_QA_SOURCE_SHA must identify one full commit SHA');
  }
  if (!subjects.has(subject)) throw new Error('Subject is outside the QA allowlist');
  const git = (...args) => execFileSync('git', args, {
    cwd: root, encoding: 'utf8', maxBuffer: 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (git('cat-file', '-t', sha).trim() !== 'commit') {
    throw new Error('MIDAS_QA_SOURCE_SHA is not a commit');
  }
  return {
    sha,
    subject,
    blob: git('rev-parse', `${sha}:${subject}`).trim(),
    source: git('show', `${sha}:${subject}`),
  };
}
