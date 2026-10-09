owner: claude/m3-risk-engine-security
phase: M3 — Risk engine + sécurité (certifié 2026-10-07, commit f80989f) + fix idempotence post-certification (2026-10-09, commit 1dfac57). Worktree local (racine repo), non mergé.
last_commit: 99c2291 — docs(midas): documenter le fix clearIdempotency dans ERRORS.md/task_plan.md (complète 1dfac57, même périmètre)
next: rien en attente côté code/doc M3 — correctif + tests + documentation déjà commités localement (1dfac57, 99c2291). Merge de `fix/midas-m3-risk-engine-security-20261007` dans `main` reste une décision humaine. Note : M2 (connecteurs broker, commit 2905292) et M4 (dashboard E2E, commit c8148f5) ont depuis été mergés sur cette même branche par un processus externe — fichiers disjoints de M3, aucun conflit constaté.
sensible: src/lib/trading/idempotency.ts ; src/lib/trading/pre-trade-simulation.ts (1 seul appelant chacun — simulate() appelé uniquement par src/app/api/trade/execute/route.ts, confirmé via GitNexus impact LOW ; checkIdempotency/clearIdempotency confirmés par grep comme n'ayant qu'un seul call-site)
écarts: fix idempotence décrit ci-dessous résout la limite connue "slot Redis jamais libéré sur rejet tardif" documentée au certificat M3 du 2026-10-07. Limites connues restantes (inchangées, non traitées dans cette session — hors périmètre règles de risque/doublons) : migration `011_midas_m3_risk_hardening.sql` jamais exécutée contre une vraie DB (pas de docker/postgres en sandbox) ; kill-switch backend complet mais sans UI dashboard (opérable via appel API direct uniquement) ; `risk-levels.ts` à 366 lignes (>300, anti-pattern documenté, split L1-4/L5-9 à faire) ; drawdown L9 = fenêtre glissante 30j plutôt que depuis la création du compte.
déploiement: aucun — worktree local uniquement, 0 push/merge/deploy, 0 ordre réel/0 clé réelle. check-niyama-decisions.mjs : `NIYAMA MIDAS D1=C D2=A: PASS`.

## Correctif idempotence — détail

**Bug corrigé** : `clearIdempotency()` existait dans `idempotency.ts` depuis la
certification M3 (2026-10-07) mais n'était jamais appelé. Un slot Redis posé
par `simulate()` restait actif 5 minutes même si le trade était ensuite
rejeté par un AUTRE gate (shield, exchange, confiance) — un retry légitime du
même pair/side sous 5min était donc traité à tort comme un doublon.

**Fix** : `pre-trade-simulation.ts` — `simulate()` mémorise si CE call a posé
un slot fraîchement (pas déjà doublon), puis le libère en fin de fonction si
`reasons.length > 0` (trade finalement rejeté). Un doublon réel (slot déjà
posé par un appel précédent) n'est jamais libéré.

**Testabilité** : `checkIdempotency`/`clearIdempotency` acceptent désormais un
4e paramètre `client: IdempotencyRedisClient` (défaut = client Redis réel) —
permet un test unitaire sans réseau. L'import `@/lib/cache/upstash` a aussi
été changé en relatif (`../cache/upstash.ts`) pour rester résoluble par
`node --test` (cf ERRORS.md 2026-10-07 : les alias `@/` ne sont pas résolus
par le runner natif Node, seulement par Next.js/vitest).

**8 tests ajoutés** (`src/lib/trading/idempotency.test.ts`, client Redis
fake en mémoire — INCR/EXPIRE/DEL) :
- 1er appel pour une paire/side n'est pas un doublon
- 2e appel immédiat (même user/pair/side) détecté comme doublon
- paires/sides/users différents isolés (pas de collision de clé)
- deux décisions concurrentes sur le même slot : une seule passe (protection
  doublon réelle sous concurrence)
- `clearIdempotency` libère le slot → retry légitime repasse non-doublon
- `clearIdempotency` ne touche pas les autres slots (isolation de la purge)
- `generateIdempotencyKey` : même bucket 5min → même clé ; bucket suivant →
  clé différente

## Preuves (gates)

- `tsc --noEmit` : 0 nouvelle erreur (5 préexistantes disjointes, hors
  fichiers touchés — identiques au baseline du certificat M3 du 2026-10-07).
- `eslint` sur les 3 fichiers modifiés : 0 erreur / 0 warning.
- `node --experimental-strip-types --test` (test:unit, le runner réel du
  projet) : **142/143 PASS** (134 tests M3 certifiés + 8 nouveaux
  idempotency.test.ts ; 1 échec `binance.test.ts` préexistant hors périmètre,
  déjà documenté au certificat M3).
- `check-niyama-decisions.mjs` : PASS (D1=C, D2=A — paper-only intact).
- 0 régression : les 93 tests `src/lib/trading/*.test.ts` préexistants (hors
  idempotency) repassent identiques (vérifié via vitest, 101 assertions
  individuelles PASS au total y compris les 8 nouvelles — le `FAIL` de suite
  affiché par vitest 4.1.11 sur fichiers sans `describe()` est un bug
  cosmétique repo-wide déjà noté dans ERRORS.md, pas une régression).
