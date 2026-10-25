# Rapport T06 — supervision et fiabilité 24/7

Date : 2026-10-20
Base : `bf45e3fc22ade81f8f3775a020e3fcb6c4ce139e`
Branche : `codex/midas-t06-supervision-20261020`

## Clôture v2 demandée

État local : `DONE_LOCAL`. Commit produit `c20377588963bfc31d8891913b07ded30f58e7b3` (`[CODEX] Complete
MIDAS supervision v2`). Le contrat `midas.supervision.v2` ajoute les ordres agrégés et la
réconciliation aux conditions obligatoires de `READY`. Le producteur T1 doit encore fournir ces deux objets ;
les anciens payloads restent sans mutation mais volontairement `NOT_READY`.

| Contrôle final | État | Preuve |
|---|---|---|
| Positions, ordres, réconciliation | PASS local | fraîcheur stricte, dates futures refusées, échec de réconciliation critique |
| Classification et idempotence | PASS local | `financial === false`, tentative positive, clé dédupliquée avant exécuteur |
| Réseau, fournisseur périmé, files, circuits | PASS simulé | cas déterministes sans appel fournisseur |
| Crash et redémarrage | PASS simulé | `collector_failure` fail-closed puis nouveau lancement avec snapshot sain |
| Gate Node 24 | PASS | `37/37`, `0 FAIL`, `1077.59 ms` |
| Charge | PASS | 5 000 snapshots riches en `260.28 ms`, plafond 8 s |
| Syntaxe, JSON, ESLint, TypeScript, diff-check | PASS | contrôles frais sur le delta |
| Build | PASS | Node `24.21.0`, Next.js `16.4.1`, 184 pages |
| Handoff T1 | PASS livré | `HANDOFF-T1-V2.md`, aucun fichier réservé T1 modifié |
| GitNexus detect-changes | UNKNOWN | index format 43, moteur disponible format 42 ; revue des appels directs |
| Endurance 24 h et recette live | BLOCKED_EXTERNAL | aucun test réel de 24 h, déploiement soumis à FINAL16 |

Gate postcommit sur le contenu produit : `37/37 PASS`, `0 FAIL`, `1065.59 ms`, dont 5 000 snapshots en
`247.18 ms`. La gate précommit avait produit `37/37 PASS`, `1077.59 ms`, charge `260.28 ms`.

Revue finale du même contenu : `37/37 PASS`, `0 FAIL`, `0 SKIP`, `0 TODO`, `1070.18 ms`, charge 5 000
snapshots `254.52 ms`. Syntaxe, JSON, ESLint ciblé et TypeScript restent PASS. Aucun module exécutable, test,
schéma, fixture, dépendance ou configuration de build n'a changé depuis le build PASS de 184 pages ; seul le
runbook documentaire `deploy/ovh/SUPERVISION-RUNBOOK.md` a évolué après `c203775`. Le handoff consolidé pour
T1/FINAL16 est `FINAL16-HANDOFF.md`.

Le changement de schéma est intentionnellement versionné plutôt que rendu silencieusement compatible : déclarer
les nouveaux champs optionnels aurait permis un faux `READY`. Aucun identifiant d'ordre/position, montant,
instrument, solde ou secret n'entre dans le contrat. La simulation de redémarrage lance deux cycles isolés : le
premier échoue sans action financière ni restart automatique, le second repart d'un état fictif sain.

Commande de gate fraîche :

```text
node --test deploy/ovh/supervision-core.test.mjs deploy/ovh/supervision-runtime.test.mjs deploy/ovh/supervision-load.test.mjs deploy/ovh/backup-verifier.test.mjs deploy/ovh/watchdog-alerts.test.mjs
```

La compatibilité producteur, le déploiement et les validations live sont des dépendances externes exactes : ACK
T1 sur le payload v2, fenêtre et autorisation FINAL16, fournisseur/notification réels, files/circuit breakers
partagés et environnement de restauration autorisé. Aucune de ces preuves n'est remplacée par les simulations.

## Finalisation demandée

État local : `DONE_LOCAL` — commit produit `fd65289` (`[CODEX] Complete MIDAS supervision readiness`).

