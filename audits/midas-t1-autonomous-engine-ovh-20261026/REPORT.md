# MIDAS autonomous engine OVH qualification — 2026-10-26

## Verdict

`PASS_DEPLOYED / BLOCKED_DEMO_ACCOUNT / NOT_TESTED_24X7_SOAK`

The exact candidate was deployed to the four authorized MIDAS services at
`2026-10-26T18:35:28Z`. No migration, financial order, provider write, account
creation, limit change or protection change was performed.

## Exact candidate and rollback

- Source commit: `6356c2b9478bc730523c72c98f6a9f53a164e825`.
- Candidate image: `sha256:b9c754fb5c5fbe1ca6217967f33a5285f69512d48c9704be60a208a216165ab3`.
- Immutable archive SHA-256:
  `e7f678a69a9b7920ca2abc6ca87d18e0deaab2208d40c0068f09ea22a47f7926`.
- Rollback source: `a0cb6abf18f863d7ef9c72e4649973aebff36099`.
- Rollback image: `sha256:c187ea3ddb3cfcbd5ff6393bf9d06b94cf207c339ab0a494d0d6f69049f0407f`.
- Candidate source and BuildKit state were placed on
  `/srv/purama-data`; no image, volume, backup or cache was deleted.

The source manifest contains 3,813 files and the package manifest 277 files.
The image was built from the exact staged source and its revision label matches
the commit. Candidate Node.js is `24.22.0`; worker syntax, the three live-worker
heartbeat regressions, a read-only/no-network app smoke and Compose rendering
all pass. The exact-commit application gates reused from the source report are
310/310 live-engine, 49/49 paper, 95/95 targeted integration, 6/6 workers,
typecheck, lint and the production build with 184/184 pages.

The image archive was loaded into the host Docker image store during
qualification because the auxiliary Docker daemon shared the host containerd
image namespace. This consumed about 111 MB on `/`; it did not recreate,
restart or retag any service. The final qualification was rerun directly on the
loaded immutable image and passed.

## Production state

The baseline below was captured at `2026-10-26T17:58:29Z`. The independent
postflight at `2026-10-26T18:35:51Z` then proved:

- active production is the candidate source/image above; the exact rollback
  image remains present;
- `app`, `watchdog`, `live-worker`, `analysis-worker`: 4/4 running and healthy,
  restart count `0`;
- `https://midas.purama.dev/` and `/api/status`: HTTP 200 with TLS validation;
- candidate live reconciliation: 3 observed successful cycles, latest HTTP 200
  at `2026-10-26T18:35:38.629Z`;
- four migration registrations and required objects: exact; migrations run: 0;
- `/` free: 8,726,155,264 bytes, above the 8 GiB contractual reserve by
  136,220,672 bytes;
- `LIVE_TRADING_ENABLED=false`, `NIYAMA_LIVE_EXECUTION=DENIED`, D2 `A`;
- orders sent: 0.

The backup `20261026T140009Z` was rechecked read-only: five plaintext-manifest
entries and five encrypted-manifest entries pass. The isolated restore V3
receipt remains byte-identical with SHA-256
`209cf1fc17425f25d3d3b81de179ff7e4d9679c45352c1a8d47a999288b5bb35`.

## Provider qualification

The authorized MetaApi catalogue contains one account only: configured Vantage
MT4 `VantageMarkets-Live 6`, `REAL`, deployed and connected. No distinct demo
account is already available. No account was created.

The real account read-only check passed account information, EURUSD
specification and current price (HTTP 200). `tradeAllowed=true`,
`investorMode=false`, trade mode `FULL`, SL/TP capability declared, finite stop
and freeze levels, quote age 777 ms. These observations do not prove a broker
order lifecycle. Trade endpoint calls: 0.

Full simulated paths for analysis, sizing, risk, idempotency, stale quotes,
network faults, rejected/unknown orders, reconciliation, reconnection, worker
restart and kill-switch are covered by the exact-commit tests above. External
open/modify/close/native-SLTP proof remains `NOT_TESTED`: it requires an
existing distinct demo account authorized for a bounded lifecycle. A real
account must not be substituted.

## Supervision boundary

Restart policies and healthchecks are configured for all four services. The
deployed candidate proves point-in-time health, successful reconciliation and a
fresh heartbeat. A 24-hour soak on the exact candidate remains `NOT_TESTED`,
not `PASS`.

## Exact deployment gate

The proposal is
`MIDAS-AUTONOMOUS-ENGINE-DEPLOYMENT-PROPOSAL.txt`, 899 bytes, SHA-256
`34727302661de9f5ba3857f58613603d68c00b98920db616510cfd483c1ebd81`.
It covers only the four services, no build and no migration, during
`2026-10-26T18:30:00Z/2026-10-26T19:15:00Z`.

Required owner acknowledgement, exactly:

`MIDAS_AUTONOMOUS_ENGINE_RELEASE_ACK=APPROVED; identity=Matiss Dornier; proposal_sha256=34727302661de9f5ba3857f58613603d68c00b98920db616510cfd483c1ebd81; window_utc=2026-10-26T18:30:00Z/2026-10-26T19:15:00Z`

The ACK was recorded exactly once in the bounded claim. One attempt was refused
before mutation due to a vault/Compose guard-source mismatch. Two attempts
reached postflight and restored the exact rollback after strict receipt parsing
failures. Regression tests cover both defects. The final attempt passed; the
remote receipt SHA-256 is
`7ca11ba31fe99579f0662344497eda3de204731ccb61cb9c5cf96a249b0d30f5`.

Post-deployment MetaApi inventory remained read-only: one connected deployed
Vantage MT4 account, type `REAL`, and no distinct authorized demo account.
Trade endpoint calls: 0. Broker open/modify/close/native-SLTP proof and the
24-hour candidate soak remain outside this deployment proof.
