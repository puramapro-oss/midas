# Handoff — M2 Broker Connectors (Binance/MetaApi/FundedNext)

Rédigé 2026-10-09 par l'agent M3 (risk engine) en lecture seule sur le worktree
M2, à la demande explicite de l'utilisateur. **Aucun fichier du worktree M2
n'a été modifié** — vérification indépendante des affirmations du commit M2,
pas de nouveau code.

## Localisation

- Worktree : `/Users/matissdornier/purama-worktrees/m2-midas-broker-connectors`
- Branche : `feat/m2-midas-broker-connectors`
- `LOCKS.md` : absent de ce worktree (rien à respecter formellement, mais ne
  pas y écrire sans raison — propriété implicite de l'agent M2).

## Commit à intégrer

```
103843a feat(midas): architecture connecteurs broker M2 (Binance/MetaApi/FundedNext) — module isolé
```
Un seul commit, **33 fichiers, tous nouveaux (+2821/-0)**, exclusivement sous
`src/lib/brokers/**`. Aucun fichier existant modifié — surface de merge quasi
nulle (ajout pur, pas de divergence texte possible sur un fichier partagé).

Fichiers clés : `types.ts` (contrat `BrokerConnector`), `errors.ts`,
`credentials.ts` (Zod par broker), `idempotency.ts`, `retry.ts`,
`rate-limiter.ts`, `reconciliation.ts`, `audit.ts`, `stream.ts`,
`paper-engine.ts`, et par broker : `binance/`, `metaapi/`, `fundednext/`
(`connector.ts` + `mock.ts` + `fixtures.ts`), `fundednext/rules.ts` (moteur
de règles prop-firm).

## Dépendances — vérifié indépendamment

- `package.json` / `package-lock.json` : **identiques à `main`** (`git diff
  main -- package.json` vide). **0 nouvelle dépendance npm.**
- `ccxt` (déjà présent pour Binance) réutilisé ; MetaApi/FundedNext n'utilisent
  aucun SDK tiers (REST fait à la main, pas de paquet `metaapi.cloud-sdk`).
- `grep process.env` sur `src/lib/brokers/` (hors tests) : **0 résultat** —
  aucune variable d'environnement globale lue par le module, credentials
  passés en paramètre et validés par Zod (`credentials.ts`).

## Preuves — reproduites indépendamment (pas recopiées du commit)

| Vérification | Résultat |
|---|---|
| `npx vitest run src/lib/brokers` | **73 tests individuels, 73 PASS, 0 fail** (compté ligne à ligne). Le reporter vitest 4.1.11 affiche `FAIL`/`No test suite found` au niveau fichier sur les 11 fichiers (`contract.test.ts`, `credentials.test.ts`, `idempotency.test.ts`, `rate-limiter.test.ts`, `reconciliation.test.ts`, `retry.test.ts`, `stream.test.ts`, `binance/mock.test.ts`, `metaapi/mock.test.ts`, `fundednext/mock.test.ts`, `fundednext/rules.test.ts`) — bug cosmétique repo-wide déjà documenté (`ERRORS.md` 2026-10-09, session M3), pas une régression : chaque test individuel est marqué ✔ et le résumé TAP donne `fail 0` partout. |
| `npx tsc --noEmit` | 5 erreurs, toutes **identiques au baseline M3** (`daily-report/route.schema.test.ts`, `legal/my-data/route.test.ts`, `lib/data/binance.ts`) — **0 dans `src/lib/brokers/`**. |
| `npx eslint src/lib/brokers` | 0 erreur, 0 warning. |
| Isolation D2=A | `grep -rl "lib/brokers" src/app src/lib/trading/trade-executor.ts src/middleware.ts` → **0 résultat**. `node scripts/check-niyama-decisions.mjs` → `NIYAMA MIDAS D1=C D2=A: PASS`. |

Tests notables (échantillon) : idempotency cross-session dedupe, partial
fills multi-ticks, reconciliation phantom position / régression de statut
remote, rate-limiter token bucket + refill, retry backoff+jitter, E2E
compte→ordre→fermeture→reconciliation par broker (mock), règles prop-firm
FundedNext (perte journalière stricte `>`, drawdown total bloque même avec
perte journalière correcte).

## Risques / points d'attention pour l'intégration

1. **Le module est délibérément mort code aujourd'hui** : rien ne l'importe
   (confirmé ci-dessus). Son existence seule ne change aucun comportement
   runtime — l'intégrer au repo ne "active" rien.
2. **Câblage réel = décision séparée, pas un sous-produit de ce merge.**
   Le README du module (`src/lib/brokers/README.md`) le dit explicitement :
   remplacer `PaperOrderEngine` par un vrai `createOrder` doit être une
   décision explicite revue à part — le contrat D2=A (Tissma 2026-09-05)
   l'interdit tant que cette décision n'est pas levée. Un incident similaire
   existe déjà (`ERRORS.md` 2026-09-18, "Harden-trading").
3. **Credentials réels non testés.** Les connecteurs "réels" (`ccxt` testnet,
   REST MetaApi) n'ont jamais tourné contre de vraies clés/comptes sandbox —
   seuls les mocks/fixtures ont été exercés (73/73 offline). Avant tout usage
   au-delà du merge, prévoir un test contractuel contre un vrai compte testnet
   isolé.
4. **Pas de conflit de merge attendu** sur le code (fichiers 100% nouveaux),
   mais à vérifier à l'intégration : `package-lock.json` peut diverger si
   `main` a bougé entre-temps (vérifié identique au moment de cet audit,
   2026-10-09).
5. **Hors scope de ce commit, à ne pas réclamer comme fait** : aucune UI,
   aucune route API, aucun wiring vers `trade-executor.ts`. Uniquement
   l'architecture + tests du module isolé.

## Action demandée

Aucune — ce document est une préparation de handoff (lecture + vérification
indépendante). Aucun merge, push ou déploiement effectué. L'intégration
réelle (merge de `feat/m2-midas-broker-connectors` dans `main`) reste une
décision humaine.
