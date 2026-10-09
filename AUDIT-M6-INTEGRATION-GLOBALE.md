# AUDIT M6 — INTÉGRATION GLOBALE MIDAS (6 agents, trading, risk, connecteurs, E2E, sécurité)

Date: 2026-10-08 | Base: branche courante `fix/midas-m3-risk-engine-security-20261007` @ `f80989f` (= `main` local, 32 commits devant `origin/main`, non pushé)
Méthode : lecture LOCKS.md + handoffs TERMINAL-RECOVERY-20261007 + AUDIT-M5-FINAL.md (2026-10-07, base `823216f`) comme point de départ — rien refait de ce qui y est déjà prouvé. Vérification des branches M1-M4 non répertoriées par M5. Tests de fusion réels dans un **worktree jetable `/tmp/midas_integration_check`** (créé, testé, détruit après usage — 0 trace, 0 impact sur les worktrees des autres agents). 0 clé réelle, 0 ordre réel, 0 déploiement, 0 fichier d'un autre agent modifié.

---

## 1. ÉTAT DES "SIX AGENTS" (clarification brief vs code)

Déjà tranché par M5, ré-confirmé : le brief parle de "6 agents", le code en contient **10 + 1 bus de supervision** (`calendar, onchain, pattern, risk, sentiment, technical, defi, macro, memory, execution` + `agent-bus.ts` Redis/Upstash). Aucun changement depuis M5 (M1/M2 non mergés, voir §2). Pas une anomalie — juste le brief qui est en retard sur le code.

## 2. LES MISSIONS M1-M6 : QUI EST FAIT, QUI N'EST PAS INTÉGRÉ

