import { writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { LocalBackend } from '/Users/matissdornier/.npm/_npx/5e786f48223a616c/node_modules/gitnexus/dist/mcp/local/local-backend.js';
const root = 'audits/midas-t1-final-integration-20261020/execution';
const old = execFileSync('git', ['show', '2f604d3:deploy/ovh/supervision-core.mjs'], { encoding: 'utf8' });
const targets = [...old.matchAll(/(?:export )?(?:async )?function (\w+)/g)].map(match => match[1]);
const backend = new LocalBackend();
await backend.init();
try {
  const results = [];
  for (const target of targets) {
    const impact = await backend.callTool('impact', { repo: 'midas-t1-metaapi-20261020', target, file_path: 'deploy/ovh/supervision-core.mjs', direction: 'upstream' });
    results.push({ target, impact });
    console.log(JSON.stringify({ target, risk: impact.risk ?? 'UNKNOWN', summary: impact.summary ?? null, error: impact.error ?? null }));
  }
  writeFileSync(`${root}/t06-preimport-impact.json`, JSON.stringify({ recordedAt: new Date().toISOString(), indexNotRebuilt: true, results }, null, 2) + '\n');
} finally { await backend.dispose(); }
