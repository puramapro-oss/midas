# T6 — validation locale, 2026-10-12

Base `9cf7b1d5c349b2d8b1dc2da6463c01bdb217bded`, branche `codex/midas-t6-agents-20261012`. **COMMIT=NONE; BUILD=BLOCKED_WORKER_PORT; INTEGRATED=NO; DEPLOYED=NO.** Résultats du delta local décrit dans FLOW.md, pas d'une livraison immuable. Affectation T1 vérifiée, chat transféré T6 avec revue T2. Politique de démarrage POLICY_OK. D2=A inchangé; aucun secret/.env consulté, ordre, message externe, DB distante ou appel modèle réel payant.

## Reprise utilisateur — état courant

Les 18 fichiers produit/tests sont identiques au snapshot remis à T1; aucun WIP étranger consommé. Trois fichiers communs importés **octet pour octet de df14d1f2f3064f4673a76aaa8fa679bc10dcefb9**, selon autorisation T1 : chargeur Node24, local-runtime.mjs et son test. Empreintes/sourceBlob dans runtime-import.json. T1 reste auteur. Impact local recontrôlé **après** cet import (écart de séquence explicite, aucune revendication d'impact préalable pour ces imports) : chargeur UNKNOWN, nouveaux symboles absents de l'index. Voir impact-imported-runtime.json.

Le changement du chargeur invalide la preuve antérieure pour cette nouvelle configuration : suite IA/agents/runtime rejouée en environnement synthétique `localRuntimeEnvironment`, garde Node T1 active. **190/190 PASS, 0 FAIL/0 SKIP/0 CANCEL**, 32 fichiers, 19864.95575ms; resume-ai-agents-runtime-tests.txt. Les doubles auth/DB/SMARANA restent nommés explicitement, aucun appel modèle payant. Commande Node24 avec les mêmes options ci-dessous, plus tests/midasquota/local-runtime.test.mjs, lancée via spawnSync avec l'environnement retourné par le lanceur T1 (PATH Node24:/usr/bin:/bin seulement transmis).

Typecheck après les types générés par les builds partiels : `node node_modules/typescript/bin/tsc --noEmit --incremental false`, EXIT0, resume-typecheck.txt. ESLint des trois fichiers importés : EXIT0, resume-lint-runtime.txt. NIYAMA : `node scripts/check-niyama-decisions.mjs`, EXIT0, resume-niyama.txt. Les validations produit précédentes restent liées aux mêmes octets; aucune extension de leur portée revendiquée.

**Créneau build T6 attribué puis utilisé après HEAVY_SLOT_T3=FINISHED et arrêt du cluster T3.** Commande exacte sous Node24 :

```sh
node tests/midasquota/local-runtime.mjs build
```

- resume-build.txt : EXIT1, téléchargement DM Sans/JetBrains Mono/Orbitron inaccessible sous sandbox.
- resume-build-network.txt : EXIT1 après demande d'accès réseau autorisée, Turbopack échoue sur globals.css : creating new process / binding to a port / Operation not permitted (os error 1).
- Une sonde Node24 `net.createServer().listen(0, '127.0.0.1')` avec fermeture immédiate a passé sous autorisation explicite. Elle ne prouve pas que le worker Turbopack dispose des mêmes capacités.
- resume-build-loopback.txt : EXIT1 malgré demande explicite des ports temporaires des workers; même erreur. Aucun rejet explicite du réviseur automatique n'a été reçu. La cause fine de ce refus système demeure UNKNOWN.

Aucun bundler changé, garde désactivée ni cache supprimé pour produire un faux vert. Politique disque vérifiée : 13G/99% avant build, point bas11G puis16G libres; DISK_PRESSURE signalé, aucun install/nettoyage. Taille comparable du build T1 :319M. Des serveurs Next et un PostgreSQL tiers préexistants ont été observés, jamais arrêtés; leur état n'est pas une preuve T6. Les trois commandes T6 sont terminées, **HEAVY_SLOT_T6=FINISHED** remis à T1.

## Commandes et résultats antérieurs — conservés

Exécutable applicatif : `/private/tmp/midas-t1-node24-20261012.NRxe8k/node-v24.21.0-darwin-arm64/bin/node` (Node24.21.0/npm11.19.0), installation T1 isolée. Toutes les commandes ci-dessous depuis le worktree T6.

```sh
node --experimental-strip-types --experimental-test-module-mocks --import ./test/register-test-loader.mjs --test --test-concurrency=1 src/lib/ai/*.test.ts src/lib/agents/*.test.ts
```

`final-ai-agents-tests.txt` : EXIT0, **187/187 PASS**, zéro échec/skip, 2682.538208ms, 30 fichiers. Inclut les régressions coordinator/SHIELD et les tests risk/execution existants sans modifier leur code.

Après correction du dernier delta (pas de faux signal publié pour un agent en erreur, bornes NewsAPI/Trends), seuls les tests touchés ont été rejoués :

```sh
node --experimental-strip-types --experimental-test-module-mocks --import ./test/register-test-loader.mjs --test --test-concurrency=1 src/lib/ai/conversation-boundaries.test.ts src/lib/agents/sentiment-agent.test.ts
```

`final-delta-tests.txt` : EXIT0, **13/13 PASS**, 314.791417ms. Puis le cas source/injection a été déplacé dans son propre fichier pour respecter ESLint max-lines300, sans modification produit :

```sh
node --experimental-strip-types --experimental-test-module-mocks --import ./test/register-test-loader.mjs --test --test-concurrency=1 src/lib/agents/sentiment-agent.test.ts src/lib/agents/sentiment-source-boundary.test.ts
node node_modules/typescript/bin/tsc --noEmit --incremental false
```

`final-sentiment-tests.txt` : EXIT0, **7/7 PASS**, 118.481958ms. `typecheck-final.txt` : EXIT0, aucune sortie. Couverture actuelle : **188 tests distincts** par gate puis deltas; ne pas additionner 187+13+7 ni revendiquer une commande finale unique de188 tests.

Lint : `node node_modules/eslint/bin/eslint.js <fichiers produit/tests changés>`. `lint-final.txt` EXIT0 pour le premier ensemble; `lint-delta.txt` EXIT0 client-test/coordinator/chat; `lint-delta2.txt` n'échoue que sur max-lines de sentiment-agent.test.ts; `lint-sentiment-tests.txt` EXIT0 après séparation. Les échecs intermédiaires max-lines et types Node20/registerHooks sont conservés, résolus par le harnais local sans changer de dépendance. Diff-check et liste des fichiers finaux consignés séparément.

## Ce qui est effectivement testé

| Cas | Preuve contrôlée | Limite |
| --- | --- | --- |
| JSON invalides/partiels/inconnus/contradictoires, refus | model-json.test.ts, fixtures synthétiques | Pas de modèle réel ni raison de fin fournisseur |
| Réponse vide/incohérente, erreur vendor, timeout/budget | claude-client.test.ts, SMARANA mock, fetch interdit | Pas de coût/performance fournisseur attesté |
| Panne mémoire/DB, comptes A/B, paper/live | memory-history.test.ts, memory-agent.test.ts, DB synthétique | Pas de DB distante/RLS déployée |
| Consentement/révocation/suppression absents | Garde réelle testée client; garde stub explicite dans routes | Refus avant effet, pas de purge vendor attestée |
| Propriété conversation, reprise sans effet, labels/doublons | conversation-boundaries.test.ts, source réelle transpilée dans VM hermétique | Imports auth/DB/modèle/bus simulés, environnement vide; pas de middleware/Next/RLS exécuté |
| Pré/mid-annulation et réponse tardive | Tests client et dispatcher | Annulation d'attente locale, pas preuve d'arrêt amont |
| Source contenant une instruction étrangère | chat-context.test.ts et sentiment-source-boundary.test.ts | Canari en données avec provenance/date; pas de certification générale anti-injection |
| D2=A/règles existantes | Ensemble AI/agents | Aucune activation de route ni ordre réel |

Mesure client mock dans final-ai-agents-tests.txt : préparation locale0.05825000000000102ms, attente adaptateur0.09020799999999696ms, restitution locale0.00912500000000449ms, fournisseur null, navigateur NON TESTÉ. Aucun contrôle supprimé pour réduire les délais. Les warnings Node de module/mocking restent visibles.

## Preuves avant correction

PR24 comparée par blobs exacts `e3ae5f817bcd1a5d543f09b7da9691e862fcd42e`; aucun cherry-pick aveugle ni remplacement des protections M1/M3. Scripts et manifeste conservés sous before/. Leurs imports base/pr24 se reconstruisent dans un répertoire temporaire via les ref/path de snapshot.json et git show; vérifier chaque SHA256 avant exécution Node24. Ne pas employer le code courant pour ces reproductions.

- Helpers PR24 : 10/10 PASS sous Node26, preuve distincte de l'intégration.
- reproduce-model.mjs Node24 EXIT0 : permission/executed acceptés, sentiment contradictoire, hold non nul, ratio silencieusement réparé.
- reproduce-integration.mjs Node24 EXIT0 : vide/null acceptés, texte privé recopié dans erreur, rôle system étranger transmis, mémoire implicitement globale, lecture intercompte/intermode et publication personnelle sur bus global.
- reproduce-chat.mjs Node24 EXIT0 : source base via git show, conversation étrangère lue, source dans system, pré-annulation émettant le modèle. Auth/DB/modèle simulés; pas preuve RLS.
- Baseline26/26 PASS dans baseline-tests.txt; premier ciblé35PASS/1échec de harnais server-only dans targeted-first.txt, corrigé puis client8/8 PASS. Échecs intermédiaires conservés.

## Graphe et portée

Index isolé construit avant édition : 16788 nœuds/28397 relations/236 flows, 21.8s. **Troncatures758 entrées/545 branches/7 parcours** dans gitnexus-index.txt : aucune exhaustivité revendiquée. Home `/private/tmp/midas-t6-gitnexus-20261012/home`, storage `/private/tmp/midas-t6-gitnexus-20261012/index`, alias midas-t6-20261012.

Treize impacts archivés : askClaude/askClaudeJSON/sentiment CRITICAL, coordinate HIGH, contexte/mémoire LOW; endpoints/stream UNKNOWN si non trouvés, pas preuve d'absence d'appelant. Risques élevés signalés avant édition. Nouveaux helpers absents du graphe de base.

Première détection `--scope all --limit 200` EXIT0 :10 fichiers suivis,64 symboles,42 processus, risque CRITICAL. detect-changes-unstaged.json contient du **texte CLI**, malgré son extension; affichage partiel du formatter. La détection staged structurée finale et son résumé sont séparés pour inclure les nouveaux fichiers; une réponse complète ne répare pas les troncatures du graphe.

Détection staged structurée EXIT0 : **57 fichiers (produit/tests/docs/preuves),114 symboles,42 processus, risque CRITICAL**, stderr vide; aucun error/partial déclaré. Appel du même LocalBackend que le CLI, `callTool('detect_changes', {repo:'midas-t6-20261012', scope:'staged'})`, sérialisation intégrale sans plafond du formatter, dispose final. Runner Node26 GitNexus1.6.12 existant. Les symboles nommés concernent les chemins attendus (coordinator, sentiment, mémoire, client, contexte, trois routes et preuves/docs); les 42 flows sont des parcours marché/agents/chat/bus déjà présents. Les nouveaux helpers sont des fichiers staged mais restent **absents du graphe de base**; leur couverture est donc locale par tests/revue, pas une certification de graphe. Rapport : detect-changes-staged.json. Ses propres fichiers de sortie et le manifeste ajoutés après l'analyse ne sont pas inclus dans le compte57.

Diff-check staged EXIT0 après normalisation des seules lignes vides finales de deux captures et d'un test. eof-normalization.json conserve leurs hashes avant/après et le nombre de LF : résultats et texte inchangés, octets originaux reconstructibles. validation-inputs.json lie les entrées locales et captures à leurs hashes; il décrit un **WIP non committé**, pas un package certifié.

## Dernière détection sur la reprise

`resume-detect-changes.json` : appel LocalBackend `detect_changes` avec scope staged, EXIT0, **74 chemins analysés/115 symboles/42 parcours, risque CRITICAL**, aucun error/partial déclaré, stderr vide. Les chemins de symboles restent dans le périmètre T6 et le chargeur T1 explicitement autorisé. Le nouvel état ajoute seulement le runtime T1 et des preuves/docs au produit déjà revu. Le graphe de base reste tronqué et ne couvre pas les nouveaux helpers. Risque CRITICAL de nouveau signalé avant remise. Diff-check staged EXIT0; les deux fichiers de sortie de cette détection sont ajoutés après l'appel, sans changer le code analysé.

## Blocage de clôture et reprise

**Blocage externe unique de clôture : build canonique refusé à l'ouverture du port du worker CSS Turbopack**, après trois tentatives documentées et contrôle loopback minimal. Le créneau et le lanceur T1 sont désormais livrés; ils ne sont plus les dépendances bloquantes. Build requis avant commit : **COMMIT=NONE**, aucun SHA fabriqué, aucun paquet certifié.

T1 : fournir un environnement permettant les workers du lanceur canonique ou une variante canonique validée/livrée par SHA. T6 ne modifie pas les manifests/runtime transversaux. À la reprise : comparer les empreintes, réserver un nouveau créneau, reprendre seulement le build et contrôles touchés, detect_changes avant commit local `[CODEX]`, publier le SHA exact. Revue identité T2 avant intégration. T1 réconcilie BATON/task_plan, sans importer aveuglément leurs historiques.

Personnalisation/mémoire vendor, P&L T4 et disponibilité sources T5 restent explicitement indisponibles selon FLOW.md; aucune seconde implémentation. Les quatre dépendances file: hors dépôt résolues vers ../packages ont une provenance immuable UNKNOWN; installation présente ne vaut pas rattachement à la base Git MIDAS. Aucune preuve release/store/live/DB/navigateur déduite. validation-inputs.json conserve la capture initiale; resume-validation-inputs.json décrit la configuration courante, toujours WIP non certifié.
