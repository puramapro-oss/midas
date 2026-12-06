# T1 — qualification isolée d'exécution, 20 octobre 2026

**PASS local : 29 cas distincts ; trading réel et démo non qualifiés par ces essais.**
Aucun appel réseau fournisseur, aucun ordre financier, aucune clé lue ou créée,
aucune mutation de l'environnement de production, des plafonds ou consentements.
Les indicateurs d'autorisation des fixtures sont des arguments synthétiques,
pas des modifications de `process.env` ou du coffre.

## Reprise, périmètre et corrections

Les preuves des audits `midas-t1-coordinated-deploy-20261020` et
`midas-t1-postdeploy-blockers-20261020` ont été relues. Le cycle ouverture
partielle → reprise → fermeture simulée, les annulations concurrentes, les
contrôles de risque et les protections Kraken déjà validés n'ont pas été
rejoués pour gonfler ce bilan. Les nouveaux cas traitent des lacunes distinctes.

| Défaut reproduit | Correctif local et preuve |
| --- | --- |
| Même ordre, position MetaApi changée ou disparue | `persistObservation` refuse la dérive ; reçu antérieur conservé. 2 rouges avant correction, 3 verts avec témoin positif |
| Nouvelle ouverture MT4 sur un symbole déjà détenu | `assertLiveRisk` refuse la seconde ouverture ; le stockage actuel est agrégé par symbole et ne doit pas fusionner deux tickets MT4. Deux cas rouges corrigés, première ouverture toujours admise dans la fixture |
| Première exécution remplie sans position identifiée | L'adaptateur conserve l'ordre pour relecture mais ne produit pas de remplissage comptabilisable sans identité de position |
| `positionId` substitué à un ordre absent | Fallback retiré ; aucun appel de lecture d'ordre avec un identifiant de position |
| Fermeture reçue pour un autre ticket | L'identité attendue de l'intention est vérifiée à la soumission et à la réconciliation ; identité étrangère ou absente reste unknown |
| Coûts d'un reçu à identité étrangère conservés comme référence | Quantité, prix et frais non fiables sont retirés ; une relecture conforme peut ensuite confirmer sans être bloquée par les coûts étrangers |

Le sous-agent n'a modifié que les deux fichiers produit attribués explicitement :
`src/lib/live-execution/adapters.ts` et `metaapi-receipts.test.tsx`.
Les gardes `engine.ts` et `risk.ts` sont corrigées par T1 principal à partir des
reproductions de ce répertoire. Aucun changement des fichiers réservés T06 ou
IAO/SMARANA, aucun commit ou déploiement effectué par ce sous-agent.

GitNexus avant les éditions produit : `metaApiReceipt` LOW, deux appelants
directs ; `reconcile` LOW, trois appelants, un processus regroupé ; `submit`
UNKNOWN à cause de la résolution d'interface. Les appels dynamiques ont été
revus manuellement dans `dynamic-callers.txt` ; UNKNOWN n'a pas été interprété
comme absence d'impact. L'index est celui demandé, sans reconstruction concurrente.
Les impacts sont conservés dans `impact-*.json`.

## Résultats exécutés

| Suite | Résultat | Preuve |
| --- | --- | --- |
| Nouvelles frontières d'identité/position/risque | **12 PASS** | `final-boundaries-green.log` |
| Régression des reçus MetaApi concernés | **15 PASS** | `metaapi-receipts-green.log` |
| Reprise après mort réelle de processus fils | **2 PASS** | `process-recovery.log`, `process-recovery-results.json` |
| ESLint produit attribué et harnais | PASS | `lint.log` |
| Syntaxe Python du harnais SQL | PASS | AST validé ; aucune exécution SQL déduite de cette validation |

**29 cas distincts : 14 nouveaux et 15 régressions ciblées.** Les sept fixtures
historiques qui représentaient des exécutions valides ont reçu une identité de
position explicite ; aucune assertion de protection n'a été affaiblie.
Les relances rouges/vertes ne sont pas additionnées. Les 250 replays sont un
scénario dans les deux tests processus, pas 250 tests ou des heures d'endurance.

Le premier lancement du harnais processus échouait parce qu'esbuild n'est pas
installé. Il utilise maintenant le compilateur TypeScript déjà disponible,
sans installation ni téléchargement. L'échec initial de fixture reste tracé
séparément, sans être présenté comme défaut du produit.

## Reprise de processus : preuve et limites

Le harnais transpile le vrai moteur, adaptateur, contrôle de risque et client
`PostgresLiveExecutionLedger`, puis exécute des processus Node 24 distincts.
Le transport fournisseur et le RPC sont remplacés par des fixtures locales.
Le RPC écrit un fichier privé avec `flush: true`. Aucun PostgreSQL partagé
n'est utilisé et cette fixture ne prouve pas les transactions SQL.

