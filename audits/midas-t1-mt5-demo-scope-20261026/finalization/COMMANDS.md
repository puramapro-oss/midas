# Commandes réellement exécutées, delta T01

Répertoire : worktree intégré r2 ; Node 24.21.0 déjà installé.
Les commandes JS ont été lancées dans un environnement allowlist via env -i,
NODE_OPTIONS=--require ./tests/midasquota/build-guard.cjs selon le runner local.
Aucune lecture .env/provider/order dans les suites JS.

- npm test : 620 PASS / 53 fichiers, vitest-final.log.
- npm run typecheck : exit0, typecheck-final.log.
- npm run lint : exit0, 0 erreur/101 warnings, lint-final.log.
- node tests/midasquota/local-runtime.mjs build : exit0, build.log.
- node audits/midas-t1-mt5-demo-scope-20261026/finalization/anonymous-http.mjs : exit0, trois vérifications HTTP anonymes PASS.
- python3 -B audits/midas-t1-mt5-demo-scope-20261026/finalization/postgres-recovery.py : exit0, 8 contrôles natifs PASS.
- python3 -B audits/midas-t1-mt5-demo-scope-20261026/finalization/preflight.py : exit0, inventaire production lecture seule.
- python3 -B audits/midas-t1-mt5-demo-scope-20261026/finalization/demo-readonly.py : exit0, identité démo PASS uniquement.
- python3 -B audits/midas-t1-mt5-demo-scope-20261026/finalization/demo-market-readonly.py : diagnostic exécuté, status BLOCKED_STALE_OR_INVALID_QUOTE ; exit0 signifie reçu produit, pas autorisation de trading ni PASS marché.
- ESLint ciblé cinq harnais finaux : exit0, 0 erreur/2 avertissements.
- git diff --check : exit0.
- gitnexus detect_changes --scope all via runner canon : exit1 EPERM, UNKNOWN, pas validation graphe.

Tentatives navigateur conservées : browser.log / browser-independent.json /
webkit-readiness.json ; blocages environnement avant assertions, pas PASS E2E.
Le HTTP anonyme a été corrigé pour inspecter une redirection sans la suivre :
fetch local impose redirect:error ; node:http loopback lit uniquement Location,
la garde réseau est conservée et aucune authentification n'est simulée ici.

Logs normalisés pour Git : CR de progression et espaces de fin de ligne retirés ; résultats et erreurs conservés.
