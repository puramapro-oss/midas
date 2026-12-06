# Reprise différentielle d647846 — 26 octobre 2026

Base : `d647846ea29916280e41e54fd51c30c6335da266`. Livraison : commit contenant ce rapport. T01 seul intégrateur, même worktree r2. Aucun travail T02–T09 réintégré ni fichier réservé tiers modifié. Réservations append-only des deux registres vérifiées avant modification.

## Ajouts locaux vérifiés

- `Sidebar.tsx` et `BottomNav.tsx` rendent accessible le panneau existant `/dashboard/modes` sur desktop/mobile. Cinq destinations mobiles conservées, lien Modes ajouté, noms accessibles complets et texte borné. Deux tests DOM réels des composants passent sans réseau. Les trois profils et leurs restrictions restent ceux de d647846 ; cliquer un mode ne lance aucun ordre.
- `src/lib/ai/jev-grok-adapter.ts` : adaptateur pur et indépendant, manifeste versionné strict à six rôles explicitement fournis, observations de même propriétaire/instantané/instrument, refus sans résultat partiel. Aucun rôle, prompt, modèle ou méthode du guide inventé. Résultat `evidence_only`, jamais une qualification fournisseur/méthode ni une autorité d'ordre. 14 régressions passent ; le profil Jev reste indisponible.
- Harnais navigateur existant adapté aux deux exécutables Chrome1234/WebKit2336 déjà installés, sans téléchargement. Assertions ajoutées sur liens actifs et zones tactiles à320/390/1440px. Syntaxe PASS ; **ces assertions ne sont pas exécutées** et leur réussite visuelle n'est pas revendiquée.
- Revue React du delta : listes statiques et clés existantes, aucun nouvel effet/fetch/SDK, `prefetch=false`, navigation sémantique et `aria-current`, libellés accessibles ; aucun réglage financier côté client. Revue statique et DOM, pas preuve navigateur.

## Commandes réellement exécutées

Node24.21.0 existant, dépendances/lockfile inchangés, sans réinstallation.

| Commande depuis le worktree r2 | Résultat / preuve |
|---|---|
| Node24 `node_modules/vitest/vitest.mjs run` sous environnement isolé et build-guard existant | **636/636 PASS,55 fichiers** ; `vitest-final.log` |
| Node24 `node_modules/typescript/bin/tsc --noEmit --incremental false` | **exit0** ; `typecheck-final.log` |
| Node24 `node_modules/eslint/bin/eslint.js .` | **exit0,0erreur/102avertissements** ; `lint-final.log`. Aucun diagnostic dans les fichiers du delta. Fichiers tiers non corrigés. |
| `python3 -B …/followup/test-demo-instrument-search.py` | **8 tests PASS** ; `demo-search-tests.log` : budget/429/sans-retry/identité, cinq refus de risque, 404, marge invalide, prix périmé après marge, erreur privée expurgée |
| Node24 `--check` des deux scripts E2E et analyse AST des deux scripts Python | PASS ; `verification.json` |
| Node24 `…/followup/prepare-e2e.mjs` | **exit2 BLOCKED_NOT_EXECUTED**, pas PASS E2E ; `e2e-readiness.json` |
| `python3 -B …/followup/demo-instrument-search.py` | **exit2 BLOCKED_NO_ADMISSIBLE_INSTRUMENT** ; reçu horodaté22:35:48UTC |
| `git diff --check`, scan borné de secrets du delta | PASS ; `verification.json` |
| GitNexus impact et detect_changes via runner canonique | **UNKNOWN**, exit1 EPERM cache npm externe/root-owned ; trois logs conservés. Aucun changement des permissions/cache ni réindexation. |

Le build de d647846 était PASS ; il n'est **pas** promu en preuve de ce nouveau delta. Nouveau build **NOT_TESTED/DISK_PRESSURE** : environ3,85Gio libres au dernier relevé local, contre5,41Gio à l'inventaire22:43UTC. Aucune installation/build/collecte lourde, aucun nettoyage tiers entrepris. Les tests Node/Python/SQL inchangés du parent ne sont pas relancés sans changement pertinent.

## E2E — préparation et blocages exacts

`e2e-readiness.json` fournit la commande complète reproductible, les chemins, versions et empreintes attendues. Il ne lance ni serveur, ni navigateur, ni initdb. GoTrue/Authv2.197.0 : archive ET binaire canoniques absents ; Valkey8.1.10 : serveur/CLI canoniques absents. Aucun exemplaire alternatif trouvé lors de la recherche bornée des dossiers MIDAS/Auth/Valkey temporaires. PostgreSQL/PostgREST et navigateurs présents n'établissent pas leur bon fonctionnement.

