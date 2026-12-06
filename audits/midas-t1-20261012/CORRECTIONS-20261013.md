# Corrections T1 — 13 octobre 2026

## Contrôle postcommit et suivi du garde réseau

Le premier commit correctif `f24d8a08f1a5da5f6a0fe804010524ebaeb30fb1` a ensuite échoué à la QA immuable :18PASS/1FAIL, pas19PASS. Le test T8 sans objet global `process` révélait une ReferenceError dans le nouvel opt-in market du garde. Preuve brute conservée dans corrections-20261013/f24d8a0-postcommit-qa-failed.json. Aucun test T8 changé : T1 ajoute le contrôle `typeof process` et une régression propre vérifiant le refus avant tout fetch. Aucun droit réseau élargi.

Seuls tests/midasquota/build-guard.cjs et tests/authenticated/guard.test.mjs changent après f24d8a0 hors documentation/preuves. Impact GitNexus globalThis.fetch UNKNOWN (fonction anonyme absente du graphe), revue directe du garde et de ses consommateurs build/runtime/Auth. Reçu guard-followup-inputs.json :1004intrants comparés,139intrants SQL inchangés, sept producteurs HEAD/index/diffs/handoffs et dépendances inchangés. Les tests produit inchangés sont réutilisés, pas déclarés rejoués.

Retests affectés : garde/fixtures4PASS (02:27:07.567UTC), lint0erreur/51avertissements (02:28:07.071UTC), build keylessPASS (02:30:31.319UTC), nouveau build Auth et banc Chrome/WebKitPASS dans corrections-20261013/midas-auth-local-txFCFk/report.json. Intrants des nouvelles gates :04d8505a70bc79cb75ec01b768bc7b36bdb2cfcf22e8372fdd7aa5e10f8efe6c. Le SHA observé par le banc est f24d8a0 avec correctif WIP : liaison aux blobs du commit suivant publiée hors candidat, aucune prétendue exécution d'un futur SHA.

Les16contrôles critiques par moteur passent de nouveau, pageErrors=[] et externalRequests=[]; paper320/390/1440=document320/390/1440; réponse A réellement délivrée après B avec /sw.js contrôleur, caches privés vides. Valkey123commandes,0rejet, un NOSCRIPT→EVAL attendu. Mesures Auth de cette tentative : Chrome130ms froid,p50=128,p95/p99=134; WebKit261ms froid,p50=145,p95/p99=246;10chauds chacun, machine partagée, aucune amélioration revendiquée. La tentative précédente8gzOwJ demeure conservée, non remplacée.

Suite publique reprise après le build keyless : 498 PASS, 492 SKIP, 0 FAIL, 0 flaky, preuve integrated-gates/2026-10-13T02-30-55-902Z-publicE2E.json et public-results.json. Les avertissements Upstash indisponible en preuve locale et antifraud identity_fingerprints restent visibles dans le log, pas convertis en preuve de disponibilité. Mesures publiques : Chrome visible63/26/27ms, WebKit74/34/41ms, overflow0. Les19régressions QA immuables seront exécutées sur le commit suivant avant remise; résultat exact, liaison des intrants, SHA livré et libération publiés dans la boîte T1. Tant que le reçu postcommit PASS manque, ce document seul ne déclare pas le candidat prêt. Les réserves de couverture ci-dessous et l'absence d'ACK indépendant demeurent.

## Sujet et statut

Base c6d17641ab3a8680028c93d9e83613cfe9a3ca65; assemblage unique T1, branche codex/midas-t1-integration-20261012. Le SHA du commit contenant ce rapport est publié dans la boîte canonique T1 après vérification des blobs; ne pas confondre une preuve précommit avec une exécution du futur SHA. CODE/TESTÉ local selon les limites ci-dessous; INTÉGRÉ dans ce candidat après commit; DÉPLOYÉ=NON; ACK indépendant T8=NON REÇU.

