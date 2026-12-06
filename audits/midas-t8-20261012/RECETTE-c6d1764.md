# Recette indépendante T8 — c6d1764 — 13 octobre 2026

**VALIDATION LOCALE PARTIELLE. ACK FINAL REFUSÉ : deux défauts P2 ouverts et parcours critiques incomplets.**

Sujet exclusivement : `c6d17641ab3a8680028c93d9e83613cfe9a3ca65`, branche `codex/midas-t1-integration-20261012`, worktree `/Users/matissdornier/purama/midas/.worktrees/midas-t1-integration-20261012`. Auteur QA : T8, session existante `01a12d50-29ec-7563-8c69-91eff4bc0dd8`, branche `codex/midas-t8-qa-20261012`. Aucun changement produit/configuration/Playwright/workflow/SQL propriétaire. Commit QA remis séparément dans le handoff T8 ; il ne devient pas le SHA testé.

## Préconditions et isolation

Handoff T1 livré à23:59UTC, libération T7 explicite du12octobre22:51:38UTC, réservation T8 confirmée par T1 le13octobre00:09UTC. Pas de verrou forcé, session rouverte ni serveur tiers arrêté. Politique démarrage `POLICY_OK`. Avant/après chaque commande : HEAD exact, worktree T1 propre,1031 intrants vérifiés contre fichiers ET blobs committés, dépendances physiques et lock installé identiques au manifeste T1. Le seul écart documentaire accepté au manifeste précommit est le README Auth décrit par T1. Les commandes exactes, horaires, résultats, empreintes et ressources sont dans chaque `authenticated-c6d1764/<commande>.json`.

Mac partagé Apple M4 Max,48GiB RAM, macOS26.7/25G229 arm64 ; environ42GiB libres au précontrôle. Node24.21.0, npm11.19, TypeScript5.9.3, Next16.3.5, Playwright1.62.1, Chromium151.0.7922.34, WebKit26.5/iPhone14 **émulé**. Binaires existants uniquement ; aucune installation implicite. `npm ci` non rejoué : installation physique vérifiée, pas une nouvelle preuve d'installation depuis zéro.

Auth réel local GoTrue2.197.0/PostgREST16.2/PostgreSQL18.4, bases exclusivement jetables, deux utilisateurs synthétiques,122 positions fermées. Aucun `.env` lu, aucun secret de fournisseur, DB de production ou appel payant. Environnement autorisé reconstruit sans héritage ; secrets éphémères du backend gardés en mémoire, aucun JWT littéral dans les preuves. Trafics externes bloqués. Les fautes SQL et réseau sont contrôlées ; les montants viennent du même jeu synthétique.

Serveur public observé : PID19640 Next, parent19639 `node tests/midasquota/local-https.mjs`, cwd T1 vérifié, ports4611/4612, BuildID `99FdrUBsoVyv4rYsXh-Zc`, source c6d1764. `reuseExistingServer:false`, aucun port3000 utilisé. Voir `public-server-provenance.json`. Chaque runtime Auth consigne son propre BuildID et son SHA. Les runtimes arrêtent leurs propres enfants uniquement ; pas de nettoyage de worktree/base tierce.

## Résultats exécutés par T8

