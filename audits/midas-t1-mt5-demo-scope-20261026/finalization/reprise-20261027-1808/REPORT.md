# MIDAS T01 — reprise et candidat local

Contrôle final : 2026-10-27T17:56:08Z. Base exacte :
`45909aff7f36989f0f4dfea999cd839013a304a8`, qui contient le handoff T08
`5733c44afd8f3fb46c050a69bf75c910ebe7496f`. Livraison : commit contenant
ce rapport. **LOCAL PASS / PRODUCTION BLOCKED / AUCUN DÉPLOIEMENT.**

## Delta propriétaire

- Le lanceur Playwright ne contient plus de chemin absolu vers un navigateur :
  les révisions installées et compatibles sont résolues par le paquet courant.
- Chromium conserve son sandbox et ne reçoit que le pin SPKI du certificat TLS
  synthétique. Chromium et WebKit reçoivent un environnement réduit aux seules
  variables système nécessaires ; aucun credential ni `NODE_OPTIONS` parent.
- Le panneau des modes reflète le guide Jev désormais fourni sans prétendre que
  sa version, ses droits ou la méthode sont qualifiés. Jev/Grok reste
  indisponible et sans autorité d'ordre.
- Aucun moteur, connecteur, migration, plafond, arrêt, permission ou contrat
  T02–T09 n'est modifié.

## Preuves fraîches du delta

| Contrôle | Résultat |
|---|---|
| Politique globale | `POLICY_OK` |
| Helper de lancement navigateur | **PASS 3/3** |
| Vitest modes/panneau/route | **PASS 22/22**, 3 fichiers |
| Harnais de sauvegarde borné | **PASS 4/4** ; validation statique seulement, aucune sauvegarde distante exécutée |
| TypeScript | **PASS**, exit 0, `typecheck.log` |
| ESLint ciblé | **PASS**, exit 0, `lint.log` |
| Build Node 24 / Next 16.4.1 | **PASS**, 184/184 pages, build ID `F67i3Yie4q1WgO9tUl7Vc` |
| Dépendance Valkey isolée | **PASS BUILD/VERSION ONLY** : archive 8.1.10 vérifiée contre la source officielle, build exit 0 ; aucun serveur ni test applicatif démarré |
| Build réel anonyme Chromium + WebKit | **PASS 2/2** : redirection login, API 401/no-store, POST 405, 320/390/1440, clavier, zéro requête externe et zéro pageerror |
| `git diff --check` borné | **PASS** |
| GitNexus `detect-changes` | **UNKNOWN** : index `purama-master` version 43, moteur disponible version 42 ; aucune réindexation partagée |

Le premier lancement Chromium a échoué sous le sandbox du terminal par
`MachPortRendezvous ... Permission denied (1100)` ; le reçu est conservé dans
`anonymous-browser.json`. Le lancement autorisé suivant, sans désactivation du
sandbox, a produit le PASS 2/2 dans `anonymous-run-0iB4R9/report.json`.
L'archive Auth épinglée v2.197.0 a été vérifiée par SHA-256 et chargée pour son
numéro de version seulement, sans base, réseau ou test d'authentification ; elle
ne transforme donc pas la partie authentifiée en PASS.
L'archive Valkey 8.1.10 a de même été vérifiée contre la publication officielle
et compilée dans un répertoire privé (`valkey-dependency.json`). Aucun daemon,
port, configuration production ou test d'intégration Redis n'a été lancé ; ce
résultat ne vaut donc pas qualification runtime.

## PostgreSQL, sauvegardes et MT5 démo

- **PostgreSQL BLOCKED_HOST** : un `initdb` privé et jetable échoue avant toute
  création de base sur `shmget(..., 56, ...)` avec `No space left on device`.
  PostgreSQL précise qu'il s'agit de la limite System V/SHMMNI, pas de l'espace
  disque. Aucun segment IPC étranger, daemon partagé, paramètre noyau ou base
  existante n'a été modifié. Les 8 contrôles PostgreSQL 15.8 reçus avec T08
  restent une preuve réutilisée du SQL inchangé, pas un test frais de ce run.
- **Sauvegarde PARTIAL** : la destination canonique accepte la sonde d'écriture
  bornée (`resumption.json`) et le harnais local passe 4/4. Le dernier couple
  backup/restauration isolée vérifié reste historique et hors fenêtre de
  promotion. Aucun ACK opérateur applicable n'autorise ici une nouvelle copie
  distante ou restauration ; elles restent `NOT_RUN`.
- **MT5 démo BLOCKED_NO_ADMISSIBLE_INSTRUMENT** : le dernier inventaire réel
  confirme un compte Vantage MT5 DEMO distinct et vide, mais la recherche
  bornée n'a qualifié aucun instrument ; le dernier diagnostic de catalogue
  est une liste vide. Aucun appel fournisseur n'a été répété dans cette reprise,
  aucune marge ni acceptation SL/TP broker n'est revendiquée, aucun `/trade` et
  aucun ordre. Le cycle ouverture/modification/fermeture/réconciliation reste
  `NOT_RUN`.

Les protections réelles restent obligatoires et inchangées :
`LIVE_TRADING_ENABLED=false`, `MIDAS_D2_DECISION=A`,
`NIYAMA_LIVE_EXECUTION=DENIED`, halt global armé. Aucun contournement de ces
gardes n'est acceptable pour qualifier la démo.

## Production, rollback et reste

Aucun build d'image, migration, push ou déploiement n'a été effectué. Le dernier
état production reçu reste 4/4 services healthy/restart 0 sur l'image locale
`sha256:b9c754fb5c5fbe1ca6217967f33a5285f69512d48c9704be60a208a216165ab3`.
Le rollback ledger-aware conservé est
`sha256:c187ea3ddb3cfcbd5ff6393bf9d06b94cf207c339ab0a494d0d6f69049f0407f`.
Ces IDs locaux ne prouvent pas que le présent candidat est déployé.

Reste avant promotion : ressource PostgreSQL privée fonctionnelle et adoption
SQL/pool/scheduler avec ACK propriétaire ; backup chiffré frais, copie hors OVH
et restauration isolée sous autorité ; exécuteur OCI isolé sur `/srv`, image du
SHA exact et E2E authentifié ; instrument MT5 démo frais admissible et
autorisation broker bornée ; ACK FINAL16 et fenêtre de déploiement explicites.

Les WIP étrangers visibles dans le worktree ont été exclus du staging et
conservés. Aucun processus ou listener T01 sur le port 4611/4612 n'était actif
au contrôle ; l'inspection globale des processus reste indisponible dans ce
sandbox et n'est pas présentée comme un PASS système.
