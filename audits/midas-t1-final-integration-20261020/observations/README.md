# Observation integration: differential owner review

**Current update:** a subsequent explicit user mandate authorized local T04/T05
reception. T04 D6/D7 are now corrected in T1; the affected suites pass **31/31**,
with focused lint and TypeScript PASS. See `LOCAL-INTEGRATION.md`. T09's two
contract incompatibilities remain blocked. The following differential record
preserves the initial owner-source results and the original release finding.

**Five prior T04 failures resolved; two new T04 failures and two T09 contract
incompatibilities reproduced. No runtime adoption authorized by this audit.**

Scope: this audit directory only. No product import/edit, provider request, SSH,
credential access, build, install, index rebuild, deployment or commit. Existing
BEA/calendar evidence is retained without repetition.

## Exact deliveries and ownership

| Owner | Current inspected SHA | Differential result |
| --- | --- | --- |
| T1 | `2f604d3` with T05 integrated in `5c81aeb` | Baseline preserved; no product changes here. |
| T02 | `3b48348cca8daf0137448fe46415851cce89661f` | Changes since previously inspected `07a07e9` are documentation only. Six connector and envelope product files are unchanged; their existing 15 tests/build evidence was not repeated. |
| T03 OSIRIS | `7bc49a95c3ecd079ea43ea426a83f5d355ce9468` | Clean worktree and exact R5 release verified in root LOCKS at 19:25 UTC. This proof-only commit follows types/tests `4f0c206`; six committed files and shared FINAL16 handoff verified. Reported 44 tests/build are retained, not rerun. Runtime adoption remains separate. |
| T04 | `4b2cede4d7922a48d2068f28720a0e3db1aad37e` | Clean worktree; new code corrects prior D1–D5 and type compatibility. Exact release remains unresolved: both LOCKS and `.coord/MIDAS-T04-WORLD-INTELLIGENCE-FINAL-20261020.claim/README.md` still designate `17c26e9`, released at 18:10:36 UTC. |
| T09 | `9438a7e1443edd67528f57497136778516793493` | Clean worktree; strict source-review candidate unchanged and still reflects the older T02 schema. |

The current T04 handoff says T1 may adopt after review, but does not resolve the
explicit earlier request to publish the final SHA in LOCKS. This audit takes no
ownership and preserves the coordinator's existing release gate. The existing
shared request is `.coord/handoffs/MIDAS-T1-20261012/REQUEST-T04-T05-FINAL-RELEASE-20261020.md`.

## Tests actually executed

| Qualification | Result | Evidence |
| --- | --- | --- |
| Prior T04 D1–D5 against changed `4b2cede` code | **5 PASS** | `t04-changed-boundaries.tap` |
| New metadata modification time and input ownership | **2 FAIL** | Same TAP, D6/D7 |
| Direct current T02→T04 TypeScript assignment | **PASS**, zero diagnostics | `type-compatibility.json` |
| Current real T02 normalization code → delivered T09 strict schema, NOAA and OpenAlex fixtures | **2 FAIL** | `t02-t09-contract.tap` plus two diagnostic JSON files |
| Total distinct runtime test cases this audit | **9: 5 PASS / 4 FAIL** | Provider I/O mocked and global fetch forbidden. TypeScript is a separate gate, not a runtime test. |

Prior unchanged BEA and T04 positive composition cases were filtered out. T02's
connector test suite was not rerun: the two new tests exercise the cross-owner
composition, using actual normalization code with injected provider-shaped fixtures.
The `live` value inside those fixtures' normalized result does not claim live
provider access. All imported owner code is pinned against its exact Git blobs
before execution (`source-pins.json`, `t02-t09-source-pins.json`).

## Resolved defects

- D1: opposite polarities sharing source identity now remain visible.
- D2: changed blocking/risk metadata is no longer discarded as an identical copy.
- D3: synthetic observations remain marked and unusable for real reviewed context.
- D4: effective/expiry/modification and provenance fields are retained; expired
  alerts are not usable as current observations.
- D5: `blocking` must be a strict boolean.
- T02→T04 types now accept the actual redistribution and confidence-basis enums
  without unsafe casts.

