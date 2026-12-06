# MIDAS T5 — contrats locaux des données et connecteurs existants

Date : 2026-10-12. Owner : T5, session `01a12d50-5104-7e50-95e3-63e4e4a63cf9`.
Worktree : `midas/.worktrees/midas-t5-data-20261012`, branche `codex/midas-t5-data-20261012`.
Base : `9cf7b1d5c349b2d8b1dc2da6463c01bdb217bded`. Le SHA de livraison est celui du commit portant ce dossier, publié dans la boîte canonique T5. Ce rapport ne désigne aucun assemblage final T1/T8.

État : **contrats ci-dessous vérifiés localement avec réponses contrôlées**. Aucun fournisseur réel validé, aucune authentification réelle attestée, aucun ordre, provisioning payant, abonnement, DB distante, push ou déploiement. Build intégré et revue T8 non exécutés. Aucun secret ni `.env*` inspecté.

## Affectation et récupération

Affectation T1 vérifiée dans `OWNERSHIP-MIDAS-T1-20261012.md`. Helpers candle-contract et single-flight transférés explicitement à T5; transport privé sous data autorisé. Aucun changement de chiffrement/identité T2, de moteur paper T3, des types brokers communs, de la réconciliation réservée T1, des manifests ou du chargeur commun.

- Binance `4b604a4104bc47f50e7d22af4172aa146e9e3795` et MetaApi/FundedNext `e6828cc2c9535f08949662979ee838560d227d85` sont déjà ancêtres de la base. Répertoires historiques identiques avant correction; pas de réimplémentation des ordres ni du moteur.
- PR24 `e3ae5f817bcd1a5d543f09b7da9691e862fcd42e` : sources candle-contract et single-flight, ainsi que single-flight.test.ts, reprises exactement; candle-contract.test.ts est ajouté localement; signatures historique/cotation conservées et réconciliées avec les défauts démontrés dans la base.
- Les huit deltas ChatGPT non publiés restent NON RÉCUPÉRÉS. PR24 ne prouve pas leur équivalence.
- Anciens succès et fichiers mock conservés comme historiques; aucune nouvelle qualification du moteur paper à partir de leurs résultats.

## Matrice des raccordements

La matrice machine lisible `connector-matrix.json` distingue 15 sources data, 3 classes broker et 5 entrées de la fabrique CCXT partagée. Les occurrences Binance sont des chemins distincts, pas trois comptes raccordés. Les consommateurs sont des exemples d’imports statiques, pas une preuve d’activation malgré NIYAMA.

| Chemin | Configuration | Authentifié / joignable réel | Vérification présente |
|---|---|---|---|
| Binance public | Endpoint public dans le code, sans clé | N/A / NON TESTÉ | Bougies/historique/ticker/carnet/trades contrôlés PASS |
| CoinGecko | Endpoint public dans le code, sans clé | N/A / NON TESTÉ | Prix USD indicatifs et OHLC explicite contrôlés PASS; ancien data/coingecko inchangé |
| Free Crypto News | Endpoint public dans le code | N/A / NON TESTÉ | Contrat source unique contrôlé PASS |
| Binance broker | Configuration utilisateur INCONNUE; garde testnet | INCONNU / NON TESTÉ | Classe réelle, client CCXT contrôlé; refus de snapshot equity non valorisable |
| MetaApi broker | Endpoint réel explicite requis; configuration INCONNUE | INCONNU / NON TESTÉ | Classe réelle et fetch contrôlé PASS |
| FundedNext broker | Mapping/provisioning authentifié absent du code | INCONNU / NON TESTÉ | Bridge injecté contrôlé PASS; réseau par défaut fermé |
| CoinPaprika, DeFiLlama, Fear & Greed, Reddit, Google Trends | Sources publiques présentes | N/A / NON TESTÉ | Inventaire source seulement, non requalifiées |
| CoinMarketCap, Etherscan, Dune, NewsAPI, YouTube, CoinMarketCal, Whale Alert | Configuration INCONNUE; clés non inspectées | INCONNU / NON TESTÉ | Inventaire source seulement, non requalifiées |
| Fabrique CCXT Binance/Kraken/Bybit/OKX/Coinbase | Support dans le code T1 | INCONNU / NON TESTÉ | Hors contrat modifié T5, aucune activation déduite |

Les clés éventuellement nécessaires sont uniquement nommées dans la matrice. Leur absence réelle n’est PAS établie. L’accès manquant prouvé pour FundedNext est le contrat de bridge authentifié et de mapping provisionné, pas une affirmation sur un secret existant. Pour les autres brokers, aucune session synthétique autorisée auprès du fournisseur n’est attestée dans la coordination; T1 limite cette exécution aux réponses contrôlées. Aucun accès supplémentaire n’est nécessaire aux preuves locales livrées.

