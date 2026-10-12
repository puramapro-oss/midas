# Auth local jetable — recette T1, 13 octobre 2026

Ce banc utilise réellement Supabase Auth/GoTrue, PostgreSQL et PostgREST. Aucun fournisseur, compte distant, fichier .env ou clé réelle requis. Les sessions/mots de passe synthétiques sont créés en mémoire, jamais publiés. Ne pas confondre les fixtures métier avec le serveur Auth.

## Environnement et réservation

Responsable unique : T1 canonique. T7 a libéré explicitement son créneau dans sa livraison 66035b48e7b10f7e31118560b360e739c5314847. Avant chaque exécution, consulter OWNERSHIP-MIDAS-T1-20261012.md et la boîte T1; ne jamais arrêter un listener étranger. Les harnais refusent les ports occupés.

Node24.21.0/npm11.19.0, PostgreSQL18.4, PostgREST16.2, GoTruev2.197.0. Quatre vrais packages ../packages requis. Commandes vérifiées sur ce Mac :

```sh
cd /Users/matissdornier/purama/midas/.worktrees/midas-t1-integration-20261012
export PATH=/private/tmp/midas-t1-node24-20261012.NRxe8k/node-v24.21.0-darwin-arm64/bin:/opt/homebrew/bin:/usr/bin:/bin
export MIDAS_AUTH_DIRECTORY=/private/tmp/midas-t1-auth-20261013.DRRYpD
export PLAYWRIGHT_BROWSERS_PATH=/private/tmp/midas-t1-node24-20261012.NRxe8k/playwright-browsers
node --test --test-reporter=tap tests/authenticated/backend.integration.mjs
node tests/authenticated/run-postgres.mjs
node tests/authenticated/run-local.mjs
```

Exécuter ces trois commandes **en série**, arrêt sur erreur. Le dernier harnais fait son propre build de production puis Chrome et WebKit en série. Le mode expérimental --dev n'est PAS validé et n'est pas la commande de recette.

Ports : Next4611, TLS4612, passerelle4643, GoTrue4644, PostgREST4645, PG5643. Le runner PG réutilise ensuite55439 pour les tests quota/daily. Répertoires jetables uniques, aucune base distante; seuls les processus créés par le harnais sont arrêtés. Données/journaux conservés, aucun nettoyage automatique.

Auth : archive officielle auth-v2.197.0-darwin-arm64.tar.gz, commit4eee58f296d9698a1c2c0ae14d7a0b379c7622d3, SHA2563fb7998e7061e2c14f3f9555b1d94d447358c965395728e0d81eac82e0e5868b. Le binaire local vérifié contre l'entrée de cette archive porte SHA25654a5afe7997bd16ab5244ab12c02905048b270a8f76eebf95739a6d364ffe01f. Le banc vérifie archive/version à chaque départ. Source : https://github.com/supabase/auth/releases/tag/v2.197.0 . Si le dossier temporaire disparaît, récupérer cette même release autorisée et vérifier l'empreinte, pas une version flottante.

## Données et couverture

A=120positions, brut1200/frais240/net960USDT; B=2, brut−20/frais4/net−24. Période2026-10-01→2026-10-12. Identités obtenues par l'API Auth réelle, chargement administrateur exclusivement dans une base neuve. UI A50/50/20, API limite10 distincte, SQL et export comparés. Aucun prix fournisseur ni ordre réel.

backend.integration.mjs : sept scénarios, dont RLS A/B, billing/role, RPC service-only, CAS concurrent et rollback, expiration JWT réelle, refresh et révocation après logout. PostgREST tolère30s de dérive d'horloge; la preuve attend expiration+32s, sans modifier le token ni assouplir l'assertion401. Attente totale environ153s.

run-local.mjs : connexion UI A/B, pagination/UI/API/export, query user_id forgée ignorée, missions organisateur/tiers, NIYAMA403, menu logout204 puis refresh400, logout profil avec panne Auth et reprise par connexion réelle, refus optionnel daily-gift503, navigations rapides RSC et clics fonctionnels. Rapports, captures et logs expurgés dans le répertoire indiqué en sortie.

Les migrations sont un assemblage local borné, pas la certification de toute l'histoire SQL : 001, DDL midas.profiles de schema.sql, 002,007,008,010,011 et migrations paper/observation/admission, entraide v7 et correction20261013010000. La fonction auth.uid simulée du runner paper/daily n'est pas une preuve Auth; cette preuve vient du banc GoTrue distinct.

## Recette publique et limites

Après le banc Auth, refaire le build keyless avant les E2E publics (configuration compilée différente) :

```sh
node tests/midasquota/local-runtime.mjs build
node node_modules/@playwright/test/cli.js test --reporter=dot,json
```

Le sandbox macOS peut refuser OpenSSL /dev/stdout et les ports locaux. Demander l'exécution locale autorisée, ne pas supprimer le certificat ni les contrôles. CSP, RLS, NIYAMA et refus des fournisseurs restent actifs; le garde Node n'est pas une sandbox OS.

Résultats courants et réserves : [AUTH-LOCAL.md](../../audits/midas-t1-20261012/AUTH-LOCAL.md). Ce README ne vaut pas ACK T8. Logout hors ligne ne prouve pas la révocation serveur; un JWT déjà émis n'est pas immédiatement révoqué par logout. Les métriques sont locales, cache HTTP désactivé, appareils émulés, pas mesure physique/production. OSIRIS reste séparé et absent du banc.