## Remaining demonstrated issues

**D6 — modification chronology.** `osiris-safety.ts:29` parses `modifiedAt` but does
not compare it with reception or the injected clock. A record received October 20
with a modification date of October 22 remains `usable:true`. A future scheduled
effective or expiry date can be valid; a claimed already-observed modification
after reception is a distinct invalid chronology and must be rejected or marked
unusable. Evidence: the D6 assertion fails on that exact case.

**D7 — caller data frozen.** `compileWorldIntelligence` assigns
`const observation = evidence.source.observation` to its returned source row.
Its final recursive freeze therefore freezes the caller's original metadata and
`missingFields` array. This contradicts the pure-boundary claim and can interfere
with consumers reusing their own observation object. Clone projected metadata,
including its nested array, before freezing the report. Evidence: D7 observes the
input switch from mutable to frozen after the call.

Neither new defect creates an order authority: T04 still returns an explicitly
non-executable analysis. The observations remain outside production in this audit.

**T09 schema is behind the delivered producer.** Current T02 NOAA output is rejected
for `effective_at`, `expires_at`, `modified_at`, and
`confidence.basis=local_heuristic_uncalibrated`. OpenAlex is additionally rejected
by both source enums and `redistribution=permitted`. The strict schema correctly
fails closed. Its owner must update the versioned profile and source-review
projection; deleting fields, changing `additionalProperties` globally or coercing
confidence would lose evidence rather than repair the integration.

## Exact potential adoption set

T04, after D6/D7 corrections, a verified final SHA release and narrow retest:

- `src/lib/intelligence/world/contracts.ts`
- `src/lib/intelligence/world/osiris-boundary.ts`
- `src/lib/intelligence/world/osiris-safety.ts`
- `src/lib/intelligence/world/world-contradictions.ts`
- `src/lib/intelligence/world/world-intelligence.ts`
- Their two tests and README as supporting provenance.

T02, as separately owned unchanged connector definitions, only after consumer
contract acceptance and a coordinated integration choice:

- `src/lib/osiris/global-observation-contract.ts`
- `src/lib/osiris/global-observation-interface.ts`
- `src/lib/osiris/global-observation.ts`
- `src/lib/osiris/observation-revisions.ts`
- Their two tests. Existing T1 read transport must be reconciled, not overwritten.

T09's existing `continuation-20261020/global-source.schema.json` and
`source-context.ts` are candidate audit contracts, not an already adopted runtime
service. The owner must deliver a compatible version that preserves lifecycle,
uncertainty, licenses, rights, status and historical availability before the chain
T02→T09→T04 can be declared qualified. No whole-branch merge is proposed.

Do not create a second normalizer, scheduler, risk engine, memory store or seventh
agent. An eventual optional context/report must remain independent of protective
closing, stop management and reconciliation. No source-review flag authorizes
SATYA/PRAMANA approval, ONE ID/VAJRA permission or a financial action.

## Remaining coordination

`COORDINATION-REQUEST.md` consolidates D6/D7, final-SHA release and T09 schema
adoption. It is prepared for the parent coordinator; transmission or acceptance
is not presumed. These are owner code/coordination actions, not requests for a
user key, financial consent or additional spend.

No corrective patch, build or deployment is claimed by this audit.

## Independent T03 World History delivery

`t03-readonly-verification.json` records the exact separate OSIRIS worktree, its
six committed file hashes, its root LOCKS R5 release and FINAL16 transmission.
Since `0a177ac`, the only product delta is public declarations and their strict
compile-time consumer; `7bc49a95` itself changes documentation only. The owner
reports 44/44 tests, 10,000 observations queried in 90.045 ms, strict TypeScript,
format, translations, package boundaries and Vite build PASS. Those gates were
not repeated by T1 and are not included in this audit's nine runtime cases.

This delivery is `DONE_LOCAL / INTEGRATION_READY / GLOBAL_BLOCKED`: external
source authority, canonical IAO/archive wiring, shared graph maintenance,
browser/runtime verification, integration and deployment remain their owners'
responsibility. Its release does not release MIDAS T04 or repair T09's schema.
