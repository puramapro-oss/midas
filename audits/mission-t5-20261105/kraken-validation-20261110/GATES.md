# Kraken validation delta — 2026-11-10

Owner: T5; private worktree mission-t5-robots-20261105; parent 949b308.
Historical reprise-20261110 evidence immutable. No provider calls, orders, account settings, install or deployment.

- [ ] G1: Targeted source admission plus exact-source GitNexus impact completed before edit; no substitute (manual).
- [ ] G2: Regression tests reject overfill, negative trade and negative timestamps, with valid boundary controls.
  CHECK: node --experimental-strip-types --experimental-test-module-mocks --import ./test/register-test-loader.mjs --test src/lib/brokers/kraken/readonly-connector.test.ts src/lib/brokers/kraken/readonly-lifecycle.test.ts
  EXPECT: fail 0
- [ ] G3: Existing execution idempotence and risk evidence reused if unchanged; targeted rerun only if admitted (manual).
- [ ] G4: Scoped lint and typecheck on Node24, execution transcript pinned (manual).
- [ ] G5: Final GitNexus plus Git/import/diff impact reviewed, isolated local commit and PR material prepared (manual).
- [ ] G6: Independent T8 receipt requested for exact frozen SHA; no QA PASS presumed (manual).
- [ ] G7: Build remains explicit NOT_TESTED until capacity/runtime admission; no global certification inferred (manual).

Runnable gate is also recorded as direct command evidence; no automatic Unlazy approval fabricated.

Observed: G1 met (ADMISSION.json and impact logs). G2 met locally on Node26: RED22FAIL/39PASS, GREEN61PASS. G3 unchanged-source reuse verified by unchanged-execution.json; historical 179 distinct cases, no fresh execution qualification. G4 pending Node24; supplemental Node26 lint/types exit0. G5 detect_changes executed, commit/PR preparation in progress. G6 pending frozen SHA request. G7 remains NOT_TESTED (T1 excludes builds). Checkboxes intentionally do not imply automated or global approval.