## Corrections et contrats remis à T4/T6

1. `fetchKlinesWithSource(pair, interval='1h', limit=200, window?, options?)` exige BASE/QUOTE explicite, intervalle canonique et prix/volume valides. Métadonnées : `pair`, `quote_currency`, `interval`, `timestamp_basis='open'`, `source`, `volume_available`, `fetched_at`, `request_started_at`, `read`. Bougies closes uniquement; trous, doublons, désordre, OHLC incohérent, barre courante ou série périmée rejetés entièrement. Aucune conversion USDT→USD, aucun proxy ni fallback CoinGecko sur refus.
2. `fetchHistoricalKlines(pair, interval, start, end, options?)` conserve la signature PR24. Fenêtre [start,end), première ouverture ceil, dernière fermeture floor, 1..5000 bougies, pages <=1000. Toutes les pages sont requises : `complete=false` et `candles=[]` en cas de lacune/refus/annulation. `resume_from` reprend la fenêtre entière, pas une partie présentée complète. Pas de cache d’historique partiel. T4 doit refuser `complete=false`.
3. `fetchPaperQuote(pair, options?)` conserve le dernier prix observé aggTrades et l’heure fournisseur. Observation pédagogique; jamais un bid/ask exécutable ni un fill. Aucun moteur T3 modifié.
4. CoinGecko n’est accessible qu’explicitement pour l’indicatif : devise USD réelle, intervalle OHLC 30m/4h/4d réel, heure de clôture convertie en ouverture, `volume=null`. Les prix de `/api/market/prices` sont marqués `indicative=true`, avec `last_updated_at` fournisseur et rejet des séries partielles/périmées.
5. Transport GET : budget total headers+JSON 1..30000 ms, 1..3 essais (défaut 2), retries 5xx même origine seulement. Pas de retry réseau/timeout ni de relais refus 401/403/418/429/451. Retry-After secondes/date publié; cooldown par origine dans le reader; sans en-tête 418/429 : 60 s. Pas d’attente en arrière-plan. Déduplication des lectures en vol, scopes credentials distincts; annulation individuelle; dernier consommateur annule l’amont; ancienne réponse incapable d’effacer une lecture plus récente. Réponses clonées, pas de cache terminé.
6. `read.state` vaut confirmed/failed/unknown/cancelled; `read.phases` conserve sent/accepted et le résultat. 202 reste unknown/provider_pending. Un timeout après envoi n’est pas un échec fournisseur confirmé. Les brokers Meta/FN exposent BrokerReadError avec états, phases et Retry-After. CCXT ne donnant pas de Retry-After fiable, le broker Binance suspend ses lectures après throttle et ne retry pas; son annulation borne l’attente locale, pas une preuve d’arrêt physique de la requête CCXT.
7. Connexion/déconnexion et compte Meta/FN : génération et ordre de demande empêchent les réponses tardives de réactiver la connexion ou d’écraser l’équité plus récente. Marge et fonds disponibles viennent de margin/freeMargin, pas de equity-balance. Horodatage de compte = heure de réception locale; prix = heure fournisseur. FundedNext sans bridge injecté échoue avant réseau. Décision T1 respectée : Binance refuse le snapshot equity sans valorisation/devise fiables.
8. `fetchWhaleTrades` mesure son seuil dans l’actif de cotation demandé, jamais USD implicite. `fetchWithFallback` conserve son nom pour compatibilité mais ne lit que la source primaire. Free Crypto News ne bascule plus vers Reddit après refus; cache de version distinct pour exclure d’anciens résultats de substitution.
9. Routes candles/prices : no-store, AbortSignal, provenance et erreurs explicites (400, 499, 503/504, 429 avec Retry-After). `/pairs` reste un catalogue statique cacheable, marqué `UNVERIFIED` et `executable=false`.

**Consommateurs T6/T7 :** les fonctions historiques ticker/trades/news retournant null/[] conservent cette signature; une absence n’est pas une activité nulle ou un signal neutre confirmé. Utiliser le contrat riche des bougies et la provenance disponible. Les hooks UI doivent annuler/numéroter leurs demandes et refuser les résultats anciens; aucun hook hors périmètre édité. `/prices` renvoie l’ID `polygon-ecosystem-token` (POL), sans alias polygon/MATIC : T7 doit rapprocher son catalogue MATIC/USDT encore ancien, ou afficher indisponible. Le catalogue statique n’est pas une preuve de listing fournisseur.

## Tests et environnement

