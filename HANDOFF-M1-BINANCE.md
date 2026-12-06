# HANDOFF — M1 Binance (connecteur, intégration)

Date: 2026-10-09
Scope: `src/lib/brokers/binance/**` (+ ajout additif `src/lib/brokers/paper-engine.ts`, infra partagée lue ailleurs, non modifiée)
Repo: `/Users/matissdornier/purama-worktrees/m1-midas-binance-connector-finish`
Branche: `feat/m1-midas-binance-connector-finish`
Statut: **module isolé, non câblé à l'app vivante** — aucun merge effectué, aucun push effectué, 0 ordre réel.

## 1. Commits

| Commit | Base | Date | Message |
|---|---|---|---|
| `103843a` | — | 2026-10-07 | `feat(midas): architecture connecteurs broker M2 (Binance/MetaApi/FundedNext) — module isolé` (point de départ, hérité du chantier M2, non modifié par moi dans ce commit) |
| `e4069bc` | `103843a` | 2026-10-09 | `fix(midas): finish Binance broker connector - position sync, ccxt error mapping` |

Diff `103843a..e4069bc` : 6 fichiers, +305/-19.

## 2. Fichiers touchés

| Fichier | Statut | Rôle du changement |
|---|---|---|
| `binance/connector.ts` | modifié | `getPositions()`/`closePosition()` branchés sur le moteur (étaient des stubs `[]`/throw permanent) ; appels réseau ccxt passés par le mapping d'erreurs ; `validateCredentials()` réécrit sur `fetchBalance()` direct au lieu de `testConnection()` |
| `binance/mock.ts` | modifié | mêmes `getPositions()`/`closePosition()` côté offline, même logique de délégation au moteur |
| `binance/mock.test.ts` | modifié | assertion qui figeait le bug `closePosition` corrigée ; +8 tests (netting multi-fill, flip long→short, clôture sans position, garde `connect()`) |
| `binance/ccxt-errors.ts` | **nouveau** | mapping typé erreurs ccxt → taxonomie `BrokerError` du module (auth/rate-limit/timeout/connexion/validation) |
| `binance/ccxt-errors.test.ts` | **nouveau** | 6 tests purs (0 réseau) sur le mapping |
| `paper-engine.ts` | modifié (additif) | `getOpenPositions()`/`getOpenPosition()` — agrégation prix moyen pondéré depuis les fills réalisés ; aucune méthode existante modifiée (sûr pour metaapi/fundednext, non touchés) |

## 3. Corrections CCXT (erreurs API)

Avant : les appels réseau (`fetchTicker`, `fetchBalance`, `loadMarkets`) laissaient fuiter l'erreur ccxt brute (peut embarquer un payload d'échange) ; `withRetry` ne reconnaissait que `instanceof BrokerError`, donc **aucune panne ccxt transitoire n'était jamais retentée**.

`ccxt-errors.ts::mapCcxtError` traduit :
- `AuthenticationError`/`PermissionDenied`/`AccountSuspended` → `BrokerAuthError` (non retryable)
- `RateLimitExceeded`/`DDoSProtection` → `BrokerRateLimitError` (retryable, `retryAfterMs`)
- `RequestTimeout` → `BrokerTimeoutError` (retryable)
- `NetworkError`/`OnMaintenance` → `BrokerConnectionError` (retryable)
- `BadSymbol`/`InvalidOrder`/`ArgumentsRequired`/`BadRequest`/`InsufficientFunds`/`OrderNotFound` → `BrokerValidationError` (non retryable)
- tout le reste → `BrokerError('BROKER_UNKNOWN', …, false)` (fail-closed, jamais de retry sur l'inconnu)

`validateCredentials()` n'utilise plus `helpers.ts::testConnection()` (bool-swallow qui aplatissait toute cause d'échec — réseau ou mauvaise clé — en un seul `BrokerAuthError`) : il appelle `fetchBalance()` directement via le même chemin retry+mapping, donc l'erreur réellement remontée correspond à la vraie cause ccxt.

## 4. Synchronisation des positions

Avant : `getPositions()` retournait `[]` en permanence, `closePosition()` levait systématiquement `BrokerValidationError` — même après un achat rempli. Un test (`mock.test.ts`) figeait ce bug comme comportement attendu.

