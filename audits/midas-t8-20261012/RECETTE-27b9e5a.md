# T8 — validation indépendante du candidat intégré

Sujet exclusif : **27b9e5aeaebc501324dcebbbda0fe57ac3f3a6de**, branche `codex/midas-t1-integration-20261012`, worktree `/Users/matissdornier/purama/midas/.worktrees/midas-t1-integration-20261012`. Exécutions T8 du 12 octobre 2026, cette session canonique reprise par l'utilisateur. La livraison courante de T1.md a été lue et son SHA vérifié. Le refus historique de reprise « active writer » n'est plus un blocage de cette session. Aucun verrou forcé, aucun autre agent créé.

**Validation locale partielle : build, TypeScript, PostgreSQL multi-session et suite E2E disponibles passent. Recette complète non certifiée.** Les 492 tests E2E ignorés, les parcours authentifiés absents et une anomalie WebKit intermittente ne deviennent pas des succès. Production non évaluée, aucun déploiement. Le commit de ce dossier QA est distinct du SHA produit testé ; son intégration par T1 reste à faire.

## Précontrôle et environnement

- T1 propre avant/après chaque commande : HEAD exact, 1 017 chemins uniques issus des 1 008 entrées source/test/config et 26 entrées NIYAMA comparés aux blobs Git ET au worktree. Digest source `0f137645515f8d129b7e07f7ce717947c9049c6bd6a5fa4e26a56ab56b00d658`. Quatre arbres de dépendances et lock installé inchangés. Reçus `integrated-27b9e5a/*.json`.
- Installation T1 existante réutilisée sur le worktree T1 livré, sans copie ni installation T8. Node24.21.0/npm11.19.0, TypeScript5.9.3, Next16.3.5, Playwright1.62.1 ; Chromium1234 et WebKit2336 déjà installés dans le cache dédié. Ce n'est pas un nouveau `npm ci` indépendant.
- Apple M4 Max, 16 cœurs logiques, 48GiB RAM ; macOS26.7/25G229, Darwin25.6.0 arm64. Environ24GiB libres au précontrôle, aucun nettoyage. Environnement matériel final dans `final-environment.json` ; autres charges de la machine non contrôlées.
- `POLICY_OK`. Créneau T1 libéré et T3 FINISHED constatés ; slot T8 annoncé dans son propre handoff. Build, PostgreSQL et navigateurs sérialisés, un worker Playwright. Aucun processus tiers interrompu.
- Environnement enfant construit par allowlist, sans credentials hérités, aucun `.env*` lu. Runtime synthétique existant T1 : endpoints DB factices sur loopback4643, garde Node, aucun accès fournisseur. Le garde Node et ses tests VM ne prouvent pas une sandbox OS exhaustive.
- Configuration Playwright T1 conservée : Desktop Chrome/Chromium et iPhone14/WebKit, origine locale TLS4612, `reuseExistingServer:false`, upstream4611. Les PID HTTP41433 et HTTPS41432 et leurs cwd ont été rapprochés du worktree et du build `c9wyMxrJQsu8RHy_AqJMu` produit ici (`runtime-provenance.json`, `runtime-processes.json`). Aucun serveur3000 réutilisé. Certificat synthétique éphémère, CSP conservée, aucune clé/certificat privé enregistré.
- Cluster PostgreSQL18.4 neuf et exclusif `/private/tmp/midasquota-t8-20261012-76lgbh_h`, identité SQL `data_directory` et port vérifiés. Paper5643/midas_ci, puis quotas55439/base jetable propre et daily55439/midas_daily_t8. PostgreSQL préexistant5432 non utilisé. Cluster T8 arrêté, données conservées ; ports4611/4612/4620/5643/55439 sans listener au contrôle final.

## Commandes et résultats

Les commandes exactes, heures, exits, empreintes avant/après, durée et environnement autorisé sont conservés par `integrated-validation.py` dans `integrated-27b9e5a/<label>.json`. Aucun total de branches productrices n'est utilisé.

