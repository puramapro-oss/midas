# MIDAS T1 — Auth, permissions et clôture locale, 13 octobre 2026

> Mise à jour13octobre : ce rapport décrit le jalon c6 historique. Lire [CORRECTIONS-20261013.md](CORRECTIONS-20261013.md) pour la correction des défauts T8 et les nouveaux parcours critiques. Les résultats ci-dessous ne constituent pas un ACK indépendant du nouveau candidat.

## Sujet, propriété, provenance

T1 canonique, session01a12d4c-8f63-73f1-b72a-9a102d1aa82f, branche codex/midas-t1-integration-20261012, worktree /Users/matissdornier/purama/midas/.worktrees/midas-t1-integration-20261012. Départ0c68f2aa66b38b20d79078591ae371e168d5affe, précédent produit7cd76ee00b0c8bac36b9ac4848794d048717affd. Commit final et liaison des empreintes publiés après commit dans la boîte canonique T1, à destination des sessions T7/T8 déjà ouvertes. Aucun second coordinateur, aucune session relancée.

T7 libération explicite22:51:38UTC, clôture66035b48e7b10f7e31118560b360e739c5314847 reçue : les six fichiers audits/midas-t7-20261012/visual-closure-0c68f2a sont importés exactement; BATON/task_plan T7 non écrasés sur ceux de T1. Cette livraison n'apporte ni nouveau code produit ni PASS visuel. T7 ne réserve plus4717. T1 a utilisé exclusivement son créneau pour build/PG/navigateurs en série.

Snapshot producteurs23:39:07UTC dans authenticated-final/owners-before.json : T2/T4/T5/T7/T8 propres, T3 conserve63entrées et empreinte bdf56986f5dec819980af43222ffb101be72689f67e251bbfbda28147c57a72e, T6 conserve76entrées staged et empreinte c610cad106761eb7f2b8eb0cdaf7bd28e052c397dbdb834494a75e77e56557ed. Aucun index/WIP producteur modifié. Tous les ../packages réels résolvent correctement.

## Ajouts et corrections démontrés

- Backend local jetable **réel** GoTruev2.197.0 + PostgREST16.2 + PostgreSQL18.4; fixtures122positions et utilisateurs A/B créés par Auth. Aucun mock getUser, cookie forgé, fournisseur ou .env. Archive/version/binaire vérifiés, secrets synthétiques en mémoire seulement.
- Migration additive20261013010000 : corrige le42703 reproductible de protect_billing_columns (colonnes legacy absentes de public.profiles), conserve les refus de changement billing. Création mission+organisateur atomique et persistance CAS service-only; concurrence et rollback démontrés.
- Route actions missions : identité cookie avant service client, schéma midas correct, validateurs stricts, accès organisateur, erreurs DB non masquées,409 sur CAS perdu. Réutilise le moteur @purama/entraide, pas une seconde machine d'état.
- Dashboard : supprime la requête400 vers tutorial_completed absent et réutilise le profil authentifié; capacité optionnelle absente ≠ tutoriel disponible ou terminé. Daily-gift sans profil/capacité valide retourne503 et n'affiche ni cadeau ni fausse disponibilité.
- WebKit/RSC : défaut reproduit avec deux pageerrors après navigations rapides; préchargement spéculatif désactivé sur les six liens de la page publique, CSP inchangée. Liens cliqués normalement et navigations rapides testés dans les deux moteurs.
- Harnais TLS/IPC : certificat éphémère avec SAN local, garde réseau et modes build/dev distincts; pas de désactivation TypeScript/lint/permissions. Mode --dev expérimental NON validé; recette de production uniquement.

Impeccable a guidé la conservation des états indisponibles et la navigation existante, sans refonte. GitNexus a été utilisé avant les symboles modifiés; alertes CRITICAL exposées, impacts directs et parcours revus. Son graphe est partiel globalement (candidats/parcours plafonnés), pas une certification exhaustive.

## Preuves sur le contenu candidat

Commandes, logs et manifestes dans integrated-gates/ et authenticated-final/. Le HEAD des exécutions précommit est0c68f2a avec WIP T1 : ce n'est PAS une exécution postcommit inventée. Le manifeste a597cada677085f6c7e17af5e8cabb0274a09ec264af8cc326971537d64ab803 lie sources/tests/config/dépendances; son unique delta documentaire ultérieur est tests/authenticated/README.md. Le script Auth utilise aussi schema.sql, SHA25683747b0d335d0340b027bb0f68ac53a7a5eb0cdecd6a20c1a7f7a4f02f231704. Un contrôle postcommit doit vérifier les blobs du SHA livré et les packages réels avant remise.

