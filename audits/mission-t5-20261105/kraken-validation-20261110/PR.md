# [CODEX] Reject invalid Kraken read quantities and timestamps

Kraken read synchronization accepted overfilled orders, negative trade fields and negative provider timestamps. Reject these records before returning normalized observations. Add regression and valid-boundary coverage, preserving partial/canceled orders, optional market prices, tiny positive quantities, zero rounded trade costs and negative fee rebates.

Scope: two Kraken reader source/test files plus audit evidence. Execution engine and financial configuration unchanged; historical execution/idempotence/risk evidence hash-verified and retained.

Validation: RED22FAIL -> GREEN61PASS on supplemental Node26; targeted ESLint and TypeScript exit0. Actual scoped GitNexus pre-edit impact and detect_changes recorded. Node24/build NOT_TESTED; independent T8 review pending. No exchange qualification, provider call or order. Full evidence: REPORT.md and logs in this directory.

Base949b308. Prepared locally; remote PR creation awaits authorized publication of this local commit. No push/merge/deploy admitted.