1. Après persistance d'un remplissage partiel, le processus fils reçoit
   réellement `SIGKILL`. Un nouveau processus récupère ordre, position,
   quantité et frais puis réconcilie. Une seule soumission fictive est comptée.
   250 replays restent confirmés sans nouvelle lecture ni soumission. L'arrêt
   d'urgence refuse ensuite l'action avant le fournisseur.
2. Après acceptation fictive, avant réception/persistance du reçu, `SIGKILL`
   laisse le journal sans identifiant fournisseur. La reprise reste `unknown`
   et ne resoumet pas. **Ce cas ne démontre pas une récupération automatique** :
   une résolution de l'identité du ticket reste nécessaire. Aucune certitude
   n'est inventée et aucun ordre n'est dupliqué.

Les latences médiane/p95 de `process-recovery-results.json` sont celles d'une
fixture de replay locale ; elles ne mesurent ni le broker, ni OVH, ni 24 heures
de stabilité. Une panne électrique ou une restauration PostgreSQL n'est pas
prouvée par la mort du processus Node.

## PostgreSQL isolé : BLOCKED, zéro test exécuté

Les binaires PostgreSQL Homebrew existent. L'initialisation d'un cluster privé
sans TCP échoue avant le démarrage : `shmget(size=56)` retourne `ENOSPC`.
Les **32 identifiants SysV disponibles sont occupés** (`kern.sysv.shmmni=32`).
Le disque dispose d'environ 50 Gio : cet échec n'est pas une saturation disque.
Aucun segment, paramètre noyau ou processus d'un autre agent n'a été touché.
Le sémaphore heavy a été réservé puis libéré uniquement par son détenteur.

`postgres-recovery-red.log` conserve la tentative ; `postgres-blocked.json`
classe explicitement BLOCKED, zéro test. Le JSON brut de la tentative avec
zéro PASS/zéro FAIL ne doit pas être interprété comme un succès. Le harnais
`postgres-recovery.py` est préparé pour WAL, crash, replays, annulation partielle,
RLS et immutabilité sur migrations réelles. **Il n'est pas certifié exécuté**.
Son contrôle direct de fusion de tickets SQL est une défense supplémentaire à
qualifier : les nouvelles gardes TypeScript ne sont pas prétendues migrer SQL.
Il ne faut pas lancer ce harnais sur une base existante.

Revue de concurrence du code existant : `loadServerLiveAdmission` capture la
révision avant les lectures de position ; `prepare_live_execution_intent_guarded`
verrouille le compte/fournisseur et rejette une révision périmée ou une intention
non résolue. Aucun défaut supplémentaire de concurrence n'a été démontré ici.
Cela reste une revue, pas un nouveau test PostgreSQL réussi.

## Ce qui reste bloqué

- **Modification d'ordre/SL/TP** : le contrat d'intention ne propose que
  `open` et `close`; aucun chemin `POSITION_MODIFY`/`ORDER_MODIFY` n'est raccordé.
  Les états de reçu `ORDER_STATE_REQUEST_MODIFY` ne constituent pas une capacité
  de modification. Aucune fonctionnalité fictive déclarée livrée.
- **Kraken** : `KRAKEN_ATOMIC_PROTECTION_UNAVAILABLE` reste en place ; les
  ouvertures restent refusées tant que la protection requise n'est pas qualifiée.
- **MetaApi effectif** : aucune ouverture, fermeture ou activation SL/TP observée
  chez le fournisseur ; compte MT4 démo distinct requis selon le parcours existant
  `deploy/ovh/METAAPI-DEMO-QUALIFICATION.md`. Ne pas utiliser le staging réel.
- **Journal SQL et endurance** : PostgreSQL isolé indisponible pour la nouvelle
  épreuve, aucune endurance réelle 24 h ni restauration partagée exécutée.
- **Déploiement** : correctifs locaux à intégrer au candidat T1 et à la fenêtre
  FINAL16 ; ces preuves ne valent pas autorisation ou confirmation de déploiement.
- **Consentements** : aucun accès OVH/SQL de production dans ce sous-lot ; leur
  état pending et la procédure mandatée sont vérifiés par T1 principal.

Les seules interventions externes à ce sous-lot sont la coordination de la
ressource de test PostgreSQL, l'accès à un compte démo distinct et, après
qualification, l'approbation financière traçable. Aucun secret dans Codex,
aucune nouvelle clé, aucun relèvement de plafond ne sont demandés.
