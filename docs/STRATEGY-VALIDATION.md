# MIDAS — recherche et validation de stratégies

Cette couche est exclusivement locale et analytique. Elle n'accepte ni ordre, ni clé, ni permission financière et ne sait pas appeler un courtier. Les résultats historiques, simulés ou validés hors échantillon ne garantissent jamais de rendement futur.

## Contrat

`buildStrategyValidationReport()` reçoit des `BacktestResult` déjà produits par un simulateur. Chaque entrée doit être **brute** : `fee_rate=0` et `slippage_pct=0`. Le validateur applique ensuite un modèle de coûts unique et comparable :

- frais proportionnels et commission fixe par trade ;
- demi-spread par côté, slippage et impact de liquidité en points de base ;
- drawdown réalisé et exposition temporelle ;
- comparaison au rendement de référence fourni avec chaque fenêtre.

Le rapport regroupe les marchés et candidats, mais conserve chaque résultat par marché, séparation et fenêtre. Les séparations reconnues sont `in_sample`, `out_of_sample` et `walk_forward`. Une phase autre que `research`, `simulation` ou `validation` est refusée.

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

Les stress tests repricent les trades enregistrés ; ils ne prétendent pas reproduire un carnet d'ordres. La corrélation utilise le P&L réalisé quotidien, pas des rendements mark-to-market. La commission fixe et l'impact de liquidité sont des hypothèses de recherche. Toute conclusion doit conserver ces limites ainsi que l'avertissement `historical_simulation_does_not_guarantee_future_returns`.

## Validation locale

```bash
node --experimental-strip-types --import ./test/register-test-loader.mjs --test src/lib/trading/strategy-validation.test.ts
npm run typecheck
npm run lint -- --quiet src/lib/trading/strategy-validation.ts src/lib/trading/strategy-validation.test.ts
```

Le build complet et les suites globales sont des gates de finalisation. Ils ne nécessitent aucun secret ni appel fournisseur.
