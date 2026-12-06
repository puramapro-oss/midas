# Contrat T4 vers T7 — candidat local consommable par SHA

Le SHA de livraison est remis à T1 dans la boîte canonique T4.md et désigne le commit contenant ce contrat. Base `9cf7b1d5c349b2d8b1dc2da6463c01bdb217bded`, reprise PR24 `e3ae5f817bcd1a5d543f09b7da9691e862fcd42e`. Dépendances exactes T5 `158ebe5` et chargeur T1 `df14d1f` consommés; 77tests T4 et44tests de dépendances PASS. Le typecheck global reste en échec sur huit usages React nullables T7; build/intégration/écran NON VALIDÉS. Le transfert explicite T1 couvre seulement `src/types/trading-backtest.ts` parmi les types partagés. Ne pas copier les WIP T1/T3.

T7 peut intégrer les lecteurs sans attendre le POST T3. `BacktestResults.tsx` : lignes51,59,60(2),62,63,68,162 doivent traiter win_rate/sharpe_ratio/profit_factor null comme « Non défini », sans calcul ni zéro de substitution. `requestBacktest` dans backtest-client.ts valide requête/réponse, couverture, valeurs finies, courbes et totaux; un rejet ne doit pas conserver un résultat ancien comme résultat de la nouvelle demande. Afficher les avertissements et hypothèses du serveur.

## GET /api/paper/trades

Query : `offset=0`, `limit=50` par défaut; entiers décimaux stricts, offset 0..10000, limit 1..100. Paramètre répété ou invalide =>400. Auth obligatoire; user_id vient de getUser, aucun compte sélectionnable par query. `Cache-Control: private, no-store` sur succès et erreur.

HTTP200 :

| Champ | Contrat |
|---|---|
| trades | Page triée par created_at décroissant, puis id croissant. Tous les statuts validés sont inclus. |
| stats.total/open/closed/cancelled/error | Nombre de positions dans tout l’historique paper retenu, jamais seulement la page. |
| stats.wins/losses/breakeven | Clôtures classées par P&L net positif/négatif/nul. |
| stats.winRate | Pourcentage 0..100 des clôtures gagnantes, null sans clôture. Une clôture à zéro reste dans le dénominateur. |
| stats.totalPnl | P&L NET réalisé de toutes les clôtures retenues. |
| stats.grossPnl / totalFees | Brut et frais cumulés de ces mêmes clôtures. |
| stats.openFees | Frais enregistrés des positions encore ouvertes, séparés du réalisé; aucun P&L latent calculé. |
| pagination | `{offset,limit,returned,total,hasMore}`. Une page vide ne signifie pas historique vide. |
| scope | `{mode:'paper',currency:'USDT',asOf:ISO_UTC,pnlBasis:'realized_net_of_recorded_fees',completenessChecked:true,atomicSnapshot:false,maximumPositions:10000}`. |

DTO trade : champs enregistrés conservés (dont `pnl`), plus `recordedPnl`, `pnlBasis`, `grossPnl`, `netPnl`. `recordedPnl` copie `pnl`, `pnlBasis` copie `pnl_basis`. Gross/net sont nombres seulement pour une clôture à provenance connue; null pour open/cancelled/error. T7 doit afficher `netPnl` pour le réalisé, jamais `pnl - fees` ni une conversion EUR/USD implicite.

Unités : `quantity` est une quantité de l’actif de base; `quote_amount` est le notionnel d’entrée en USDT; prix en USDT par unité de base; frais/P&L en USDT. Le contrôle accepte seulement BASE/USDT et vérifie quantity × entry_price ≈ quote_amount avec tolérance de stockage NUMERIC. Les dates sont ISO avec fuseau explicite, validées calendrier/chronologie puis normalisées UTC. Les montants enregistrés sont contrôlés pour finitude; ils ne prouvent ni règlement fournisseur ni exécution réelle.

La lecture paginée vérifie count exact et stable, unicité des identifiants, absence de page manquante, appartenance compte/paper, valeurs et dates, updated_at <= asOf. Taille interne250, plafond10000, délai15s; un fournisseur qui rend37 lignes est poursuivi à l’offset37. Pas de total calculé sur la seule première page. Chaque requête de pagination recommence une lecture complète : pas de snapshot stable entre deux requêtes. Une mutation de même cardinalité antérieure à la borne peut rester indétectable; `atomicSnapshot:false` doit rester visible dans les limites.

| HTTP | code | Comportement UI |
|---|---|---|
| 400 | INVALID_QUERY | Paramètres à corriger. |
| 401 | UNAUTHENTICATED | Session à rétablir. |
| 503 | HISTORY_UNAVAILABLE | Lecture DB/transport indisponible, schéma pnl_basis absent inclus. |
| 503 | HISTORY_INCOMPLETE | Count/doublons/pages/périmètre incohérents. |
| 503 | HISTORY_LIMIT | Plus de10000 positions; aucun sous-total présenté comme total. |
| 503 | INVALID_HISTORY | Unités, devise, nombres ou dates non vérifiables. |
| 503 | HISTORY_BASIS_UNKNOWN | Clôture sans provenance brut/net. Aucun backfill deviné. |

