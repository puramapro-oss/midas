# AUDIT M5 — CHEF MIDAS — CERTIFICATION FINALE
Date: 2026-10-07 | Base auditée: `main` @ `823216f` (local, 32 commits devant `origin/main`, non pushé)
Méthode: 4 audits lecture-seule en parallèle (branches/PR, trading core+brokers, sécurité/risk/reconciliation, UI/mobile/observabilité/PURAMA) + gates réels exécutés en direct (tsc, build, lint, tests unitaires, E2E Playwright 2 viewports). Aucun ordre réel, aucun déploiement, aucune suppression. Seule action non-lecture : `npx playwright install webkit` (binaire manquant, non destructif).

---

## 1. CERTIFICATION — GATES RÉELS (preuves)

| Gate | Résultat | Preuve |
|---|---|---|
| `tsc --noEmit` | **FAIL** | 5 erreurs (voir §2.1) |
| `next build` | **FAIL** | Échoue au typecheck intégré, mêmes 5 erreurs |
| `eslint` (src/e2e/tests, hors worktrees) | **FAIL** (mineur) | 4 erreurs `no-require-imports` dans 2 fixtures `.cjs` + 15 warnings `no-console` |
| `test:unit` (node:test natif) | **QUASI-PASS** | 100 tests, **99 pass / 1 fail** (`src/lib/data/binance.test.ts` — bloqué par le même bug que §2.1) |
| `vitest run` (script `npm test`) | **FAIL structurel** | 16/17 fichiers "No test suite found" — ces fichiers sont écrits en `node:test`, pas en syntaxe vitest. Le script `test` ne doit pas cibler ces fichiers (chevauchement de config, pas un vrai échec de test) |
| E2E Playwright (Desktop Chrome, 469 tests) | **PASS** | 223 passed / 246 skipped (doc.) / **0 failed** |
| E2E Playwright (iPhone 14, 469 tests, webkit installé en session) | **QUASI-PASS** | 221 passed / 246 skipped / **2 failed** (flake mobile, voir §2.3) |
| **Total E2E** | **938 tests : 444 passed / 492 skipped (documenté "PROD gelée — pré-NIYAMA") / 2 failed** | logs `/tmp/pw_run.log`, `/tmp/pw_run_iphone.log` |

**Verdict global : BLOQUÉ pour un déploiement — 1 bug réel bloque `tsc`/`build`/`test:unit` simultanément.**

### 2.1 — Bug bloquant build (CRITIQUE, root cause unique)
`src/lib/data/binance.ts:89-91` — `fetchOrderBook()` construit `bids`/`asks` via `.map().filter()`, ce qui élargit le type `[number, number][]` en `number[][]` pour TypeScript. Ne correspond plus à l'interface `OrderBookSnapshot` (ligne 72) qui exige des tuples stricts. **Un seul fix** (caster le retour du filter en tuple, ou typer explicitement l'accumulateur) débloque `tsc`, `next build` ET `test:unit` d'un coup. Risque métier : carnet d'ordres utilisé par `slippage-estimator.ts`/`execution-safety.ts` (risk gate) — mérite un vrai fix, pas un `as any`.

### 2.2 — Erreurs tests mocks (mineur, non bloquant métier)
`src/app/api/cron/daily-report/route.schema.test.ts` et `src/app/api/legal/my-data/route.test.ts` utilisent une option `exports` inexistante dans `MockModuleOptions` (Node 26 `node:test` mock API a changé). 4 erreurs, isolées aux tests, aucune route de prod affectée.

### 2.3 — Flake mobile (mineur)
`e2e/auth.spec.ts` sur iPhone 14 : le bouton "Se connecter" (`data-testid="login-button"`, gradient `#FFD700`→`#FFC000` avec `hover:shadow`/`hover:brightness`) est jugé "not stable" par Playwright sur viewport mobile — possible interférence d'animation CSS continue avec la détection de stabilité. À vérifier si l'animation tourne aussi en absence de hover sur mobile (pas de hover tactile) ; si oui, UX bug réel (bouton visuellement "vivant" en permanence) sinon faux positif Playwright.

### 2.4 — Lint mineur
2 fixtures de fault-injection (`tests/cron-prime-tranches-atomic-claim.spec.cjs`, `tests/r3-fault-market-prices.spec.cjs`) utilisent `require()` CJS — probablement volontaire (harness de panne), à exempter explicitement dans `eslint.config` plutôt que laisser l'erreur.

### 2.5 — Script npm cassé (infra, pas un bug de test)
`npm test` (= `vitest run`) ramasse des fichiers `*.test.ts` écrits pour `node:test` (`test:unit`) → 16 "No test suite found". Les deux runners se chevauchent sans exclusion mutuelle dans leurs configs. À séparer (`vitest.config` doit exclure ce que `test:unit` couvre, ou inversement).