| Gate | Résultat | Preuve dans authenticated-c6d1764/ |
|---|---|---|
| Régressions isolation/contrats existantes | 19 PASS,0 FAIL,0 SKIP | regressions.log/json |
| Backend Auth/JWT/RLS réel | 7 PASS,0 FAIL,0 SKIP ;152,920s, expiration en temps réel | backend.log/json |
| PostgreSQL multi-session propriétaire intégré | 14 paper +14 quota +1 daily =29 PASS,0 SKIP ;4,130s | postgres-report.json, postgres-{paper,quota,daily}.log |
| Build production Auth | PASS avant chaque recette Auth | initial-report.json et rapports independent* |
| Build production keyless | PASS,176 pages ;6,752s ; artefacts keyless restaurés après diagnostic Auth | build.log/json, build-restore-keyless.log/json |
| TypeScript local, tsconfig explicite | PASS ;5,978s | typecheck.log/json |
| Suite publique Desktop Chrome | 249 PASS,246 SKIP,0 FAIL,0 flaky | public-e2e.json, public-matrix.json |
| Suite publique iPhone14/WebKit | 249 PASS,246 SKIP,0 FAIL,0 flaky | mêmes preuves ; total147,319s |
| Recette Auth T1 exécutée indépendamment | Chrome PASS ; WebKit FAIL après les parcours,4 pageerrors RSC | initial-report.json, initial-next.log |
| Compléments T8, protocole normal | 8 PASS/2 FAIL sur10 contrôles :5/5 Chrome ;3/5 WebKit | independent-corrected-report.json |
| Diagnostic ciblé WebKit normal | 2 FAIL reproduits ;3 contrôles verts inchangés non rejoués | independent-webkit-diagnostic-report.json |
| Réponse tardive WebKit sans service worker | 1 PASS ;4 contrôles non rejoués ; preuve bornée | webkit-late-isolated-report.json |
| Sources QA actuelles | 6 vérifications syntaxiques PASS ; lint4 fichiers,0 erreur/2 warnings console de traces | qa-syntax.json, qa-lint.json |

Les tentatives ne s'additionnent pas en un nombre artificiel de tests uniques. Le premier complément `independent.log` a échoué à cause d'une course du harnais avec cookie/modal puis d'une reprise login erronée. Sources initiales conservées ; corrigées dans **T8 uniquement**, puis rejouées (`independent-corrected`). Cet échec QA n'est pas attribué au produit. Dans le protocole normal WebKit, le FAIL « No actual A pagination response captured » signifie **scénario non validé**, pas fuite de compte démontrée. Le diagnostic isolé garde la réponse HTTP A réelle, retardée par Playwright, mais bloque explicitement le service worker ; il ne ferme pas la preuve du chemin natif avec service worker.

Les erreurs console503 liées aux fautes SQL et au daily-gift indisponible sont enregistrées. Aucun effacement/filtre de `pageerror`. Les quatre erreurs RSC font réellement échouer le gate Auth. Un test ignoré reste ignoré.

## Gates fraîches réutilisées

`reused-gates.json` vérifie que les huit manifestes T1 ont les mêmes intrants/dépendances que le manifeste rapproché par T8 ; leurs exécutions précommit observaient `0c68f2a` avec contenu candidat, lié aux blobs finaux, **pas une exécution T8 postcommit**.

- `npm run test:unit` :861 PASS/1 SKIP. Le cas daily-report nécessite PostgreSQL ; il passe séparément dans la recette PG T8, sans modifier le compteur unitaire historique.
- React63 PASS, paper/PGlite48 PASS, quota63 PASS, historique11 PASS, service worker5 PASS.
- `npm run lint` :0 erreur/33 warnings. `node scripts/check-niyama-decisions.mjs` :PASS, restrictions conservées.
- `npm run test:paper`, `npm run test:postgres --prefix tests/paper`, `npm run lint`, `npm run build`, `npm run test:e2e` et compilateur TS présents et rapprochés de leurs commandes réelles. Le runner PG T1 appelle les suites multi-session intégrées, dans sa base exclusive. Aucune nouvelle session T3 lancée.
- Le `test:all` actuel contient lint et typecheck mais **pas PostgreSQL multi-session** ; aucune certification fondée sur ce seul alias.

## Matrice exigence → parcours → test → résultat → SHA

Chaque ligne ci-dessous porte exclusivement sur **c6d17641ab3a8680028c93d9e83613cfe9a3ca65**. La matrice JSON reprend ce SHA dans chaque ligne et les990 identités publiques dans `public-matrix.json`.

