# T5 — reprise, delta 2 — candidat local

Base immuable : `158ebe5a836c6e970b181292b8e55ef0f7c49f20`. Branche : `codex/midas-t5-data-20261012`. Le SHA de cette livraison est publié dans la boîte canonique T5 après commit; les empreintes de ses blobs sont dans `source-manifest.json`.

Statut : **corrections locales testées et livrables; qualification complète BLOQUÉE sur le cache partagé T1 et le créneau intégré**. Aucun fournisseur réel testé. Ne pas déclarer tous les lecteurs certifiés.

## Autorité et reprise

Reprise explicitement demandée par l’utilisateur, après remise du lot 1. Affectation T1 relue : `src/lib/data/**` T5; `cache/upstash.ts` T1; `binance-public.ts` et test PaperQuote exclusivement repris par T1. Ce delta ne modifie aucun fichier exchange, broker, route market, T2, T3, T4 ou T6, ni manifest/lockfile/chargeur commun. BATON/task_plan sont propres au worktree et à réconcilier par T1.

Le lot 1 et ses preuves restent intacts. Binance `4b604a4` et MetaApi/FundedNext `e6828cc` déjà récupérés dans la base; aucune réécriture. Aucun import du WIP T1. `POLICY_OK` à la reprise. Aucun secret/.env inspecté, aucun ordre, réseau fournisseur, abonnement, provisionnement ou contournement. Inventaire processus refusé par le sandbox; aucun processus tiers modifié.

## Correctifs

- Transport : Retry-After conservé sur 202; acceptation reste résultat inconnu. Un refus concurrent arrête un retry déjà en attente. Une nouvelle temporisation ne raccourcit pas un refus existant. Saturation du registre des origines : temporisation conservatrice globale, jamais oubli silencieux du refus. Options/headers copiés dès l’appel. Rejet des fausses dates Retry-After. Les retries restent bornés, sans relais ni source de remplacement.
- CoinGecko : USD explicitement demandé; identifiants exacts, pages attendues, prix/volume/date validés; historique ordonné, borné, aligné entre prix/capitalisation/volume. Les échantillons market_chart ne sont pas des bougies à intervalle garanti. Pas de conversion USD/USDT.
- Fear & Greed : valeur entière 0–100, classification autorisée, enveloppe et date contrôlées; historique quotidien décroissant conservé, doublons/trous refusés. Valeur invalide refusée avant signal.
- CoinMarketCap : enveloppe métier et USD validés; une identité ambiguë ou un autre symbole ne deviennent plus le premier résultat. Les anciens retours null/[] restent une indisponibilité. Namespace cache changé; revalidation après lecture du cache. Options explicites utilisent directement le transport borné.
- Etherscan : endpoint existant migré vers `/v2/api`, `chainid=1`; statut 0 refusé même avec une chaîne result non vide. Prix ETH/USD et ETH/BTC, dates, gas et transactions contrôlés. Les grands entiers et décimales restent des chaînes. Lecture de 50 transactions récentes uniquement, pas une pagination historique complète.
- DeFiLlama : aucune TVL zéro fabriquée sur réponse vide. Changements 1/7/30 jours calculés avec le jour UTC réel, pas la n-ième ligne. Référence absente ou à zéro = erreur explicite; seuils métier du signal inchangés.

## Preuves locales

| Validation | Résultat | Preuve |
|---|---|---|
| Régressions avant correction | 6 transport + 10 legacy en échec | transport-red.txt, legacy-red.txt |
| Gate T5 finale | **133 PASS, 0 FAIL, 0 SKIP** | gate-results.json, final-tests.txt |
| Consommateurs onchain/sentiment/market-regime | **19 PASS, 0 FAIL, 0 SKIP** | consumer-tests.txt |
| TypeScript global | exit 0 | final-typecheck.txt |
| ESLint périmètre T5 | exit 0, aucun diagnostic | final-lint.txt |
| Cache partagé, reproduction dédiée | **DÉFAUT REPRODUIT**, pas PASS de correction | shared-cache-boundary.json |
| Build/Next runtime/browser/Redis/provider | NON EXÉCUTÉS | créneau lourd non attribué à T5 |

Commande gate : `env -i PATH=/usr/bin:/bin /private/tmp/midas-t1-node24-20261012.NRxe8k/node-v24.21.0-darwin-arm64/bin/node audits/midas-t5-20261012/delta2/run-gate.mjs`.

Consommateurs : même Node24, `--experimental-strip-types --experimental-test-module-mocks --import ./test/register-test-loader.mjs --test --test-reporter=tap src/lib/agents/onchain-agent.test.ts src/lib/agents/sentiment-agent.test.ts src/lib/trading/market-regime.test.ts`. Ils substituent leurs dépendances; ce résultat ne prouve pas une intégration fournisseur.

La gate rejoue les dépendants du transport effectivement modifié, y compris les classes MetaApi/FundedNext et les routes market. L’adaptateur NextResponse des tests du lot 1 est réutilisé exactement; aucun serveur Next lancé. Le chargeur commun WIP T1 n’est pas consommé. Les clés des fixtures sont synthétiques sous environnement vide. Les logs RED bruts conservent les lignes vides indentées de Node : diff-check global les signale; le contrôle limité aux sources/docs hors audits passe. Aucune preuve brute retouchée pour masquer ces diagnostics.

## Latence contrôlée

Apple M4 Max, Darwin25.6.0 arm64, Node24.21.0; concurrence1, réponse injectée2ms, timeout250ms, aucun warmup. Chaque entrée : **106 appels, 100 valides + 6 erreurs injectées détectées**. Percentiles nearest-rank sur succès et erreurs; DNS/TLS/réseau/Redis exclus. Ces chiffres ne sont pas des performances fournisseur.