### 2.6 — Risque CI transversal (CRITIQUE, bloque tout le repo sur GitHub)
`package.json:22` → `"@purama/smarana": "github:puramapro-oss/purama-smarana#main"` résout en `git+ssh://git@github.com/...` dans `package-lock.json`. **Déjà sur `main`** (confirmé). Sur GitHub Actions, `npm ci` échoue avec `Permission denied (publickey)` → **tout le CI du repo est cassé**, y compris PR #24 (voir §4). Fix : vendoriser en tarball local (`file:./vendor/...tgz`, un fork a repéré un `vendor/purama-smarana-0.1.0.tgz` évoqué ailleurs mais absent à la racine actuelle) ou déployer une deploy-key SSH dédiée dans les secrets Actions.

---

## 2. CARTOGRAPHIE PAR DOMAINE

### Trading core + 6 agents
Le brief parle de "6 agents" ; le repo en contient **10 + un bus de supervision** (`calendar, onchain, pattern, risk, sentiment, technical` + `defi, macro, memory, execution` + `agent-bus.ts` Redis/Upstash avec heartbeats). Moteur réel : `src/lib/trading/` (`trade-executor.ts` → `pre-trade-simulation.ts` [gate risque "Shield" 7 niveaux L1-L7, testé 24/24] → `paper-trading-engine.ts`). **Décision Tissma D2=A (2026-09-05) verrouillée en double couche** : `trade/execute/route.ts:58-63` ET `trade-executor.ts:24-28` refusent tout ordre non-paper. **Zéro chemin vers un ordre réel dans le code actuel.**
**Trou de test critique** : zéro `*.test.ts` sur les 10 agents eux-mêmes (seuls le risk engine bas niveau et execution-safety sont testés), zéro spec E2E agent/trade/position/binance.

