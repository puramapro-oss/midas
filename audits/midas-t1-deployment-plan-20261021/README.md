# MIDAS T1 — gate atomique de déploiement, sans exécution

Date de préparation : `2026-10-21T10:37:22Z`. Verdict : **PASS_PLAN / BLOCKED_AUTHORIZATION / BLOCKED_MIGRATION_STATE**. Ce dossier ne vaut ni fenêtre ni autorisation et aucune commande distante n'a été exécutée.

## Identités immuables

| Rôle | Source | Image locale qualifiée |
|---|---|---|
| candidat | `ec8f1526d9c0a4673dc6836bd8135b24aa3348c3` | `purama-midas@sha256:8a67b8de49baab1887cb7d0b58ca2bf14f1f7d7e98e577e982a61bf6e67c524c` |
| repli ledger-aware exclusif | `5cad23907f92c1321b2aedb5781a5c4fb79f830f` | `purama-midas@sha256:3226cbfff30847c18d5fff3305ea0e1f537bfe333c1e4b5c8ffd832875b06e16` |
| production observée avant ce plan | `f630067fcbf7a4e51aa8a111da992094e26216e5` | `purama-midas@sha256:a348a758059fd5825c6bc58ca87981372a515cd29b74afb04ceb710f0c1ca91f` |

Le repli `5cad239…` a été qualifié image-à-image contre le candidat : dump/restauration identiques, `64/64` rejeux Stripe reconnus comme doublons, journal et effets stables à `16`, zéro groupe dupliqué. L'ancien binaire `f630067…`, et tout binaire antérieur au journal, est **interdit comme rollback** après activation du journal. Les chaînes `RepoDigest` ci-dessus sont des références Docker locales : aucun push registre n'a été effectué.

## Gates bloquantes avant toute fenêtre

1. Un ACK FINAL16 neuf doit nommer exactement les deux SHA, les deux identités d'image, les quatre services et les bornes UTC. L'ACK du `2026-10-20 15:36–17:06 UTC` visait `f630067…`, a expiré et a déjà été consommé.
2. T1 release signe le couple candidat/repli et l'absence de dérive Compose. T08/OVH signe une mesure fraîche de capacité, l'absence de maintenance/conflit, la sauvegarde et sa copie hors hôte. Si une migration est requise, le propriétaire PostgreSQL signe son exécution exacte.
3. Réserver un lock de déploiement MIDAS exclusif et un créneau sans build, cleanup, backup concurrent, migration ou autre rollout. Recontrôler les deux registres `LOCKS.md` juste avant l'opération. À la préparation, aucun lock actif de déploiement MIDAS n'a été identifié; les lots qualification/build antérieurs sont `FIN`.
4. Produire une sauvegarde fraîche juste avant fenêtre : PostgreSQL, Valkey et métadonnées/configuration utiles, sommes source et chiffrées, copie hors OVH et restauration testée. Les sauvegardes du 20 octobre sont des preuves historiques, pas un backup frais pour une nouvelle bascule.
5. Maintenir au moins `8 589 934 592` octets libres. Le dernier reçu scellé donne `10 309 144 576` octets; il est PASS pour exploitation/déploiement sans build, mais doit être remesuré. Aucun build ou pull n'entre dans ce plan.

## Gate schéma — décision encore manquante

Le delta production `f630067…` → candidat ajoute :

- `20261020170000_stripe_webhook_ledger.sql`, SHA-256 `a069c872885098168f24ea78fd6e582819062393126451eee41f78e2b602d09f`;
- `20261020190000_live_execution_identity_guards.sql`, SHA-256 `539361fb69bd22ac81a8d91a59c3fe61661fda5beaf5ccd014c85e17277fadf1`.

Leur présence en production n'est pas démontrée par les reçus locaux. Avant bascule, une lecture PostgreSQL doit prouver la table, les fonctions, ACL/RLS et définitions attendues, et comparer les définitions canoniques. Si les deux migrations sont déjà appliquées exactement, **aucune migration n'est nécessaire**. Si l'une manque ou diverge, STOP : la fenêtre quatre-services ne l'applique pas implicitement; il faut une sauvegarde fraîche, un ACK PostgreSQL + FINAL16 séparé et une transaction bornée. Le journal et la migration restrictive sont conservés lors du rollback; aucune down-migration.

## Préflight qualifié — lecture seule

Les commandes sont à exécuter par T1 dans la fenêtre autorisée, après acquisition du lock. Elles ne lisent ni n'affichent les valeurs du coffre.