| Exigence | Parcours / test et preuve | Résultat |
|---|---|---|
| Identité installation/serveur | snapshots authenticated-validation.py ; public-server-provenance | PASS local ; installation neuve non rejouée |
| Build/TS/lint | build/typecheck T8 ; lint T1 lié aux blobs | PASS, warnings explicités |
| Auth valide, anon, expiration | backend.integration.mjs + vraie attente JWT ; REAL_TIME_BROWSER_SESSION_ROTATION | PASS Auth réel local et Chrome/WebKit |
| Déconnexion normale et panne Auth | browser-acceptance.mjs : UI204/API401/refresh400 ; transport logout indisponible puis reconnexion | Parcours exécutés ; révocation serveur jamais affirmée lors de panne réseau |
| Isolation A/B, droits | RLS anonyme/A/B ; billing/rôle/kill-switch/RPC refusés ; missions start/cancel403, join200 | PASS backend + parcours locaux ; gate global WebKit FAIL RSC |
| Concordance UI/API/SQL/export | B_UI_API_SQL_EXPORT : B2/net−24USDT, SQL direct, API, UI et export ; A120/net960, export/pagination T1 | PASS deux navigateurs ; dataset fermé synthétique |
| Pagination historique | 50/50/20,120 IDs distincts, aucune substitution de devise | PASS deux navigateurs, données stockées synthétiques |
| Erreur DB/reprise | REVOKE SELECT temporaire dans DB exclusive, UI «—»/alert, API503/export503 ; GRANT puis B2/−24 | PASS deux navigateurs, pas panne infrastructure distante |
| Réponse tardive après changement de compte | A_LATE_AFTER_B_LOGIN réel A retardé, B conserve2/−24 | Chrome PASS ; WebKit PASS uniquement SW bloqué ; natif NON VALIDÉ |
| Doubles actions, inconnu/reprise | PG multi-session verrou/replay/rollback, perte connexion, commit confirmé après réponse perdue, observation monotone | 29 PASS SQL ; pas preuve de mutation paper UI complète |
| Mobile/clavier/focus/console | LAYOUT_KEYBOARD_CONSOLE ; dimensions et captures ; navigations Auth rapides | Chrome PASS ; WebKit P2 overflow + P2 RSC ; clavier ciblé réussi dans diagnostic, revue exhaustive T7 restante |
| NIYAMA | garde statique + routes de refus actives + export/trade history403 | PASS ; aucune restriction retirée |
| Performance froid/chaud | protocole Auth1+10 par moteur, baseline T1 identifiée | MESURÉ, n faible ; pas certification générale/performance production |
| Marchés/fournisseurs | tests locaux contrats/mocks ; refus réseau de l'environnement | Fournisseur réel NON EXÉCUTÉ ; dettes T5 reçues par T1 restent ouvertes |
| Ouverture/clôture paper de bout en bout | contrôles unitaires/PGlite/PG présents ; pas de source quotes contrôlée reliée à ce runtime UI/API/SQL | NON EXÉCUTÉ sur chaîne complète ; entrée de données synthétique à livrer par T1/T3/T5 |
| Backtest positif UI/API/stockage | compte autorisé + historique contrôlé requis ; fixtures A/B free et refus NIYAMA conservés | NON EXÉCUTÉ intégré ; aucune élévation de droit/connexion fournisseur pour contourner |
| Analyse éducative/historique/export | lecture paper/export confirmée ; unités analyses sous mocks | PARTIEL ; analyses générales complètes non qualifiées ; conseil personnalisé volontairement refusé |
| Production/device réel/release | aucune action autorisée ni effectuée | NON EXÉCUTÉ, NON DÉPLOYÉ |

## Les492 SKIP historiques

La suite courante retrouve exactement **246 cas ×2 projets**, identifiés par fichier/ligne/titre/projet. `historical-skips.json` conserve chaque cas et sa justification ; `classify-historical-skips.py` rend les décisions contrôlables. Relecture des corps, pas simple classement des titres : plusieurs anciens tests n'assertent qu'un body visible ou une redirection.

