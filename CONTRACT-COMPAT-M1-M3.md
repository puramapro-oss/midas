# M1 Binance ↔ M3 Risk Engine — Audit de compatibilité des contrats

Date: 2026-10-09
Scope: lecture seule des interfaces, **0 fichier M3 modifié**, 0 ordre réel.
Repo M1 : `/Users/matissdornier/purama-worktrees/m1-midas-binance-connector-finish` (branche `feat/m1-midas-binance-connector-finish`, commit `e4069bc`).
Repo M3 comparé : `/Users/matissdornier/purama/midas`, branche `fix/midas-m3-risk-engine-security-20261007`, HEAD `bb62200`.

## 0. Avant travail — vérification anti-doublon

- LOCKS (`~/purama/LOCKS.md`) : 0 entrée existante sur "contrat M1↔M3"/"compat risk-engine-binance". Entrée `MIDAS-M4-20261009:matrice-validation-finale` **ACTIF** (worktree `.worktrees/m4-dashboard-parcours-e2e`) couvre une matrice plus large "dépendances M1/M2/M3 — connexion simulée, interface, positions, erreurs, E2E" du point de vue dashboard/E2E — angle différent (comportemental/E2E) de cet audit (comparaison de types TypeScript champ par champ). **Chevauchement thématique partiel possible sur "positions"/"erreurs" — à réconcilier par le chef**, non vérifié en détail ici (M4 toujours ACTIF, résultats non encore publiés).
- `src/lib/brokers/**` est déjà fusionné dans M3 (commit `2905292` "integrer M2 connecteurs broker"), mais **seulement la version architecture de base** : `git diff 103843a -- src/lib/brokers/binance/connector.ts` sur M3 HEAD est **vide** → ni mon fix (`e4069bc`, sync positions + mapping ccxt), ni le fix M2 (`e6828cc`, MetaApi/FundedNext) ne sont encore mergés dans M3. `src/lib/brokers/contract.test.ts` (déjà présent depuis `103843a`) ne teste que la conformité interne des 3 connecteurs à `BrokerConnector` — ne touche à aucun type M3 (`risk-manager.ts`, `types/trading.ts`, `types/exchange.ts`). Cet audit n'est donc dupliqué par rien d'existant.

## 1. Ce qui est RÉELLEMENT câblé aujourd'hui (comparaison directe, pas théorique)

`binance/connector.ts` importe 3 choses de l'app M3 :

| Import | Fichier M3 | Comparaison M1 worktree vs M3 HEAD (`bb62200`) |
|---|---|---|
| `normalizeQuantity` | `src/lib/trading/execution-safety.ts` | **Identique** (`diff` octet pour octet) — signature `(exchange, market, rawQuantity, price): number` inchangée |
| `createExchangeClient` | `src/lib/exchange/ccxt-client.ts` | **Identique** |
| `getBalance`, `testConnection` | `src/lib/exchange/helpers.ts` | **Identique** |

**Conclusion §1 : 0 incompatibilité sur les 3 dépendances effectivement utilisées aujourd'hui.** Le connecteur compile et teste contre la version M3 actuelle sans adaptation.

## 2. Incompatibilités structurelles si/quand le connecteur est câblé au moteur de risque

Rien dans `src/app/**`/`trade-executor.ts`/`middleware.ts` n'importe encore `src/lib/brokers/**` (vérifié par grep, 0 résultat). Les écarts ci-dessous sont donc **latents** — ils ne cassent rien aujourd'hui, mais bloqueront une intégration directe sans couche d'adaptation.

### 2.1 Position — convention de nommage + champs manquants

| `src/lib/brokers/types.ts::Position` (M1) | `src/lib/trading/risk-manager.ts:32-43::OpenPosition` (M3) | `src/types/trading.ts:232::PortfolioPosition` (M3) |
|---|---|---|
| `symbol`, `side`, `quantity`, `entryPrice`, `unrealizedPnl` | `id`, `symbol`, `side`, `entry_price`, `current_price`, `quantity`, `unrealized_pnl`, `leverage`, `allocation_pct`, `opened_at` | `symbol`, `side`, `quantity`, `entry_price`, `current_price`, `unrealized_pnl`, `unrealized_pnl_pct`, `leverage`, `allocation_pct`, `liquidation_price` |

- **camelCase (M1) vs snake_case (M3)** sur tous les champs partagés — aucune assignation structurelle directe possible (TypeScript le rejetterait : `entryPrice` ≠ `entry_price`).
- M3 exige `id`, `leverage`, `allocation_pct`, `opened_at`/`current_price` que `Position` (M1) n'expose pas. Un adaptateur devrait les synthétiser (`id` = `clientOrderId` ou un id DB, `leverage` = 1 en spot, `current_price` = re-fetch via `getMarketSnapshot`, `opened_at` = absent côté moteur paper actuel — à ajouter si besoin).
- Le side est cohérent (`'buy'|'sell'` des deux côtés) — **seul point structurel déjà aligné**.

### 2.2 OrderStatus — vocabulaire divergent

| M1 (`types.ts`) | M3 (`types/exchange.ts:24-31`) |
|---|---|
| `pending`, `submitted`, `partially_filled`, `filled`, `canceled`, `rejected`, `expired` | `pending`, `open`, `partially_filled`, `filled`, `cancelled`, `expired`, `rejected` |

