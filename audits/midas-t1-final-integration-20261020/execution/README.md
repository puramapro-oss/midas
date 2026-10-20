# T1 — exécution et réception T06 v2, 20 octobre 2026

## Résultats bornés

| Contrôle | Résultat | Preuve / limite |
| --- | --- | --- |
| Preuve SQL antérieure | PASS, 27/27 empreintes identiques | `sql-proof-reuse.json` ; les 42 tests PostgreSQL embarqué déjà PASS ne sont pas rejoués |
| PostgreSQL natif privé | BLOCKED | `native-capacity.json` : 32 segments SysV pour `kern.sysv.shmmni=32`, à 20:41:05 UTC ; aucun segment supprimé, aucun serveur démarré |
| Libération du sous-lot T06 v2 | PASS | HEAD propriétaire `6a344f7975d45bba593c211232b2918d21f44c0f`, produit `c20377588963bfc31d8891913b07ded30f58e7b3`, worktree propre, DONE_LOCAL / INTEGRATION_READY |
| Contrats nouveaux consommateur T1 × T06 v2 | PASS 8/8 | `t06-cross-contract.tap`, 274.32 ms ; sources exactes importées en mémoire, seule résolution des imports adaptée |
| Consommateur réel et empaquetage après réception | PASS 5/5 | `t06-consumer-regression.tap`, 48.93 ms ; adapter réel, cœur reçu, parcours récursif des imports Docker |
| Lint ciblé | PASS | `t06-lint.log`, aucune sortie |
| Supervision complète 24/7 | BLOCKED | Le consommateur reste limité aux quatre sondes HTTP ; aucun producteur complet d'état T06 n'a été ajouté |
| Modification SL/TP | MANQUANT / BLOCKED | Contrat financier et journal de modification absents ; ce n'est pas une permission fournisseur démontrée manquante |
| Adoption autonome d'une soumission inconnue sans ticket | MANQUANT / BLOCKED | Recherche pure disponible ; aucun lecteur fournisseur qualifié ni transaction d'adoption raccordés |

**13 tests exécutés dans ce sous-lot : 8 nouveaux, 5 régressions de consommateur affectées, zéro échec.** Les 37 tests de la livraison T06 et les 42 tests SQL antérieurs sont des preuves réutilisées, pas des tests exécutés à nouveau ici. Aucun build, ordre, accès fournisseur, accès SSH, modification de secret, consentement ou plafond.

## Réception autorisée, sans second runtime

Après accord explicite du parent T1 et analyses d'impact, cinq fichiers sont reçus octet pour octet depuis le HEAD T06 libéré :

- `deploy/ovh/supervision-core.mjs` ;
- `deploy/ovh/supervision-evaluators.mjs` ;
- `deploy/ovh/supervision-core.test.mjs` ;
- `deploy/ovh/supervision-state.schema.json` ;
- `deploy/ovh/supervision-state.example.json` (documentation, pas une observation utilisée au runtime).

L'unique adaptation T1 est une ligne Dockerfile copiant `supervision-evaluators.mjs` à côté de `/app/supervision-core.mjs`. Sans cette dépendance nouvellement extraite, le watchdog ne démarrerait pas. Le test d'empaquetage parcourt tous les imports relatifs des trois workers et passe avec cette ligne.

`watchdog-supervision.mjs` et `watchdog.mjs` restent inchangés. Le résumé conserve `scope=endpoint_observations_only`, `fullQualification=false`, `financialActions=forbidden` et `automaticRestarts=forbidden`. Le cœur passe à `midas.supervision.v2`. Aucune lecture de fournisseur, aucun ordonnanceur et aucun service de supervision concurrent ne sont créés.

La clause de libération v2 est documentée dans le worktree T06 : `audits/midas-t06-supervision-20261020/FINAL16-HANDOFF.md`, `HANDOFF-T1-V2.md` et le début de `BATON.md`. Le claim global est DONE_LOCAL mais cite encore l'ancienne révision et ses 21 tests ; il confirme l'ownership, pas la version des octets reçus. Le handoff final, le produit et HEAD sont liés dans `t06-delta-manifest.json`. Les BATON, task_plan, runtime, runbook et travaux réservés T06 ne sont pas écrasés ou fusionnés.

## Périmètre et limites des tests

Les huit contrats croisés vérifient la correspondance exacte produit/HEAD T06, les quatre sondes saines, les sondes manquantes/dupliquées/échouées/lentes, les temps et latences malformés, l'absence d'ordres et de réconciliation, leur fraîcheur future/périmée, les échecs de réconciliation critiques, le refus des reprises financières, les nouveaux champs de schéma et la dépendance Docker. `fetch` est remplacé par un refus comptabilisé : zéro appel. Aucun notifier ou exécuteur n'est appelé. Le test de schéma vérifie ses exigences ; il ne remplace pas une validation exhaustive JSON Schema.

