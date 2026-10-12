# MIDAS T4 — preuves et limites

Base : `9cf7b1d5c349b2d8b1dc2da6463c01bdb217bded`. Source PR24 : `e3ae5f817bcd1a5d543f09b7da9691e862fcd42e`. Worktree exclusif `midas-t4-reports-20261012`, T1 fiche 2026-10-12. Deltas ChatGPT non publiés NON RÉCUPÉRÉS. Aucun secret, DB distante, ordre, envoi, déploiement ou navigateur utilisé.

## Avant — reproduction locale synthétique

Copie de 13 fichiers exacts du commit PR24 dans `/private/tmp/midas-t4-pr24-audit-20261012`, lecture par `git show`, aucun WIP. `node --experimental-strip-types --test` sur recorded-performance/backtest-engine/backtest-position/backtest-stats : 24/24 PASS, Node26. Ce résultat ne prouve ni l'intégration ni la validité scientifique des modèles.

`node --experimental-strip-types /private/tmp/midas-t4-pr24-audit-20261012/reproduce.mjs` : EXIT0. Auth/DB simulées, rendu pdf-lib réel; voir `before.json`. Fixture : 120 positions closes, entrée100, sortie110, quantité1, P&L brut10, frais2 USDT. Somme indépendante : brut1200, frais240, net960. GET PR24 : total100, P&L1000; erreur DB : HTTP200 et zéro. Reader PR24 à pagination fournisseur plafonnée37 retrouve120 et net960. Résidus acceptés à tort : quantité négative, clôture avant ouverture, EUR sur ligne ouverte. PDF réel : WinAnsi refuse U+2192.

## Provenance à résoudre

Ancien `paper-trading.computePaperClose` + `/api/paper/trades/[id]/close` persistent un P&L déjà net; `/api/trade/close` persiste du brut. Sans provenance, retirer les frais uniformément est incorrect. T3 confirme ce constat. Migration/base canonique demandée à T3/T1; aucune conversion automatique des données legacy.

## Frontières

T4 n'édite aucun fichier React/T7 ou moteur paper/T3. Les dépendances T5/T1 sont consommées depuis leurs SHA autorisés, sans adaptation (reprise ci-dessous). PDF et trading-backtest.ts transférés explicitement par T1. CSV `/api/export/trades` bloqué par NIYAMA courant : tests de handler/génération ne valent pas disponibilité HTTP intégrée. Rapport PDF hebdomadaire référencé dans vercel.json; aucun cron réellement déclenché. L'écran et l'intégration seront vérifiés par T7/T8 sur SHA intégré.

## Référence locale fraîche Node24

Node24.21.0, `--experimental-strip-types --experimental-test-module-mocks --import ./test/register-test-loader.mjs --test` sur cinq fichiers backtest-engine, backtest-position-capital/opening/closing, backtest-stats : 40/40 PASS, EXIT0. Aucun build ni provider.

Résidu PR24 reproduit : 52 bougies horaires, 51 à100 puis dernière ouverture100/clôture110, SL95/TP120, frais0.001/capital10000. Dernière equity10391.6; courbe conservée sans baisse, drawdown_curve max0%; summary.max_drawdown=4.399999999999636 au lieu de0. Un pic temporaire supprimé de la courbe persiste dans les métriques.

## Après — corrections du candidat local T4

| Écart reproduit | Comportement corrigé et preuve |
|---|---|
| 100 lignes prises pour tout l’historique | Lecture complète bornée à10000, pages internes250, reprise à la taille réellement reçue. Fournisseur simulé plafonné37 :120 positions retrouvées. Affichage limit10, total120. |
| Brut affiché comme net / risque de double frais | Helpers PR24 réconciliés, un seul calcul enregistré. Fixture commune120 positions dont60 brutes10 et60 déjà nettes8, frais2 chacune : brut1200, frais240, NET960 USDT. |
| Erreur DB HTTP200/zéros | HTTP503 sans trades/stats; count manquant/changeant, doublons, page vide avant fin, limite, données invalides et provenance inconnue refusés explicitement. |
| Unités et dates non vérifiables acceptées | Quantité de base distincte du notionnel USDT; finitude, prix, frais, cohérence quantity×entry, calendrier/fuseau/chronologie contrôlés. Dates et bornes UTC explicites. |
| Exports divergents | GET paper, rapport JSON, CSV18colonnes et vrai PDF sur le MÊME jeu synthétique :1200/240/960. Écran NON TESTÉ, remis à T7. |
| PDF devise/encodage/troncature | USDT sans conversion; vrais sauts de page, longue chaîne entièrement conservée, caractères hors Helvetica échappés, allégations IA/SHIELD retirées. Deux pages rendues et inspectées visuellement. |
| Backtest / dernier pic invisible | Courbe finale et drawdown reconstruits après liquidation finale; capital initial + net = equity finale, aucun retrait supplémentaire des frais. |
| Ratios indéfinis pris pour des nombres | Null explicite pour ratios non définis, conventions de rendement/annualisation et données courtes exposées. |
| Cron nommé backtest présenté comme exécution | Inventaire explicitement identifié : backtest_executed=false, performance_available=false. Erreurs lecture/persistence503. |