- `submitted` (M1) vs `open` (M3) : pas d'équivalent littéral — un `switch`/mapping qui traiterait un statut M1 comme un statut M3 (ou l'inverse) manquerait ce cas.
- `canceled` (M1, une seule "l", anglais américain) vs `cancelled` (M3, anglais britannique) — chaîne différente, `===` échoue silencieusement si quelqu'un compare directement les deux.

### 2.3 OrderType — M1 est un sous-ensemble strict de M3

| M1 | M3 |
|---|---|
| `market`, `limit` | `market`, `limit`, `stop`, `stop_limit`, `trailing_stop` |

- Compatible dans le sens M1→M3 (toute valeur M1 est valide en M3) mais **pas l'inverse** : le moteur de risque/coordinateur ne peut pas demander un ordre `stop`/`stop_limit`/`trailing_stop` via `BrokerConnector.placeOrder()` — aucun des 3 connecteurs (binance/metaapi/fundednext) ne sait l'exprimer. Si M3 émet un jour ce type d'ordre, il doit être traduit en `market`/`limit` + logique de surveillance côté appelant, ou le contrat `OrderRequest` doit être étendu (hors périmètre de cet audit — pas fait ici).

### 2.4 CoordinatorDecision → OrderRequest — pas de correspondance 1:1

`src/types/trading.ts:74-89::CoordinatorDecision` : `action: 'buy'|'sell'|'hold'|'close'`, `position_size_pct`, `leverage`, `entry_price`, pas de `quantity` absolue, pas d'identifiant de décision (`id`/`decisionId`).

`src/lib/brokers/types.ts::OrderRequest` : `clientOrderId` (obligatoire), `symbol`, `side: 'buy'|'sell'`, `type`, `quantity` (absolue), `price?`.

Écarts :
1. `action: 'hold'` n'a pas d'équivalent (ne doit tout simplement pas appeler `placeOrder`) — à filtrer en amont, pas un bug mais un point de vigilance pour l'appelant futur.
2. `action: 'close'` correspond à `closePosition(symbol)` (M1, déjà implémenté par cette mission), **pas** à `placeOrder()` — mapping d'action à faire côté appelant.
3. `position_size_pct`/`leverage` → `quantity` absolue : nécessite de passer par `calculateSpotOrderSize()` (`execution-safety.ts`, déjà présent et inchangé, cf §1) avant d'appeler `placeOrder()`. Le chemin de conversion existe déjà dans l'app M3, mais n'est câblé à aucun connecteur `src/lib/brokers/**` aujourd'hui.
4. **Aucun champ identifiant la décision** sur `CoordinatorDecision` → l'idempotence de M1 (`generateClientOrderId(userId, decisionId, attempt)`, cf `idempotency.ts`) suppose un `decisionId` stable. Il faudrait soit l'ajouter à `CoordinatorDecision`, soit utiliser l'id de la ligne DB où la décision est persistée (si elle existe déjà ailleurs dans le pipeline M3 — non vérifié ici, hors périmètre lecture-only de ce fichier précis).

## 3. Ce qui N'EST PAS un problème (vérifié, pas supposé)

- `OrderSide` (`'buy'|'sell'`) identique sur toute la ligne M1/M3 (`risk-manager.ts`, `types/trading.ts`, `types/database.ts::TradeSide`, `types/exchange.ts`).
- Les 3 dépendances réellement importées par `connector.ts` aujourd'hui (§1) sont octet-pour-octet identiques entre mon worktree et M3 HEAD — 0 drift malgré les 4 commits de hardening M3 passés entre-temps.
- `src/types/exchange.ts::PositionSide` (`'long'|'short'|'both'`) existe mais n'est utilisé par aucune des interfaces Position comparées ici (toutes utilisent `'buy'|'sell'`) — type mort ou utilisé ailleurs hors périmètre, pas un point de friction actuel.

## 4. Recommandation (documentation seule, aucune implémentation ici)

Une éventuelle intégration réelle nécessiterait une **couche d'adaptation explicite** (hors périmètre de cette mission) :
- `Position` (M1, camelCase) → `OpenPosition`/`PortfolioPosition` (M3, snake_case) et vice-versa.
- Table de correspondance `OrderStatus` M1↔M3 (`submitted`↔`open`, `canceled`↔`cancelled`).
- Un point de conversion `CoordinatorDecision` → `OrderRequest` (filtrage `hold`, routage `close`→`closePosition`, calcul `quantity` via `calculateSpotOrderSize`, génération d'un `decisionId` stable pour l'idempotence).

Décision de lever ou non ces écarts = arbitrage du chef, pas de ce lot.

## 5. Tests mockés ajoutés (périmètre M1 uniquement)

`src/lib/brokers/binance/m3-shape-compat.test.ts` — **autonome, 0 import de code M3** (évite tout couplage de version entre worktrees) : encode en dur, via des interfaces miroir commentées avec leur source exacte, les écarts de §2.1/§2.2 et vérifie par assertions runtime que `Position`/`OrderResult` réels produits par `MockBinanceConnector` ne satisfont PAS structurellement les formes M3 documentées (preuve exécutable qu'un adaptateur est requis, pas juste une affirmation).