T8 a explicitement libéré son créneau le13octobre00:34:20.546162UTC, passation00:40UTC. QA e3cae315f0181a87b152c49de4c074434a1a7af9 et complément e2decd8250c82cf071832086c4c6225df9c4704b reçus exactement (76 fichiers QA); aucun produit T8 à appliquer. Les rapports antérieurs restent historiques. T1 seul auteur produit/harnais/configuration; sept worktrees producteurs, index/diffs/handoffs vérifiés identiques avant/après (inputs-before/after.json). WIP T3/T6 et préparations QA non committées préservés, pas de cherry-pick aveugle ni relance de session.

## Corrections produit

- T8-AUTH-01 : préchargements spéculatifs RSC désactivés uniquement sur liens Auth/legal et navigation shell concernée. Les quatre vraies navigations alerts/backtesting/settings/paper passent sous WebKit et Chrome, aucun pageerror filtré. CSP, service worker et navigation par clic conservés. Le défaut était encore reproduit après la seule correction register : tentative rcVCLW conservée. Sidebar réserve aussi la place du bandeau légal qui bloquait réellement le clic settings (6tyJJH).
- T8-AUTH-02 : conteneur scrollable PaperTradesTable positionné relative, afin de contenir la cellule accessible sr-only. Aucun overflow global caché, colonne ou nom accessible supprimé. Document égale viewport à320,390,1440px sur les deux moteurs, au lieu de390→1002.
- T7 S01–04 : formulaire Register labels/htmlFor, noms accessibles des boutons visibilité, états pressed/checkbox/invalid, descriptions d'erreur, autocomplete, cible contenu-principal et longues chaînes. Deux tests React; pas ACK visuel T7.
- Huit lecteurs T5 existants : transport commun, validation identité/valeurs/date/couverture, déduplication et rejet des conflits; fin des catch→vide assimilés au succès. Pas de nouvelle source de secours après refus/quota. Helpers provider-validation et read-transport complétés, régressions spécifiques.
- Sentiment : pondération seulement des sources réellement observées, sans biais Trends0; absence de données => indisponible/confiance0, raisons failed/unknown/cancelled et quotas conservés sans corps fournisseur. Calendar propage l'indisponibilité CoinMarketCal au lieu de neutraliser silencieusement.
- CCXT : Kraken/Coinbase testnet refusés avant construction; échec de comptage/conservation compte inconnu, permissions non inventées, compte inactif. Une lecture balance valide prouve read_verified, jamais permission trading ou activation. NaN/négatif/refus => inconnu explicite. NIYAMA continue de bloquer les routes exchange réelles403.

