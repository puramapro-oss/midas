# MIDAS NODE_VERSION correction — qualification report

Date UTC: `2026-10-26`

## Verdict

- Correction de configuration: `PASS`.
- Candidate corrigée exacte: `PASS`.
- Déploiement V4 ciblé: `PASS` à `2026-10-26T15:27:20Z`.
- Production effective: candidate corrigée, quatre services `healthy`.

## Addendum — correction du domaine et reprise V4

Le contrôle de `midas.purama.ai` consigné plus bas à `14:49Z` visait le mauvais
domaine et ne constituait pas un blocage de production MIDAS. Le domaine
configuré et vérifié est `midas.purama.dev`; aucune modification DNS, OAuth ou
TLS de `.ai` n'a été effectuée. Avant et après la bascule, `.dev` a résolu vers
`144.217.14.210` et `/login` ainsi que `/api/status` ont répondu HTTP `200`,
avec validation TLS `0`. `/dashboard` sans session répond `307` vers `/login`.

Le propriétaire a fourni l'ACK exact de la proposition SHA-256
`4effb4f7af52bcf47a733624b2c487193b2215087beca1c365c1fca3f5a6e14c`
pour la fenêtre `15:00Z/16:00Z`. Le lanceur V4 distinct a d'abord passé son
préflight sans écriture. Il vérifie quatre migrations enregistrées exactement
une fois et leurs objets; il ne contient aucune voie d'application ou de rejeu
SQL. Les tests de refus couvrent ACK, fenêtre, backup, domaine, digests, scope,
Node, guards, santé, maintenance et registre de migrations.

Promotion exécutée sans rebuild des seuls services `app`, `watchdog`,
`live-worker` et `analysis-worker`:

- source: `6b59ae690b2718cce4149f4b14f93479b0a2b86e`;
- digest actif sur les quatre services:
  `sha256:4f5fbfbb89d4a319d4336aaf8ac6c3686b2879c44a50af5e5121497f0f3e305a`;
- santé: `4/4 healthy`, restart `0`;
- Node: `24.22.0`;
- migrations rejouées: `0`; quatre couples filename/checksum présents une
  seule fois;
- PostgreSQL: `trading_halted=true`, intents `0`, positions `0`;
- protections: `LIVE_TRADING_ENABLED=false`,
  `NIYAMA_LIVE_EXECUTION=DENIED`, D2 `A`;
- logs sur 10 minutes: aucun `fatal`, `panic` ou `uncaught exception`;
- réserve `/`: `9 061 494 784` octets, supérieure à 8 Gio;
- rollback toujours présent:
  `sha256:3226cbfff30847c18d5fff3305ea0e1f537bfe333c1e4b5c8ffd832875b06e16`;
- état financier et conteneurs tiers inchangés; ordre envoyé: `0`.

Reçu local `deployment-resume-v4-20261026T152720Z.jsonl`, SHA-256
`d9a7fc6138c27dda728ca75bc8ec558118163c06ee1c20b3ee0f3627fdb31768`.
Reçu runtime OVH SHA-256
`7f40b76e86f4f4671bce13282388703534d4f2747be4a3bc1355693721e48563`.
Les deux manifestes du backup `20261026T140009Z` ont été revérifiés après la
bascule.

## Divergence démontrée

- Valeur attendue par l'environnement qualifié: `NODE_VERSION=24.22.0`.
- Valeur de la candidate refusée: `NODE_VERSION=24.22.1`.
- Origine: variable `ENV NODE_VERSION` héritée de l'image officielle flottante
  `node:24-bookworm-slim`; elle ne provenait ni de Compose, ni du vault, ni
  d'un secret.
- Impact: l'invariant fail-closed `RUNTIME_ENVIRONMENT_DRIFT` a arrêté le
  déploiement avant promotion, puis le rollback ledger-aware a restauré les
  quatre services. Ce défaut n'était pas un crash applicatif et aucun ordre
  financier n'a été émis.

## Correctif borné

Les trois stages du `Dockerfile` utilisent désormais l'image immuable:

`node:24.22.0-bookworm-slim@sha256:91acba91b842bec0bf7ea6f5e09c644c7ccad72c4996ed9616d861d1c7cd60d4`

