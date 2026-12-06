import { writeFileSync } from 'node:fs';
process.env.GITNEXUS_HOME = '/private/tmp/midas-t1-node24-20261012.NRxe8k/gitnexus-home';
process.env.GITNEXUS_STORAGE_ROOT = '/private/tmp/midas-t1-node24-20261012.NRxe8k/gitnexus-indexes';
const { LocalBackend } = await import('/Users/matissdornier/.npm/_npx/e46929201c1128dd/node_modules/gitnexus/dist/mcp/local/local-backend.js');
const backend = new LocalBackend();
const report = { at: new Date().toISOString(), results: [], limitation: 'Index 626a02c; direct source/diff review required for newer symbols.' };
try {
  await backend.init();
  report.repos = await backend.callTool('list_repos', {});
  for (const selector of process.argv.slice(2)) {
    const [target, file_path] = selector.split('@');
    const result = await backend.callTool('impact', { repo: 'midas-t1-20261012', target, ...(file_path ? { file_path } : {}), direction: 'upstream' });
    report.results.push({ target, result });
    console.log(JSON.stringify({ target, risk: result.risk, impacted: result.impactedCount, status: result.status, error: result.error }));
  }
} finally {
  writeFileSync(new URL('./impact-' + Date.now() + '.json', import.meta.url), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  await backend.dispose();
}
