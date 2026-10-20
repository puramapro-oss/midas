# T1 — post-stage capacity owner allowlist

Status: `PASS_OWNER_ALLOWLIST_NO_DELETION` at `2026-10-20T23:51:16Z`.

The exact deletion order is recorded in `owner-allowlist.json`. The four old
MIDAS-only staging snapshots total 503,144,842 logical bytes and 536,965,120
allocated bytes. Fresh T1 inspection and independent T08 inspection found no
container mount/image, Docker image tag/revision, symlink or process reference.
Each source snapshot matches the corresponding pinned Git commit under an
`rsync --checksum --dry-run --delete` comparison with zero reported difference.

The staged rollback release `5cad23907f92c1321b2aedb5781a5c4fb79f830f`, its
manifest, its 3,388 source files and 277 package files remain separate and
protected. Production/candidate images, rollback inputs, the eight protected
fallback BuildKit records and backups are excluded. `e558...` and `4979...`
are explicitly denied because they retain runtime references.

No deletion, prune, build, restaging, test, deployment, restart, migration or
order was executed by this audit. Any cleanup requires a separate explicit GO,
a fresh per-path reference/size revalidation, individual deletion in the
declared order, and immediate stop on drift.