Backtest : préfixe de bougies closes uniquement, entrée à l’ouverture suivante; préparation50/200 bougies et deux points supplémentaires minimum; gaps de données rejetés. Gaps de prix, stop avant target intrabougie, trailing utilisable à la bougie suivante et clôture finale documentés/testés. Frais simulés0.1% par côté, slippage fixe adverse0.05%, capital et taille bornés, levier1. Sharpe sur rendements de portefeuille, variance échantillon; Sortino avec toutes les périodes au dénominateur; annualisation365jours, taux sans risque/MAR0 supposés, avertissement période<30jours. Ces hypothèses ne décrivent pas une exécution réelle.

## Validation du premier jalon (supersédée pour les dépendances par la reprise ci-dessous)

Runtime : Node **24.21.0**, exécutable `/private/tmp/midas-t1-node24-20261012.NRxe8k/node-v24.21.0-darwin-arm64/bin/node`. Dans les commandes ci-dessous `NODE24` désigne exactement cet exécutable, pas le Node26 ambiant. Dépendances isolées installées par T1 (773packages); manifest/lock de la base inchangés par T4.

| Commande / preuve | Résultat | Portée |
|---|---|---|
| `NODE24 audits/midas-t4-20261012/run-tests.mjs` | EXIT0, **76/76**,0échec,0skip |64tests purs +12tests de handlers au premier jalon; logs tests-final désormais actualisés par la gate77tests ci-dessous. |
| `NODE24 audits/midas-t4-20261012/pdf-qa.mjs` | EXIT0,2pages | pdf-lib réel, extraction pdftotext, montant/texte complet/Unicode/fin de document. |
| `NODE24 audits/midas-t4-20261012/parity-qa.mjs` | EXIT0 | Handlers réels avec DB/auth simulées, CSV recompté indépendamment, JSON et texte PDF rapprochés. |
| `pdftoppm -png -r 100 audits/midas-t4-20261012/synthetic-weekly.pdf /private/tmp/midas-t4-pdf-qa` | EXIT0 | Deux PNG inspectés, pas de coupure/chevauchement ni titre orphelin. Avertissements Fontconfig sans échec de rendu. |
| `NODE24 node_modules/eslint/bin/eslint.js` + tous les fichiers backtest-*.ts/recorded-*.ts, weekly-pdf.ts, trading-backtest.ts et les six routes modifiées | EXIT0 | Périmètre T4 complet; lint-final.txt vide. |
| `NODE24 node_modules/typescript/bin/tsc --noEmit --incremental false` | **EXIT2,12erreurs** |4imports fournisseur T5 non livrés +8usages React T7 de ratios désormais nullables. Aucun PASS typecheck global. |
| `git diff --check` | EXIT0 | Vérification du diff suivi; inventaire des nouveaux fichiers distinct du graphe. |

À ce premier jalon non committé, seul le retrait de cinq directives @ts-expect-error inutilisées suivait les76tests; aucun comportement modifié. Typecheck et lint avaient été rejoués. Le manifeste source-snapshot.json et les logs tests-final ont depuis été actualisés pour la livraison77tests ci-dessous. Les anciens logs rouges sont conservés : assertions de gaps obsolètes réconciliées et erreur CJS du loader commun isolée; ils ne constituent pas la gate finale.