Un résultat HTTP favorable ne devient pas une preuve d'état des ordres. Avec l'entrée actuelle du watchdog, `orders.status` et `reconciliation.status` restent `unknown`, les compteurs/source inconnus restent `null`, et le cœur complet retourne `NOT_READY`. L'adapter ne publie pas cette readiness comme s'il disposait de tous les composants.

Le handoff T06 suppose un producteur complet d'état que T1 ne possède pas encore. Il faudra raccorder des observations vérifiables des agents, fournisseurs, positions, ordres, fins de réconciliation, files, circuits, ressources et sauvegardes à leur propriétaire. Il est interdit de remplir arbitrairement les compteurs à zéro ou les dates à maintenant. La réception du cœur seule ne qualifie ni l'endurance 24 h, ni les alertes effectivement livrées, ni une reprise fournisseur.

GitNexus a été consulté avant réception pour les 21 fonctions préexistantes, avec `ageMs` désambiguïsé par UID. `buildSupervisionSnapshot` est LOW : un appelant direct `summarizeWatchdogChecks`, puis `cycle` watchdog, zéro processus indexé. `iso` est MEDIUM avec cinq appelants. Les exports sans appelants indexés restent UNKNOWN ; la recherche complémentaire ne trouve que leurs définitions dans le produit. Aucun HIGH/CRITICAL. L'index est 11 commits en retard : cette limite est conservée, aucun reindex concurrent n'a été fait. Les rapports d'impact ne sont pas une preuve d'absence universelle d'appelants.

## SQL et reprise native

La migration restrictive `20261020190000_live_execution_identity_guards.sql` et les 27 artefacts scellés correspondent aux empreintes du lot antérieur. Les 42 tests PGlite / PostgreSQL 18.3 prouvent DDL, PL/pgSQL, RLS, transactions, intégrité des identités, partiels et rejouabilité des frais sur fixtures. Ils ne prouvent pas WAL, panne électrique ou concurrence multi-session native.

La capacité locale reste bloquée à 32/32 segments ; 19 Gio libres sont observés sur le disque. Aucun réglage kernel, nettoyage IPC, démarrage de service partagé ou réservation du slot lourd n'a été tenté. Le harnais natif privé existant reste réutilisable après libération effectuée par les propriétaires identifiés, ou dans un environnement Linux isolé attribué à T1. Un slot et un cluster privés devront être coordonnés avant exécution ; ne pas supprimer les segments d'autres tâches pour obtenir un PASS.

## Deux lacunes d'exécution toujours explicites

1. **Modification d'ordre/SL/TP** : `service.ts:16` n'accepte que `open|close`. La nouvelle migration restrictive refuse désormais les opérations non reconnues ; la vulnérabilité historique « autre opération traitée comme close » est corrigée dans le lot SQL déjà validé. Il manque un contrat distinct sans remplissage, une identité de ticket fraîche, une politique de modification explicite, la comparaison de version, le journal et la relecture fournisseur. Les tests précis sont conservés dans `audits/midas-t1-blocker-resolution-20261020/execution/PROTECTION-MODIFICATION-TEST-PLAN.md`. Aucun changement d'exposition ne doit être déduit d'un accusé de modification. Le préflight `deploy/ovh/metaapi-demo-preflight.py` existe mais effectue seulement trois lectures d'identité ; ce n'est pas un exécuteur de démo. Aucun compte démo ou coffre n'a été inspecté ici.
2. **Soumission inconnue sans orderId** : `adapters.ts:55` et `:133`, puis `reconciliation.ts:54`, exigent l'identifiant connu. `order-discovery.ts:25` conserve `canAdopt=false`, `canConfirm=false`, `canResubmit=false`. Le contrat pur borné prépare une recherche sûre, sans l'utiliser contre un fournisseur. Kraken `cl_ord_id` est disponible dans le SDK, mais l'exhaustivité/attribution fournisseur n'est pas qualifiée. MetaApi transmet `clientId`, pas un commentaire garanti ; son aller-retour historique reste à qualifier. Une adoption durable exigerait identité exacte compte/propriétaire, ticket unique, provenance et CAS atomique ; la migration actuelle refuse volontairement l'adoption arbitraire d'un inconnu. L'absence de résultat ne permet jamais une resoumission.

Ces lacunes fonctionnelles sont distinctes des permissions fournisseur, de la disponibilité d'un compte démo et de l'approbation financière. Elles ne sont pas comblées par la supervision v2. Les sources et lignes vérifiées sont listées avec empreintes dans `evidence.json`.

## Prochaine intégration autorisée

Le parent T1 peut inclure les six fichiers produit reçus/adaptés dans son candidat, exécuter ses gates globaux puis demander la fenêtre FINAL16 du candidat exact. Ce sous-agent ne crée aucun commit et ne déploie rien. Les prochaines étapes techniques sont le producteur d'observations complet et les contrats d'exécution encore absents ; la qualification fournisseur et les approbations financières restent des gates distincts. Trading réel toujours désactivé.
