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

La finalisation ajoute le producteur chronologique de ces runs :

- SMA, EMA, RSI, ATR, z-score, volatilité et volume notionnel ;
- filtres de liquidité, spread, volatilité et ATR ;
- signaux tendance/retour à la moyenne avec arbitrage pondéré ;
- sizing de recherche borné par le risque ATR, l'allocation par marché et l'exposition brute configurée ;
- diversification avec plafond de corrélation et de marchés simultanés, fermée si l'historique de corrélation est insuffisant, non fini ou indéterminé ;
- frontière de coûts strictement brute (`fee_rate`, `slippage_pct` et frais par trade à zéro) et intervalles de détention valides avant calcul des métriques ;
- split IS/embargo/OOS, sélection walk-forward sur données antérieures seulement, puis test futur ;
- baselines cash et buy-and-hold sur fenêtres identiques ;
- preuves temporelles source/signal/exécution/sortie et refus des historiques désalignés ou discontinus.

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

## Finalisation chronologique

Les tests supplémentaires utilisent trois marchés synthétiques aux comportements distincts et deux variantes paramétriques. Ils vérifient les filtres, le consensus, les bornes de sizing, le rejet de signaux corrélés, les splits IS/OOS/walk-forward avec embargo, les coûts et stress, ainsi qu'une mutation de la dernière observation future qui ne peut pas modifier les trades déjà terminés. Ils vérifient aussi les refus fail-closed sur désalignement temporel, couverture walk-forward insuffisante et dépassement de `max_runs`.

Le verdict `robustness.pass` n'est pas une preuve universelle d'absence de surapprentissage. Il signifie seulement que les diagnostics configurés n'ont détecté ni dégradation IS/OOS suspecte ni instabilité de paramètres sur le jeu fourni. Aucune performance future, donnée fournisseur ou exécution réelle n'est revendiquée.

### Gates fraîches du lot final

| Gate | Résultat |
|---|---|
| tests T05 Node 24 | PASS — 9/9 en 236 ms |
| Vitest | PASS — 38 fichiers, 351/351 |
| paper/PGlite Node 24 | PASS — 49/49 |
| lint global `--quiet` | PASS |
| TypeScript | PASS |
| build canonique | PASS — Next 16.3.5, TypeScript et 184 pages |
| suite Node globale | FAIL hérité — 1046 PASS, 2 FAIL, 1 SKIP |
| GitNexus `detect-changes` | UNKNOWN — index 43, moteur local 42 |

Les deux échecs Node restent `sentiment-source-boundary` (fixture sans URL) et `webhook-boundaries` (export nommé historique). Aucun fichier de ces périmètres n'est modifié par T05. Le premier essai paper sous Node 26 a échoué faute de dépendance PGlite dans ce worktree incomplet ; la gate canonique Node 24 a ensuite passé 49/49 après restauration temporaire de la version verrouillée. Le premier build a de même exposé l'absence locale de `redis`, puis la gate a passé après restauration temporaire exacte depuis le lockfile, sans modification versionnée.

GitNexus a été relancé avec un cache npm temporaire ; il refuse toujours l'index partagé avant analyse du delta (`database file version: 43`, moteur `42`). Aucun `analyze --force` n'a été lancé sur l'index partagé. Le contrôle de portée est donc une revue Git directe, et la certification graphe reste honnêtement bloquée.

Le SHA immuable du lot final est fourni par `git log` et dans la passation, sans auto-référence impossible dans le commit lui-même.

## Audit final complémentaire — stops et prises de bénéfices

La reprise du commit `71d5ac3900ee0d37b5be5c7266bf43544fe82ee1` a confirmé que `atr_stop_multiple` bornait le sizing, mais que le runner clôturait encore systématiquement à la fin de la bougie d'entrée avec le motif inexact `signal_reversal`. Aucun stop ni objectif de profit n'était effectivement simulé. C'était la seule lacune fonctionnelle prouvée dans la liste demandée ; les autres capacités restent couvertes par le lot précédent sans rejeu artificiel avant modification.

Le correctif ajoute `atr_take_profit_multiple`, valide strictement les deux multiples, puis résout stop, cible ou `timeout` sur la seule bougie suivant le signal. Si stop et cible sont tous deux présents dans la plage OHLC, le stop gagne systématiquement : l'ordre intrabougie étant inconnu, cette convention empêche un biais optimiste. Les seuils et le sizing utilisent l'ATR calculé sur le préfixe achevé avant l'entrée. Les tests couvrent achats, ventes, collision stop/cible, absence de seuil touché, refus d'une cible invalide et invariance des trades clos après mutation d'une observation future.

Cette simulation locale n'appelle aucun courtier et ne change aucun plafond ou mécanisme de protection. Elle ne garantit ni exécution réelle au niveau simulé, ni liquidité, ni rendement futur.

### Preuves fraîches du complément

| Gate | Résultat |
|---|---|
| tests recherche/validation affectés | PASS — 10/10 |
| Vitest complet | PASS — 38 fichiers, 351/351 |
| TypeScript | PASS |
| lint global `--quiet` | PASS |
| build canonique Node 24 | PASS — Next 16.3.5, TypeScript, 184 pages |
| `git diff --check` | PASS |
| GitNexus impact + `detect-changes` | UNKNOWN — index partagé 43, moteur local 42; appels et portée corroborés par revue Git statique |