```bash
ROOT=/opt/purama/apps/midas
CANDIDATE=ec8f1526d9c0a4673dc6836bd8135b24aa3348c3
ROLLBACK=5cad23907f92c1321b2aedb5781a5c4fb79f830f
SERVICES='app watchdog live-worker analysis-worker'

df --output=avail -B1 "$ROOT" | tail -n 1
docker image inspect "purama-midas:$CANDIDATE" --format '{{.Id}} {{json .RepoDigests}} {{index .Config.Labels "org.opencontainers.image.revision"}}'
docker image inspect "purama-midas:$ROLLBACK" --format '{{.Id}} {{json .RepoDigests}} {{index .Config.Labels "org.opencontainers.image.revision"}}'
docker inspect purama-midas purama-midas-watchdog purama-midas-live-worker purama-midas-analysis-worker \
  --format '{{.Name}} {{.Config.Image}} {{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}} {{.RestartCount}}'
MIDAS_DEPLOY_ROOT="$ROOT/releases/$CANDIDATE" MIDAS_IMAGE_TAG="$CANDIDATE" \
LIVE_TRADING_ENABLED=false MIDAS_D2_DECISION=A NIYAMA_LIVE_EXECUTION=DENIED \
docker compose --project-name purama-midas --env-file "$ROOT/runtime/.env" \
  -f "$ROOT/releases/$CANDIDATE/source/deploy/ovh/compose.yaml" config --format json
```

Le préflight doit en plus : vérifier l'ACK et ses bornes; les hashes de release/Compose; le backup frais; mémoire disponible ≥ 1 Gio; aucune maintenance; les quatre services `healthy`/restart `0`; image active `a348…`; autres conteneurs inchangés; HTTPS `/login` et `/api/status` à `200`; `LIVE_TRADING_ENABLED=false`, `MIDAS_D2_DECISION=A`, `NIYAMA_LIVE_EXECUTION=DENIED`, arrêt global actif, intentions/positions à zéro; aucune dérive de secret, consentement, limite ou arrêt. Toute divergence = STOP.

## Bascule bornée

Après preuve du schéma et sauvegarde, modifier atomiquement **uniquement** les métadonnées `MIDAS_DEPLOY_ROOT` et `MIDAS_IMAGE_TAG` du coffre avec compare-and-swap, mode/owner conservés et comparaison byte-à-byte de toutes les autres lignes. Puis une seule invocation Compose :

```bash
MIDAS_DEPLOY_ROOT="$ROOT/releases/$CANDIDATE" MIDAS_IMAGE_TAG="$CANDIDATE" \
LIVE_TRADING_ENABLED=false MIDAS_D2_DECISION=A NIYAMA_LIVE_EXECUTION=DENIED \
docker compose --project-name purama-midas --env-file "$ROOT/runtime/.env" \
  -f "$ROOT/releases/$CANDIDATE/source/deploy/ovh/compose.yaml" \
  up -d --no-build --no-deps --force-recreate app watchdog live-worker analysis-worker
```

Compose ne garantit pas un remplacement simultané des quatre conteneurs : l'atomicité de ce plan repose sur le lock exclusif, l'unique invocation, les invariants avant/après et la compensation immédiate. Aucun autre service, Traefik, Valkey, Supabase, volume ou application n'est ciblé.

## Postflight et critères de succès

Attendre au plus trois minutes : quatre services `healthy`, restart `0`, et ID d'image exact `8a67…` pour chacun. Refaire comparaison du coffre hors deux métadonnées, autres conteneurs, état financier, intentions/positions, protections `false/A/DENIED`, arrêt global, HTTPS/API/TLS, préflight production et logs bornés sans secret. Contrôler le journal Stripe : pas de doublon, aucun `processing` ancien basculé automatiquement, aucun `manual_review` approuvé/réinitialisé. Aucun webhook synthétique ni ordre réel n'est envoyé en production.

## Rollback ledger-aware exclusif

Au premier échec après début de bascule : rétablir par compare-and-swap uniquement les deux métadonnées vers `5cad239…`, **conserver la base courante et le journal**, puis exécuter l'unique commande ci-dessous sur les mêmes quatre services :

```bash
MIDAS_DEPLOY_ROOT="$ROOT/releases/$ROLLBACK" MIDAS_IMAGE_TAG="$ROLLBACK" \
LIVE_TRADING_ENABLED=false MIDAS_D2_DECISION=A NIYAMA_LIVE_EXECUTION=DENIED \
docker compose --project-name purama-midas --env-file "$ROOT/runtime/.env" \
  -f "$ROOT/releases/$ROLLBACK/source/deploy/ovh/compose.yaml" \
  up -d --no-build --no-deps --force-recreate app watchdog live-worker analysis-worker
```

Valider quatre services `healthy`, image exacte `3226…`, protections et journal inchangés. Ne jamais restaurer l'ancien coffre, une ancienne base ou `f630067…`. Une restauration de sauvegarde est une procédure de sinistre distincte : elle exige réconciliation de tous les effets externes postérieurs avant reprise et un ACK explicite.

## Autorité et décision

L'autorité finale identifiée par les registres est `FINAL16-20261012:T01-chef`, exercée sur mandat explicite de Matiss; si indisponible, Matiss doit désigner explicitement un remplaçant. **Aucun ACK frais n'existe dans les handoffs lus le 21 octobre.** Le statut reste donc `BLOCKED` pour exécution malgré un plan et un rollback techniquement qualifiés.