| Contrôle | Exécution T8 | Résultat / preuve |
|---|---|---|
| Régressions T8 immuables sur blobs du SHA livré | OUI | **19 PASS, 0 FAIL, 0 SKIP** ; `regressions.log`. L'enveloppe initiale `/usr/bin/time -l` termine exit1 sur un sysctl refusé APRÈS les19PASS : erreur de collecte explicitement conservée, pas gate entièrement verte. Collecteur corrigé en `getrusage` pour les commandes suivantes. |
| Build (`npm run build` sous lanceur synthétique T1) | OUI | Première tentative18,23s échouée sur récupération des trois Google Fonts sous sandbox réseau. Relance autorisée **PASS**, compilation/TypeScript/176pages,6,87s (`build-authorized.*`). Aucun fichier produit corrigé pour obtenir ce résultat. |
| Compilateur local et tsconfig réel | OUI | **PASS**,6,40s : Node24 `node_modules/typescript/bin/tsc --project tsconfig.json --noEmit --incremental false`. `tsconfig.json` strict, module bundler, `@/*`→`src/*`, inclut types Next générés ; exclut mobile/e2e. Ne certifie pas TypeScript mobile. |
| `npm run test:postgres --prefix tests/paper` | OUI | **14 PASS, 0 FAIL, 0 SKIP**, cluster T8 ; `paper-postgres.*`. Tests T3 intégrés, migrations réelles, sessions concurrentes, rollback, refus/RLS, pertes/réservations, journal et reprise. |
| PostgreSQL quota/exécution actuel | OUI | **14 PASS, 0 FAIL, 0 SKIP** ; `quota-postgres.*`, concurrence25 admissions, perte de réponse après commit et replay du même UUID, quotas non consommés deux fois. |
| PostgreSQL daily-report schéma | OUI | **1 PASS, 0 FAIL, 0 SKIP** ; `daily-postgres.*`. SQL/schema/upsert réels ; auth et payload contrôlés. Couvre séparément le cas ignoré de la commande unitaire générale. |
| `npm run test:e2e` via CLI locale | OUI | **498 PASS, 492 SKIP, 0 FAIL, 0 flaky**,145,51s. Chaque projet :249PASS/246SKIP. `e2e-results.json`, `e2e-test-matrix.json` (990cas), `e2e-status-summary.json`. Certaines specs effectuent des assertions JS/mocks dans le runner :498PASS ne signifie pas498 parcours utilisateur complets. |
| Probe initial clavier/performance | OUI | **1 PASS Chrome, 1 FAIL WebKit**, aucun skip. Tab n'atteint pas les boutons dans la configuration WebKit ; contrôle HTML indépendant ci-dessous.22 navigations mesurées, quatre pageerrors WebKit conservées. |
| Reproduction et mobile Option-Tab/tactile | OUI | **2 PASS, 1 FAIL**, aucun skip : rechargements rapidesPASS cette fois ; clavier/tactilePASS ; émulation offlineFAIL (`Load failed`). Preuves `browser-followup.*`, aucune erreur filtrée pour les parcours normaux. |
| Interruption réelle et reprise | OUI | **3 PASS, 0 FAIL, 0 SKIP** : deux parcours applicatifs Chrome/WebKit + un diagnostic synthétique WebKit. API503/`cached:false`, navigation « Hors ligne », retour200 après redémarrage de notre seul serveur (`network-recovery.*`). Les erreurs console503 attendues pendant coupure restent dans le rapport ; aucune exception JS. |

Preuves T1 fraîches réutilisées, **non réexécutées par T8** : `npm run lint`0erreur/23avertissements ; `npm run test:unit`844PASS/1SKIP ; React60PASS ; `npm run test:paper`48PASS ; quota/runtime62PASS ; historiques11PASS ; SW5PASS ; `node scripts/check-niyama-decisions.mjs`PASS. Manifests/commandes/empreintes et différences depuis exécution sont consignés dans `reused-t1-evidence.json`. Lint/quota ont le digest final exact ; les cinq anciennes suites non affectées ont neuf fichiers différents dans le manifeste global (E2E, harnais, layout/OG), hors leurs entrées selon le rapprochement T1. Ce sont des preuves T1 réutilisées, pas de nouvelles exécutions indépendantes ; aucune affirmation de digest global identique pour ces anciennes suites. Les26entrées NIYAMA sont rapprochées séparément du manifeste final. `test:all` n'a pas été exécuté et ne remplace pas PostgreSQL multi-session.

