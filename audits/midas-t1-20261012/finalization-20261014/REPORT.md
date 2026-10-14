# MIDAS — intégration locale T1, 14 octobre 2026

CODE et validations locales ci-dessous acquis ; recette globale NON CERTIFIÉE. Base `998299f5281983dd3bdddce44a983eabb6bbf4c1`. Le SHA immuable et les allocations sont publiés après commit dans la boîte canonique T1. Aucun push/déploiement/ordre réel/fournisseur réel/secret réel. D1=C, D2=A, D4=A et NIYAMA conservés.

## Réception et corrections

Les reçus `receipt.json`, `isolated-receipt.json`, `preparation-receipt.json` donnent chaque chemin, base et empreinte. Import strict, pas de cherry-pick du WIP historique :

| Remise | Portée reçue |
| --- | --- |
| T2 `4bac75dde3c38eeee4ea67a348d7b0c4acc62fda` | Deux tests et dossier sec-626, 16 chemins |
| T3 `26f551a95ef820cefd25dbf02126b40115f7916e` | Nouveau dossier pm-faults uniquement, 26 chemins |
| T4 `8233aa731619ced62203127c7a1abc10d7f346fe` | Trois fichiers produit et dossier bt-faults, 22 chemins |
| T6 patch `77851df370b2e2cac993304f8a3dcac24b433d253b961bbc84473975606c5726` | 13 chemins explicitement transférés |
| T8 `cd589d82943d6751e27ceaccb862c44416ad6efa` | 57 artefacts QA, sans BATON/task_plan producteur |
| T2 AUTH01-R1 patch `5fa8edbe65b388c9dc4599a21cab6b7cf9c9c99c8c0d0b9fe383276a9f290973` | Login isolé reçu ; types TS ajoutés par T1 |
| T5 WhaleAlert patch `0d3005fc21301ba2f7cdc94f78a36f799f85c84bbb7bfb4cfd6a1e8ba3bc65bf` | Garde contrat et régression, sans accès clé/HTTP |
| T6 C01/C02 | 28 preuves ; corrections T1 déjà présentes, pas de réapplication |
| T7 `8820fae9260adb731ebcf8e328939ea2f96aff92` / T8 `4b738844284389bad4f88ed9ce19303c05fcd0fc` | 13/10 fichiers de préparation, pas preuve visuelle/runtime |

Sept index/diffs producteurs identiques au point de réception21:59 (`closure-proof.json`). WIP T3/T6 conservés, notamment76 entrées indexées T6. T1 seul auteur produit après transfert explicite.

AUTH01 : les réponses API/RSC pouvaient renvoyer une rotation de cookie périmée après celle du navigateur. Le SDK navigateur est désormais seul propriétaire du refresh. Le serveur extrait seulement l'access token, le vérifie auprès de GoTrue, applique les RLS, ne reçoit pas le refresh token et n'écrit pas de cookie. JWT120/reuse_interval0/CSP/permissions/NIYAMA inchangés. Le login R1 vérifie une réponse indépendante en lecture seule et annule toute publication tardive lors d'un changement de compte/session.

PM04/PM05 : UUID/propriétaire persistés avant POST ; reçu complet propriétaire/montants/frais exigé ; reçu incomplet/perte réseau/identité expirée restent inconnus sans toast de succès. Relecture et reprise manuelle avec même UUID, pas de nouvel ordre automatique.25cas remis raccordés aux vraies API/SQL locales. Aucun overflow masqué.

T6 : disponibilité/fraîcheur/provenance/incertitude propagées aux consommateurs/scoring/bus ; observations contradictoires rejetées avant projection, annulation/timeout/dispose empêchent les publications tardives. D2=A hold/zéros intact ; aucun nouveau moteur/agent. T5 WhaleAlert reste explicitement contract_not_requalified.

T4 : fautes/reprises/Retry-After/annulation/paramètres tardifs raccordés. V03-R1 corrigé avec Object.hasOwn : constructor/toString/__proto__ restent des limites inconnues lisibles, quatre régressions React permanentes. Parseur du trigger qualifié public corrigé dans le harnais, sans affaiblir SQL.

## Gates

Exécutions précommit liées aux blobs, pas au futur SHA exécuté. `inputs-final.json` et le reçu postcommit hors candidat établissent l'identité. `closure-proof.json`/`reuse-proof.json` contrôlent les intrants/dépendances inchangés. Ne pas additionner ces nombres. G=`../integrated-gates/`, F=dossier courant.