Corps erreur : `{code:string,error:string}` sans trades/stats valides et sans diagnostic DB brut. Invalider les anciens totaux après erreur/changement de compte; ne pas convertir l’erreur en zéro ni conserver un ancien succès comme courant.

## Provenance des P&L et POST

T1 a accepté `pnl_basis` nullable gross/net, à livrer par l’additive T3. Brut => helper existant `netRecordedPnl(pnl,fees)` retire les frais une seule fois; net => pnl conservé et brut reconstitué net+fees. Aucune conversion des lignes legacy sans preuve. `BacktestTrade.pnl` est déjà NET; ne jamais le passer dans ce helper.

POST paper est encore celui de la base, inchangé dans ce lot. L’adaptateur T3 `executeManualPaperTrade(input,userId)` reste NON LIVRÉ : intention pair/side/quoteAmount/stopLossPct/takeProfitPct + operation_id UUID conservé au retry, reçu consulté avant nouvelle cotation. Ne pas qualifier l’ouverture/reprise de validée par ces tests GET. Aucun moteur alternatif T4.

## JSON / CSV / PDF

GET `/api/export/report` : mêmes helpers, `generatedAt`, `scope`, `period`, `summary`, `bestTrade`, `worstTrade`, `strategyBreakdown`, `pairBreakdown`. `summary.totalTrades` compte toutes les lignes retenues, `closedTrades` seulement les clôtures, `openPositions` les ouvertes. `summary.totalPnl` et `netPnl` sont le même NET; grossPnl/totalFees des clôtures. winRate/avgWin/avgLoss/bestTrade/worstTrade/profitFactor sont null si non définis; avgLoss est une magnitude positive. `maxDrawdown` est un montant USDT sur P&L réalisé cumulé, clôtures simultanées regroupées; aucun capital initial, ratio annualisé ou valorisation des ouverts inféré. `periodPnl.day/week/month` utilise des fenêtres glissantes 24h/7j/30j, borne basse incluse. Pas de résumé utilisateur/bots non financier dans ce contrat.

GET `/api/export/trades` : mêmes lignes, validation et erreurs; CSV UTF-8/CRLF, 18 colonnes explicitant USDT/base/UTC, dont recorded_pnl/pnl_basis/gross_pnl/fees/net_pnl. Cellules texte citées, guillemets doublés, préfixe apostrophe pour les formules tableur (=,+,-,@ après espaces/contrôles). Les nombres négatifs restent numériques. `Content-Disposition` contient une date UTC, les entêtes X-Midas précisent devise, asOf, période et snapshot=false. La route reste bloquée par NIYAMA T2 : preuve du handler uniquement, aucune activation demandée par T4.

Filtres export `from`/`to` : sans filtre, tout l’historique paper. Avec au moins un filtre, seules les clôtures par `closed_at` sont sélectionnées. `from` inclus, timestamp `to` exclu. Date seule YYYY-MM-DD : minuit UTC pour from; lendemain minuit UTC pour to (journée incluse). Fuseau explicite requis pour un timestamp; doublons/date impossible/from>=to rejetés. Bornes implicites : epoch pour from, asOf+1ms pour to. La lecture reste bornée à asOf même si to est futur. Tous les champs de toutes les lignes lues sont validés avant filtre; la provenance financière concerne les clôtures sélectionnées.

PDF réellement référencé par cron weekly-pdf-report : fenêtre UTC `[asOf-7j,asOf)`, même helper report, brut/frais/net USDT, toutes les paires, pagination réelle sans troncature. Caractères hors Helvetica préservés sous forme Unicode `\u{codepoint}`; longues chaînes repliées, texte HTML email échappé. Aucune allégation de performance IA/SHIELD. Recipient list exacte <=1000; historique <=10000 par compte. Erreur de lecture interdit l’envoi de ce rapport; erreur du prestataire ne compte pas comme succès. Réponse partielle503 avec sent/failed et `retrySafe:false`; aucune idempotence d’envoi garantie. Tests avec Resend simulé, aucun envoi réel.

Le cron weekly-backtest existant fait un inventaire et aucune simulation. Réponse `status:inventory_only,backtest_executed:false,performance_available:false,total_signals,sampled_signals,truncated,sample_pairs`; au plus100 signaux affichés avec count exact. Échec lecture/persistence =>503 INVENTORY_UNAVAILABLE, aucun faux rapport terminé.

## POST /api/backtest/run et requestBacktest

Paires BASE/USDT; stratégies momentum/mean_reversion/grid/scalping/swing/dca/smart_entry; timeframes1m/5m/15m/1h/4h/1d. Capital >0 <=10000000 (défaut10000); stopLossPct0.1..50 (défaut3), takeProfitPct0.1..<100 (défaut6), leverage=1 seulement. Dates explicites ou YYYY-MM-DD UTC; début inclus/fin exclue, fin<=maintenant, durée<=732jours. Contrairement au filtre export, date-only endDate est EXCLUE à minuit. La fenêtre conserve uniquement les bougies entières, ceil(début/intervalle) et floor(fin/intervalle), 1..5000 bougies. Préparation50 bougies, ou200 pour swing/smart_entry; il faut au moins préparation+2. Historique court ne vaut pas résultat plat valide.

