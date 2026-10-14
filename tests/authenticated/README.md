# Auth local jetable — recette T1, 13 octobre 2026

Ce banc utilise réellement Supabase Auth/GoTrue, PostgreSQL et PostgREST. Aucun fournisseur, compte distant, fichier .env ou clé réelle requis. Les sessions/mots de passe synthétiques sont créés en mémoire, jamais publiés. Ne pas confondre les fixtures métier avec le serveur Auth.

## Environnement et réservation

Responsable produit unique : T1 canonique. Dernière libération T8 :13octobre20:30:48UTC après refus Auth998299f. T1 reprend corrections et gates, puis remet explicitement le banc à T8 sur un SHA immuable. T7 fixtures4717 peut être alloué en parallèle après le build T8 et contrôle des ressources ; son parcours Auth intégré et les mesures de performances restent séquencés. Avant chaque exécution, consulter OWNERSHIP-MIDAS-T1-20261012.md et la boîte T1; ne jamais arrêter un listener étranger. Les harnais refusent les ports occupés.

Node24.21.0/npm11.19.0, PostgreSQL18.4, PostgREST16.2, GoTruev2.197.0 et Valkey8.1.10. Quatre vrais packages ../packages requis. Commandes sur ce Mac (réserver le créneau avant exécution) :

```sh
cd /Users/matissdornier/purama/midas/.worktrees/midas-t1-integration-20261012
export PATH=/private/tmp/midas-t1-node24-20261012.NRxe8k/node-v24.21.0-darwin-arm64/bin:/opt/homebrew/bin:/usr/bin:/bin
export MIDAS_AUTH_DIRECTORY=/private/tmp/midas-t1-auth-20261013.DRRYpD
export MIDAS_VALKEY_DIRECTORY=/private/tmp/midas-t1-valkey-20261013.0pGK2c/valkey-8.1.10/src
export PLAYWRIGHT_BROWSERS_PATH=/private/tmp/midas-t1-node24-20261012.NRxe8k/playwright-browsers
node --test --test-reporter=tap tests/authenticated/backend.integration.mjs
node tests/authenticated/run-postgres.mjs
node tests/authenticated/run-local.mjs
```

Exécuter ces trois commandes **en série**, arrêt sur erreur. Le dernier harnais fait son propre build de production puis Chrome et WebKit en série. Le mode expérimental --dev n'est PAS validé et n'est pas la commande de recette.

Ports : Next4611, TLS4612, passerelle4643, GoTrue4644, PostgREST4645, PG5643, Valkey5644. Le runner PG réutilise ensuite55439 pour les tests quota/daily. Répertoires jetables uniques, aucune base distante; seuls les processus créés par le harnais sont arrêtés. Données/journaux conservés, aucun nettoyage automatique.

Valkey : source officielle8.1.10, archive SHA256c74e50cd83f6d398a3dc570e04ac2fe538249585d021f76ee2449bbf9ebd04ed vérifiée contre valkey-hashes. Compilation locale `make -j4 BUILD_TLS=no MALLOC=libc`, aucune installation globale. Le banc utilise le serveur et son CLI réels; les scripts Lua, verrous NX/TTL et limiteur ne sont pas simulés. La passerelle REST locale refuse les commandes hors liste; seul un NOSCRIPT natif suivi d'EVAL est une récupération attendue.

Auth : archive officielle auth-v2.197.0-darwin-arm64.tar.gz, commit4eee58f296d9698a1c2c0ae14d7a0b379c7622d3, SHA2563fb7998e7061e2c14f3f9555b1d94d447358c965395728e0d81eac82e0e5868b. Le binaire local vérifié contre l'entrée de cette archive porte SHA25654a5afe7997bd16ab5244ab12c02905048b270a8f76eebf95739a6d364ffe01f. Le banc vérifie archive/version à chaque départ. Source : https://github.com/supabase/auth/releases/tag/v2.197.0 . Si le dossier temporaire disparaît, récupérer cette même release autorisée et vérifier l'empreinte, pas une version flottante.

## Données et couverture

A=120positions, brut1200/frais240/net960USDT; B=2, brut−20/frais4/net−24. Période2026-10-01→2026-10-12. Identités obtenues par l'API Auth réelle, chargement administrateur exclusivement dans une base neuve. UI A50/50/20, API limite10 distincte, SQL et export comparés. Aucun prix fournisseur ni ordre réel.

