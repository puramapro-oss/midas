# MIDASQUOTA — clôture locale, 2026-10-01

Base relue : `52140baba319d773c2b73b88295069f20f5a3925`, branche `renfort/r4-midas-trade-quota-race`. Le payload exact testé est lié par SHA-256 dans `midasquota-closure-20261001/manifest.json` ; le commit contenant ce rapport doit avoir ces mêmes blobs. Aucune preuve de production n'est revendiquée.

## Défauts et correction

- Le CAS quotidien suivi d'une insertion et d'une annulation compensatoire ne garantissait pas ensemble quota, capacité et persistance. La migration **010** fournit une transaction service-only : verrou du profil, lecture verrouillée des paramètres, limites du plan canonique, remise à zéro expirée, comptage des positions, insertion et incrément du quota. Un échec annule toute la transaction. Deux snapshots concurrents REPEATABLE READ/SERIALIZABLE ne peuvent pas valider un comptage périmé.
- Le moteur paper appelle exclusivement cette RPC. Une RPC absente, une sauvegarde sans ID ou une donnée financière invalide échoue sans repli vers un INSERT direct. Un refus de quota remonte en HTTP 429. Les anciens helpers restent compatibles et durcis, mais aucun appel applicatif ne les utilise désormais.
- Les clients authentifiés ne peuvent ni insérer directement une position, ni modifier plan/compteur/échéance/rôle, ni supprimer/recréer un profil pour effacer son historique. Les profils restent provisionnés par le trigger auth et supprimés par le cycle serveur. Une position fermée ne peut pas être réouverte ou transférée à un autre utilisateur.
- Le montant explicite est évalué par le vrai Shield, puis transmis sans recalcul au moteur. Profil, paramètres, positions, historique et connexion indisponibles refusent l'exécution. Les comptes exacts détectent une réponse PostgREST tronquée, même en dessous de 5 000 lignes ; les données de risque non finies ou manquantes sont refusées.
- Un échec d'audit après persistance conserve le succès et l'identifiant du trade avec un avertissement. Un échec d'insertion ne produit pas de faux audit `paper_executed`.
- Le cron remet chaque compteur à zéro avec sa propre échéance. Toute erreur reste explicite, sans UPDATE global de secours.

## Réparations locales des gates

Une fermeture `>` manquait dans ChatModal. Le test légal employait une option de mock absente des types Node installés : `namedExports` est compatible avec ces types et le runtime testé (dépréciation runtime explicite, sans échec). Le lint autorise les imports CommonJS uniquement dans les tests `.cjs`. Next résout maintenant les packages locaux réellement installés et leur ancêtre commun, avec des alias relatifs compatibles Turbopack. Aucun paquet n'a été réinstallé et aucun checkout tiers n'a été modifié.

## Vérification

| Commande / preuve | Résultat |
| --- | --- |
| `MIDAS_TEST_PG_SOCKET=/private/tmp/midasquota-resume-20261001-1138 node --test tests/midasquota/atomic-quota.test.mjs tests/midasquota/execution.test.mjs` | 40/40 PASS |
| `node --test tests/midasquota/legacy-quota.test.mjs` | 11/11 PASS |
| `npm run test:unit` | 103/103 PASS, dont les six niveaux de risque et le stress CAS |
| `node --experimental-strip-types --experimental-test-module-mocks --test src/app/api/legal/my-data/route.test.ts` | 1/1 PASS |
| `node --test tests/*.cjs` | 2 fichiers PASS |
| `node node_modules/typescript/bin/tsc --noEmit --incremental false` | exit 0 |
| `node node_modules/eslint/bin/eslint.js` | 0 erreur ; 1 warning dans une ancienne preuve Playwright préservée |
| `npm run build`, environnement synthétique décrit ci-dessous | PASS, 174 pages générées ; avertissements Next middleware/Edge historiques |
| `node scripts/check-niyama-decisions.mjs` | PASS D1=C / D2=A |
| `git diff --check` et `git diff --cached --check` | PASS |
| Politique canonique, exécutée dans `/Users/matissdornier/purama` | POLICY_OK |

