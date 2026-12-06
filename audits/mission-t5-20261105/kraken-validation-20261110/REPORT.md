# Kraken read validation — local delta

Parent: 949b308243f3465f0319bd70a4cc9ed896826766. Owner and targeted admission: ADMISSION.json (T1 canonical lock entries). Two source files changed; no execution/configuration/provider changes.

The reader now rejects nonpositive/nonfinite order amounts, negative/nonfinite or overfilled quantities, supplied nonpositive/nonfinite order prices, nonpositive/nonfinite trade amounts/prices, negative/nonfinite trade costs, and negative/unsafe/future timestamps. Valid partial and canceled orders, absent market price, tiny positive quantities, epoch zero, current skew boundary, zero rounded cost and negative fee rebates remain covered. No financial threshold or order creation was added.

## Actual local checks

Node v26.0.0 is supplemental; required Node24 is absent. No dependency installation or provider I/O.

- RED before fix: 61 cases, 39 pass, 22 fail, exit1 (red-node26.log).
- GREEN after fix: 61 cases, 61 pass, 0 fail/skip, exit0 (green-node26.log). Includes reader and readonly lifecycle.
- Targeted ESLint: exit0, no diagnostics (lint-node26.log).
- TypeScript --noEmit --incremental false: exit0, no diagnostics (types-node26.log).
- Existing execution engine, receipt, reconciliation, dependency manifests and test configuration hashes unchanged (unchanged-execution.json). Historical 179 distinct application cases and T8 exact-parent QA are retained, not rerun or represented as current provider/DB qualification.

Commands:
```
node --experimental-strip-types --experimental-test-module-mocks --import ./test/register-test-loader.mjs --test src/lib/brokers/kraken/readonly-connector.test.ts src/lib/brokers/kraken/readonly-lifecycle.test.ts
node node_modules/eslint/bin/eslint.js src/lib/brokers/kraken/readonly-connector.ts src/lib/brokers/kraken/readonly-connector.test.ts
node node_modules/typescript/bin/tsc --noEmit --incremental false
```

## Impact and limits

Existing Git/import snapshot pinned exact parent; real private GitNexus index from ten exact source/import/test blobs, 46,604 source bytes. Tested guard: timeout120s, aggregate128MiB budget with96MiB watchdog/32MiB reserve, hard32MiB per file. Completed12.675s, peak15,128,643 bytes (index.log). Registry and database private; no shared index modification.

Pre-edit impacts: normalizeOrder LOW (syncOrders), normalizeTrade LOW (syncHistory); assertTimestamp CRITICAL (normalizers and syncPositions, five affected processes). CRITICAL warning sent before source edit. External snapshot coverage UNKNOWN.

detect_changes executed against the real worktree and baseline private index (detect-before-commit.json): MEDIUM, four touched symbols, two affected processes. Its baseline line mapping reports mapProviderError for the shifted assertTimestamp hunk; exact Git diff confirms mapProviderError unchanged and assertTimestamp changed. This mapping limitation is explicit; the separate pre-edit assertTimestamp impact covers that method. Tests and documentation outside the indexed symbol graph remain reviewed by Git diff, not certified by the graph.

Build and Node24 runtime qualification NOT_TESTED: runtime unavailable and T1 excludes builds/installs under current disk constraints. Real exchange/account, SQL, backtests and global certification not established by this delta. T8 independent exact-SHA review to be requested after local commit. Local PR material only; push/merge/deploy excluded. Historical reprise-20261110 remains immutable.