Les gates paper/PGlite 49/49 et Node globale 1046 PASS, 2 FAIL hérités, 1 SKIP n'ont pas été rejouées : aucun fichier, dépendance ou contrat de ces périmètres n'a changé. Le premier lancement du build avec Node 26 a été correctement refusé par la garde de version du dépôt; la commande canonique isolée sous Node 24 a ensuite passé sans modification du produit.

## Complément production — sélection walk-forward après coûts

### Défaut et correction

Le runner chronologique sélectionnait auparavant la variante de chaque fenêtre walk-forward sur le P&L brut de l'échantillon d'entraînement. Le rapport de validation appliquait ensuite seulement les frais, commissions, spread, slippage et pénalité de liquidité. Ce décalage pouvait favoriser une variante à turnover élevé qui paraissait meilleure en brut mais devenait inférieure, voire déficitaire, en net.

La sélection appelle maintenant le même calcul de coûts que le rapport, classe les candidats sur `training_net_pnl`, conserve aussi `training_gross_pnl` et tranche une égalité par identifiant stable. Une fonction pure testée prouve explicitement l'inversion brut/net; l'intégration vérifie pour chaque fenêtre que le choix multi-marchés correspond au meilleur score net des candidats isolés.

### Causalité et limites honnêtes

Le producteur chronologique conserve les preuves source/signal/exécution/sortie et n'utilise que la fenêtre d'entraînement antérieure, suivie de l'embargo puis de la fenêtre de test. La mutation d'une observation future ne change pas les trades antérieurs clos. Pour des `BacktestResult` externes, le validateur peut mesurer et comparer ce qui lui est fourni, mais ne peut pas reconstruire la provenance causale de signaux calculés ailleurs : cette preuve demeure à la charge du producteur appelant.

Le diagnostic de robustesse détecte uniquement les formes configurées d'instabilité et de dégradation IS/OOS; il ne prouve pas l'absence universelle de surapprentissage. Un backtest historique, même net de coûts et hors échantillon, ne garantit aucun gain futur.

### Preuves fraîches

| Gate | Résultat |
|---|---|
| tests recherche/validation affectés | PASS — 11/11 |
| Vitest complet | PASS — 38 fichiers, 351/351 |
| TypeScript | PASS |
| lint global `--quiet` | PASS |
| build canonique Node 24 | PASS — Next 16.3.5, TypeScript, 184 pages |
| `git diff --check` | PASS |
| GitNexus impact + `detect-changes` | UNKNOWN — index partagé 43, moteur disponible 42 |

Les preuves paper/PGlite 49/49 et Node globale 1046 PASS, 2 FAIL hérités, 1 SKIP restent fraîches pour leurs périmètres inchangés et n'ont pas été rejouées artificiellement. Le delta n'introduit aucun accès réseau, fournisseur, secret, ordre ou permission financière, et ne modifie aucun plafond ou mécanisme de protection.

### Verdict

Le composant T05 est `PRODUCTION_READY_LOCAL` pour intégration coordonnée. La version globale MIDAS reste `BLOCKED` jusqu'au cherry-pick explicite de ce nouveau commit par T1/FINAL16, aux gates d'intégration du candidat partagé et aux autorisations de déploiement déjà documentées. Aucun déploiement ni essai réel n'a été effectué.

## Complément final — diversification et frontière brute fail-closed

La revue finale a reproduit une qualification erronée : quand un candidat contenait moins de rendements que `correlation_lookback`, `correlation()` retournait `null`, puis `selectDiversifiedSignals()` remplaçait cette absence de preuve par zéro. Deux marchés parfaitement corrélés sur leur court historique pouvaient ainsi être admis comme diversifiés. Le filtre refuse désormais tout historique trop court ou non fini. Pour deux signaux de même sens, une corrélation indéterminée, notamment par variance nulle, est également refusée au lieu d'être interprétée comme une décorrélation.

La frontière de validation exigeait déjà `fee_rate=0` et `slippage_pct=0`, mais acceptait encore des `trade.fees` non nuls avant de réappliquer le modèle canonique. Elle refusait aussi insuffisamment les dates de sortie invalides ou antérieures à l'entrée. Ces entrées échouent maintenant avant tout calcul de coûts, drawdown ou exposition.

### Preuves fraîches du complément final

| Gate | Résultat |
|---|---|
| tests recherche/validation affectés | PASS — 12/12 en 270 ms |
| Vitest complet | PASS — 38 fichiers, 351/351 |
| TypeScript | PASS |
| lint global `--quiet` | PASS |
| build canonique Node 24 | PASS — Next 16.3.5, TypeScript, 184 pages |
| `git diff --check` | PASS |
| GitNexus impact | UNKNOWN — index partagé 43, moteur disponible 42; appelants corroborés par recherche textuelle |

Le delta reste exclusivement analytique, sans accès réseau, ordre, credential, consentement, plafond, protection ou déploiement. Les preuves paper/PGlite et la suite Node globale restent inchangées et ne sont pas rejouées, leurs sources et dépendances n'ayant pas changé.