Les échecs déjà documentés restent des préconditions, sans nouvelle tentative aveugle : initdb macOS `shmget`/SHMMNI (pas une erreur d'espace disque), Chrome MachPort1100/SIGTRAP et WebKit134 avant assertions. **Propriétaire T08/runtime/infrastructure** : fournir hôte isolé navigateur/IPC fonctionnel, bundles épinglés vérifiés, capacité et ports de test exclusifs. Aucun `ipcrm`, `sysctl`, redémarrage partagé ou désactivation du sandbox. Installer des dépendances ne résoudrait pas à lui seul les refus IPC/navigateur.

## Schéma PostgreSQL — réutilisation sans doublon

SQL exact `supabase/migrations/20261026210000_demo_account_isolation.sql`, SHA256 `22c99a6689ec839758aeca93b6036f26fc78fd172d3cf35d61d17455551504a4`. Huit empreintes SQL/runtime/preuves inchangées vérifiées contre d647846. Réutilisation des **8 PASS PostgreSQL15.8 natifs** de `../postgres-recovery.json` : six tables, arrêt démo armé par défaut, crash serveur immédiat/WAL, inconnu/idempotence durable, restauration logique isolée, ACL/RLS/append-only, halt global et sentinelle MT4, refus de rejeu et rollback transactionnel réel. Ces preuves ne sont ni un test de perte de l'hôte ni une restauration du backup production.

**Propriétaires PostgreSQL et T08/runtime** : demande ciblée de revue/adoption envoyée aux canaux existants `/root/pg_native_closure` et `/root/t08_backup_restore`, sans relance ni ACK supposé. Schéma/pool/lecteur/scheduler démo restent à adopter/provisionner ; aucune nouvelle migration de production appliquée. Quatre migrations historiques non rejouées. Chaîne de sauvegarde fraîche chiffrée hors OVH/restauration toujours à réceptionner de T08 avant promotion.

## MT5 démo — recherche bornée en lecture seule

Reçu `demo-instrument-search.json`,26/10/2026à22:35:48UTC. Identité et droits MT5 DEMO confirmés, compte et jeton distincts du MT4, positions/ordres démo vides. **11 lectures/calculs tentés,0retry,0appel d'ordre,0requête au compte réel,0écriture.** Aucune nouvelle clé demandée.

Limites diagnostiques existantes conservées :100USD par ordre, fraîcheur5000ms, spread25bps, slippage estimé20bps. Elles ne constituent pas une autorisation d'exécution démo.

| Instrument | Volume minimum | Notionnel minimum USD | Âge ms | Spread bps | Refus |
|---|---:|---:|---:|---:|---|
| LTCUSD |0,01|56,96|3176|180,69|spread/slippage estimé|
| ADAUSD |0,01|20,82|19674|312,20|périmé + spread/slippage estimé|
| XLMUSD |0,01|16,93|20512|154,76|périmé + spread/slippage estimé|
| BCHUSD |0,01|28,014|2067|118,50|spread/slippage estimé|

Les quatre minimums respectent100USD ; **aucun des quatre instruments examinés n'est admissible**. Cela ne prouve pas l'absence de tout autre instrument chez le broker. Marge **NOT_QUALIFIED** : le calcul est volontairement conditionné aux autres portes vertes et n'a pas été appelé. SL/TP et mode de trading déclarés par le broker, acceptation effective **NOT_TESTED**. EURUSD refusé au jalon précédent n'a pas été retesté sans modification. Le halt global reste true et prioritaire ; aucun cycle démo n'est tenté pour forcer une preuve.

**Propriétaire T01 / qualification broker avec T08/runtime** : données admissibles et contexte démo légitimement exécutable sous arrêt global prioritaire avant ouverture/SLTP/modification/fermeture/réconciliation. Ne relever aucun plafond ni désarmer l'arrêt global pour passer un test. Qualification MT4 réel séparée et non démontrée.

## Modes — raccordement restant réellement bloqué

Les liens UI sont corrigés. Page et API utilisent encore `buildMidasModesView(null)` : **analyses indisponibles**, sans résultats inventés. Le producteur actuel `educational-analysis` conserve seulement un résumé `ai_memory`, insuffisant pour attribuer chaque observation à un propriétaire/modèle/instantané comparable. Aucun appel IA payant ou changement du coordinateur réservé.

**T01 intégration + propriétaire du producteur d'analyse à confirmer** : contrat serveur et source autorisée fournissant les observations complètes. Aucun transfert T02/T06 supposé à partir des anciennes missions. **Propriétaire du guide/utilisateur** : guide exact/version/droits, six rôles/modèles/IO et budgets/erreurs/cadence pour finaliser Jev+Grok ; adaptateur générique prêt, méthode et appels fournisseurs non qualifiés.

## Limites de livraison

Aucun déploiement, nouveau build d'image, migration production, paiement, appel d'ordre, hausse de plafond ou changement de secret/protection. `LIVE_TRADING_ENABLED=false`, `MIDAS_D2_DECISION=A`, `NIYAMA_LIVE_EXECUTION=DENIED`, halt global true. Radar momentum et six fichiers WIP étrangers inchangés par empreinte. Production observée au jalon précédent :source6356c2b9/imageb9c754fb,4/4healthy ; **pas une nouvelle observation à l'heure de ce rapport**. Aucun rollback reconstruit, aucune ancienne autorisation expirée réutilisée.

Verdict : **LOCAL_PARTIAL_PASS / E2E_BUILD_AND_BROKER_BLOCKED**. Pas de déclaration PRODUCTION_READY ni trading réel opérationnel. Les seules suites sont les préconditions infrastructure/observations/guide et la qualification broker admissible décrites ci-dessus, puis les gates affectées.