Le runner pur utilise `pr24-candle-loader.mjs` : fixture temporaire extraite par `git show` du SHA PR24 exact, **pas le WIP T5**, pas une intégration canonique. Le runner handlers transpile les sources réelles avec `source-loader.mjs`; DB, auth, données marché et Resend sont injectés/simulés, tandis que moteur, helpers financiers et pdf-lib sont réels. Aucun serveur Next, PostgreSQL, navigateur, provider ou envoi email ne sont exercés par ces tests.

Le manifeste `pdf-visual-review.json` lie la revue aux SHA256 du PDF et des deux PNG conservés. La fixture est déterministe sémantiquement; les métadonnées de création du PDF peuvent changer ses octets lors d’une régénération. `pdf-qa.mjs` remet intentionnellement la revue visuelle à PENDING après une nouvelle génération.

## Impact et respect des propriétaires

Index GitNexus T4 isolé sur la base, Node26,20.9s,16795nœuds/28392relations/236parcours. Troncatures déclarées :757entrées/545branches/7parcours. Analyse préalable des symboles enregistrée dans impacts-before.json et les fichiers impact complémentaires : moteur LOW2directs/1parcours, positions LOW4/5directs, statistiques LOW4, ActivePosition MEDIUM9. Compatibilité BacktestSummary signalée HIGH manuellement (28éléments au moins). Nouveaux helpers absents du graphe : UNKNOWN, jamais zéro impact prouvé.

Écart de procédure déclaré : les petits gardes d’erreur des deux getAuthUser des exports ont été édités avant leur impact; l’analyse tardive LOW1 est dans impacts-auth.json. Elle ne rétablit pas rétroactivement l’ordre requis. Aucun autre propriétaire n’a été édité pour compenser cet écart.

Commande finale : `GITNEXUS_HOME=/private/tmp/midas-t4-gitnexus-20261012/home GITNEXUS_STORAGE_ROOT=/private/tmp/midas-t4-gitnexus-20261012/index node /Users/matissdornier/.npm/_npx/e46929201c1128dd/node_modules/gitnexus/dist/cli/index.js detect-changes --repo midas-t4-20261012 --scope all --limit 100` : EXIT0, **HIGH**,16fichiers suivis,114symboles,10parcours (exports/PDF, stratégies et données). Sortie dans detect-changes-final.json (texte CLI malgré suffixe). Alerte communiquée. Nouveaux fichiers non suivis absents de cette sortie; graphe de base tronqué et périmé par rapport au WIP : aucune couverture exhaustive revendiquée. Réindexation finale attend un créneau T1, sans rejouer un index identique tronqué.

Au premier jalon : aucun fichier React/T7, fournisseur/T5, moteur paper/T3, migration, manifeste ou loader commun modifié. La consommation ultérieure des9blobs T5/T1 est détaillée ci-dessous. `openSchema` et tout POST paper comparés octet pour octet à HEAD : identiques. Pas de copie de WIP tiers, reset/stash/clean, push/déploiement ou envoi. Docs et PDF/types autorisés explicitement par le registre T1.

## Reprise et livraison candidate par commit

À la demande explicite de l’utilisateur, T4 remet un **commit candidat local consommable**, même si la qualification intégrée attend les autres propriétaires. Le SHA exact et le reçu post-commit sont dans la boîte canonique T4.md. Ce commit ne signifie pas typecheck/build/intégration verts. L’ancien COMMIT=NONE et l’attente de T5/T1 ci-dessus sont historiques.

T1 autorise les helpers/historique de T5 `158ebe5a836c6e970b181292b8e55ef0f7c49f20` et le chargeur commun `df14d1f2f3064f4673a76aaa8fa679bc10dcefb9`. **Neuf blobs exacts consommés**, dont trois sources T5, cinq tests T5 et le chargeur T1; chemins/empreintes dans consumed-dependencies.json. Aucun correctif propre T4 dans ces fichiers; aucun WIP tiers copié. T1 doit conserver son complément PaperQuote.pair et son chargeur plus récent lors de l’intégration, sans les remplacer par ces dépendances antérieures.

Le runner T4 utilise désormais le candle-contract réellement livré, sans pr24-candle-loader. Un nouveau test relie les sources réelles du fournisseur T5, le handler backtest, le moteur et le client; seule la frontière HTTP/auth/stratégie est contrôlée. Série complète acceptée et page tronquée refusée503. Les anciens scripts PR24 sont conservés comme preuves historiques, pas utilisés dans la gate actuelle.