Contrats lecteurs : CoinPaprika frais/positif et identité cohérente; Dune query/état/count/TTL contrôlés, pending/incomplet inconnus; NewsAPI échantillon borné récent; Trends quotidien/geographie/date/XSSI vérifiés, terme absent seulement dans un échantillon valide; Reddit/YouTube dates/identités/stats contrôlées; WhaleAlert V1 page incomplète/cursor => unknown, pas de fausse exhaustivité des flux. CoinMarketCal V1 est retiré : unavailable explicite sans appel; migration V2 NON CODÉE, contrat/droits à qualifier (source officielle https://coinmarketcal.com/developer/docs/migration-v1). WhaleAlert V2/multi-leg NON CODÉ. Aucun accès fournisseur réel attesté, aucune clé requise pour cette recette.

ESLint : deux exceptions de contexte exactement bornées aux scripts QA importés immuables, CJS T2 require et Node/VM T6 variable module; cohérence avec les contextes Node existants. Aucune règle applicative désactivée ni exclusion générale. Cinq any des nouveaux tests remplacés par des types explicites. Échec lint initial conservé.

## Preuves exécutées sur le contenu livré

Manifest commun des12gates finales : 3f432fe9dd9ed7d60008681ead32038990a8c84719eff2839c864d8af61bd903. Intrants/dépendances/lock installé dans chaque JSON; mêmes fichiers courants vérifiés avant commit. Node24.21.0/npm11.19.0, quatre packages réels, index/build T1 isolés. Les avertissements restent visibles.

| Gate | Résultat | Preuve dans integrated-gates/ |
|---|---|---|
| Lint | 0 erreur,51 avertissements | 2026-10-13T02-12-49-361Z-lint.json |
| TypeScript | PASS | 2026-10-13T02-12-58-333Z-typecheck.json |
| Unitaires | 877 PASS,1 SKIP,0 FAIL | 2026-10-13T02-13-05-001Z-unit.json |
| React | 65 PASS | 2026-10-13T02-13-20-828Z-react.json |
| Paper/PGlite | 48 PASS | 2026-10-13T02-13-24-873Z-paper.json |
| Quota/runtime | 63 PASS | 2026-10-13T02-13-26-104Z-quota.json |
| NIYAMA | PASS | 2026-10-13T02-13-27-027Z-niyama.json |
| Historique marché/cron | 11 PASS | 2026-10-13T02-13-27-179Z-historical.json |
| Service worker unitaire | 5 PASS | 2026-10-13T02-13-27-655Z-serviceWorker.json |
| Garde/fixtures market Auth | 3 PASS | 2026-10-13T02-13-27-867Z-authFixtures.json |
| Build keyless production | PASS | 2026-10-13T02-13-28-103Z-publicBuild.json |
| E2E publics Chrome/WebKit | 498 PASS,492 SKIP,0 FAIL,0 flaky | 2026-10-13T02-13-35-662Z-publicE2E.json |

Preuve Auth finale : corrections-20261013/midas-auth-local-8gzOwJ/report.json et reçu. Build Auth production PASS, Chrome/WebKit PASS avec16contrôles critiques chacun, vraie Auth/PG/PostgREST/Valkey, aucun fournisseur externe atteint.12tentatives échouées conservées avec rapports/logs/captures/reçus : kMln8H,aSRGPb,UhdSN5,qjuEzk,f3HkXL,u3d2du,J4jTxw,tird4y,rcVCLW,jcaws2,6tyJJH,aik6Rv. J4jTxw502 transitoire non réapparu, cause exacte UNKNOWN; les autres diagnostics/corrections de harnais ou produit restent traçables. Aucun nettoyage de preuve. Après PASS Auth : seulement typages de tests, contexte ESLint des scripts QA et documentation, pas de delta runtime produit/harnais.

Les7tests backend Auth et29tests PostgreSQL de T8 c6 sont **réutilisés**, NON REJOUÉS :139intrants SQL/backend et packages/lock comparés sans écart (carried-sql.json), borne explicite non exhaustive du graphe. Le SKIP unitaire daily-report reste SKIP; sa preuve SQL distincte passe. Les nouvelles mutations du banc Auth exécutent réellement PostgreSQL; ne pas additionner ces catégories ni les résultats des branches propriétaires.

### Parcours critiques nouveaux, au-delà des344instances

- Mauvais mot de passe réellement refusé400 par GoTrue/UI;16routes API anonymes401 et9pages protégées307 avec next exact.
- Ouverture paper par UI→HTTP→moteur→SQL/audit/reçu, quantité/frais calculés indépendamment. Rejeu même UUID200 même sans quote, corps modifié409, simultanéité sans doublon.
- Fermeture par UI, brut/frais/net SQL et export uniques; rejeu sans données fournisseur disponible.
- Quote périmée/coupure/historique1m incomplet, kill-switch, risque et verrou refusés409 sans mutation.
- Réponse ouverture201 puis fermeture200 réellement tronquée après COMMIT : UI inconnue, identité conservée, champs verrouillés, retry en panne ne double ni transaction ni frais.
- Valkey réel : NX/TTL et compare-delete;123commandes,0rejet inattendu,1NOSCRIPT avec repli EVAL attendu. Aucun succès de verrou simulé.
- Backtest Pro annuel UI, trois pages/2189bougies; oracle plat/zéro trade. Historique partiel503. Réponse200 retenue au-delà du timeout30s : inconnu, paramètres préservés, double action désactivée, annulation native puis reprise.
- Oracle positif T4 reçu exact (BTC/USDT4h septembre2026, DCA) : net316.1701666666667USDT,1trade,frais13.663166666666667; UI/API/oracle concordants et aucune mutation SQL paper. Aucun stockage/export backtest n'existe dans ce contrat : NON TESTÉ, pas inventé.
- Réponse Pro tardive après logout/Free non affichée; Free403, accès position étrangère refusé, NIYAMA403.
- Vraie réponse pagination A200 livrée après login B, **DELIVERED_AFTER_RELEASE**, contrôleur /sw.js actif sur les deux moteurs, aucun affichage A chez B, aucun cache privé. Pas de route.fulfill, d'AbortController neutralisé ni de filtrage des exceptions navigateur.

### Performances et visuel

Cache HTTP désactivé, un froid+dix chauds : Chrome129ms froid,p50=126,p95/p99=132; WebKit144ms froid,p50=135,p95/p99=238. Machine partagée, petit échantillon, pas de gain démontré ni baseline CPU/RSS; pas iPhone physique. E2E publics visible Chrome49/26/27ms, WebKit76/33/38ms, overflow0. Valeurs exactes et commandes dans les rapports.

Captures WebKit paper390 et backtest positif réellement affichées par T1. Cela ne certifie pas le visuel : T7 doit encore vérifier défilement/résultats animés sous viewport, bandeau légal/navigation basse, focus, clavier, contrastes et zoom200% réel. Aucun accès à une fenêtre privée requis.

## Réconciliation des344instances

Le crosswalk T8 reste intact :344instances/172cas/26groupes, évaluations historiques90équivalents bornés/162partiels/54attendus à reformuler/38sans équivalent identifié. Le nouvel overlay nomme chaque cas et résidu :52 EXECUTED_LOCAL_EQUIVALENT_BOUNDED,40 EXECUTED_LOCAL_PARTIAL,252 NO_NEW_COMPLETE_EQUIVALENCE. Ce dernier état ne retire pas les anciennes preuves ni ne signifie252défauts. Les54attendus ne sont pas retirés arbitrairement. Les492SKIP restent SKIP; les nouveaux parcours critiques sont distincts, aucun compteur fusionné.

Restes locaux explicites : matrice exhaustive PM-04/BT-03 des fautes401/403/429/5xx/malformation/timeout dans chaque parcours UI (couches transport unitaires seulement pour plusieurs combinaisons); PM-05 expiration pendant mutation et bascule A→B pendant mutation; T2 UUID intercompte/corps forgé/real-close/rollback HTTP audit selon tableau QA; admin withdrawals non couvert par les9pages; reste des26groupes du crosswalk. T1 maintient ces exigences, T8 les qualifie sans SKIP→PASS. Backend prouvé pour expiration/rotation hors mutation; cela ne ferme pas PM-05.

## Réception et reste T2–T7

46fichiers QA/fixtures reçus exactement,0fichier produit importé par cette réception, voir qa-receipt.json (committed=false conservé pour les préparations non committées). Aucune modification des originaux, ACK de réception T1 à publier dans sa propre boîte.

| Responsable | Livraison reçue / état actuel |
|---|---|
| T2 e4b24a1 | Audit sécurité c6 et903blobs reçus, pas ACK recette intégrale ni preuve bundle/runtime neuf; résidus sécurité ci-dessus |
| T3 9b22205 | Fixtures/assertions proposées reçues; preuves historiques14SQL distinctes; mutations réelles maintenant banc T1, WIP63entrées métier conservé |
| T4 fee8c02 |22fichiers oracle positif reçus; repris dans vraie chaîne UI/API, pas stockage/export absent |
| T5 21848e5 | Deltas déjà intégrés, complément API reçu; cache partagé corrigé dans c6 et invariants conservés; lecteurs/sentiment/CCXT corrigés ici; fournisseur live NON TESTÉ |
| T6 9cf7b1d | Audit consommateurs9constats/23cas/24observations simulées reçu, pas24PASS; calendar/sentiment couverts ici, WIP76indexé conservé |
| T7 b00f155 | Sept preuves visual-final-c6 reçues; S01–04 corrigés par T1, revue indépendante encore NON TESTÉE |
| T8 e3cae31/e2decd8 | QA/crosswalk exacts reçus; défauts reproduits corrigés et testés T1, ACK indépendant nouveau SHA à recevoir |

Résidus T6 non clos, chemins consommateurs existants : macro/defi/onchain indisponibles avec confiance non nulle; données FRED/TVL invalides et fausses séries; scoring/mémoire/confluence indisponibilité/NaN/doublons; prompts coordinateur perdant provenance; dispatcher annulation/budget/doublepublication; bus/mémoire erreurs→vide; confiance heuristique non calibrée; texte modèle/action/faux prix. D2=A garde les chemins analyse/agents fermés; cela ne répare pas la dette. Prochain lot sous ownership T6/T1 explicite, aucun transfert de WIP ni seconde orchestration.

## Blocages externes et actions exactes

Contrôle précommit GitNexus detect-changes(staged) :291fichiers (dont preuves importées),115symboles/12parcours,HIGH annoncé. Graphe partiel c6, sortie CLI tronquant sa liste de symboles : pas de certification exhaustive; revue directe du delta/readers/sentiment/CCXT/nav et gates ci-dessus.12 696comparaisons d'intrants des12gates sans écart, packages/lock identiques;46imports QA revérifiés. Ports4611/4612/4643/4644/4645/5643/5644/55439/4717 sans listener avant remise. SHA exact et reçu postcommit seront publiés hors candidat dans T1.md, afin de ne pas le modifier pendant T8.

- OSIRIS/God’s Eye View, SpiderFoot, trafic et3D : propriétaire canonique/utilisateur doit fournir dépôt ou chemin accessible + SHA + spécifications/globe/contrats + handoff borné et données/licences autorisées. Recherches bornées négatives documentées dans OSIRIS-INTEGRATION.md; aucun moteur recréé, aucune intégration déclarée.
- Huit patches ChatGPT originaux : fournir archive/diff/commit exporté avec provenance pour .github/workflows/playwright.yml, src/lib/trading/{paper-validation,pre-trade-simulation,recorded-performance}.ts, supabase/migrations/20261011153000_atomic_paper_execution.sql, tests/paper/{atomic.test,postgres.integration,simulation.test}.mjs. Équivalents locaux ne prouvent pas récupération des originaux.
- Quatre packages ../packages : mainteneur doit fournir référence immuable/SHA ou artefact autorisé pour reproductibilité hors Mac/CI; sources réelles locales0.1.0 disponibles et hachées, pas blocage recette locale.
- Prévisions avec/sans nouveaux signaux : responsable données/OSIRIS doit fournir dataset inédit autorisé, découpages et signaux canonisés. Comparaison NON EXÉCUTÉE; Polymarket analyse/simulation seulement.
- CoinMarketCalV2/WhaleAlertV2 : contrat public et droit d'accès à qualifier avant raccordement accepté; versions nouvelles NON CODÉES. Aucune clé ni API fournisseur nécessaire pour tester les refus synthétiques locaux.

Les tâches locales restantes et ACK T8/visuel T7 ne sont pas des blocages externes et ne nécessitent aucune relance humaine de terminal. D1=C/D2=A/D4=A/NIYAMA, permissions production et absence d'ordre réel/de déploiement préservés.