| Applicabilité actuelle | Instances | Ce que cela signifie |
|---|---:|---|
| Exigence encore pertinente | 344 | À couvrir ou rapprocher ; pas344 PASS, pas équivalence automatique avec le nouveau parcours |
| Assertion incompatible NIYAMA | 62 | Attente d'offre/page/connexion/statut désormais interdits ; tester le refus actuel |
| Ancienne assertion à réconcilier | 82 | Sélecteur/comptage/agrégat/contrat obsolète ou ambigu ; ne pas déclarer inapplicable sans examen |
| Fournisseur/OAuth réel non exécuté | 4 | Bougies réelles et OAuth Google ; GoTrue local ne les qualifie pas |

**Les492 restent SKIP.** Les344 pertinentes sont un inventaire d'exigences, pas une liste de344 parcours critiques ni344 blocages externes. Les parcours critiques réellement non exécutés sont détaillés dans la matrice : mutation paper complète, backtest positif intégré, retard natif WebKit et revue visuelle exhaustive notamment.

## Défauts remis à T1 et limites

1. **T8-AUTH-01 — P2 — ouvert.** WebKit26.5, navigations Auth/register rapides : quatre exceptions RSC «due to access control checks» sur `/legal/cgu`, `/legal/cgv`, `/legal/privacy`, `/login`. Reproduction : commande `authenticated` ci-dessous ; source T1 originelle exécutée avant les extensions. Rapport `initial-report.json`, log et capture `initial-webkit-failure.png` affichée. T1 a accusé réception et prépare un correctif ; aucune correction indépendante du produit par T8, aucun filtre d'erreur. Reproduit sur c6d1764 malgré PASS historique T1.
2. **T8-AUTH-02 — P2 — ouvert.** Page paper B : viewport390px, document1002px, table1001px ; zone latérale vide hors écran. Reproduit deux fois, capture `independent-webkit-diagnostic-webkit-t8-focus.png` affichée, éléments débordants dans le rapport. Correction produit T1, revue visuelle T7. Focus clavier ciblé testé ; cela ne certifie pas les interactions complètes du menu.
3. **Limite harnais WebKit, pas défaut sécurité avéré.** Requête offset50 observée mais non capturée sous service worker. Contrôle isolé sans SW PASS ; parcours natif retardé toujours non validé. Sources des trois tentatives conservées, aucune réécriture de l'échec historique.
4. **Données/analyses : dettes producteur non fermées.** T1 a reçu à00:23UTC les56 reproductions lecteurs +1 consommateur T5 (retours vides/refus, périmé/invalide, pagination, sentiment, métadonnées CCXT). T8 ne les a pas rejouées et ne les compte pas comme57 PASS. Leurs tests unitaires historiques verts ne les annulent pas. T1 reste propriétaire du correctif intégré ; accès exchange public toujours403 NIYAMA.
5. **Accès manquants réellement utiles :** aucun secret/fournisseur/abonnement requis pour poursuivre le local. Il manque un **nouveau SHA corrigé et un contrat de fixture local** pour les chaînes paper/backtest positives. La revue T7 complète, mobile physique, OAuth/fournisseurs et production restent séparées. Les réponses Upstash et antifraude en simulation ne prouvent pas leur infrastructure distante.

T1 est l'unique propriétaire des corrections produit. Le blocage final est la remise de ces corrections intégrées et des fixtures acceptées ; il ne sera pas levé par édition des fichiers T1/T3, contournement NIYAMA ou achat de fournisseur.

## Performance et ressources

`auth-performance-comparison.json` conserve données brutes et empreinte de la baseline T1 : exécution précommit sur contenu candidat, HEAD observé0c68f2a/dirty, rapproché par manifeste ; pas nouveau lancement baseline sur c6. Une navigation à froid puis10 dans le même processus, cache HTTP désactivé par routage de sécurité. «Chaud» signifie processus déjà actif, **pas cache HTTP chaud**. Même Mac partagé, échantillon insuffisant pour extrapoler ; gate WebKit échoué malgré mesures.