Après :
- `PaperOrderEngine.getOpenPositions()` agrège, par symbole, l'exposition nette depuis les fills réalisés de **tous** les ordres (quel que soit leur statut final — un ordre annulé après remplissage partiel laisse une exposition réelle), avec prix d'entrée moyen pondéré par le volume.
- `getPositions()` (connector + mock) mappe ces positions agrégées vers le contrat `Position` public, en calculant le PnL non réalisé contre le dernier prix du marché.
- `closePosition(symbol)` retrouve la position nette ouverte, construit l'ordre opposé (`clientOrderId` déterministe via `generateClientOrderId(userId, 'close-'+symbol+'-'+Date.now())`), et le soumet via `placeOrder()` existant — hérite donc des mêmes contrôles de précision/minNotional et de la même idempotence que tout ordre normal.

## 5. Preuves de test (mocks uniquement, 0 trade réel, 0 réseau)

```
node --experimental-strip-types --test src/lib/brokers/binance/*.test.ts
→ tests 19, pass 19, fail 0
```
```
node --experimental-strip-types --test $(find src/lib -name "*.test.ts")
→ tests 147, pass 146, fail 1
  (seul échec : src/lib/data/binance.test.ts — alias "@/lib" non résolu par
   node --experimental-strip-types, bug préexistant, déjà documenté
   EXTERNAL_BLOCKER par un audit T6 antérieur à cette mission, fichier non
   touché, hors périmètre src/lib/brokers/**)
```
```
npx eslint src/lib/brokers/binance/connector.ts src/lib/brokers/binance/mock.ts \
  src/lib/brokers/binance/mock.test.ts src/lib/brokers/binance/ccxt-errors.ts \
  src/lib/brokers/binance/ccxt-errors.test.ts src/lib/brokers/paper-engine.ts
→ 0 erreur, 0 warning
```
```
npx tsc --noEmit
→ 0 erreur dans src/lib/brokers/** (5 erreurs résiduelles ailleurs, toutes
  préexistantes et hors scope : 2× src/app/api/cron/daily-report/route.schema.test.ts,
  2× src/app/api/legal/my-data/route.test.ts, 1× src/lib/data/binance.ts —
  non touchées par cette mission)
```

## 6. Risques / limites connues avant intégration réelle

1. **Ordre toujours paper** — `placeOrder`/`closePosition` délèguent systématiquement à `PaperOrderEngine`, jamais d'appel `createOrder` réel vers Binance (contrat D2=A). Lever ce contrat = décision explicite séparée.
2. **`closePosition` clôt toute la position en une fois** — pas de clôture partielle ; suffisant pour le périmètre demandé, à revisiter si un besoin de clôture partielle apparaît.
3. **`clientOrderId` de clôture basé sur `Date.now()`** — volontairement non déterministe inter-appels (pour permettre ouvrir→fermer→rouvrir→fermer sur le même symbole sans collision d'idempotence), donc un retry réseau exact de la clôture n'est pas déduppé par ce `clientOrderId` précis — seule l'ouverture d'ordre (`decisionId` métier) bénéficie de l'idempotence déterministe forte. Documenté, pas corrigé (changerait le contrat d'idempotence au-delà du périmètre).
4. **Pas de flux temps réel** — `getMarketSnapshot` reste un polling REST par appel (retry+backoff inclus), pas de WebSocket. Non modifié dans cette mission.
5. **Module non câblé** — rien dans `src/lib/brokers/**` n'est importé par `src/app/**`, `trade-executor.ts` ou `middleware.ts`. L'intégration réelle reste une décision/revue séparée.
6. **`src/lib/data/binance.ts`** (module de marché historique, distinct de `src/lib/brokers/binance/**`) garde son bug d'alias `@/lib` sous `node --experimental-strip-types` et son erreur `tsc` de tuple — déjà documentés ailleurs comme hors périmètre, non repris ici.

## 7. Non-actions (conformément au mandat)

- Aucun ordre réel, aucune credential réelle utilisée.
- Aucun merge, aucun push, aucun déploiement.
- `src/lib/brokers/metaapi/**`, `src/lib/brokers/fundednext/**` (M2) non touchés — vérifié par `git diff 103843a..e4069bc --stat` (aucun fichier metaapi/fundednext dans le diff).
- Moteur de risque (M3) et interface (M4) non touchés — hors périmètre, aucun fichier concerné dans le diff.

## 8. Références LOCKS

| Entrée | Fichier | Statut |
|---|---|---|
| `MIDAS-M1-20261008:binance-connector-finish` | `~/purama/LOCKS.md` (lignes ~8669 ACTIF → ~8674 LIBÉRÉ) | LIBÉRÉ |