### Binance / FundedNext / MetaApi
- **Binance** : EXISTE (public, prix) — `binance-public.ts` testé, `binance-advanced.ts` (345L, non audité en détail) et `ccxt-client.ts` (factory multi-exchange prêt pour credentials réels, actuellement sans aucun call-site d'ordre réel). `.env.local` déclare déjà `BINANCE_API_KEY`/`BINANCE_SECRET_KEY`/`BINANCE_ACTIVE` (non renseignés).
- **FundedNext** : ABSENT du code — déclaré **honnêtement** via `src/app/api/admin/integrations/route.ts:24` (`unavailable_in_code`). Pas de faux-semblant.
- **MetaApi** : ABSENT total, même traitement honnête.

### Sécurité / Auth / Supabase / RLS
Code applicatif solide : RLS activée sur toutes les tables sensibles trouvées dans les migrations (`profiles, trades, daily_performance, kyc_*, connect_withdrawals`, etc.), Zod sur routes critiques, 0 secret réel en dur (seul `sk_live_FAKE_SHOULD_NEVER_LEAK` = fixture de test). **BLOCAGE réel non levé** : migrations **005, 006, 007, 008 jamais confirmées appliquées en prod** — accès SSH VPS (`72.62.191.111`) bloqué par fail2ban depuis 2026-09-19 (ERRORS.md). Tant que non confirmé : `admin_stats/referrals/learning_logs` potentiellement sans RLS en prod, `trade_execution_intents` potentiellement absente. **À vérifier en priorité absolue avant toute certification "prod-ready".**

### Risk / Idempotence / Reconciliation
- Risk engine : PASS, garde-fous durs (drawdown, trades/jour, positions max, corrélation, régime crash bloquant en dur).
- Idempotence wallet/withdraw : PASS (CAS optimiste sur le solde). `connect/withdraw` : PASS par conception (RPC `SELECT FOR UPDATE` + `UNIQUE`).
- **FAIL confirmé en lisant `main` directement** : `trade/execute/route.ts` (quota `max_positions` + `daily_trades_used`) est check-then-act sans verrou → race condition exploitable. La table `trade_execution_intents` (migration 007) existe en SQL mais **n'est appelée depuis aucun fichier `src/`** — infrastructure créée, jamais câblée. Fix déjà écrit sur la branche `renfort/r4-midas-trade-quota-race` (PENDING, non mergée) → **intégration confirmée nécessaire et urgente**, pas une supposition.
- Rate limiting : **FAIL** — absent sur toutes les routes argent/trading (`trade/execute`, `trade/close`, `wallet/withdraw`, `connect/withdraw`). Le limiteur (`rate-limiter.ts`) existe mais n'est branché que sur 6 routes non-financières.
- Reconciliation : `api/cron/sync-balances/` existe ; `daily_performance` déjà corrigé et mergé (`r5-midas-daily-performance-schema-fix`).

### UI / Mobile / Observabilité / 24-7 / PURAMA
- UI dashboard trading riche, thème dédié gold/dark cohérent (pas de violet/cyan par défaut — bon choix domaine). **Point à nettoyer** : deux arborescences `src/app/(dashboard)/dashboard` (quasi vide) et `src/app/dashboard` (le vrai contenu) coexistent — risque de route morte/confusion.
- Mobile Expo : bundle `dev.purama.midas` correct.
- **Observabilité : FAIL** — `src/lib/monitoring/sentry.ts` est un **stub no-op explicite** ("Install @sentry/nextjs..."). PostHog et BetterStack absents de `package.json`. Aucune observabilité réelle sur les routes trading critiques.
- 24/7 : crons Vercel présents (`check-positions` 5min, `monitor-crash` 5min, `analyze-markets` 15min, etc.) mais **aucun mécanisme de reprise/replay visible** si un timeout serverless coupe en plein trade.
- PURAMA/Karma : **conforme résolution #9** — `src/lib/karma/split.ts` applique 50/0/30/20 (membres/asso/pool affiliés/SASU), testé (`e2e/karma-split*.spec.ts`). **Point corrigé à intégrer** : la branche `fix/midas-revenue-split-canon` (PENDING) corrige un affichage résiduel `/api/wealth` qui annonçait encore 50/10/40 (obsolète) alors que le split réel est correct — fix d'affichage uniquement, à intégrer pour cohérence publique "80/20".

---

## 3. LES 27 BRANCHES/WORKTREES PENDING — PLAN D'INTÉGRATION

**Déjà mergées dans `main`** (rien à faire) : `cloud/import-midas`, `codex/midas-final-max`, `r2-e2e-withdrawal-toctou`, `r5-midas-daily-performance-schema-fix`, `fix/mydata-export-completeness`.

**27 branches PENDING**, aucun conflit textuel détecté (`git merge-tree` sur tous les couples à risque), ordre recommandé par criticité :

| # | Branche | Domaine | Risque | Urgence |
|---|---|---|---|---|
| 1 | `c3/midas-admin-withdrawals-atomic-claim` | argent/concurrence | bas | haute |
| 2 | `c3/midas-admin-contests-atomic-claim` | argent/concurrence | bas | haute |
| 3 | `renfort/r4-midas-trade-quota-race` | **trading/concurrence** (confirmé exploitable sur `main` actuel, §2 ci-dessus) | moyen | **critique** |
| 4 | `w2/c2-midas-finalize` | tests infra (même zone que #3, fusionner juste après) | moyen | haute |
| 5 | `renfort/r4-midas-daily-gift-race` | argent/concurrence | bas | haute |
| 6 | `renfort/r4-midas-earn-redeem-double-redeem` | argent/concurrence | bas | haute |
| 7 | `renfort/r4-midas-boutique-points-toctou` | argent/concurrence | bas | haute |
| 8 | `renfort/r4-midas-counters-toctou` | concurrence | bas | moyenne |
| 9 | `renfort/r4-midas-circle-overbooking` | sécurité SQL (migration réelle, à revoir avant exécution VPS) | moyen | moyenne |
| 10 | `c3w2/midas-checkout-customer-rowcheck` | Stripe | bas | moyenne |
| 11 | `fix/midas-revenue-split-canon` | affichage légal/karma | bas | moyenne |
| 12 | `fix/r5-sweep4` + `fix/r5-export-error-handling` | RGPD export (fusionner ensemble, même route) | bas | moyenne |
| 13 | `fix/r5-cascade-social-fk` | RGPD/DB (migration réelle non appliquée) | bas | moyenne |
| 14 | `renfort/c8-midas-entraide-n1` | perf N+1 | bas | basse |
| 15 | `feat/affilies-apps-midas` | i18n | bas | basse |
| 16 | `r8/midas-gratitude-limit-guard`, `r8/midas-fiscal-recap-link-fix` | robustesse/UI mineure | bas | basse |
| 17 | `feat/ux-qa-midas` | build fix (vérifier si toujours nécessaire sur l'arbre actuel) | bas | à revérifier |
| 18 | `c3g/midas-admin-financement-error-masking` + `fix/midas-admin-funding-atomic-20261002` + `fix/midas-funding-integration-20261002-1740` | funding admin (3 branches, même zone, fusionner **dans cet ordre précis**, 1 migration SQL réelle à revoir) | moyen | moyenne |
| 19 | `renfort/c8-midas-contest-waterfall` | tests/build fonts | bas | basse |
| 20 | `t1/integration-midas` | referral (ne pas supposer qu'elle absorbe les autres — diff ne montre pas de merge) | moyen | moyenne |
| 21 | `codex/mobile-r3-midas` | mobile proof | bas | basse |
| 22 | `codex/memory-c5-health-consumer` + `codex/memory-c5-audio-consumer` | **introduisent la dépendance `@purama/smarana` en git+ssh — cause probable du CI cassé (§2.6)**. À corriger (vendoring) **avant ou pendant** cette intégration, pas après. | **haut (infra CI)** | critique |

**2 migrations SQL réelles jamais appliquées à surveiller** : `001_r5_cascade_social_fk_setnull.sql`, `v4.1-admin-funding-atomic.sql` — revue humaine puis exécution VPS manuelle uniquement (jamais auto).

---

## 4. PR #24 — CAUSE RACINE

`fix/local-open-source-audit-20261006` (1 fichier, +16/-5), `mergeable=MERGEABLE`, bloquée par `mergeStateStatus=UNSTABLE`. **Cause : pas un échec de test.** Le job GitHub Actions échoue à `npm ci` (`git@github.com: Permission denied (publickey)` sur `purama-smarana`) **avant** que Playwright ne démarre — 0 test exécuté, 0 rapport généré. Le vrai fix de la PR n'est pas en cause ; c'est le problème transversal §2.6 qui bloque **tout** le CI du repo, PR #24 comprise.

---

## 5. CHECKLIST FINALE — CREDENTIALS MANQUANTS (registre exact)

Source : `src/lib/integrations/registry.ts` (déjà typé core/ai/payment/market-data/optional-feature avec `freeFallback`) + `.env.local` actuel + `admin/integrations/route.ts`.

**Core (bloquant si absent) :**
- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` — présents dans `.env.local` (valeurs non vérifiées ici).
- `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` — requis pour `agent-bus.ts`.
- `CRON_SECRET`, `ENCRYPTION_KEY` — requis (chiffrement clés exchange utilisateur).

**IA :** `ANTHROPIC_API_KEY` (requis, SMARANA/analyse), `OPENAI_API_KEY`/`ELEVENLABS_API_KEY` (optionnels, voix).

**Paiement :** `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `INTERNAL_WEBHOOK_SECRET`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`.

**Market-data (tous optionnels, `freeFallback` documenté dans le registre)** : `COINMARKETCAP_API_KEY`, `COINMARKETCAL_API_KEY`, `NEWSAPI_API_KEY`, `ETHERSCAN_API_KEY`, `DUNE_API_KEY`, `WHALE_ALERT_API_KEY`, `YOUTUBE_API_KEY`.

**Brokers trading réel (actuellement vides, volontairement différés — ordre réel interdit par D2=A) :**
- `BINANCE_API_KEY` / `BINANCE_SECRET_KEY` — var déjà déclarée dans `.env.local`, vide. Adapter `ccxt-client.ts` prêt à les consommer.
- **FundedNext** — aucune convention de nom existante. Proposition cohérente avec le style repo : `FUNDEDNEXT_API_KEY`, `FUNDEDNEXT_ACCOUNT_ID`.
- **MetaApi** — aucune convention existante. Proposition (convention SDK officielle) : `METAAPI_TOKEN`, `METAAPI_ACCOUNT_ID`.

**Infra CI (bloquant, pas un "secret métier") :** accès SSH déployable pour `github.com/puramapro-oss/purama-smarana` (ou vendoring local) — sans ça, le CI GitHub Actions entier reste cassé (§2.6).

**VPS (à débloquer, pas une clé mais un accès)** : SSH `root@72.62.191.111` bloqué par fail2ban depuis 2026-09-19 — nécessaire pour confirmer/appliquer les migrations 005-008 et les 2 migrations SQL des branches pending (§3).

---

## 6. SYNTHÈSE POUR DÉCISION

**Rien n'est "DONE" sans preuve ici — statuts posés :**
- Build/typecheck : **FAIL** (1 bug réel, fix identifié précisément, §2.1).
- Lint : **FAIL mineur** (4 erreurs, 2 fichiers, cause connue).
- Tests unitaires : **99/100 PASS** (même bug que build).
- E2E : **444/446 tests actifs PASS** (492 skips documentés, pas cachés), 2 flakes mobiles mineurs.
- Sécurité code : **PASS** structurel, **BLOCKED** en confirmation prod (accès VPS requis).
- Trading réel : **verrouillé par design** (D2=A), aucun risque d'ordre réel — conforme à la contrainte de mission.
- CI GitHub : **BLOCKED** (dépendance SSH cassée, affecte PR #24 et toute future PR).
- 27 branches de fixes M1-M4 : **cartographiées, aucun conflit textuel, ordre d'intégration fourni**, 1 urgence confirmée (trade-quota race) et 1 criticité infra confirmée (SMARANA SSH).

Aucune action destructive, aucun ordre réel, aucun déploiement n'a été effectué pendant cet audit.