| Gate fraîche après consommation des SHA | Résultat |
|---|---|
| Node24 `audits/midas-t4-20261012/run-tests.mjs` | **77/77 PASS**, 64purs +13handlers, 0fail/skip. Commandes/logs tests-final.json. |
| Node24 `--experimental-strip-types --test` sur les cinq tests T5 consommés | **44/44 PASS**, 0fail/skip; tests-delivered-dependencies.txt contient la commande exacte. Pas de réseau fournisseur. |
| ESLint des28sources/tests T4 +9blobs consommés | EXIT0; lint-delivered-dependencies.txt. |
| TypeScript global `--noEmit --incremental false` | **EXIT2,8erreurs**, toutes dans le React T7 BacktestResults.tsx. Les4imports T5 manquants sont résolus. |
| PDF/parité/revue visuelle du même jeu120 | Preuves précédentes conservées : sources PDF/recorded et fixture identiques, aucune nouvelle génération nécessaire. |
| Build/runtime/browser/PG | NON EXÉCUTÉS par T4, créneau lourd exclusif T3 puis T6, aucun créneau T4 accordé. |

L’index de base reste partiel. Impact préalable à la consommation T5 : fetchKlinesWithSource CRITICAL9directs/11parcours, autres helpers HIGH/CRITICAL; chargeur commun UNKNOWN. Alerte transmise avant import. Détection staged avant commit : EXIT0, CRITICAL,86chemins/203symboles/37parcours; sortie dans detect-changes-delivery.txt (les deux derniers reçus audit ne modifient aucun symbole produit); revue manuelle de tous les nouveaux chemins obligatoire, aucun PASS d’exhaustivité déduit. Les28sources/tests T4 sont listés séparément des9dépendances dans source-snapshot.json.

## Blocages externes exacts de qualification — coordonnés par T1

1. **T3** : additive pnl_basis et executeManualPaperTrade non livrés, HEAD toujours9cf7b1d au contrôle. POST paper T4 reste byte-identical à la base depuis openSchema. Après SHA T3, raccordement requis vers l’exécuteur unique, UUID stable + même intention au retry, tests201confirmé/503inconnu/rejeu/conflit; aucune réimplémentation ni migration/backfill T4. Une DB sans colonne pnl_basis renverra503; les clôtures legacy sans provenance resteront HISTORY_BASIS_UNKNOWN. Ne pas publier ce GET comme un service disponible avant intégration du schéma.
2. **T7** : huit erreurs nullable dans BacktestResults.tsx :51,59,60(2),62,63,68,162. Afficher « Non défini » pour null, jamais remplacer par zéro; adopter netPnl/USDT/pagination/erreurs, puis rapprocher l’écran desfixtures120. Contrat complet consommable au SHA T4, pas besoin d’attendre le POST pour corriger les lecteurs.
3. **T1/T8** : assembler les SHA propriétaires, attribuer build/index/runtime au créneau exclusif et valider UN candidat intégré. T1 a déjà un complément PaperQuote.pair et loader non livrés : ils restent chez T1. Quatre packages externes de provenance immuable UNKNOWN; aucune qualification globale. Pas de navigateur ou serveur démarré par T4.

La source ChatGPT non publiée de recorded-performance.ts reste **NON RÉCUPÉRÉE**; PR24 n’est pas une équivalence démontrée. CSV reste bloqué par NIYAMA/T2 au niveau HTTP intégré. Le PDF actif a été généré/rendu localement; cron réel et livraison email NON TESTÉS. Les envois partiels ne sont pas idempotents (`retrySafe:false`), l’appel prestataire n’a pas de délai dur garanti; aucune relance automatique promise.

L’historique a des contrôles de complétude bornés, pas un snapshot transactionnel : une mutation de même cardinalité peut échapper au contrôle. Aucune valorisation des positions ouvertes, conversion USDT/USD/EUR, garantie de rendement futur ou validation scientifique globale n’est déduite des tests.

Contrôle de whitespace staged : `git -c core.whitespace=cr-at-eol diff --cached --check` PASS; CRLF intentionnel du CSV préservé. Quatre lignes blanches du log historique tests-first ont été normalisées, sans modifier ses résultats.
