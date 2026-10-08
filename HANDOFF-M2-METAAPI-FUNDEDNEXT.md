# HANDOFF — M2 MetaApi / FundedNext (intégration)

Date: 2026-10-09
Scope: `src/lib/brokers/metaapi/**`, `src/lib/brokers/fundednext/**` (+ infra partagée lue, non modifiée)
Repo: `/Users/matissdornier/purama-worktrees/m2-midas-broker-connectors`
Branche: `feat/m2-midas-broker-connectors`
Statut: **module isolé, non câblé à l'app vivante** — aucun merge effectué, aucun push effectué.

## 1. Commit source

| Commit | Date | Message |
|---|---|---|
| `103843a0cdab81cf6a6c652035000e1aaa69e21c` | 2026-10-07 | `feat(midas): architecture connecteurs broker M2 (Binance/MetaApi/FundedNext) — module isolé` |

Aucun commit supplémentaire créé pendant cette session (uniquement vérification + `npm ci` local, non versionné, `git status` clean).

## 2. Fichiers du périmètre (lignes)

| Fichier | Lignes | Rôle |
|---|---|---|
| `metaapi/connector.ts` | 188 | Adaptateur REST réel (sandbox), auth+account+market, ordre délégué paper |
| `metaapi/mock.ts` | 127 | Connecteur offline, mêmes garanties, fixtures déterministes |
| `metaapi/fixtures.ts` | 47 | Symboles/précision MetaApi |
| `metaapi/mock.test.ts` | 75 | 5 tests (E2E, partial fill, dédupe, précision, fail-closed) |
| `fundednext/connector.ts` | 201 | Adaptateur REST réel (bridge MT compatible MetaApi) + gating `rules.ts` |
| `fundednext/mock.ts` | 149 | Connecteur offline |
| `fundednext/fixtures.ts` | 37 | Symboles/précision FundedNext |
| `fundednext/rules.ts` | 59 | Moteur règles prop-firm (perte journalière, drawdown total, phases) |
| `fundednext/rules.test.ts` | 43 | 6 tests règles (limite exacte, dépassement, phases) |
| `fundednext/mock.test.ts` | 68 | 5 tests (E2E, fail-closed) |

Infra partagée utilisée (lue, **non modifiée**, commune à Binance aussi — hors périmètre d'édition) : `types.ts` (120L, contrat `BrokerConnector`), `errors.ts` (81L, taxonomie), `credentials.ts` (70L, schémas Zod), `retry.ts` (57L, backoff+jitter), `idempotency.ts` (44L), `rate-limiter.ts` (56L), `paper-engine.ts` (153L), `audit.ts` (53L), `stream.ts` (77L), `reconciliation.ts` (130L).

## 3. Dépendances

- Node `v26.0.0`, TypeScript `^5`, Zod `^4.3.6`, Next `16.3.5`.
- `node_modules` **absent** dans ce worktree au début de session → bloquait `vitest`/`node --test`. Corrigé par `npm ci --prefer-offline` (lockfile existant, aucun install concurrent détecté ailleurs). `node_modules` non commité (gitignore), aucune modif de `package.json`/`package-lock.json`.
- Runner de test réel : `node --experimental-strip-types --test` (le script `npm test` pointe vers vitest, qui échoue sur ces fichiers — "No test suite found" — car ils utilisent `node:test`/`node:assert`, pas `describe/it` vitest). **Point d'intégration CI à corriger ailleurs** : soit adapter la commande CI pour ces fichiers, soit les porter vers vitest — aucune des deux n'a été faite ici (hors périmètre, pas de recodage demandé).

## 4. Preuves de test (mocks uniquement, 0 trade réel, 0 réseau)

```
node --experimental-strip-types --test src/lib/brokers/metaapi/mock.test.ts \
  src/lib/brokers/fundednext/mock.test.ts src/lib/brokers/fundednext/rules.test.ts
→ tests 16, pass 16, fail 0
```
```
node --experimental-strip-types --test $(find src/lib/brokers -name "*.test.ts")
→ tests 73, pass 73, fail 0   (binance+metaapi+fundednext+infra partagée, non modifiée)
```
```
npx tsc --noEmit
→ 0 erreur dans src/lib/brokers/** (3 erreurs résiduelles hors périmètre :
  src/app/api/cron/daily-report/route.schema.test.ts,
  src/app/api/legal/my-data/route.test.ts,
  src/lib/data/binance.ts — non touchées, hors scope M2)
```

## 5. Risques / limites connues avant intégration réelle

1. **Ordre toujours paper** — `placeOrder` délègue systématiquement à `PaperOrderEngine`, jamais d'appel `createOrder` vers un broker réel (contrat gravé Tissma D2=A, cf `README.md`). Lever ce contrat = décision explicite séparée, pas un sous-produit M2.
2. **`getPositions()` retourne `[]` et `closePosition()` lève toujours `BrokerValidationError`** sur les deux connecteurs — stubs non implémentés, pas de suivi de position ouverte réelle.
3. **Pas de flux temps réel** — `getMarketSnapshot` est un polling REST par appel (avec retry+backoff), pas de WebSocket. `stream.ts` (contrat reconnect) existe mais n'est **pas instancié** par `metaapi/connector.ts` ni `fundednext/connector.ts`.
4. **`reconciliation.ts` écrit mais non câblé** — aucun des deux connecteurs ne l'importe ni ne l'appelle ; réconciliation ordre/position local vs broker reste à intégrer explicitement.
5. **FundedNext `accountId` provisoire** — `provisionalAccountId = server:login` (string construite), pas l'identifiant MetaApi réel. Le commentaire du code indique que le provisioning réel (login+password+server → accountId MetaApi) est différé à la "phase finale".
6. **`baseUrl` par défaut identique pour MetaApi et FundedNext** (`mt-client-api-v1.sandbox.agiliumtrade.ai`) — cohérent avec le choix d'architecture (FundedNext = bridge MT via MetaApi), mais c'est une hypothèse non vérifiée contre un vrai compte FundedNext.
7. **Aucun `LOCKS.md` trouvé dans le repo** — pas de registre de verrouillage formel entre agents/worktrees ; ownership géré par convention de branche/worktree uniquement. Vérifier à la main avant toute fusion qu'aucune autre branche (`m1-midas-trading-core`, `fix/midas-m3-risk-engine-security-20261007`, `.worktrees/m4-dashboard-parcours-e2e`, etc.) n'a divergé sur ces mêmes fichiers.
8. **Script `npm test` (vitest) ne couvre pas ces fichiers** — voir §3, à corriger avant d'intégrer ce module dans la CI du pipeline TEST (sinon ces tests ne tournent jamais automatiquement).
9. **Module non câblé** — confirmé : rien dans `src/lib/brokers/**` n'est importé par `src/app/**`, `trade-executor.ts` ou `middleware.ts` (grep fait, 0 résultat). L'intégration réelle reste à faire et à faire revoir séparément.

## 6. Non-actions (conformément au mandat)

- Aucun recodage des connecteurs.
- Aucun merge, push, déploiement.
- Aucun trade réel, aucune credential réelle utilisée.
- Binance (`src/lib/brokers/binance/**`, `src/lib/data/binance.ts`), le moteur de risque (M3) et l'interface (M4) non touchés.