Commit source exact:
`6b59ae690b2718cce4149f4b14f93479b0a2b86e`.

La vérification de sécurité n'a pas été supprimée ou assouplie. Aucun secret,
volume, plafond financier ou réglage de trading n'a été modifié.

## Candidate corrigée

- Image: `sha256:4f5fbfbb89d4a319d4336aaf8ac6c3686b2879c44a50af5e5121497f0f3e305a`.
- Archive OCI: `95 752 192` octets, SHA-256
  `aa2c72de7d699cfdaa697df8b70741cb1674fd414c439233c47946cc0e36c76c`.
- Node.js: `24.22.0`.
- Next.js: `16.4.1`, contrainte déclarée `>=20.9.0` satisfaite.
- Build: `npm ci` 777 paquets, audit 782 paquets, 0 vulnérabilité;
  compilation Next.js, TypeScript et génération `184/184` pages: `PASS`.
- Workers: contrôle syntaxique `node --check` de `watchdog.mjs`,
  `live-worker.mjs`, `analysis-worker.mjs` et modules de supervision: `PASS`.
- Smoke isolé sans réseau, rootfs read-only et capabilities supprimées:
  health `healthy`, `/api/status=200`, restart `0`: `PASS`.
- Environnement d'image non secret comparé au rollback: identique, y compris
  `NODE_VERSION=24.22.0` et `LIVE_TRADING_ENABLED=false`.

## État protégé conservé

- Rollback source: `5cad23907f92c1321b2aedb5781a5c4fb79f830f`.
- Rollback image:
  `sha256:3226cbfff30847c18d5fff3305ea0e1f537bfe333c1e4b5c8ffd832875b06e16`.
- Production: quatre services `healthy`, restart `0`, rollback toujours actif.
- HTTPS: `/login=200`, `/api/status=200`, validation TLS `0`.
- PostgreSQL: les quatre migrations déjà appliquées gardent leurs empreintes
  exactes dans `public.midas_schema_migrations`; aucun rejeu effectué.
- Backup `20261026T140009Z`: manifestes clair et chiffré `PASS`; restauration
  isolée V3 conservée, reçu SHA-256
  `209cf1fc17425f25d3d3b81de179ff7e4d9679c45352c1a8d47a999288b5bb35`.
- Réserve `/`: `9 061 912 576` octets, supérieure au seuil de 8 Gio
  (`8 589 934 592`).
- `/srv/purama-data`: `504 271 446 016` octets libres.
- `LIVE_TRADING_ENABLED=false`, `NIYAMA_LIVE_EXECUTION=DENIED`, kill-switch
  armé, intents `0`, positions `0`, ordre financier `0`.

### Renouvellement lecture seule à `2026-10-26T14:49Z`

- Quatre services applicatifs: `healthy`, restart `0`, digest rollback exact.
- API locale OVH `http://127.0.0.1:4624/api/status`: HTTP `200`.
- Réserve `/`: `9 061 855 232` octets.
- Résolution de `midas.purama.ai`: `FAIL` depuis le Mac et depuis le VPS;
  `curl` retourne `Could not resolve host`. Les derniers contrôles publics PASS
  restent ceux de `14:16Z`, mais HTTPS/TLS public courant est donc
  `NOT_TESTED_DNS_BLOCKED`, pas PASS. Aucun runtime n'a été modifié. La
  résolution publique doit être revenue et recontrôlée avant promotion.

## Nouvelle autorisation requise

Le premier claim a été fermé en fail-stop et son ACK ne couvre pas cette
nouvelle image. La proposition exacte est
`MIDAS-NODE-VERSION-DEPLOYMENT-PROPOSAL.txt`, 935 octets, SHA-256
`4effb4f7af52bcf47a733624b2c487193b2215087beca1c365c1fca3f5a6e14c`,
fenêtre `2026-10-26T15:00:00Z/2026-10-26T16:00:00Z`.

Sans ACK personnel correspondant et claim de production renouvelé, aucune
nouvelle tentative n'est autorisée. Les migrations ne devront pas être
rejouées; la promotion devra viser uniquement `app`, `watchdog`, `live-worker`
et `analysis-worker`, puis vérifier digest, 4/4 healthy, HTTPS, API,
PostgreSQL, logs, protections et capacité avant de fermer le claim.