| Validation | Résultat | Rapport exact |
| --- | --- | --- |
| Lint | 0 erreur,79 avertissements | G/2026-10-14T00-21-56-672Z-lint.json |
| TypeScript | PASS | G/2026-10-14T00-22-33-874Z-typecheck.json |
| Unitaires | 911 PASS,1 SKIP | G/2026-10-13T23-50-26-229Z-unit.json |
| React | 91 PASS,9 fichiers | G/2026-10-14T00-18-01-689Z-react.json |
| Paper | 48 PASS | G/2026-10-13T23-07-31-981Z-paper.json |
| Quota | 63 PASS | G/2026-10-13T23-09-30-901Z-quota.json |
| Historique | 11 PASS | G/2026-10-13T23-09-32-036Z-historical.json |
| Service worker | 5 PASS | G/2026-10-13T23-09-32-572Z-serviceWorker.json |
| Fixtures Auth | 5 PASS | G/2026-10-13T23-09-32-843Z-authFixtures.json |
| NIYAMA | PASS | G/2026-10-14T00-28-05-914Z-niyama.json |
| Build production public | PASS,176 pages | G/2026-10-14T00-35-41-698Z-publicBuild.json |
| E2E publics Chrome/WebKit | 498 PASS,492 SKIP,0 FAIL | G/2026-10-14T00-36-23-310Z-publicE2E.json + public-results.json |
| Backend GoTrue/PostgREST/PG local | 7 PASS,0 SKIP | F/2026-10-14T00-31-27-458Z-backend.json |
| PostgreSQL multi-session | 14 paper+14 quota+1 daily PASS | F/2026-10-14T00-35-15-034Z-postgres.json, postgres-final/report.json |

JSON : commandes exactes, Node24.21.0, heures, codes de sortie et SHA256. Logs des essais échoués conservés. Backend/PG réexécutés ; sept suites conservées par fermeture inchangée dans reuse-proof, sans nouvelle exécution fictive. Depuis le worktree T1 :

```sh
/private/tmp/midas-t1-node24-20261012.NRxe8k/node-v24.21.0-darwin-arm64/bin/node audits/midas-t1-20261012/run-integration-gates.mjs lint
/private/tmp/midas-t1-node24-20261012.NRxe8k/node-v24.21.0-darwin-arm64/bin/node audits/midas-t1-20261012/finalization-20261014/run-local-gate.mjs backend
/private/tmp/midas-t1-node24-20261012.NRxe8k/node-v24.21.0-darwin-arm64/bin/node audits/midas-t1-20261012/finalization-20261014/run-local-gate.mjs postgres
```

Autres labels du premier runner : unit/react/typecheck/paper/quota/historical/serviceWorker/authFixtures/niyama/publicBuild/publicE2E. Ne pas rejouer sans delta pertinent.

## Recette authentifiée : portée exacte

`midas-auth-local-GDu7fT/report.json` reste globalement FAIL : Chrome25cas paper réalisés, WebKit18PM04 puis timeout d'observation du POST par le harnais. POST201 réellement committé, aucune absence d'ordre déduite. Le binding observe maintenant l'appel fetch réellement lancé sans filtrer les erreurs ni modifier les oracles reçu/SQL.

`midas-auth-local-ghgcwO/report.json` : build production PASS puis7/7cas ciblés par moteur PASS : quatrePM05 (open/close, basculeB/expiration seule) et trois rollbacks HTTP/SQL (open audit,open receipt,close audit).18PM04 volontairement non rejoués restent NOT_TESTED dans ce rapport ciblé. Statut FOCUSED_PAPER_ONLY_NOT_FULL_ACCEPTANCE. Identités/revue des écarts dans closure-proof.

Dans GDu7fT, chaque moteur :17contrôles critiques UI/API/SQL PASS, couvrant permissions A/B/Free/Pro, open/replay/close/export et reçu incomplet inconnu, stale/outage, kill/risk/lock, Valkey NX/TTL, backtest positif/refus historique partiel, réponse Pro→Free tardive, NIYAMA. BT03 huit cas et BT04 PASS ; six cas sécurité A/B/forged/real-close/admin-RLS/interleaved/profile PASS. SEC-C1 NON TESTÉ car intrants non committés : build marqué propre exigé de T8.

pageErrors=[] et externalRequests=[] pour les deux moteurs des deux rapports.186 diagnostics Auth ciblés,zéro erreur ; GDu7fT contient deux invalid_credentials attendus,pas d'erreur serveur refresh. WebKit register/forgot après séquence Auth non atteint dans GDu7fT : reste T8 ; les E2E publics ne le remplacent pas. AUTH01 P1 reste ouvert à l'ACK indépendant.

Commande ciblée exécutée :