| Gate actuelle | Résultat | Preuve |
| --- | --- | --- |
| lint | 0erreur,33avertissements | 23-38-38-539Z-lint |
| TypeScript sans cache incrémental | PASS | 23-38-47-536Z-typecheck |
| unitaires source | 861PASS,1SKIP,0FAIL | 23-39-25-377Z-unit |
| React | 63PASS,6fichiers | 23-39-40-748Z-react |
| paper/PGlite | 48PASS | 23-43-12-600Z-paper |
| quota/garde runtime | 63PASS | 23-42-53-230Z-quota |
| NIYAMA D1=C/D2=A | PASS, D4=A inchangée | 23-43-13-914Z-niyama |
| régressions historiques ciblées | 11PASS | 23-43-14-070Z-historical |
| service worker | 5PASS | 23-43-14-573Z-serviceWorker |
| fixture et garde Auth | 5PASS | fixture-guard-result.log |
| Auth/JWT/PostgREST réels | 7PASS,0SKIP | auth-backend-result.json |
| PostgreSQL multi-session paper | 14PASS,0SKIP | postgres-paper.log |
| PostgreSQL quota atomique | 14PASS,0SKIP | postgres-quota.log |
| PostgreSQL daily-report | 1PASS,0SKIP, ferme le SKIP unitaire | postgres-daily.log |
| build production Auth | PASS176pages, BuildID sRYPT8d1-XLd81xVSNE_V | authenticated-next.log |
| build production keyless | PASS176pages, BuildID nCrr-ItJ84__n5zuTfgwy | keyless-build.log |
| Auth Chrome151.0.7922.34 puis WebKit26.5/iPhone14 émulé | deux parcours PASS | browser-runs.json dernière entrée |
| suite publique Chrome + WebKit | 498 PASS, 492 SKIP, 0 FAIL, 0 flaky; 148,2 s | public-e2e.json / public-summary.json |

Les comptages restent distincts : aucune addition des suites de branches différentes. Les échecs exploratoires sont conservés : expiration testée initialement avant la marge PostgREST30s, course de rechargement du schéma, puis deux scénarios navigateur avant correction. Gate quota initiale62PASS/1FAIL : sandbox refusant /dev/stdout; même code rejoué avec autorisation locale63PASS, aucune assertion supprimée.

Les 492 SKIP publics sont hérités et mixtes (legacy/NIYAMA/configuration); ni PASS ni tous des blocages externes. Répartition par fichier et moteur dans public-summary.json. Contenu public visible Chrome50/26/28ms et WebKit81/32/47ms, trois mesures locales chacun, débordement horizontal nul. Aucun seuil de production déduit de ces six échantillons.

### Auth/UI/API/SQL/export et performance

A120positions/net960USDT, B2/net−24. UI A50/50/20 sans doublon, API limite10, export120/net960, SQL indépendant, query user_id étrangère ignorée. PostgREST RLS A/B/anon et refus billing/role/kill-switch/RPC; création mission201, organisateur issu du cookie, accès tiers start/cancel403, join200. NIYAMA export historique/trade403 maintenue.

Menu logout réel204, API401 puis refresh token400. Logout profil avec panne Auth injectée : session locale effacée, accès401, reconnexion réelle B possible. **Révocation serveur hors ligne NON PROUVÉE**; le JWT émis n'est pas déclaré révoqué instantanément. Expiration effective du JWT et refresh ont passé dans la suite backend; pas une assertion de scénario navigateur d'expiration chronométrée. Les courses de réponses A tardives sont couvertes au niveau React/hooks, pas encore comme scénario navigateur complet.

Aucune pageerror ni requête fournisseur dans les deux parcours finaux. Les consoleerrors des refus401/403/503 et de la coupure injectée sont attendues et conservées; les annulations de requêtes pendant navigation ne sont pas maquillées en succès.

Mesures Auth navigation→historique visible, même processus, cache HTTP désactivé par routage de sécurité,11échantillons dont1froid :
- Chrome : froid126ms, nchaud10, p50=125ms, p95=p99=131ms.
- WebKit : froid161ms, nchaud10, p50=138ms, p95=p99=150ms.
Ce ne sont ni mesures de téléphone physique, ni seuils de charge, ni comparaison CPU/RSS. Les captures sont conservées localement; leur seule production ne constitue pas une revue visuelle T7.

## Réconciliation des anciennes dettes