## Matrice exigence → parcours → test → résultat → SHA

Toutes les lignes ci-dessous concernent **27b9e5aeaebc501324dcebbbda0fe57ac3f3a6de**. Les comptes détaillés par test E2E portent explicitement ce SHA dans `e2e-test-matrix.json`.

| Exigence T8 | Parcours / test | Résultat et limite |
|---|---|---|
| 1 Matrice traçable | Pré/post empreintes +990cas E2E | PASS traçabilité locale, matrice présente ; aucune preuve déplacée sur un autre SHA |
| 2 Réemploi et compléments | Suites existantes,19régressions ; nouveaux probes clavier/mobile/réseau | Exécutés ; deux FAIL exploratoires analysés et conservés, anomalie intermittente ouverte |
| 3 Installation/TS/lint/build/start | Lock/install réutilisés, tsc explicite, build et TLS | Build/tsc/startPASS ; lint T1 réutilisé ; clean install indépendante NON EXÉCUTÉE |
| 4 Auth/expiration/logout/A/B/refus | auth,auth-session,m4,api,security | Refus anonymes/API et préférencesPASS ; **authentification réelle de deux comptes, expiration/révocation/logout NON EXÉCUTÉS**. Fixture auth vide, flags navigateur ≠ session serveur |
| 5 Éducation/paper/marché/analyses/historique/backtest/export | landing/legal,M4,API ; paper PostgreSQL,unitaires T1 | Public/refus/données indisponiblesPASS ; moteurs simulés distincts ; **parcours authentifiés bout en bout et téléchargement export associé NON EXÉCUTÉS** |
| 6 Montants UI/API/stockage même fixture | SQL paper/quotas | Atomicité/replay SQLPASS ; **comparaison tripartite NON EXÉCUTÉE**, aucune fixture A/B authentifiée intégrée acceptée |
| 7 Réseau/périmé/DB/reprise/double action/inconnu | network-recovery ; PG14+14 ; régressions19 | Coupure/reprisePASS ; rollback/concurrence SQL et réponses tardivesPASS dans leur périmètre ; double clic UI authentifié NON EXÉCUTÉ |
| 8 Chrome/iPhone14 avec binaires correspondants | Suite complète deux projets | 249PASS/246SKIP chacun ; émulation, pas appareil physique |
| 9 Serveur exact worktree/SHA | BuildID/PID/cwd, ports réservés/reusefalse | PASS ; aucune utilisation du port3000 |
| 10 Clavier/mobile/focus/overflow/console | ChromeTab, WebKitOption-Tab, tactile, captures affichées | PASS sur landing/consentement/legal bornés ; 0overflow, focus visible ; erreur préchargement WebKit intermittente ouverte ; pas audit a11y exhaustif |
| 11 Froid/chaud/ressources/baseline | local-performance +11nav/projet, getrusage | Mesures ci-dessous ; baseline latenceT1 disponible ; **baseline CPU/RSS historique absente**, parcours métier authentifiés NON MESURÉS |
| 12 PostgreSQL multi-session avecT3 | Suites T3 intégrées, nouveau cluster exclusifT8 | 29PASS réels ; créneauT3FINISHED respecté ; aucun nouveau ACK liveT3 inventé |
| 13 Défauts propriétaires/retest intégré | anciens défauts guard/réconciliation19cas | RetestPASS sur assemblage ; reproduction WebKit remiseT1/T7, **pas de correctif produit reçu**, donc pas de retest de correctif déclaré |
| 14 NIYAMA | Manifest26, refusE2E, pages publiques | D1=C/D2=A/D4=A conservés, aucun parcours financier interdit réactivé pour effacer les skips |

Les492SKIP couvrent25fichiers, décompte exact dans `e2e-status-summary.json`. Ils mêlent anciens parcours interdits par NIYAMA, cas auth/providers et assertions publiques non réconciliées. Ils ne sont ni tous externes, ni tous obsolètes. Aucun skip requalifié PASS.