- Node **24.21.0**, npm **11.19.0**, macOS darwin arm64; installation isolée T1 (773 packages), manifests T5 inchangés. Exécution avec `env -i PATH=/usr/bin:/bin`, aucune variable d’accès réelle héritée.
- `run-gate.mjs` : **108 tests PASS, 0 échec, 0 ignoré**, 14 fichiers, 2.203 s. Premiers contrôles TypeScript : trois paramètres de mock sans annotation. Correction des seules annotations, puis **10/10 tests touchés PASS**, typecheck global PASS, lint delta PASS. Aucun autre test vert rejoué sans delta. `gate-first.json` garde cet échec; `gate-results.json` et logs finaux gardent les commandes exactes et empreintes.
- TypeScript global : `tsc --noEmit --incremental false` PASS. ESLint sur tous les fichiers T5 produit/tests : PASS; delta test annoté PASS. `git diff --cached --check` à la remise. Deux logs (baseline RED et index) ont leurs seuls espaces de fin de ligne/lignes finales normalisés; empreintes originales et transformation dans source-manifest.json.
- Couverture : données valides/malformées/périmées; 401/403/418/429/451/5xx; Retry-After secondes/date; headers/JSON timeout; annulation pré-envoi/en vol/partagée; 100 lectures coalescées; pagination 1001; reprise et rejet partiel; ancien compte/connexion; 202 sans confirmation; absence de relais.
- Tests des routes = vrais handlers avec fetch contrôlé et substitution `NextResponse.json` par `Response.json`. Ce n’est PAS un runtime Next. Le chargeur commun de la base provoque une erreur CommonJS React; correction WIP T1 non copiée. Premier échec conservé dans `routes-ccxt-targeted.txt`.
- Build/browser/DB : **NON EXÉCUTÉS**; créneau lourd T1 puis T3/T7, aucun créneau T5 reçu. T1/T8 doivent qualifier le candidat assemblé et son runtime. Quatre packages liés hors Git parent : provenance immuable encore UNKNOWN selon T1. Pas de certification d’intégration.

## Latence contrôlée

`benchmark.mjs`, `latency.json` : Apple M4 Max, Darwin 25.6.0 arm64, Node24.21.0, concurrence1, délai artificiel2ms, timeout250ms. 106 lectures par adaptateur : 100 valides + malformed/401/403/500/timeout/429. 6 erreurs injectées détectées sur 6 pour chaque adaptateur. Percentiles nearest-rank, aucune chauffe retirée. Connexion Meta/FN exclue; DNS/TLS/réseau/fournisseur exclus. Aucun objectif de latence fournisseur déduit.

| Adaptateur réel avec transport contrôlé | n | Erreurs injectées détectées | p50 ms | p95 ms | p99 ms | max ms |
|---|---:|---:|---:|---:|---:|---:|
| Binance public bougies | 106 | 6 | 2.470 | 2.720 | 104.616 | 251.592 |
| CoinGecko prix indicatifs | 106 | 6 | 2.475 | 3.109 | 105.934 | 251.667 |
| MetaApi market | 106 | 6 | 2.450 | 3.276 | 105.749 | 250.879 |
| FundedNext market | 106 | 6 | 2.404 | 2.621 | 106.165 | 251.128 |

## GitNexus et limites de qualification

Index propre T5 sur la base, 22.2 s : 16861 symboles/nœuds, 28576 relations, 236 flows. **Troncatures 763 entrées, 545 branches, 7 parcours** : résultats d’impact = borne minimale, aucune exhaustivité. Bougies CRITICAL (9 directs, 11 processus,16 total); actualités 3 directs/7 processus, autres impacts dans `impact-*.json`. Risque communiqué avant correction. Fonctions récupérées absentes du graphe base = UNKNOWN, pas absence d’appelants. Détection staged avant commit EXIT0 : 102 fichiers (preuves incluses), 252 symboles, 35 processus, risque CRITICAL. Sortie complète conservée dans detect-changes-full.json, car le rendu CLI abrège les listes. Les 21 chemins de symboles retournés restent dans le périmètre attribué; les processus représentent les consommateurs indirects attendus (bougies/actualités/quota). Les fichiers de preuve ajoutés ensuite ne changent aucun symbole produit. Cette détection ne remplace pas une revue indépendante T8. Aucune extension du périmètre n’est déduite de ce graphe.

## Sources des contrats

- Binance Spot market : https://developers.binance.com/en/docs/catalog/core-trading-spot-trading/api/rest-api/market
- Binance refus et Retry-After : https://developers.binance.com/en/docs/products/spot/rest-api
- CoinGecko OHLC : https://docs.coingecko.com/reference/coins-id-ohlc
- Identité POL / API ID : https://www.coingecko.com/en/coins/polygon

Ces sources documentaires ne sont pas des smokes de services. Les preuves du lot sont exclusivement locales et contrôlées.