| Mission | Statut LOCKS/branche | Mergée dans `main` ? |
|---|---|---|
| M1 trading-core-agents-hardening | LIBÉRÉ (LOCKS `MIDAS-M1-20261007`), 7 commits, 402 tests, worktree `~/purama-worktrees/m1-midas-trading-core` branche `feat/m1-midas-trading-core-hardening` | **NON** — vérifié par `git merge-base --is-ancestor`, pas un ancêtre de HEAD |
| M2 broker-connectors (Binance/MetaApi/FundedNext) | 1 commit `103843a`, worktree `~/purama-worktrees/m2-midas-broker-connectors` branche `feat/m2-midas-broker-connectors` | **NON** |
| M3 risk engine + security | Committé directement `f80989f` (= HEAD courant) | **OUI** (c'est la base de cet audit) |
| M4 dashboard-parcours-e2e | 2 commits, worktree `~/purama/midas/.worktrees/m4-dashboard-parcours-e2e` branche `m4/dashboard-parcours-e2e` | **NON** |
| M5 chef — audit lecture seule | `AUDIT-M5-FINAL.md` (racine repo, non committé) | n/a (pas de code) |
| M6 | Aucune trace (LOCKS, branches, worktrees) — n'existe pas encore | n/a |

**Preuve** : `git merge-base --is-ancestor <branche> HEAD` → `NOT-ancestor` pour M1, M2, M4 simultanément. Donc **trois missions complètes et validées dans leur propre worktree dorment sans être intégrées** depuis le 2026-10-07.

## 3. MATRICE DE FUSION RÉELLE (git merge-tree, preuve d'exécution)

| Paire | Résultat | Détail |
|---|---|---|
| HEAD(M3) × M2 | ✅ PROPRE | 0 conflit |
| HEAD(M3) × M4 | ✅ QUASI-PROPRE | 1 conflit trivial : `task_plan.md` (doc, pas de code) |
| HEAD(M3) × M1 | 🔴 CONFLIT RÉEL | `ERRORS.md` (contenu) + `src/lib/trading/pre-trade-simulation.ts` (contenu) + `src/lib/trading/risk-manager.test.ts` (add/add, 2 fichiers de test différents au même chemin) |
| HEAD(M3) × renfort/r4-midas-trade-quota-race (déjà flaggée **critique** par M5) | 🔴 CONFLIT RÉEL | `src/lib/trading/pre-trade-simulation.ts` (même fichier) |
| M1 × M2 | ✅ PROPRE | 0 conflit |
| M1 × M4 | 🔴 CONFLIT | `src/lib/data/binance.ts` |
| M2 × M4 | ✅ PROPRE | 0 conflit |

**Lecture** : `src/lib/trading/pre-trade-simulation.ts` est désormais touché par **3 lots distincts non réconciliés** (M1, M3-déjà-sur-main, quota-race) — c'est le vrai point chaud de l'intégration risk engine, pas un détail. Nécessite une relecture sémantique humaine/chef (quel garde-fou de qui va où), pas un merge automatique.

## 4. INTÉGRATION TESTÉE EN RÉEL — M2 + M3(HEAD) + M4 (le sous-ensemble propre)

Fusion réelle effectuée dans worktree jetable (`git worktree add --detach /tmp/midas_integration_check HEAD`, merge M2 puis M4, conflit `task_plan.md` résolu trivialement côté M4 pour le test, `npm install` frais 775 paquets) :

| Gate | Résultat | Preuve |
|---|---|---|
| `tsc --noEmit` | ✅ **0 erreur** | Le bug CRITIQUE de M5 §2.1 (`binance.ts:89-91` tuple widening) est **réglé par M4** (`2de6fbd`) |
| `eslint` | ⚠️ FAIL mineur inchangé | 4 erreurs `no-require-imports` + 15 warnings `no-console`, **2 fixtures `.cjs`** (`tests/cron-prime-tranches-atomic-claim.spec.cjs`, `tests/r3-fault-market-prices.spec.cjs`) — identique à M5, pas une régression |
| `node --test src/lib/**/*.test.ts` | ⚠️ 190/191 PASS | 1 échec reproductible : voir §5 |
| `next build` | ❌ Non concluant ici | Échec environnemental : le worktree jetable est en `/tmp`, hors de `~/purama/` → le symlink `packages/purama-retention` (chemin relatif `../packages/...`) ne résout plus. **À revérifier depuis un worktree correctement placé sous `~/purama/midas/.worktrees/`** avant certification build |

## 5. BUG RÉEL TROUVÉ (nouveau par rapport à M5, root-cause précise)

`src/lib/data/binance.test.ts` échoue **mais pas pour la raison que M5 pensait**. M5 (823216f, avant fix M4) attribuait l'échec au bug de typage tuple. **Faux** : même après le fix M4 (tsc 0 erreur), le test échoue toujours, et **le commit M3 lui-même l'a déjà noté** (`git show -s --format=%B f80989f` ligne "1 échec binance.test.ts pré-existant, sans rapport" — donc l'auteur de M3 avait déjà vu la distinction, sans l'investiguer).

**Root cause confirmée par exécution** : `binance.ts:11,15,18` importe via l'alias tsconfig `@/lib/exchange/binance-public` / `@/lib/exchange/binance-advanced`. `tsc` et `next build` (webpack) résolvent cet alias ; **`node --experimental-strip-types --test` (= le script `test:unit`) ne le résout pas** — aucun `imports` dans `package.json`, aucun `NODE_OPTIONS`, aucun loader enregistré. Preuve : `Error [ERR_MODULE_NOT_FOUND]: Cannot find package '@/lib'`. **Reproduit à l'identique sur `main`/HEAD seul** (sans merge M2/M4) — donc **0 régression de mon audit**, bug déjà présent, juste mal diagnostiqué par M5.
D'autres fichiers de test (`confluence-scoring.test.ts`, `dynamic-weighting.test.ts`...) utilisent aussi `from '@/...'` et **passent** — parce qu'eux n'importent que des modules qui, une fois résolus en cascade, ne retombent jamais sur un import `@/` non relatif en dehors du graphe résolu par Node pour ce cas précis (binance.ts est le seul point d'entrée direct testé qui ré-exporte deux modules cousins via alias absolu dès la ligne 1). Fix suggéré (non appliqué, hors périmètre lecture) : soit convertir les 3 imports de `binance.ts` en relatifs (`../exchange/binance-public`), soit ajouter un `"imports": {"@/*": "./src/*"}` dans `package.json` (Node subpath imports, natif, 0 dépendance) pour que `node --test` résolve comme `tsc`.

