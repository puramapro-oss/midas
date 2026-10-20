# OVH disk and Docker cache continuation — 2026-10-20

## Verdict

- **PASS — documented numeric pre-build floor:** at `2026-10-20T20:12:58Z`, `/` has `11,703,140,352` bytes available. The deployment plan requires at least `8,589,934,592` bytes before build, leaving an exact surplus of `3,113,205,760` bytes (`2.899 GiB`).
- **BLOCKED — complete deployment-capacity certification:** the same plan requires the runtime reserve to be maintained, while the final plan says “plus agreed runtime margin”. No numeric margin is recorded, the exact candidate image is not built, its digest is `null`, and the peak temporary storage of that build is therefore not measured. The additional requirement is `max(0, agreed_runtime_margin - 3,113,205,760)` bytes; it cannot be reduced to a safe number until FINAL16/OVH states the margin.
- **NO DELETE:** no cache or image met all three conditions simultaneously: exact attribution, owner release, and proof that it is unnecessary to the next build/backup/rollback. No `prune`, `--force`, container, volume, database, secret, restart or deployment was used.

## Fresh measurements

Final read-only commands:

```text
df -B1 /
/dev/sda1 206900281344 195180363776 11703140352 95% /

df -h /
/dev/sda1 193G 182G 11G 95% /

docker system df
Images        134  100  45.88GB  40.19GB (87%)
Containers    128   11  111MB    101.8MB (91%)
Local Volumes  19   17  55.72GB  153.3MB (0%)
Build Cache   328    0  18.57GB  12.92GB
```

The difference from the first cleanup's final free space is only normal measurement drift (`-286,720` bytes), not a cleanup action.

## BuildKit analysis

`docker builder du --verbose` reports:

- `328` records, `18.57GB` total;
- `12.92GB` private, the amount shown as reclaimable by `docker system df`;
- `5.656GB` shared with retained image content;
- no active `docker build` or `docker buildx` client at final inspection.

“Reclaimable” is not equivalent to owner-approved or unnecessary. The cache is mixed across applications and records do not contain a reliable project/owner identity. It also contains recent MIDAS layers last used five hours before the audit, including approximately `1.174GB` for `npm ci`, `738.6MB` for the npm cache mount, `390.7MB` for the Next production build and the current runtime-copy layers. Removing those records before the pending exact-candidate build would discard useful inputs and could increase its transient disk/network demand. Older large entries include two `1.564GB` `node_modules` copy layers used four and six days ago and SUTRA/FFmpeg layers; their ownership and future use are not released.

Therefore neither a global BuildKit prune nor deletion by age is authorized. A safe targeted cache deletion needs an owner-produced list of exact cache record IDs after the final candidate build strategy is fixed.

## Remaining image analysis

Fresh inventory uses full image IDs and all active and stopped container image IDs:

- `134` image IDs total;
- `100` referenced by at least one active or stopped container;
- `34` not referenced by a container: `14` MIDAS, `2` SUTRA and `18` other/base images.

MIDAS:

- Current production is protected: `sha256:a348a758059fd5825c6bc58ca87981372a515cd29b74afb04ceb710f0c1ca91f`, referenced by all four active services.
- Official rollback is protected: `sha256:e1a3692d273bf3c9e71f6c27ed872e37ac217c612453d62f3eb39b8d2fa0f5c2` (`813580358398ad2aea348d655d3ad9e9401e8010`).
- The other 13 unreferenced MIDAS tags each still have an exact release directory under `/opt/purama/apps/midas/releases/<tag>`. Their combined unique image size is approximately `2.503GB`; directory retention makes them operational release references, not automatically disposable images. MIDAS/FINAL16 must identify which releases cease to be rollback candidates before their exact full IDs can be removed.
- Both MIDAS-staging images remain referenced by stopped containers and are protected by the no-container-change boundary.

SUTRA:

- all `30/30` `purama/sutra-candidate:*` image IDs are referenced by active or stopped containers;
- two legacy `purama/sutra:35c137fc0bc0-9d0c6671*` images are not container-referenced but have no SUTRA owner release; together their reported unique size is approximately `287.6MB`;
- no SUTRA image was removed.

Other applications:

- `18` unreferenced image IDs belong to SATYA, VIDA-LANGUE, MOKSHA, NIDRA, PRAKRITI, AKASHA-AI, KARMA, RAKSHA, SANCHITA, SEVA, PURUSHA, RAKSHAK and a Node base tag;
- they are outside MIDAS ownership and have no current owner ACK for deletion.

## Backup and rollback safeguards

The retained backup `/opt/purama/apps/midas/backups/20261020T174322Z` was checked read-only: `5/5` plaintext entries pass `SHA256SUMS` and `5/5` encrypted `.cms` entries pass `ENCRYPTED_SHA256SUMS`. The production and rollback image IDs above remain present. This audit does not claim that the backup is fresh enough for a later deployment; the deployment plan still requires a fresh pre-deployment backup and offsite recovery verification.

## Owner approvals required

1. **FINAL16/OVH deployment owner:** state the numeric runtime reserve and the accepted peak-space budget for the exact candidate build. Until then, only the bare 8 GiB floor is PASS.
2. **MIDAS T1 release owner + FINAL16:** designate the exact retained rollback set among the 13 older unreferenced MIDAS release tags. Approval must name full image IDs; the official rollback remains mandatory.
3. **SUTRA T01 OVH owner:** release exact legacy SUTRA IDs, and separately decide the stopped-container retention policy. This mission cannot remove containers.
4. **Individual application release owners:** release exact IDs for the 18 SATYA/VIDA-LANGUE/MOKSHA/NIDRA/PRAKRITI/AKASHA-AI/KARMA/RAKSHA/SANCHITA/SEVA/PURUSHA/RAKSHAK/base images.
5. **FINAL16 infrastructure plus every affected build owner:** provide an exact BuildKit cache-ID allowlist after confirming no pending build, rollback, or reproducibility dependency. A size/age filter is insufficient.

## Final service control

At `2026-10-20T20:12:58Z`, the four MIDAS services are `running`, `healthy`, restart count `0`, all on the protected production image:

- `purama-midas`
- `purama-midas-watchdog`
- `purama-midas-live-worker`
- `purama-midas-analysis-worker`

Seven other running containers remain unchanged: Kong, Auth, PostgreSQL, Realtime and Valkey are healthy; PostgREST and Traefik are running without a configured Docker health status. No service was restarted or redeployed.
