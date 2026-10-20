# T1 differential qualification of T04 world intelligence

Result: **2 isolated composition checks PASS, 5 required-behavior checks FAIL;
direct T02→T04 TypeScript compatibility FAIL.** No producer, runtime, financial
state or existing validated BEA/calendar implementation changed.

This audit reuses the calendar and public-source evidence already sealed in the
T1 `234e77b` candidate lineage. No public-provider request, authentication test,
SSH, build, existing 13-test T04 suite or prior BEA test was repeated.

## Exact owner deliveries

| Owner | Delivery inspected | State and scope |
| --- | --- | --- |
| T04 world intelligence | `17c26e9cf1c96ee8128e3d91515c5dfc6448375d` | Clean owner worktree. LOCKS marks its claim released at 18:10:36 UTC and handoff permits T1 adoption after review. |
| T02 global sources | `07a07e9c4041a96b118cabb81d9501542bec44b5`, interface `9bc651c` | Read-only current types and envelope; no connector called. |
| T09 integration | `9438a7e1443edd67528f57497136778516793493` | Read-only `source-review/1` contract, normalization and finalization report. Candidate not adopted into runtime. |
| T1 | `877371a4058aa26de3dcfba7595ebf5ddbebc97a`, candidate lineage `234e77b` | Existing BEA and financial protections preserved. |

Four exact T04 source blobs are compared with `git show` before dynamic import;
SHA-256 pins are in `source-pins.json`. Only this new audit directory is written.
T04 worktree remained clean after tests.

## Findings

| ID | Result | Reproduction and consequence |
| --- | --- | --- |
| Composition A | PASS | A real-public-fixture-derived BEA date, with explicitly partial coverage and pending verification, produces `insufficient_data`, `HOLD`, zero intents and unusable reviewed evidence. This is an isolated mapping fixture, not a new production adapter or a SATYA receipt. |
| Composition B | PASS | The existing T04 projection/report still declares `orderAuthority:none`, `executable:false`, and zero intents. No tested defect creates a financial authority. |
| D1 | FAIL | Two records with the same source/digest/domain/subject/metric/window/time but opposite polarities are silently deduplicated. The contradiction disappears. A same-digest conflicting interpretation must be rejected or preserved explicitly, not chosen by lexical record ID. |
| D2 | FAIL | The same semantic key with changed `event.blocking:true` is also discarded. Actual result: `risk.score=0`, `blockingEvidenceIds=[]`. The overall report remains HOLD because duplicate evidence degrades it; this is a loss of risk evidence, **not a proven live-order bypass**. |
| D3 | FAIL | `adaptOsirisObservation` drops `synthetic:true`. With injected fixture review flags, the resulting report labels its source `usable:true`; the fact that the input was simulated is unrecoverable downstream. The sparse fixture still produces HOLD overall. |
| D4 | FAIL — current-alert acceptance criterion | T02 supplies `effective_at`, `expires_at`, and `modified_at`, but the T04 input type/projection omits them. An alert expired before `policy.now` is projected as currently usable according to observed-time freshness. Historical observations can remain useful; the defect is the lost lifecycle information and inability to distinguish historical context from an active alert. |
| D5 | FAIL | The untyped input boundary accepts an event with no required `blocking` boolean. With otherwise complete fixtures it can return REVIEW for an unclassified high-severity event. REVIEW is still non-executable; the contract must reject the missing classification instead of treating it as false. |
| T02→T04 type contract | FAIL | TS2345/TS2322: T02 admits redistribution `permitted` and confidence basis `local_heuristic_uncalibrated`; T04's duplicated input type does not. A cast would hide actual incompatibility and is not a fix. |

The five failing assertions represent three immediate implementation groups
(deduplication, loss of observation lifecycle/simulation metadata, and missing
strict boolean validation), plus a producer/consumer type contract mismatch.
None is presented as a trading test.

## Proofs and reproducibility

`t04-differential.tap`: seven new tests, two PASS and five FAIL, Node v24.21.0,
172.1 ms in the recorded run. Network access is explicitly replaced by a throwing
fixture in the harness. The tests assert desired behavior; failures are retained
as failures rather than relabeled passing regression reproductions.

```sh
/private/tmp/midas-t1-node24-20261012.NRxe8k/node-v24.21.0-darwin-arm64/bin/node \
  --experimental-strip-types --test --test-reporter=tap \
  audits/midas-t1-blocker-resolution-20261020/calendar/t04-differential.test.mjs
```

`type-compatibility.json` records three actual TypeScript diagnostics. Its check
creates a virtual source file in memory and reads the delivered owner modules;
no deliberately failing `.ts` file is added to the product compilation:

```sh
/private/tmp/midas-t1-node24-20261012.NRxe8k/node-v24.21.0-darwin-arm64/bin/node \
  audits/midas-t1-blocker-resolution-20261020/calendar/check-type-compatibility.mjs
```

Both commands intentionally exit nonzero while their respective defects remain.

## Integration decision

**No new T04 runtime import is qualified by this audit.** The useful next integration
is one optional, non-executable review context using the existing components:

T02 public observations → T09 `source-review/1` provenance/rights/chronology review →
T04 world report → an optional T1 diagnostic view of the six existing agents.

Do not create a second normalizer, risk engine, scheduler, memory service or agent.
T09 already preserves `SYNTHETIC`, `STALE`, conflicts, `UNKNOWN_AT_AS_OF` and explicit
unverified authority/rights. Mapping those review records into T04 must preserve the
flags rather than mark them `SATYA_PRAMANA_verified` or construct fresh observations.
The existing risk, protective closing and reconciliation paths must not depend on
this world report.

Candidate file-level adoption, **only after the owner corrections and retest**:

- `src/lib/intelligence/world/contracts.ts`
- `src/lib/intelligence/world/world-intelligence.ts`
- `src/lib/intelligence/world/world-contradictions.ts`
- `src/lib/intelligence/world/osiris-boundary.ts`
- The corresponding `world-intelligence.test.ts` and README as provenance.

Do not merge the entire T04 branch: its parent includes a separate T02 delivery and
unrelated baseline state. Do not import the T09 audit candidate as a purported
already-authorized runtime API. Rights, SATYA evidence, ONE ID/VAJRA and consumer
adoption remain explicit independent prerequisites.

## Remaining owner action

`OWNER-REQUEST.md` gives exact affected symbols and acceptance tests for T04/T02/T09.
No product fix has been made or claimed tested by this audit, because the assigned
scope permits reports and isolated tests only. The coordinating T1 agent can deliver
that request through its existing owner channel. No user secret, new key, financial
approval, risk increase or human provider action is required to resolve these code
and contract issues.