| Moteur | Froid T8 / T1 (ms) | p50 chaud T8 / T1 | p95 T8 / T1 | p99 T8 / T1 |
|---|---:|---:|---:|---:|
| Chrome |125 /126|121 /125|125 /131|125 /131|
| WebKit |152 /161|135 /138|145 /150|145 /150|

Ressources `getrusage` enfants attendus : build6,752s mur/34,462s CPU user/8,824s système/maxRSS enfant2266185728octets ; E2E147,319s mur/43,998s user/9,799s système/maxRSS enfant343179264octets. Ce maximum n'est **pas** la somme RSS de l'arbre simultané. Baseline ressources Auth/CPU/RSS non fournie : comparaison de ressources **NON EXÉCUTÉE**, aucun chiffre de gain inventé. L'environnement et les premières lectures CPU/RAM refusées par sandbox puis réussies en lecture seule sont tracés.

## Reproduction et démarrage local confirmés

Depuis le worktree T8, commandes sérielles, suffixe neuf pour conserver chaque tentative :

```sh
python3 audits/midas-t8-20261012/authenticated-validation.py backend
python3 audits/midas-t8-20261012/authenticated-validation.py postgres
python3 audits/midas-t8-20261012/authenticated-validation.py authenticated
python3 audits/midas-t8-20261012/authenticated-validation.py independent corrected
python3 audits/midas-t8-20261012/authenticated-validation.py independent-webkit diagnostic
python3 audits/midas-t8-20261012/authenticated-validation.py webkit-late-isolated
python3 audits/midas-t8-20261012/authenticated-validation.py build
python3 audits/midas-t8-20261012/authenticated-validation.py typecheck
python3 audits/midas-t8-20261012/authenticated-validation.py e2e
```

Le compilateur réellement exécuté est le Node24 ci-dessous avec `node_modules/typescript/bin/tsc --project tsconfig.json --noEmit --incremental false`. Le runner refuse un autre HEAD/worktree sale et n'accepte aucun serveur externe. Pour un nouveau candidat, rapprocher d'abord les manifests et le delta avec T1, adapter l'identité QA explicitement ; ne pas neutraliser ces assertions.

Démarrage public **réellement observé**, après build keyless, cwd T1, ports4611/4612 libres et créneau réservé :

```sh
cd /Users/matissdornier/purama/midas/.worktrees/midas-t1-integration-20261012
env -i PATH=/private/tmp/midas-t1-node24-20261012.NRxe8k/node-v24.21.0-darwin-arm64/bin:/usr/bin:/bin NEXT_TELEMETRY_DISABLED=1 /private/tmp/midas-t1-node24-20261012.NRxe8k/node-v24.21.0-darwin-arm64/bin/node tests/midasquota/local-https.mjs
```

URL `https://127.0.0.1:4612`, certificat synthétique local. Ce démarrage public keyless ne prétend pas fournir un backend Auth persistant. La commande QA Auth `tests/authenticated/run-local.mjs` crée le backend jetable, bâtit, démarre, teste puis arrête ses enfants ; ses variables d'environnement non secrètes et binaires sont dans le runner T8.

**Local : preuves ci-dessus, défauts ouverts. Intégration : produit c6d1764 local, nouvelles preuves QA à recevoir/intégrer par T1. Production : non testée, non déployée.** Aucun push ni nettoyage. `BATON.md`, `task_plan.md` et handoff T8 font foi pour la prochaine reprise ; les rapports antérieurs restent historiques.

GitNexus précommit exécuté : index propre T8 absent, `detect-changes` refuse le dépôt ; impact du nouveau symbole QA inconnu. Voir `gitnexus-precommit.json`. Contrôle manuel de tous les chemins indexés : uniquement QA attribuée et BATON/task_plan T8, zéro fichier produit. Aucune exhaustivité du graphe revendiquée.

Contrôle whitespace : sources et documents QA PASS. Le contrôle global signale uniquement les espaces/retours chariot natifs des logs Next bruts, conservés sans normalisation pour préserver leurs empreintes. Exception tracée dans `precommit-verification.json` ; ce contrôle global n’est pas présenté comme PASS.