| Responsable source | Livraison réellement intégrée | État actuel de la dette |
| --- | --- | --- |
| T2 | e4b24a1,37chemins dans8870071 | cookie serveur conservé; preuve Auth réelle A/B ajoutée localement |
| T3 | 9b22205 et livraison SQL_ONLY; WIP TypeScript NON transféré, empreintes ci-dessus | atomicité/quotas/risk intégrés selon les deltas déjà reçus; PG14/14 et non-régression paper repassés; aucun transfert déduit du WIP conservé |
| T4 | fee8c02,77chemins | oracles net/frais réutilisés; UI/API/SQL/export maintenant exercés |
| T5 | 158ebe5→21848e5,74chemins delta | transport/provenance et CAS Upstash intégrés; preuve modèle/SDK, pas Redis distant réel |
| T6 | index9cf7b1d,71/76fichiers, documents réconciliés/3runtime communs exclus | SSH SMARANA résolu par vendoringd493b9f; PostCSS IPC corrigé, build réel PASS; service IA distant non requis |
| T7 | 8773973/74e2e4d déjà intégrés7cd76ee;66035b4 reçu ici | erreurs React/types anciennes fermées; clôture documentaire importée, revue visuelle complète non certifiée |
| T8 | 90ee0be puis512c198 intégrésf6da3a2 | rapportRECETTE-27b9e5a historique conservé; nouveau SHA à valider indépendamment |

Ces imports sont des deltas revus, pas des merges d'ascendance. Ne pas rejouer les cherry-picks de ces SHA producteurs.

Les huit modifications originales de l'environnement ChatGPT restent **NON RÉCUPÉRÉES** : workflowplaywright, paper-validation, pre-trade-simulation, recorded-performance, migrationatomic_paper_execution, testsatomic/postgres.integration/simulation. Des chemins homonymes intégrés ne prouvent pas la récupération des huit patchs originaux. Liste exhaustive/provenance dans INTEGRATION-FINALE.md.

## Passation exécutable T8 et limites

T8 existant reprend le SHA exact publié dans T1.md, réserve le créneau, vérifie HEAD/status et dépendances, puis commandes dans tests/authenticated/README.md. Ne pas lancer une nouvelle session. Les19régressions QA immuables peuvent être exécutées sur le SHA livré :
```sh
MIDAS_QA_SOURCE_SHA="$(git rev-parse HEAD)" node --test --test-concurrency=1 audits/midas-t8-20261012/runtime-isolation.test.mjs audits/midas-t8-20261012/reconciliation-regressions.test.mjs
```

Le produit a été committé dans **10f0b6f664e2b65575f493b0184bd85c9425f7ef**. Contrôle postcommit : 2 190 comparaisons sans écart, sources dans les blobs du commit, dépendances et WIP producteurs identiques; worktree propre. Les 19 régressions ci-dessus ont PASS sur ce SHA avec MIDAS_QA_SOURCE_SHA explicite. Premier appel sans cette variable refusé avant assertions (2 suites en erreur); commande documentaire corrigée ici, sans changement produit ni assertion. Résumés observés et identités dans la boîte T1 (T1-10f0b6f-postcommit.json et T1-10f0b6f-qa19.json). Le commit documentaire suivant conserve ces preuves par identité des blobs; ne pas prétendre à une nouvelle exécution ni à un ACK T8. Les quatre logs normalisés ne diffèrent que par leurs espaces finaux; empreintes avant/après dans log-normalization.json.

T8 doit rendre son ACK/rapport sur ce SHA, pas sur27b9e5a. La réception et une recette T1 ne remplacent pas ce rôle indépendant. Revue T7 formulaire320/390/1440, clavier/zoom/motion/jeux longs, mesures CPU/RSS et scénario navigateur A tardif/expiration restent non certifiés; les preuves par niveaux ci-dessus ne les remplacent pas.

Interventions humaines indispensables seulement pour les dépendances externes, **aucune pour les clés de la recette locale** :
1. Propriétaire OSIRIS/utilisateur : fournir chemin/dépôt accessible, SHA, spécifications et handoff canonique nommant propriétaire/contrats/globe, puis données/modèles autorisés. OSIRIS/SpiderFoot/observation/bâtiments3D/prévisions inédites restent séparés et bloqués sur cette source; aucun moteur de substitution.
2. Propriétaire des huit deltas ChatGPT : fournir patch/export exact avec base/SHA; aucune récupération supposée.
3. Propriétaires packages : fournir provenance immuable ou paquet autorisé versionné des quatre sources0.1.0 pour reproductibilité hors Mac/CI. Cela ne bloque pas les tests synthétiques locaux déjà exécutés avec empreintes.

Stockage non bloquant42GiB/POLICY_OK. Aucun push, achat, ordre financier, secret affiché, migration distante ou déploiement. CODE/TESTÉ selon tableau; INTÉGRÉ local après commit; DÉPLOYÉ=NON; certification indépendante T8 en attente de son propre rapport.