## 6. BLOCAGES EXACTS RESTANTS (hérités de M5, revérifiés, toujours vrais)

- **Race condition quota trading** (`trade/execute/route.ts`, check-then-act sur `max_positions`/`daily_trades_used`) : fix existe (`renfort/r4-midas-trade-quota-race`), **toujours pas mergé**, et **conflicte maintenant avec M1 ET avec M3-sur-main** sur le même fichier (§3). Priorité **critique** inchangée.
- **Rate limiting absent sur les 4 routes argent/trading** : `trade/execute`, `trade/close`, `wallet/withdraw`, `connect/withdraw` — **revérifié par grep sur HEAD actuel, toujours 0 occurrence** de `rate-limiter`/`checkRateLimit`. M3 ne l'a pas traité (hors scope de son commit). Toujours FAIL.
- **Migrations VPS non confirmées** : 005-008 (M5) **+ 011 nouvelle (M3, `profiles.role` + RLS restrictive)** jamais appliquées à la vraie DB — SSH `72.62.191.111` bloqué par fail2ban depuis 2026-09-19 (ERRORS.md, non re-testé ici, hors mandat "aucun ordre réel/déploiement"). Tant que non confirmé : RLS potentiellement absente en prod sur `trades/trading_settings/profiles` malgré le code local.
- **CI GitHub cassé** (`@purama/smarana` en `git+ssh`, §2.6 M5) : inchangé, non retouché par M3/M4.
- **FundedNext / MetaApi réels** : toujours absents en code courant, **M2 les ajoute mais en module isolé non câblé** (`src/lib/brokers/**`, volontairement non importé par `src/app/**`/`trade-executor.ts`/`middleware.ts`, conforme D2=A) — 73/73 tests contractuels sur mocks/fixtures offline, 0 clé réelle. Reste à merger (§3, propre).

## 7. SÉCURITÉ — CE QUI EST VÉRIFIÉ SAIN SUR HEAD ACTUEL

RLS sur tables sensibles (migrations), Zod sur routes critiques, 0 secret réel en dur, double verrou D2=A (`trade/execute/route.ts` + `trade-executor.ts`) contre tout ordre réel — **inchangé et toujours vrai sur M3**. `check-niyama-decisions.mjs` PASS (revendiqué par le commit M3, cohérent avec le verrou double-couche observé). Observabilité (Sentry stub no-op, PostHog/BetterStack absents) : toujours FAIL, non traité par M3/M4.

## 8. RECOMMANDATION — CORRECTIONS LIBRES DE CONFLIT PRÊTES, NON APPLIQUÉES

Aucune modification n'a été committée dans ce tour (lecture + test jetable uniquement). Prêt à exécuter sur confirmation :
1. **Merger M2 → HEAD** (0 conflit, isolé, 0 risque — ajoute seulement des connecteurs non câblés).
2. **Merger M4 → HEAD** (1 conflit trivial `task_plan.md`, règle le bug CRITIQUE tsc/build de M5, ajoute l'E2E dashboard).
3. Ne **pas** toucher à `pre-trade-simulation.ts` moi-même : 3 lots (M1, M3, quota-race) s'y chevauchent — arbitrage sémantique nécessaire avant toute fusion, risque de régression du risk engine si fait à la légère.

0 push/deploy/migration VPS/clé réelle/ordre réel pendant cet audit.