## Performances réellement mesurées

Serveur de production loopback, même machine et build identifié, sans throttling, avec cache et service worker actifs. Un nouveau contexte navigateur constitue le « froid » ; caches OS/Next non vidés et readiness HTTP ayant déjà sollicité la racine. Aucun chiffre de réseau Internet/fournisseur ni iPhone physique.

| Projet | Froid contexte, contenu visible | Chaud n=10 p50 | Chaud p95/p99 | HTTP navigation / erreurs JS |
|---|---:|---:|---:|---|
| Chrome | 108ms | 24ms | 36/36ms | 0/11 erreurs HTTP,0JS |
| iPhone14/WebKit | 131ms | 32ms | 45/45ms | 0/11 erreurs HTTP,4pageerrors de préchargement |

Nearest-rank `ceil(p*n)` ; avec dix essais p95 et p99 sont le maximum et ne décrivent pas un SLO. Démarrage jusqu'à readiness observée709ms, incluant polling. Aucun débordement horizontal des22navigations. Les échecs ultérieurs des probes ne sont pas exclus des données brutes (`browser-acceptance-results.json`, `performance-summary.json`).

Comparaison strictement du **même test** `e2e/local-performance.spec.ts`, trois navigations sur le même SHA/contenu : baselineT1 Chrome48/28/27ms → T8 **47/32/28ms** ; WebKit91/37/40ms → **75/32/44ms**. Différences−1/+4/+1ms et−16/−5/+4ms : n=3, charge partagée non contrôlée, aucune conclusion d'amélioration/régression statistique.

Ressources observées `getrusage(RUSAGE_CHILDREN)` : build6,87s, CPU utilisateur35,72s+système9,86s, maxRSS2 273 902 592octets ; E2E145,51s, CPU42,57s+9,45s, maxRSS364 625 920octets. Ce sont les enfants attendus, **pas une somme simultanée de tous les processus serveur/navigateurs**. Absence de baseline historique comparable CPU/RSS : ces relevés établissent une première référence locale, sans gain revendiqué. Parcours paper/backtest/export authentifiés à froid/chaud NON MESURÉS faute de fixture acceptée.

## Corrections QA, défauts restants et destinataires

1. **Corrigé T8 — collecteur de ressources** : `/usr/bin/time -l` a échoué sur un sysctl sandbox après les19tests réussis. Collecte remplacée par `getrusage`, utilisée avec succès ensuite. Le premier exit1 est conservé.
2. **Corrigé T8 — protocole clavier WebKit** : contrôle statique sans MIDAS (`webkit-keyboard-control.mjs/json`) : Tab alterneINPUT/BODY ; Option-Tab parcourtBUTTON/A/INPUT/BUTTON, desktop comme iPhone14. Nouveau parcours Option-Tab→Refuser→Entrée→lien tactilePASS ; aucune CSS ni restriction produit modifiée. L'échec initial reste classé erreur de protocole, pas bug d'accessibilité produit confirmé. Captures Chrome, consentement/focus/legal WebKit ouvertes et inspectées ; contrôle visuel limité à ces vues.
3. **Corrigé T8 — protocole offline WebKit** : même `context.setOffline(true)` échoue (`Load failed`) avec un service worker minimal qui renvoie directement503 sans réseau. Ce défaut de contrôle existe sans MIDAS. Remplacement par arrêt SIGTERM de notre propre serveur, puis redémarrage : Chrome ET WebKitPASS avec contrat503/`cached:false` et fallback/reprise. Pas de modification du SW, pas de suppression de CSP.
4. **T8-11, P2, T1 runtime / T7 UI — préchargement WebKit intermittent OUVERT**. Reproduction initiale :11 `page.goto('/')` rapides, attendreDCL+H1 entre chaque, cache/SW actifs, contexte neuf iPhone14 ; quatre `pageerror` « .../register?_rsc=... due to access control checks » et `.../legal/disclaimer?...`, consoleerror0. Second essai strict (`browser-followup`, rapid-prefetch) :0pageerror mais requêtes annulées. Causes CSP/TLS/navigation non arbitrées ; ne pas annoncer « zéro erreur navigateur » sur tout le lot. Remise des sources et traces sans filtre ; retester un correctif après nouveau SHA intégré. Aucun blocage du parcours normal démontré.
5. **T8-06/08, P1 de couverture, T1 avec T2/T3/T4/T7 — OUVERT**. Fixture `e2e/fixtures/auth.fixture.ts` vide, runtime isolé sans backend d'auth applicatif : pas deux comptes authentifiés ni expiration/révocation/logout serveur, pas fixture commune UI/API/SQL/export. Besoin d'un backend synthétique jetable et de contrats/fixtures propriétaires intégrés. Les unitaires auth et RLS SQL seuls n'établissent pas le parcours complet. Ce manque d'intégration est externe au périmètre QA T8, pas une demande de secrets ni une raison d'ouvrir une DB réelle.
6. **T1 — sources/provenance BLOQUANTES pour certification externe** : source/contrat/ownerOSIRIS absent ; huit deltas ChatGPT originaux toujours non fournis ; quatre packages locaux sans provenance immuable. Les empreintes locales ne résolvent pas ces absences.
7. **T1/T5/T6 — fournisseur réel NON VALIDÉ** : aucun login Binance/MetaApi/FundedNext, Redis réel ou SMARANA personnalisé. Les réponses locales indisponibles et les mocks ne prouvent ni fournisseur configuré, ni authentifié, ni joignable, ni testé. Aucun accès live n'est nécessaire pour les29tests SQL réalisés. L'éventuelle recette fournisseur reste conditionnée à sandbox autorisée et restrictionsNIYAMA ; aucun contournement ni connecteur nouveau.

