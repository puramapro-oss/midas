# MIDAS — recherche et validation de stratégies

Cette couche est exclusivement locale et analytique. Elle n'accepte ni ordre, ni clé, ni permission financière et ne sait pas appeler un courtier. Les résultats historiques, simulés ou validés hors échantillon ne garantissent jamais de rendement futur.

## Contrat

`buildStrategyValidationReport()` reçoit des `BacktestResult` déjà produits par un simulateur. Chaque entrée doit être **brute** : `fee_rate=0`, `slippage_pct=0` et `trade.fees=0`. Les dates d'entrée et de sortie doivent être valides et la sortie ne peut pas précéder l'entrée. Le validateur applique ensuite un modèle de coûts unique et comparable :

- frais proportionnels et commission fixe par trade ;
- demi-spread par côté, slippage et impact de liquidité en points de base ;
- drawdown réalisé et exposition temporelle ;
- comparaison au rendement de référence fourni avec chaque fenêtre.

Le rapport regroupe les marchés et candidats, mais conserve chaque résultat par marché, séparation et fenêtre. Les séparations reconnues sont `in_sample`, `out_of_sample` et `walk_forward`. Une phase autre que `research`, `simulation` ou `validation` est refusée.

## Runner chronologique T05

`buildChronologicalResearchStudy()` transforme des historiques OHLCV multi-marchés alignés en runs bruts destinés au validateur. Il est volontairement distinct des moteurs d'ordre et n'importe aucun connecteur courtier.

- indicateurs : SMA, EMA, RSI, ATR, z-score, volatilité et volume notionnel moyen ;
- filtres : liquidité minimale, spread maximal, volatilité maximale et ATR non nul ;
- signaux : tendance et retour à la moyenne, arbitrés par consensus pondéré ;
- sizing de recherche : budget de risque borné par ATR, allocation par marché et exposition brute fournies dans la configuration ;
- sorties de recherche : stop et prise de bénéfices configurables en multiples d'ATR, sans modifier les protections de l'exécution réelle ;
- diversification : classement par confiance, nombre maximal de marchés et plafond de corrélation des rendements historiques ; un historique trop court, non fini ou une corrélation mathématiquement indéterminée sont refusés au lieu d'être assimilés à une corrélation nulle ;
- références : cash à 0 % et buy-and-hold calculé sur la même fenêtre.

Chaque décision ne voit que le préfixe d'historique terminé à l'instant `t`. Le signal est daté après la clôture de cette bougie et l'entrée utilise l'ouverture de la bougie suivante. Sur cette bougie d'évaluation, le runner applique les niveaux `atr_stop_multiple` et `atr_take_profit_multiple`; si aucun niveau n'est touché, il clôture à la fermeture avec le motif `timeout`. Une preuve structurée enregistre `source_max_timestamp < executed_at < exited_at`; le runner s'arrête si cette chronologie n'est pas respectée.

OHLC ne révèle pas l'ordre des mouvements intrabougie. Si le stop et la cible sont tous deux touchés, le runner exécute donc le stop en premier. Cette convention volontairement défavorable empêche une sélection optimiste non prouvée par les données. Les niveaux utilisent uniquement l'ATR calculé avant l'entrée ; aucune bougie future n'intervient dans le signal, le sizing ou les seuils.

La séparation principale utilise un échantillon d'apprentissage, un embargo puis un hors-échantillon. Chaque fenêtre walk-forward sélectionne les paramètres uniquement sur sa fenêtre d'apprentissage antérieure et sur le P&L **net** du modèle de coûts configuré, applique un embargo, puis évalue le paramètre choisi sur la fenêtre suivante. Le journal de sélection conserve les P&L brut et net d'entraînement. Les historiques incomplets, désalignés ou discontinus sont refusés.

## Fréquence des opportunités

`min_bars_between_entries` et `max_entries_per_1000_bars` sont des contraintes de validation. Le validateur ne crée, ne duplique et ne rapproche aucun trade pour atteindre un volume cible. Si un runner ne respecte pas la fréquence déclarée, le rapport est rejeté. Le runner doit appliquer la politique avant de simuler ; ce module en contrôle le résultat.

## Diagnostics produits

- classement hors échantillon multi-marchés et excès par rapport aux références ;
- agrégation des fenêtres walk-forward ;
- scénarios de stress et scénarios extrêmes configurables ;
- matrice de corrélation des P&L réalisés quotidiens ;
- sensibilité des variantes d'une même famille de paramètres ;
- suspicion de surapprentissage par dégradation IS vers OOS ;
- dérive par comparaison de la première et de la seconde moitié des trades OOS ;
- journal déterministe avec empreinte SHA-256 des entrées de chaque run.

`serializeStrategyValidationReport()` trie récursivement les clés. À entrée et horodatage identiques, le JSON et `report_id` sont identiques octet pour octet. La durée d'exécution n'est volontairement pas incluse dans l'empreinte.

## Limites explicites

Les stress tests repricent les trades enregistrés ; ils ne prétendent pas reproduire un carnet d'ordres. Les stops et cibles sur OHLC sont des simulations de niveaux, pas une preuve de liquidité ou d'exécution au prix affiché. La corrélation utilise le P&L réalisé quotidien, pas des rendements mark-to-market. La commission fixe et l'impact de liquidité sont des hypothèses de recherche. Toute conclusion doit conserver ces limites ainsi que l'avertissement `historical_simulation_does_not_guarantee_future_returns`.

Un verdict de robustesse `pass` signifie uniquement qu'aucun signal de surapprentissage ou d'instabilité défini par ces diagnostics n'a été détecté sur les données fournies. Il ne démontre ni absence générale de surapprentissage, ni profitabilité future, ni qualité de données externes. Un résultat doit être interprété avec les marchés, périodes, hypothèses de coûts et baselines exacts du rapport.

## Validation locale

```bash
node --experimental-strip-types --import ./test/register-test-loader.mjs --test src/lib/trading/strategy-research.test.ts src/lib/trading/strategy-validation.test.ts
npm run typecheck
npm run lint -- --quiet src/lib/trading/strategy-research.ts src/lib/trading/strategy-research-types.ts src/lib/trading/strategy-research-validation.ts src/lib/trading/strategy-research-results.ts src/lib/trading/strategy-research.test.ts src/lib/trading/strategy-validation.ts src/lib/trading/strategy-validation.test.ts
```

Le build complet et les suites globales sont des gates de finalisation. Ils ne nécessitent aucun secret ni appel fournisseur.
