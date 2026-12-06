# Proposed owner coordination — T04 / T02 / T09

Prepared by the T1 audit subtask; delivery/receipt is not presumed.

Target T04: `17c26e9cf1c96ee8128e3d91515c5dfc6448375d`.
Source T02: `07a07e9c4041a96b118cabb81d9501542bec44b5`.
Review contract T09: `9438a7e1443edd67528f57497136778516793493`.

1. **T04 `semanticEvidenceKey` and deduplication in `compileWorldIntelligence`:**
   only drop records when their reviewed content and risk context are identical.
   For equal source/digest identity but differing polarity or event classification,
   reject the inconsistency or retain both with an explicit conflict and HOLD.
   Do not choose by lexical ID. Acceptance: D1/D2 either retain the contradiction and
   blocker or explicitly reject the input. Current test fixtures demonstrate lost data.

2. **T04 `adaptOsirisObservation` and `OsirisObservationInput`, coordinated with T02/T09:**
   reuse the delivered producer type or a genuinely compatible versioned profile.
   Preserve or conservatively reject synthetic status, source state, effective/expiry/
   modification timestamps, missing metadata and usage-rights provenance. Do not
   silently coerce `local_heuristic_uncalibrated` into source-asserted confidence.
   No automatic rights/SATYA promotion based on provider or license strings.
   Acceptance: D3 cannot mark synthetic evidence as usable real context; D4 must
   preserve expired-alert status or reject active-current use. Add a distinct
   historical-context path if desired rather than erase the lifecycle metadata.
   Direct T02→T04 TypeScript check must pass without `as` coercion.

3. **T04 `validateEvidence`:**
   validate `typeof evidence.event.blocking === 'boolean'` and required event fields
   at runtime. A missing field is not `false`. Acceptance: D5 throws a fixed
   validation error; valid false and true remain accepted and preserve semantics.

4. **T09 integration owner:**
   review the corrected mapping from `source-review/1` to the T04 report before
   adoption. Retain T09's `SYNTHETIC`, `STALE`, `CONFLICT`, `UNKNOWN_AT_AS_OF`, missing
   license/publication and unverified-authority indicators. Existing review output
   must not be cast into a verified financial signal or used to manufacture a
   service grant.

Return a precise corrected commit, narrow test results and file-level adoption
permission. The existing BEA calendar, independent risk controls, live execution,
consents and provider credentials are outside this request.