Succès200 : `{result,market_data_source,coverage,currency:'USDT',pnl_basis:'net',assumptions}`. coverage `{complete:true,first_open_time,end_exclusive,candles,warmup_candles}`. result contient config/summary/trades/equity_curve/drawdown_curve/monthly_returns. `requestBacktest` contrôle config demandée, couverture, source, finitude, totaux, courbe finale et drawdown; sa réponse ne transforme jamais net en brut-frais.

Sémantique : stratégie sur préfixe de bougies closes seulement; exécution à l’ouverture suivante, avec slippage fixe adverse0.05% et frais simulés0.001 de chaque notionnel (0.1% entrée et sortie). Stop/target configurés autour de l’entrée avec slippage. Risque de taille2% du capital/stop, notionnel+frais d’entrée plafonné au capital, une seule position. Capital contient déjà le principal; frais d’entrée débités à l’ouverture, variation brute et frais de sortie à la fermeture. Les shorts sont une simulation simplifiée sans financement, borrow ni carnet/liquidité réelle.

Gap contre stop => prix d’ouverture; gap favorable à target => prix limite conservateur. Si stop/target touchés intrabougie sans ordre connu => stop d’abord. Extrêmes trailing utilisables seulement à la bougie suivante. Timestamp de fermeture = fin de bougie, proxy explicite faute de tick exact. Position finale forcée clôturée. `equity_curve` a N+1 points (capital au premier open puis closes), dernier = capital initial + somme des P&L NET; drawdown et résumé reconstruits sur cette courbe finale. Aucun point caché de mark-to-market dans le pic final. Warmup inclus dans la durée et les rendements de portefeuille.

Ratios nullable : win_rate (aucune clôture), Sharpe (moins de2 rendements/variance nulle/invalide), Sortino (moins de2 rendements/pas de downside/invalide), profit_factor (pas de perte), Calmar/recovery (pas de drawdown/invalide), annualized_return_pct (courbe irrégulière/nonpositive/invalide). Périodes plates : rendements nuls, ratios indéfinis null; trades plats comptés breakeven. T7 affiche «Indéfini», jamais0 ou999 pour null. Les moyennes/extrema/holding backtest sont0 quand il n’y a aucun trade; c’est une convention distincte du rapport enregistré.

Sharpe : moyenne des rendements de portefeuille par bougie / écart-type échantillon × sqrt(périodes/an). Sortino : semi-déviation négative (dénominateur = TOUS les rendements). Référence365jours crypto, taux sans risque/MAR supposés0; annualisation suppose absence d’autocorrélation, ce n’est pas une estimation garantie. Rendement annuel géométrique sur durée effective; avertissement <30jours. `metric_basis` et `metric_warnings` portent les hypothèses. MonthlyReturn.pnl est le réalisé NET regroupé par clôture UTC; pnl_pct divise par le capital réalisé d’ouverture du mois, null si capital<=0/nonfini; mois sans clôture omis. Ce n’est pas une performance mensuelle mark-to-market.

Erreurs sans result :400 INVALID_QUERY,401 UNAUTHENTICATED,403 PLAN_REQUIRED,404 PROFILE_NOT_FOUND,429 RATE_LIMITED,503 PROFILE_UNAVAILABLE/HISTORY_INCOMPLETE/BACKTEST_UNAVAILABLE. Pas de résultat de remplacement. Cache private,no-store. Aucun provider réel testé ici. Contrat T5 candle-contract/fetchHistoricalKlines consommé exactement au SHA158ebe5, testé ici avec HTTP simulé.

## Jeu commun remis pour recette écran

`synthetic-history.mjs` / `synthetic-history.json` :120 clôtures,60 pnl bruts10 et60 pnl déjà nets8, frais2 par position, quantité1, entrée100/sortie110, USDT. Résultat indépendant : brut1200, frais240, net960,120 gagnantes,0 perdante,0 à l’équilibre, winRate100%, profitFactor null. Affichage demandé limit10 conserve total120 et net960.

Comparer `synthetic-paper.json`, `synthetic-report.json`, `synthetic-trades.csv`, `synthetic-weekly.pdf` et `parity-qa.json`. Ces fichiers sont des fixtures synthétiques, jamais une performance réelle. API/JSON/CSV/PDF rapprochés; ÉCRAN=NON_TESTÉ, propriétaire T7. Vérifier dans l’écran : total120 sur page10, USDT, champs NET sans deuxième frais, pagination, null/indéfini, passage200→503 sans zéro/stale totals, dates limites UTC, puis recette navigateur T7/T8 sur SHA intégré. Ne pas changer React hors propriétaire.