| Adaptateur réel sous réponse contrôlée | p50 ms | p95 ms | p99 ms |
|---|---:|---:|---:|
| CoinGecko | 2.343 | 2.540 | 105.844 |
| FearGreed | 2.334 | 2.420 | 105.821 |
| CoinMarketCap | 2.338 | 2.416 | 105.783 |
| Etherscan | 2.327 | 2.489 | 105.752 |
| DeFiLlama | 2.326 | 2.468 | 105.774 |
| binance_public_candles | 2.364 | 2.562 | 105.883 |
| coingecko_indicative_prices | 2.314 | 2.409 | 105.780 |
| metaapi_market_snapshot | 2.319 | 2.503 | 105.826 |
| fundednext_market_snapshot | 2.297 | 2.360 | 105.758 |

Détails par scénario et erreurs : `latency.json`, `latency-lot1-dependencies.json`. Benchmarks reproductibles adjacents. Total954 lectures contrôlées /54 erreurs attendues; aucune requête fournisseur.

## Matrice et limites réelles

`connector-matrix.json` conserve les 23 lignes du lot 1 : 15 sources data, 3 brokers, 5 interfaces CCXT partagées. Configuré, authentifié, joignable et testé restent séparés. Présence d’endpoint public = code présent, pas joignabilité démontrée. Présence des clés **INCONNUE**, pas « absentes ».

Huit autres lecteurs legacy restent inventoriés, **non requalifiés** : CoinPaprika, Dune, NewsAPI, Reddit, YouTube, Google Trends, CoinMarketCal, Whale Alert. Leurs cas d’erreur/pagination/absence et consommateurs ne sont pas déclarés corrigés par ce delta. Aucun nouveau connecteur créé pour remplir le lot. Les interfaces CCXT partagées restent T1.

Pas d’accès réel manquant inventé : Binance testnet et MetaApi nécessitent une session autorisée attestée, identifiants/endpoint déjà provisionnés (disponibilité INCONNUE). FundedNext nécessite effectivement un bridge authentifié et un mapping provisionné absent du code de raccordement; aucun provisionnement payant autorisé. Le graphe GitNexus reste partiel (base antérieure, troncatures), impact CRITICAL pour Fear & Greed/on-chain annoncé avant édition; les nouveaux helpers sont UNKNOWN. `detect-changes.json` relève62 symboles/11 parcours, risque HIGH, sur le staged produit/documentaire (74 fichiers au moment de la détection). Il décrit une portée minimale, pas une certification exhaustive; les nouveaux helpers restent hors index. Provenance immuable des quatre packages externes toujours UNKNOWN.

## Blocage démontré et handoff T1/T4/T6

**T1 / cache partagé** : `cacheGetOrSet` lit deux misses concurrents, laisse la première écriture attendre, écrit la valeur récente puis l’ancienne. La lecture finale retourne l’ancienne. Reproduction avec la vraie fonction et un Redis injecté, sans Redis réel : `reproduce-shared-cache.mjs` / `shared-cache-boundary.json`. Ce fichier est explicitement exclu de T5 par l’affectation. Demande précise : sérialiser/versionner atomiquement les écritures de cache et livrer un contrat de timeout/annulation; ne pas présenter la déduplication HTTP comme protection suffisante des écritures Redis. Les validations de fraîcheur T5 rejettent une donnée périmée, mais ne garantissent pas le dernier résultat entre deux valeurs encore fraîches. Le cache distribué reste non qualifié.

**T1 / livraison** : intégrer seulement le delta de ce commit après158ebe5; préserver le complément PaperQuote.pair T1. Réconcilier BATON/task_plan au lieu d’importer aveuglément les documents. Diff produit limité à sept fichiers src/lib/data et trois tests nouveaux. Fournir ensuite UN SHA intégré et le créneau build; HEAVY_SLOT_T3=OPEN puis T6 restent inchangés. Aucun build T5 auto-attribué.

**T4** : les contrats bougies, routes et prix du lot 1 sont inchangés. Ne pas utiliser CoinGecko market_chart comme des bougies closes à pas fixe, ni une devise USD sous une paire USDT. Aucune nouvelle preuve sur un moteur paper/backtest.

**T6** : les lecteurs CoinGecko/FearGreed/DeFiLlama peuvent lever une erreur explicite sur données invalides/périmées/incomplètes; ProviderReadError transporte state/phases/status/retryAfterMs sans URL ni corps fournisseur. CMC/Etherscan conservent leurs sentinelles legacy null/[] : **indisponible/inconnu**, jamais activité nulle, succès ou signal neutre confirmé. `analyzeTVLTrend` refuse désormais les jours de référence manquants : traiter par source, pas comme signal neutre global. L’ancien onchain-agent peut encore transformer un échec d’agrégation en résultat neutre; correction réservée à T6, non attestée par ses mocks. Conserver timestamp, unité et source dans les agrégats. Aucune attribution d’origine/provider LIVE à une donnée simulée.

Sources primaires consultées pour les contrats : [CoinGecko simple price](https://docs.coingecko.com/reference/simple-price), [CoinGecko markets](https://docs.coingecko.com/reference/coins-markets), [Alternative.me FNG](https://alternative.me/crypto/fear-and-greed-index/), [Etherscan ETH price](https://docs.etherscan.io/api-reference/endpoint/ethprice), [gas oracle](https://docs.etherscan.io/api-reference/endpoint/gasoracle), [transactions](https://docs.etherscan.io/api-reference/endpoint/txlist). Attribution Alternative.me à préserver lors de l’affichage côté consommateur.