| Contrôle | État | Preuve |
|---|---|---|
| Fraîcheur positions et services/watchdog | PASS | timestamps absents, périmés ou futurs refusés ; panne/reprise testée |
| Six agents et latences | PASS | ensemble canonique exact, reçus frais et latence obligatoire/bornée |
| Files d'attente | PASS local | profondeur, oldest message, dead letters et consommateurs ; panne/reprise simulée |
| Circuit breakers | PASS local | `open`/`half_open` dégradent, retour frais à `closed` rétablit l'état |
| Faux états READY | PASS | `readiness.ready=false` si une preuve canonique manque ou est malsaine |
| Classification financière | PASS | reprise seulement si `financial === false`, jamais sur valeur absente/ambiguë |
| Alertes et reprise après panne | PASS local | transitions/déduplication et exécuteur non financier injecté |
| Interface T1 | PASS livré | schéma JSON 2020-12, exemple et protocole atomique, aucun fichier T1 modifié |
| Gate Node | PASS | `35/35`, `0 FAIL`, `1105.62 ms` |
| Charge | PASS | 5 000 snapshots riches en `259.04 ms`, plafond 8 s |
| Syntaxe, JSON, ESLint, TypeScript | PASS | contrôles ciblés sur le delta |
| Build | PASS | Node `24.21.0`, Next.js `16.4.1`, 184 pages |
| GitNexus | UNKNOWN | aucun symbole indexé dans les hunks ; revue directe et tests compensatoires |
| Recette OVH/24 h et alertes réelles | BLOCKED_EXTERNAL | coordination FINAL16 et fenêtre dédiée requises |

Le contrat T1 est décrit dans `T1-INTERFACE.md`. Il exige les quatre services canoniques, les six agents,
au moins un fournisseur sain, des positions/files/circuits frais et sains, et un statut global sain avant tout
`READY`. Le runtime local sans preuves complètes retourne volontairement `NOT_READY`; ce résultat constitue la
preuve négative attendue, pas une panne produit. Aucun watchdog ou worker réservé n'a été modifié.

Commande de gate finale :

```text
node --test deploy/ovh/supervision-core.test.mjs deploy/ovh/supervision-runtime.test.mjs deploy/ovh/supervision-load.test.mjs deploy/ovh/backup-verifier.test.mjs deploy/ovh/watchdog-alerts.test.mjs
```

Les essais locaux sont déterministes et sans réseau fournisseur. Ils ne prouvent ni endurance 24 h, ni livraison
de notification externe, ni comportement d'un broker réel. Aucun ordre réel, redémarrage, push ou déploiement
n'a été exécuté ; toute activation reste conditionnée à FINAL16.

## Résultat

| Domaine | État | Preuve locale |
|---|---|---|
| Services, six agents, fournisseurs, latence et fraîcheur | PASS | agrégateur fail-closed et tests ciblés |
| Alertes, journaux structurés, détection des pannes | PASS | transitions dédupliquées, JSONL, échecs consécutifs |
| CPU, RAM, disque, réseau | PASS | collecteur borné et test déterministe |
| Quotas et coûts API | PASS | ratios distincts, seuils configurables, aucune valeur inventée |
| Modes dégradés et diagnostic | PASS | `normal`, `degraded`, `hold`, causes séparées |
| Reprise non financière | PASS | clé d'idempotence obligatoire, exécuteur explicite, finance exclue |
| Tests charge/panne/reprise/performance isolés | PASS | 5 000 snapshots en moins de 8 s ; campagne fraîche ci-dessous |
| Sauvegardes et restauration | PASS local borné | checksum, structure archive et cycle de bac jetable testés |
| Disponibilité et dépendances | PASS | disponibilité distincte d'observabilité ; runtime/fichiers vérifiés sans commande arbitraire |
| Déploiement OVH et recette 24/7 réelle | BLOCKED_EXTERNAL | aucune autorisation de déployer/redémarrer ; état live non revendiqué |
| Restauration d'un dump réel dans PostgreSQL jetable | BLOCKED_EXTERNAL | aucune copie de backup réel ni environnement DB autorisé dans ce lot |
| GitNexus | LOW borné / UNKNOWN exhaustif | staged : 12 fichiers, 4 symboles documentaires, 0 flux ; nouveaux modules absents de l'index du 19 septembre |

## Correctifs et revalidation après handoff T1