backend.integration.mjs : sept scénarios, dont RLS A/B, billing/role, RPC service-only, CAS concurrent et rollback, expiration JWT réelle, refresh et révocation après logout. PostgREST tolère30s de dérive d'horloge; la preuve attend expiration+32s, sans modifier le token ni assouplir l'assertion401. Attente totale environ153s.

run-local.mjs : connexion UI A/B, pagination/UI/API/export, query user_id forgée ignorée, missions organisateur/tiers, NIYAMA403, menu logout204 puis refresh400, logout profil avec panne Auth et reprise par connexion réelle, refus optionnel daily-gift503, navigations rapides RSC et clics fonctionnels. Rapports, captures et logs expurgés dans le répertoire indiqué en sortie.

Compléments critiques : utilisateurs Pro et Free ordinaires créés uniquement dans la base jetable; quotes brutes BTC/ETH et historique1m/4h déterministes. L'opt-in exige les deux drapeaux Auth et market, seulement GET vers deux chemins Binance réécrits vers le proxy local. Aucun endpoint métier n'est remplacé. Historique annuel paginé en trois lectures, oracle plat indépendant sans transaction backtest persistée : le contrat actuel renvoie une simulation, pas un stockage/export de backtest. Paper traverse UI→API→moteur→SQL/audit/reçu/export. Coupures, réponse tronquée après COMMIT, rejouage UUID, historique incomplet, kill-switch, limites et verrou réel sont vérifiés. Les barrières retiennent une vraie réponse serveur; le rapport distingue livraison tardive et annulation native.

PM05 uniquement : le transport de test détache explicitement le signal Abort du POST pour consommer sa réponse réelle après changement d'identité. La cancellation native reste un scénario distinct. L'appel fetch réel est observé par binding, puis le reçu serveur et SQL prouvent son exécution ; aucun événement réseau supposé n'est inventé. Les tests d'expiration suspendent les horloges du navigateur avant création du SDK (donc le refresh automatique), attendent l'expiration réelle du JWT et exigent401 sans logout, effacement de cookies ni événement d'identité artificiel. Aucun changement de la rotation GoTrue, aucun Auth de production remplacé ni pageerror filtrée. Ces mécanismes de fixture sont consignés dans chaque preuve, pas confondus avec le fonctionnement navigateur ordinaire.

Les résultats d'exécution de cette extension sont dans le dossier de reprise T1; ce README décrit le protocole, pas un PASS. Tous les SKIP historiques restent SKIP. Les durées/délais sont réels, sans changement des droits de production ni assouplissement NIYAMA.

Oracle positif supplémentaire T4 : paquet exact `audits/midas-t4-20261012/positive-backtest-c6d1764/`, BTC/USDT4h septembre2026, résultat net316.1701666666667USDT/une transaction, frais13.663166666666667USDT. Le navigateur sélectionne la période historique par une horloge locale figée pour ce seul scénario; données/oracle ne sont ni des prix live ni une prévision. UI/API et absence de mutation SQL paper sont comparées. Une autre simulation annuelle plate teste séparément trois pages complètes et zéro transaction. Aucun stockage/export backtest nouveau n'est supposé.

Les migrations sont un assemblage local borné, pas la certification de toute l'histoire SQL : 001, DDL midas.profiles de schema.sql, 002,007,008,010,011 et migrations paper/observation/admission, entraide v7 et correction20261013010000. La fonction auth.uid simulée du runner paper/daily n'est pas une preuve Auth; cette preuve vient du banc GoTrue distinct.

## Recette publique et limites

Après le banc Auth, refaire le build keyless avant les E2E publics (configuration compilée différente) :

```sh
node tests/midasquota/local-runtime.mjs build
node node_modules/@playwright/test/cli.js test --reporter=dot,json
```

Le sandbox macOS peut refuser OpenSSL /dev/stdout et les ports locaux. Demander l'exécution locale autorisée, ne pas supprimer le certificat ni les contrôles. CSP, RLS, NIYAMA et refus des fournisseurs restent actifs; le garde Node n'est pas une sandbox OS.

Résultats courants et réserves : [AUTH-LOCAL.md](../../audits/midas-t1-20261012/AUTH-LOCAL.md). Ce README ne vaut pas ACK T8. Logout hors ligne ne prouve pas la révocation serveur; un JWT déjà émis n'est pas immédiatement révoqué par logout. Les métriques sont locales, cache HTTP désactivé, appareils émulés, pas mesure physique/production. OSIRIS reste séparé et absent du banc.
