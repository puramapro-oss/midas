const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(
  path.join(__dirname, '..', 'src/app/api/cron/prime-tranches/route.ts'),
  'utf8'
);

let pass = 0, fail = 0;
function assert(cond, label) {
  if (cond) { pass++; console.log('PASS', label); }
  else { fail++; console.log('FAIL', label); }
}

const claimIdx = src.indexOf("const { data: claimed } = await supabase");
assert(claimIdx !== -1, 'atomic claim present');

const claimBlock = src.slice(claimIdx, claimIdx + 300);
assert(claimBlock.includes(".eq('status', 'scheduled')"), 'claim conditioned on status still scheduled');
assert(claimBlock.includes("status: 'processing'"), 'claim transitions to processing state');

const skipIdx = src.indexOf('if (!claimed) {', claimIdx);
assert(skipIdx > claimIdx, 'skip when claim fails (concurrent invocation already claimed)');

const rpcIdx = src.indexOf("supabase.rpc('increment_wallet_balance'", claimIdx);
assert(rpcIdx > skipIdx, 'RPC credit happens AFTER the atomic claim, not before');

const rollbackIdx = src.indexOf("status: 'scheduled'", rpcIdx);
assert(rollbackIdx !== -1, 'rollback to scheduled on RPC failure, allowing retry');

console.log(`# result pass=${pass} fail=${fail}`);
process.exit(fail === 0 ? 0 : 1);