PostgreSQL 18.4 a été initialisé exclusivement sous `/private/tmp/midasquota-resume-20261001-1138`, sans écoute TCP. Les vraies migrations 001, 007 et 010 ont été appliquées, 010 deux fois pour vérifier sa réexécution. Les primitives auth et rôles Supabase sont locaux. Les 14 tests SQL vérifient les courses N=25, dernier quota, isolation entre comptes, reset concurrent, rollback, restrictions de rôle et payload du vrai moteur. Ce dernier utilise un adaptateur pg, **pas un serveur PostgREST**. Le cluster a été arrêté après les tests, sans effacer les preuves.

Les 26 tests d'exécution utilisent les sources TypeScript réelles et remplacent uniquement leurs imports d'IO. Les données de marché sont simulées ; aucun provider live, ordre réel ou testnet n'est sollicité. Les 11 tests des anciens helpers sont une copie versionnée des spécifications RED préexistantes ; les originaux sont intacts.

Build reproductible : environnement vidé avec `env -i`, `PATH=/opt/homebrew/bin:/usr/bin:/bin`, `NEXT_TELEMETRY_DISABLED=1`, URL Supabase `http://127.0.0.1:55440`, clés Supabase `synthetic-local-proof`, clé Stripe `sk_test_synthetic_local_proof`, et `NODE_OPTIONS=--require=./tests/midasquota/build-guard.cjs`. Ce guard a exactement les mêmes octets que le preload utilisé pour le build. Il interdit la lecture `.env*` et restreint les accès Node aux hôtes locaux et aux polices Google ; ces valeurs ne sont pas des secrets. Aucun fichier `.env*` n'a été lu. Le build ne prouve pas une connexion à Supabase, Stripe ou un exchange.

## GitNexus et revue

Runner 1.6.12 compilé dans `/private/tmp`, index isolé et aucune modification du checkout GitNexus tiers. Analyse : `--index-only --skip-fts --workers 2 --max-entry-point-candidates 2000 --max-process-branching 1024 --max-process-trace-depth 40 --max-processes 50000` ; 980 flux, aucune troncature de processus. Les analyses d'impact précédant les éditions sont archivées. Les points d'entrée/framework sans appelant résolu ont été vérifiés par recherche textuelle (imports DashboardShell, endpoints et cron) ; UNKNOWN ne signifie pas inutilisé.

Le résultat structuré `detect-full.json` examine les 14 fichiers applicatifs/tests préparés, 210 symboles et 27 flux, avec `partial` et `truncated` absents. Risque global **critical**, annoncé avant commit. La vue CLI affichait seulement 15 symboles/10 flux : elle a été remplacée par l'appel complet au backend `detect_changes`. La revue rattache les flux Shield aux tests de risque et d'exécution, les flux SQL à PostgreSQL réel, les flux fournisseur à leurs frontières simulées et les flux ChatModal à la correction syntaxique et au build. Le helper de build ajouté ensuite est un outil de preuve, sans import applicatif. L'index final sera rafraîchi au SHA du commit local.

## Préservation et portée

Les 19 fichiers présents en WIP au démarrage ont été vérifiés identiques avant préparation du commit. BATON.md et task_plan.md reçoivent uniquement un ajout de passation après commit ; leurs modifications antérieures restent hors index. Les audits et fichiers de reprise préexistants ne sont ni réécrits ni committés. Aucun reset, clean, stash, rebase, push, déploiement, migration distante ou écriture dans LOCKS.md.

La migration 010 est **locale, non appliquée à distance**. Elle doit précéder une éventuelle intégration/déploiement du code ; sans elle, l'exécution échoue volontairement. Le périmètre local quotas/exécution/concurrence est vérifié ; le rapport ne certifie ni E2E navigateur authentifié, ni environnement distant, ni readiness Store/release. La suite navigateur historique échouée n'est pas transformée en PASS.
