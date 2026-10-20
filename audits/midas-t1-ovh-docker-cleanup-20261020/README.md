# OVH Docker cleanup — 2026-10-20

## Verdict

- Safe scoped cleanup: **PASS**.
- Additional 10 GB target: **BLOCKED** after 4,465,979,392 bytes (4.466 GB / 4.159 GiB) were actually released.
- Service continuity: **PASS**; the same 11 containers remained running, with unchanged container/image identities and start times, and restart count 0.
- Four MIDAS services: **PASS**; all remained `running` and `healthy`.

No container, Docker volume, database, Supabase resource, secret, environment file, build cache, service, deployment, or rollback asset was modified. No prune, forced image removal, restart, or deployment was performed.

## Disk evidence

| Measurement | Before | After | Delta |
| --- | ---: | ---: | ---: |
| `/` available bytes (`df -B1 /`) | 7,237,488,640 | 11,703,468,032 | +4,465,979,392 |
| `/` human-readable (`df -h /`) | 6.8G available, 97% used | 11G available, 95% used | +4.159 GiB |
| Docker images | 165 total / 100 active | 134 total / 100 active | -31 images |
| Docker image size | 50.48 GB | 45.88 GB | -4.60 GB reported size |

Final `docker system df` also reported 18.57 GB of build cache, including 12.92 GB marked reclaimable. It was not touched because the authorization concerned individually verified images, not build cache. Docker's aggregate “reclaimable” image estimate increased after deletion because it accounts for shared layers; filesystem free bytes above are the authoritative released-space measurement.

## Safety classification

Every MIDAS, MIDAS-staging, MIDAS probe, and SUTRA image was resolved to its full `sha256:` ID and classified using all of the following, not merely date or tag:

1. image references from every running and stopped container;
2. production and rollback image IDs and tags;
3. Compose, promotion, rollback, and operational references, while excluding `.env*` files;
4. available image and backup archives;
5. active ownership reservations in root and coordination locks.

The initial focus set contained 80 images: 49 protected and 31 independently removable. Immediately before each removal, the image was rechecked for container and operational references. Twenty-eight single-tag IDs and three multi-tag IDs were removed individually, without `--force`. All 31 removals succeeded; none failed or were skipped. The complete exact-ID list is in `deleted-images.txt`.

Protected production and rollback images were rechecked after cleanup:

- MIDAS production: `sha256:a348a758059fd5825c6bc58ca87981372a515cd29b74afb04ceb710f0c1ca91f` (`purama-midas:f630067fcbf7a4e51aa8a111da992094e26216e5`)
- MIDAS rollback: `sha256:e1a3692d273bf3c9e71f6c27ed872e37ac217c612453d62f3eb39b8d2fa0f5c2` (`purama-midas:813580358398ad2aea348d655d3ad9e9401e8010`)
- SUTRA production: `sha256:a6f8c93...` (`ab935...`)
- SUTRA rollback: `sha256:d1c8e9...` (`86d04...`)

The full SUTRA IDs were verified on the host but are abbreviated here because none was deleted and the authoritative runtime/rollback records remain on the host.

## Backups and rollback

The latest MIDAS backup was `/opt/purama/apps/midas/backups/20261020T174322Z` (1,495,977 bytes):

- `sha256sum -c SHA256SUMS`: 5/5 plaintext artifacts OK;
- `sha256sum -c ENCRYPTED_SHA256SUMS`: 5/5 encrypted `.cms` artifacts OK;
- pre-existing committed offsite proof `audits/midas-t1-global-finalization-20261020/backup-offsite.json`: PASS for 5 encrypted artifacts, ciphertext verification and decryption verification, with no plaintext written and no private key transferred.

MIDAS staging image archives, the SUTRA candidate context archive, and existing backup archives were inventoried and left untouched.

## Runtime health after cleanup

The four MIDAS services remained healthy with restart count 0 and the protected production image:

- `purama-midas`
- `purama-midas-analysis-worker`
- `purama-midas-live-worker`
- `purama-midas-watchdog`

The other seven active services also retained their exact container IDs, image IDs, start times, and restart count 0. Supabase auth, database, and Kong remained healthy; Valkey and Supabase Realtime remained healthy. Services without a configured Docker health check remained running.

## Exact blocker to the 10 GB target

No additional in-scope image can be safely deleted under the current authorization:

- every remaining SUTRA candidate image is referenced by a stopped container, and some are additionally referenced by Compose or rollback records;
- remaining MIDAS images are production, rollback, staging/watchdog, or operationally referenced historical builds;
- images belonging to other applications and Docker build cache were outside the authorized deletion scope;
- touching stopped containers is explicitly forbidden by the mission.

Further cleanup therefore requires an explicit decision from FINAL16 and the relevant service owners to retire specific stopped-container references, or a separate authorization for individually audited other-application images/build cache. Volumes and databases must remain excluded.

