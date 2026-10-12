# T1 — validation locale et limites, 2026-10-12

Base du delta : `d66d47c231123f427a0b423a10991ce98c87e25e`, branche `codex/midas-t1-integration-20261012`. Ce rapport appartient au commit portant les corrections T1; le SHA est publié après commit dans la coordination canonique. Aucun lot T2–T7 n'est inclus dans ces résultats. Pas de SHA final intégré ni de recette T8.

## Corrections bornées

- CI Node24, Chromium ET WebKit, un worker, serveur production local démarré depuis le build synthétique explicite, port4611 réservé, aucune réutilisation d'un serveur existant/URL externe. Les quatre packages externes non suivis par Git empêchent encore une installation CI autonome vérifiable; aucun stub ajouté.
- Lanceur local : environnement reconstruit par allowlist, clés volontairement synthétiques, Supabase/Redis loopback4643; guard existant refusant lecture `.env*` et réseau Node hors loopback/fonts. Ce garde-fou n'est pas une sandbox OS ni une preuve d'isolation de tout navigateur. Aucun credential réel hérité ou lu.
- Loader Node24 : résolution extensionless limitée aux imports applicatifs; ne réécrit plus les require CommonJS React en file:URL.
- Registre : configuration distincte de disponibilité; absence optionnelle explicite; exigences core/AI/payment séparées sans relaxer le défaut all.
- Admin/health : aucun état LIVE/ready déduit des clés; auth inchangée, sorties no-store, erreurs fournisseur expurgées. Health conserve probes lecture seule mais ne fait aucun appel payant AI; erreur core =>503, fonction optionnelle non configurée explicitement dégradée.

## Commandes et résultats

Node24.21.0/npm11.19.0 : `/private/tmp/midas-t1-node24-20261012.NRxe8k/node-v24.21.0-darwin-arm64/bin`. Commandes lancées avec `env -i`, PATH explicite. Unités/Vitest reçoivent `localRuntimeEnvironment()`; aucun `.env` lu.

| Commande | Résultat sur delta T1 |
|---|---|
| `npm run lint` | PASS, exit0 |
| `node node_modules/typescript/bin/tsc --noEmit --incremental false` | PASS, exit0 |
| `node tests/midasquota/local-runtime.mjs build` | PASS, exit0; 176 pages, warnings dépréciation middleware/Edge Runtime conservés |
| `node tests/midasquota/local-runtime.mjs start 4611` | PASS démarrage; login200, dashboard307, cron401, trade403 NIYAMA |
| `npm run test:unit` | 589 tests, 588 PASS, 0 FAIL, 1 SKIP PostgreSQL faute de PG_TEST_DSN; exit0,64.86s |
| `npm test` | Vitest4/4 PASS, 1 fichier |
| `node --test tests/midasquota/local-runtime.test.mjs` | 2/2 PASS |
| `node scripts/check-niyama-decisions.mjs` | PASS, contrôle statique; D1=C,D2=A,D4=A conservés |
| `playwright install chromium webkit` | PASS cache temporaire propre, Chromium1234/WebKit2336; pas une preuve d'exécution |
| `playwright test e2e/m4-dashboard-parcours.spec.ts --grep-invert 'prices\|avec paire valide' --reporter=line` | 16 HTTP PASS; 12 échecs de lancement navigateur sandbox MachPort, exit1 |
| Relance autorisée : même spec `--grep 'Onboarding' --reporter=line` | 11 PASS/1 FAIL, exit1; erreur WebKit onboarding sur sw.js access control checks |
| `eslint playwright.config.ts` après passage dev→start | PASS, exit0 |
| `git diff --check` | PASS |

La première tentative E2E dev avait expiré avant tests (EMFILE/watch monorepo); le serveur production réutilise le build déjà validé. Aucun processus tiers stoppé. Le premier harnais HTTP attendait à tort410 pour trade; inspection de la règle canonique403 puis assertion ciblée403 éducative PASS. Ces échecs intermédiaires ne sont pas cachés.

Chromium a rendu les 6 parcours anonymes ciblés. WebKit en a validé5, mais onboarding émet `/127.0.0.1:4611/sw.js due to access control checks`. Cause exacte NON ÉTABLIE; test-results conserve la capture. Aucun filtre pageerror, bypass CSP, désactivation SW ou skip ajouté. E2E_GLOBAL=FAIL. Aucun parcours authentifié, RLS réelle, provider ou navigateur déployé prouvé.

## Impact et intégration

Impacts avant édition : getIntegrationConfiguration LOW/4 directs; hasValue LOW/4; getRequiredEnvironmentErrors LOW/3; checkService LOW/1; checkClaude/checkConfiguration LOW/3. Racines routes GET et resolver loader UNKNOWN dans le graphe, liens directs vérifiés. Index base9cf partiel (757 entrées,545 branches,7 parcours omis), aucun certificat exhaustif. Première détection unstaged :7 fichiers suivis,18 symboles,4 flows health/circuit-breaker attendus, risque MEDIUM; nouveaux fichiers à couvrir par détection staged avant commit.

Détection staged finale avant commit :14 fichiers,20 symboles,4 flows health/circuit-breaker attendus, risque MEDIUM, exit0. Aucun changement hors périmètre T1 détecté; graphe partiel et nouveaux symboles non indexés restent une limite.

T1 libère son créneau lourd à T3 PostgreSQL puis T6 build. Les preuves seront invalidées pour chaque fichier corrigé/intégré et ne doivent pas être additionnées aux comptages des autres branches.

Restes : huit deltas ChatGPT NON RÉCUPÉRÉS; provenance immuable des packages externes; livraisons/contrats T3/T4/T6/T7; T2 snapshot non committé à réviser; T5 livré mais pair absent de PaperQuote demandé par T3; réconciliation d'ordres tiers sans ACK; erreur WebKit; T8 SHA exact final absent. Aucun push/déploiement/migration distante/ordre/paiement.
