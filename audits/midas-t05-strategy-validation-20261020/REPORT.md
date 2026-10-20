# T05 — stratégies, backtests et validation

Date : 2026-10-20
Base : `bf45e3fc22ade81f8f3775a020e3fcb6c4ce139e`
Branche : `codex/midas-t05-strategy-validation-20261020`
Worktree : `midas/.worktrees/midas-t05-strategy-validation-20261020`

## Reprise et ownership

- `policy-check.sh` : `POLICY_OK`.
- `LOCKS.md` lu avant modification ; aucun claim actif ne couvre ce lot T05.
- Ancien T05 retrouvé : worktree `midas-t5-data-20261012`, branche `codex/midas-t5-data-20261012`, commits `158ebe5` et `21848e5`.
- Cet ancien lot concerne les contrats de données. Son dossier non suivi `audits/midas-t5-20261012/whale-guard-998299f/` est resté intact.
- Le worktree T1 et ses preuves non suivies sont restés intacts. Aucun cherry-pick, reset, stash, push ou déploiement.

## Produit T05

Le module reçoit uniquement des `BacktestResult` bruts, sans frais préappliqués. Il produit :

- métriques nettes par run avec frais, commission fixe, spread, slippage et impact de liquidité ;
- comparaison OOS multi-marchés et comparaison à une référence ;
- agrégation walk-forward et séparation IS/OOS ;
- stress de coûts/liquidité et scénarios extrêmes ;
- drawdown, exposition temporelle et corrélations de P&L réalisé quotidien ;
- sensibilité par famille/paramètres, suspicion de surapprentissage et dérive OOS ;
- journal d'expériences SHA-256 et rapport JSON reproductible ;
- limites de runs et fréquence d'opportunités configurables, contrôlées sans créer de trade.

La phase d'exécution réelle est refusée au runtime. Le contrat n'accepte ni ordre, ni clé, ni permission financière et ne contacte aucun fournisseur. Le rapport porte systématiquement l'avertissement `historical_simulation_does_not_guarantee_future_returns`.

## Impact GitNexus avant édition

- `runBacktest` : LOW, 3 appelants directs, 1 flux.
- `buildSummary` : HIGH, 9 éléments affectés — symbole laissé intact.
- `BaseStrategy` : HIGH, 28 éléments affectés dont 24 directs — symbole laissé intact.

Le lot a donc été réalisé par ajout de fichiers sans modification des symboles existants à risque élevé.

## Preuves fraîches

| Gate | Résultat |
|---|---|
| tests T05 Node | PASS — 4/4 |
| performance ciblée | MESURÉE — 164 ms pour les 4 tests et leurs jeux multi-marchés ; plafond `max_runs` testé |
| Vitest | PASS — 38 fichiers, 351/351 |
| paper/PGlite Node 24 | PASS — 49/49 |
| lint global `--quiet` | PASS |
| TypeScript | PASS |
| build canonique `tests/midasquota/local-runtime.mjs build` | PASS — Next 16.4.1, TypeScript, 184 pages |
| suite Node globale | FAIL hérité — 1041 PASS, 2 FAIL, 1 SKIP |

Les deux échecs globaux sont :

1. `sentiment-source-boundary` : URL reçue `undefined` ;
2. `webhook-boundaries` : divergence historique d'export nommé `handlers-subscription`.

Ils ont été rejoués sous Node 24 sur le parent T1 inchangé `bf45e3f` et échouent à l'identique. Ils ne sont donc pas une régression T05, mais la gate globale reste honnêtement FAIL.

Le premier build direct a échoué dans le harnais Turbopack sur la résolution interne `next/font/google`. Le lanceur synthétique canonique du dépôt a ensuite compilé le même contenu avec succès ; l'échec de harnais n'est pas requalifié en PASS.

`gitnexus detect-changes --scope all --repo purama-master` n'a pas pu lire l'index : format de base 43 contre moteur local 42. Le résultat graphe final est donc `UNKNOWN`, sans reconstruction forcée de l'index partagé sous pression disque. La revue Git directe est bornée aux nouveaux fichiers T05 et aux deux ajouts documentaires.

## État final

- Produit T05 local : PASS.
- Régression imputable au delta T05 : aucune détectée.
- Gate Node globale : FAIL hérité, propriétaire hors T05 requis.
- Exécution réelle, fournisseur, profit futur : NON TESTÉS et hors périmètre par conception.
- Pression disque : 13 GiB libres au moment de la gate ; aucune dépendance, preuve ou donnée unique supprimée.