```sh
env -i PATH=/private/tmp/midas-t1-node24-20261012.NRxe8k/node-v24.21.0-darwin-arm64/bin:/opt/homebrew/bin:/usr/bin:/bin \
MIDAS_AUTH_DIRECTORY=/private/tmp/midas-t1-auth-20261013.DRRYpD \
MIDAS_VALKEY_DIRECTORY=/private/tmp/midas-t1-valkey-20261013.0pGK2c/valkey-8.1.10/src \
PLAYWRIGHT_BROWSERS_PATH=/private/tmp/midas-t1-node24-20261012.NRxe8k/playwright-browsers \
MIDAS_LOCAL_PAPER_CASES=PM05_open_switch_to_b_late_post,PM05_open_expire_without_refresh_late_post,PM05_close_switch_to_b_late_post,PM05_close_expire_without_refresh_late_post,SEC_P4_http_open_audit_rollback,SEC_P4_http_open_receipt_rollback,SEC_P4_http_close_audit_rollback \
node --import ./tests/authenticated/paper-focus-loader.mjs tests/authenticated/run-local.mjs
```

## Mesures et limites

Paper document=viewport320/390/1440 Chrome/WebKit. Navigation aprèslogin : premier128/165ms ; dix suivants p50/p95/p99 Chrome131/136/136ms,WebKit145/247/247ms. CacheHTTP désactivé, pas démarrages froids/appareils physiques. E2E publics : visibleReady Chrome47/33/27ms,WebKit72/31/41ms,zéro overflow. Pas campagne3froids/20chauds ni comparaison CPU/RSS certifiée.

Avertissements conservés : lint79 ; Next middleware/proxy/edge ; fixture identity_fingerprints absente pour collusion antifraude ; Upstash externe bloqué dans le parcours public. Ces intégrations ne sont pas validées. GitNexus626 périmé : impacts/detect_changes tentés et archivés, graphe non exhaustif ; revue directe/régressions bornées nécessaires.

## Reste attribué

- T8 : AUTH01 indépendant WebKit POST201/expiration/récupération/rejeu SQL unique ; R1 A→B/logout ; register/forgot sans filtre ; SEC-C1 build propre marqué ; PM/BT/security ; release explicite. Aucun PASS T1 ne vaut son ACK.
- T7 : fixtures final-SHA isolées4717 après allocation, captures réellement affichées320/390/1440, clavier/focus/zoom natif200%, états courts/longs/erreur/inconnu. Intégré4612 seulement après release T8. Aucun verdict Auth/RSC/SQL par fixtures.
- T2/T3/T4/T5/T6 : remises reçues, pas d'audit identique ; nouveaux compléments bornés aux nouvelles preuves, sans produit/banc partagé. Missions exactes dans l'allocation postcommit.
- 492 SKIP et1 SKIP unitaire maintenus. Ancien crosswalk344 :52équivalents bornés/40partiels/252sans nouvelle équivalence complète ; cas intégrés ici ne suppriment pas automatiquement ces skips/autres exigences.
- APIs présentes/configurées ≠ authentifiées/validées ; WhaleAlert non requalifié. Aucune API fournisseur nécessaire au synthétique.
- OSIRIS autonome/source canonique/contrats/propriétaire/données/licences manquants : observation/3D/SpiderFoot non codés/non testés ici ; aucun moteur recréé. Prévisions inédites avec/sans signaux non prouvées ; Polymarket analyse/simulation seulement.
- Huit patches originaux ChatGPT non récupérés ; fichiers équivalents ne prouvent pas la récupération. Quatre packages locaux résolus/hachés mais provenance amont immuable hors Mac/CI manquante.

Actions externes pour ces compléments seulement : fournir sources/contrats/droits OSIRIS et originaux/provenances absentes. Aucune clé/achat requis pour les tests locaux restants. Passation écrite ≠ réveil ni ACK terminal.

## Ouvrir MIDAS

Aucun serveur persistant déclaré ouvert. Après release T8 seulement, avec build public du runner publicBuild (le build Auth le remplace), depuis T1 :

```sh
cd /Users/matissdornier/purama/midas/.worktrees/midas-t1-integration-20261012
env -i PATH=/private/tmp/midas-t1-node24-20261012.NRxe8k/node-v24.21.0-darwin-arm64/bin:/usr/bin:/bin node tests/midasquota/local-https.mjs
```

Origine prévue https://127.0.0.1:4612 après readiness ; certificat local de test,pas site déployé. ComptesA/B/SQL : runner Auth jetable de la passation T8,pas compte réel. Ne fermer aucune session productrice sans sa release ; les runners T1 terminés ont arrêté leurs propres enfants.