Le harnais T1 avait reproduit deux défauts sur le commit produit ci-dessous : les dates futures étaient ramenées
à un âge nul, et une tâche sans classification financière explicite pouvait recevoir une recommandation de
reprise non financière. Le correctif refuse maintenant toute date future comme preuve de fraîcheur et exige
strictement `financial === false`. Les valeurs absentes ou non booléennes restent exclues. Les régressions
couvrent agents, cotations, sauvegardes, absence de classification et chaîne `"false"`.

| Contrôle frais | Résultat |
|---|---|
| Coeur supervision | `9/9 PASS` |
| Gate supervision, runtime, charge et backup | `22/22 PASS`, `0 FAIL`, `236.81 ms` |
| Charge isolée | 5 000 snapshots riches en `158.95 ms`, plafond 8 s |
| Syntaxe, ESLint ciblé, diff-check | PASS |
| TypeScript Node 24.22.0 | PASS |
| Build canonique Next.js 16.4.1 | PASS, 184 pages |
| Contrat T1 importé en lecture seule | `4/4 PASS`, `mutations=0` |
| GitNexus detect-changes | 5 fichiers, 5 symboles documentaires, 0 flux, LOW ; fonctions privées absentes de l'index, exhaustivité UNKNOWN |

Le premier essai de typecheck/build sous Node 26 est conservé comme échec de harnais : le lanceur canonique
refuse toute version autre que Node 24 et les dépendances racine héritées étaient incomplètes. La relance avec
Node 24.22.0 et le lockfile identique au worktree T1 a passé sans changement de code.

### Raccordement T1 en lecture seule

Le relevé T1 `runtime-current.json` atteste, au seul instant enregistré, quatre services healthy (application,
watchdog, live-worker, analysis-worker), `restart_count=0`, six agents structurés, `database.positions=0` et
`financial_orders=0`. L'import du contrat T1 conserve `financialActions=forbidden` et
`automaticRestarts=forbidden`, refuse une qualification globale lorsque des observations manquent et déduplique
le replay d'une observation identique. Aucun fichier T1 réservé n'a été modifié.

Ces preuves ne démontrent pas une endurance 24 h, la livraison réelle des alertes, l'état live des files ou des
circuit breakers, une perte réseau réelle, un redémarrage partagé ni une restauration de production. Ces points
restent `BLOCKED_EXTERNAL`/`NON TESTÉS` en l'absence de fenêtre FINAL16 et d'autorisation dédiée. Les pertes
réseau, doublons, pannes, reprises, idempotence et charge sont uniquement `PASS` en simulation déterministe.

## Frontières respectées

- Aucun fichier `watchdog*.mjs`, `live-worker.mjs` ou `analysis-worker.mjs` modifié.
- Aucun conteneur ou processus démarré, arrêté ou redémarré.
- Aucun secret ou fichier `.env*` lu.
- Aucun ordre, fournisseur payant, migration, push ou déploiement.
- Aucune sauvegarde ou donnée métier modifiée/supprimée.
- Protections `LIVE_TRADING_ENABLED=false`, D2=A et NIYAMA non touchées.

## Preuves fraîches

Commande canonique :

```text
node --test deploy/ovh/supervision-core.test.mjs deploy/ovh/supervision-runtime.test.mjs deploy/ovh/supervision-load.test.mjs deploy/ovh/backup-verifier.test.mjs
```

Résultat précommit frais : `21/21 PASS`, `0 FAIL`, durée totale `228.81 ms`. La charge de 5 000 snapshots riches
a pris `151.79 ms` pour un plafond de 8 secondes. `node --check` des trois modules, ESLint des sept fichiers JS
et le parse de `supervision.example.json` sont PASS. Le SHA produit et la gate postcommit sont consignés
ci-dessous ; aucune preuve de runtime OVH n'est revendiquée.

Commit produit : `fea032ca649b403aa8ccc255fbdbfd2c5c143558`. Gate postcommit sur ce contenu : `21/21 PASS`,
`0 FAIL`, durée totale `236.93 ms`, charge de 5 000 snapshots `159.17 ms`. Aucun push ni déploiement.

GitNexus `1.6.12` a relu l'index MIDAS, indexé au commit `154a12e` le 19 septembre. `detect-changes --scope
staged` rapporte 12 fichiers, quatre symboles documentaires, zéro flux affecté et un risque LOW. La revue directe
borne le delta à de nouveaux fichiers de supervision et à cette documentation, mais ces nouveaux modules ne
figurent pas dans l'index ancien : la couverture graphe exhaustive reste honnêtement `UNKNOWN`.
