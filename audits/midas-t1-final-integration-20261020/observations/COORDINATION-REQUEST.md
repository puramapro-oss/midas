# T1 → T04 and T09: narrow final observation request

Prepared, not presumed delivered or accepted. Preserve all current financial
controls and existing provider/calendar integrations.

## T04

Inspected candidate: `4b2cede4d7922a48d2068f28720a0e3db1aad37e`.
Previous five failing assertions now pass, and T02→T04 direct types compile.

Two new delta defects require correction in the owner namespace:

1. `validateOsirisObservation` / `observationUsabilityReasons`: enforce modification
   chronology against source reception and policy time. The current contract parses
   but accepts a modification two days after it was received. Future scheduled
   effective/expiry dates remain separately supported.
2. `compileWorldIntelligence`: project a detached copy of `source.observation` and
   `missingFields`; freezing the returned report must not freeze the caller's input.

Acceptance tests are D6/D7 in `t04-changed-boundaries.test.mjs`. Return the corrected
commit and explicitly record its final release/adoption permission in LOCKS or the
existing owner claim. The claim currently names only `17c26e9`; the existing T1
release request is unchanged. No T1 takeover of a possibly active owner is assumed.

## T09

Current candidate: `9438a7e1443edd67528f57497136778516793493`.
Producer T02: `3b48348cca8daf0137448fe46415851cce89661f` (product unchanged since
`07a07e9`; no provider suite repetition required just for its documentation commits).

Update and version the strict producer profile and review projection to accept:

- nullable `effective_at`, `expires_at`, `modified_at` with honest chronology;
- `local_heuristic_uncalibrated` confidence, without relabeling it source-asserted;
- OpenAlex source ID and `permitted` redistribution while retaining per-record
  content licenses and explicit unverified use rights;
- synthetic/stale/conflict/unknown-at-as-of flags and all existing authority gates.

The two composition failures are captured in `t02-t09-contract.tap` and diagnostic
JSON. Keep strict validation and fixed error states. Do not drop new fields or
relax all additional properties to make the contract pass. Return a precise
compatible SHA, tests and the authorized optional consumer integration scope.

No provider calls, key changes, financial approvals or deployment are requested.
