# OVH capacity closure — 2026-10-20

## Verdict

- **PASS — bounded capacity envelope:** `/` has `11,702,865,920` bytes free. The conservative peak budget is `2,380,764,073` bytes and the minimum operating reserve is `8,589,934,592` bytes. The total pre-build requirement is therefore `10,970,698,665` bytes, leaving `732,167,255` bytes above the reserve at the calculated peak. The formal additional requirement is `0` bytes.
- **BLOCKED — exact candidate certification and deployment:** the final candidate SHA and image digest are still `null`. The PASS applies only if release staging, cache growth, build and final image remain at or below the measured `2,300,588,032`-byte envelope. FINAL16 must freeze the candidate and either accept that bound or replace it with a monitored build measurement. This report authorizes neither a build nor a deployment.
- **NO DELETE:** no image or cache record has both exact attribution and a fresh owner release proving it unnecessary to the pending build, backup and rollback paths. No volume, database, secret, container, image, cache, service, consent, financial protection or order was changed.

## Exact capacity calculation

All figures are bytes; no decimal/binary unit conversion is hidden in the decision.

| Component | Bytes | Basis |
|---|---:|---|
| Release staging + build + final image | `2,300,588,032` | measured between the pre-build free-space sample (`9,548,812,288`) and final build sample (`7,248,224,256`) for the latest completed OVH pipeline |
| One additional fresh backup | `1,495,977` | exact size of verified backup `20261020T174322Z` |
| Rollback writable layers | `36,864` | current four-service writable-layer total; rollback reuses retained release/image |
| Runtime log allowance | `78,643,200` | full configured local-driver caps: app `3 x 10 MiB`, three workers `3 x 5 MiB` |
| **Peak incremental use** | **`2,380,764,073`** | sum above |
| Minimum operating reserve | `8,589,934,592` | strict `8 GiB` deployment floor retained after peak |
| **Required free before build** | **`10,970,698,665`** | peak plus reserve |
| Current free | `11,702,865,920` | fresh `df -B1 /` |
| Projected free at peak | `9,322,101,847` | current free minus peak |
| **Headroom above reserve** | **`732,167,255`** | projected peak free minus reserve |

The rollback itself needs no new release or image download: the current production image, which becomes the rollback target for a future deployment, is retained as `sha256:a348a758059fd5825c6bc58ca87981372a515cd29b74afb04ceb710f0c1ca91f`. The older official rollback `sha256:e1a3692d273bf3c9e71f6c27ed872e37ac217c612453d62f3eb39b8d2fa0f5c2` is also retained. Container metadata and deployment receipts are small but not independently bounded; they fit inside the `732,167,255`-byte headroom, not inside the protected `8 GiB` reserve.

For a safer **additional 2 GiB contingency above the protected reserve**, the exact shortage is `1,415,316,393` bytes (`2,147,483,648 - 732,167,255`). The safest mitigation is storage extension; a practical allocation of at least `4 GiB` avoids depending on mixed-owner cache deletion. This contingency is a recommendation, not a newly invented deployment gate.

## Fresh host evidence

At `2026-10-20T20:25:43Z`:

```text
df -B1 /
/dev/sda1 206900281344 195180638208 11702865920 95% /

docker system df
Images        134  100  45.88GB  40.19GB (87%)
Containers    128   11  111MB    101.8MB (91%)
Local Volumes  19   17  55.72GB  153.3MB (0%)
Build Cache   328    0  18.57GB  12.92GB
```

The four MIDAS services are `running`, `healthy`, restart count `0`, and use the exact protected production image:

- `purama-midas`
- `purama-midas-watchdog`
- `purama-midas-live-worker`
- `purama-midas-analysis-worker`

Their combined writable layer is `36,864` bytes. The verified backup remains `/opt/purama/apps/midas/backups/20261020T174322Z`; all five plaintext and five encrypted checksums were already validated in the preceding cleanup evidence. No new backup was created by this read-only capacity audit.

## Images and cache: ownership decision

Protected without exception:

- current production / next rollback `sha256:a348a758059fd5825c6bc58ca87981372a515cd29b74afb04ceb710f0c1ca91f`;
- older official rollback `sha256:e1a3692d273bf3c9e71f6c27ed872e37ac217c612453d62f3eb39b8d2fa0f5c2`;
- every image referenced by an active or stopped container;
- recent MIDAS BuildKit records needed by the pending build, including `slvnm7zj8gapet5t7l5khf43j`, `gi4cif7gztsjbs6oleskpk6ym`, `zl44g2y2eeg5a54s77e2o0mfu`, `kjzw2k7ubk9p47whai06xzllh`, `vrzwo4ye782hngy4gy58y8de4`, `o3wzxa0g7jki38ernqafwypct` and `1snir942k7acg5b9dc4m16dtk`.

Potentially releasable, but **not currently approved**:

- thirteen older unreferenced MIDAS images, approximately `2.503GB` unique, each still paired with a release directory: MIDAS T1 and FINAL16 must name the exact releases no longer eligible for rollback;
- two legacy unreferenced SUTRA images, approximately `287.6MB` unique: SUTRA T01 must release exact IDs `sha256:f108e59b03d0ab32f36c931bc5dd9d6e68f2eb97e1fe6f58037c065d1af63ede` and `sha256:7a932ecfc82fbea00f2b379ff57d092748ead5324ec389d873f1254e5afc7cca`;
- eighteen unreferenced images belonging to SATYA, VIDA-LANGUE, MOKSHA, NIDRA, PRAKRITI, AKASHA-AI, KARMA, RAKSHA, SANCHITA, SEVA, PURUSHA, RAKSHAK and a Node base tag: each release owner must provide an exact full-ID allowlist;
- `12.92GB` of BuildKit data labelled reclaimable: records are mixed-owner and do not reliably encode project ownership, so FINAL16 infrastructure and every affected build owner must provide exact cache record IDs. Age and Docker's `reclaimable` label are insufficient.

The formal capacity envelope already passes, so deletion is not needed to satisfy the `8 GiB` reserve. If FINAL16 chooses the recommended 2 GiB contingency, targeted owner-approved deletion must yield at least `1,415,316,393` bytes as confirmed by a post-delete `df -B1 /`; otherwise extend storage by at least that many usable bytes, preferably at least `4 GiB` provisioned capacity.

## Human decisions remaining

1. **FINAL16 / MIDAS T1:** freeze the exact candidate SHA and digest, then accept the measured `2,300,588,032`-byte build envelope or authorize a monitored build to replace it.
2. **FINAL16 infrastructure:** decide whether the formal `8 GiB` reserve is sufficient or require the recommended extra 2 GiB contingency. This audit does not silently strengthen the canonical gate.
3. **MIDAS T1 + FINAL16:** designate which of the thirteen old MIDAS release/image pairs cease to be rollback candidates, using full IDs.
4. **SUTRA T01 and each other application owner:** explicitly release exact image IDs; absence of a container reference is not approval.
5. **Affected build owners + FINAL16 infrastructure:** provide an exact cache-record allowlist before any targeted BuildKit deletion.
6. **FINAL16 coordinator:** issue a separate deployment ACK naming UTC window, candidate SHA, digest, four services and migration only after all non-capacity gates pass.

Overall result: **PASS_CAPACITY_ENVELOPE / BLOCKED_FINAL_CANDIDATE / NO_DEPLOYMENT**.