GitNexus `impact keyboardReach --direction upstream --repo midas-t8-qa-20261012` : indexT8 absent. Aucun symbole produit modifié ; portée directe des ajouts = QA/documents T8. `detect-changes` précommit est consigné séparément ; aucune exhaustivité de graphe revendiquée. Aucun verrou n'a été modifié pour supprimer cette limitation. Contrôles syntaxiques des six nouveaux scriptsPASS ; diff-check des sources/documentsPASS. Diff-check global signale uniquement les espaces/retoursCR de progression Next et lignes finales des logs bruts build/PG : ils sont conservés intacts avec leurs empreintes (`diff-check.json`), sans annoncer un diff-check global vert.

## Démarrage local confirmé et remise

Depuis le worktree T1 identifié ci-dessus, après le build validé et avec4611/4612 libres :

```sh
env -i PATH=/private/tmp/midas-t1-node24-20261012.NRxe8k/node-v24.21.0-darwin-arm64/bin:/usr/bin:/bin \
  /private/tmp/midas-t1-node24-20261012.NRxe8k/node-v24.21.0-darwin-arm64/bin/node tests/midasquota/local-https.mjs
```

Origine **https://127.0.0.1:4612**, HTTP interne4611. Lanceur réellement utilisé par Playwright et les probes ; TLS synthétique local, credentials factices et gardeT1. Le protocole navigateur ajoute son pin public/options TLS dans le contexte de test ; aucun certificat système installé. Ce démarrage n'authentifie aucun compte réel et ne connecte pas une base métier.

Exécution reproductible des contrôles T8 : `python3 audits/midas-t8-20261012/integrated-validation.py <label>` depuis le worktreeT8 ; `disposable-postgres.py` orchestre uniquement un nouveau cluster. Les sorties sont exclusives (`x`/`wx`) : conserver les preuves et choisir un nouveau répertoire de run pour retester. Les probes initiaux sont des reproductions historiques avec échecs expliqués, pas une nouvelle gate configurée chez T1. L'intégration des scénarios pérennes/configurations reste au propriétaireT1.

**Local :** résultats et QA disponibles, cluster/serveurs arrêtés. **Intégration :** candidatT1 testé propre au SHA ci-dessus ; nouveau lotQA T8 remis pour intégration, pas déjà intégré. **Production :** non testée/non déployée. Les anciens rapports PRECONTROLE/RESULTATS restent des instantanés historiques, supersédés par ce dossier pour la recette courante.
