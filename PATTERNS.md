# MIDAS — PATTERNS.md

## DB Access VPS
- Toujours utiliser `supabase_admin` pas `postgres` pour le schema midas
- Commande: `docker exec -i supabase-db psql -U supabase_admin -d postgres`
- Toujours GRANT authenticated apres CREATE TABLE

## Dynamic Imports
- Tout composant avec framer-motion ou browser APIs: `dynamic(() => import(), { ssr: false })`
- Composants concernes: ParticleBackground, TutorialOverlay, DailyGiftModal, CinematicIntro, AffirmationModal, WisdomFooter, SpiritualLayer, SubconsciousEngine

## Types Profile
- XP = `xp_total` (pas `xp`)
- Streak = `streak_days` (pas `streak`)
- Points = `purama_points` (pas `points`)
- Toujours verifier src/types/database.ts avant d'utiliser un champ Profile

## Schema SQL
- Toujours schema `midas.` (pas `public.`)
- RLS enable + policies SELECT/INSERT pour authenticated
- Index sur user_id et created_at
- **Exception trading core** : `trades`, `trading_settings`, `trade_audit_logs`,
  `trade_execution_intents`, `exchange_connections` (public), `system_settings`
  et le `profiles` consommé par tout le pipeline risk/Shield/trade-executor
  vivent dans `public.*` (migrations `supabase/migrations/001-011`), PAS dans
  `midas.*`. `midas.profiles`/`midas.trades` (schema.sql) sont un schéma
  legacy parallèle, quasi inerte pour le trading (0 lecteur confirmé sur
  `midas.trades`). Toujours vérifier `createServiceClient()` (défaut
  `public`) vs un client ad hoc `{db:{schema:'midas'}}` (routes
  wallet/wealth/kyc/admin) avant d'ajouter une colonne/table — se tromper de
  schéma crée une colonne fantôme qui ne casse rien à la compilation mais ne
  sert jamais à rien à l'exécution (vécu : `profiles.role`/`daily_trades_used`
  référencés par du code `public.profiles` alors que ces colonnes n'existaient
  que côté `midas.profiles` — cf ERRORS.md 2026-10-07).

## Tests `node:test` (test:unit) et imports `@/`
- `npm run test:unit` lance `node --experimental-strip-types --test` SANS
  bundler : les alias `@/...` ne sont PAS résolus pour un import de VALEUR
  (fonction/constante réellement exécutée). Ils ne marchent que pour
  `import type {...} from '@/...'` (effacé à la compilation, jamais résolu
  au runtime).
- Donc dans tout fichier `src/lib/**/*.ts` qui doit rester testable par
  `node:test` : les imports de valeur vers un autre fichier de `src/lib`
  doivent être RELATIFS et inclure l'extension `.ts` explicite
  (`from '../constants/risk.ts'`, pas `from '@/lib/constants/risk'` ni
  `from '../constants/risk'` sans extension — Node ESM natif exige
  l'extension sur les imports relatifs).
- Un module qui importe (même sans l'appeler) `@/lib/supabase/server` charge
  `next/headers`, que Node seul ne peut PAS résoudre (réservé au runtime
  Next.js) → toute fonction pure qu'on veut tester doit être extraite dans un
  fichier séparé SANS cet import (cf `drawdown.ts`, `execution-gates.ts`,
  `pnl-consistency.ts` — extraits de `risk-manager.ts`/`pre-trade-simulation.ts`/
  `reconciliation.ts` pour rester testables sans mock DB/réseau).

## Deploy Vercel
- `vercel --prod --token $VERCEL_TOKEN --scope puramapro-oss --yes`
- Git email doit etre purama.pro@gmail.com pour le team

## Travail isolé en `git worktree`
- Toujours vérifier `git status` avant ET pendant une session longue sur ce repo : si des
  fichiers changent dans le checkout partagé sans que tu les touches, un autre agent/processus
  travaille en même temps → `git worktree add .worktrees/<nom> <branche>` immédiatement,
  restaurer `main` intact dans le checkout partagé sans toucher leurs fichiers dirty.
- Après `git worktree add`, copier `.env.local` depuis le checkout principal (gitignored,
  jamais inclus automatiquement dans un nouveau worktree) avant tout `npm run dev`/`playwright test`.
- `next.config.ts` calcule `outputFileTracingRoot`/`turbopack.root` via `monorepoRoot(__dirname)`
  (gère déjà la profondeur `.worktrees/<nom>/`) — ne pas revenir à un simple `path.join(__dirname, "..")`.
- `.worktrees/packages` est un symlink déjà existant vers `../packages` (réel) — nécessaire pour
  que les dépendances `file:../packages/*` (@purama/antifraud, retention, entraide, smarana)
  se résolvent correctement en node_modules depuis un worktree.

## Design MIDAS
- Gold: #FFD700 (primary), #FFC107 (secondary), #B8860B (dark)
- Fond: #06080F (bg-primary), #0C0F1A (bg-secondary)
- Font display: Orbitron (--font-orbitron)
- Font body: DM Sans (--font-dm-sans)
- Font mono: JetBrains Mono (--font-jetbrains-mono)
- Glass: bg-white/5 backdrop-blur-xl border-white/10
