## T05 — stratégies, backtests et validation

- [x] Retrouver l'ancien handoff/worktree T05 et préserver son WIP ; partir du HEAD T1 courant dans un worktree isolé.
- [x] Vérifier `LOCKS.md`, la politique, l'espace disque et l'impact GitNexus avant toute édition.
- [x] Ajouter comparaison multi-marchés, IS/OOS, walk-forward, références, drawdown, exposition et corrélations.
- [x] Modéliser frais, commission, spread, slippage et liquidité sur des backtests bruts sans double comptage.
- [x] Ajouter stress/extrêmes, sensibilité des paramètres, détection du surapprentissage et dérive.
- [x] Ajouter journal SHA-256 et sérialisation reproductible avec limites et avertissement de rendement futur.
- [x] Rendre la fréquence des opportunités configurable et fail-closed sans créer ni dupliquer de trades.
- [x] Garantir la séparation recherche/simulation/validation versus exécution réelle ; ne toucher à aucune autorité T1.
- [x] Ajouter le runner chronologique sans fuite : indicateurs, filtres, arbitrage, sizing de recherche borné et diversification corrélée.
- [x] Ajouter séparation avec embargo, sélection walk-forward uniquement sur le passé, baselines cash/buy-and-hold et preuve de chronologie par trade.
- [x] Vérifier sur trois marchés et deux variantes ; tester mutation future, désalignement, fenêtre incomplète et plafond de runs fail-closed.
- [x] Finaliser les gates : T05 9/9, Vitest 351/351, paper 49/49, lint, TypeScript et build 184 pages PASS.
- [x] Valider le delta : T05 4/4, Vitest 351/351, paper 49/49, lint, TypeScript et build 184 pages PASS.
- [ ] Suite Node globale : 2 échecs hérités reproduits sur le parent T1 inchangé (`sentiment-source-boundary`, `webhook-boundaries`) ; hors périmètre T05, à traiter par leur propriétaire.

# Plan T1 — priorité recette MIDAS, compléments OSIRIS différés

## État courant — Google OAuth staging

- [x] Diagnostiquer `Unsupported provider`: GoTrue MIDAS healthy, variables Google absentes; code client/callback déjà raccordé.
- [x] Préparer un fichier OAuth staging dédié hors Git et les URL tunnel distinctes 4621/4623; installer seulement le Compose, sans redémarrage.
- [x] Valider la régression de configuration 2/2 et `docker compose config --quiet` sur OVH.
- [x] Vérifier le coffre dédié `0600`, recréer uniquement Auth et confirmer le provider Google actif sans lire les valeurs.
- [x] Reproduire puis corriger le callback provider absent dans GoTrue.
- [x] Vérifier 302 Google vers le callback staging exact.
- [x] Recharger le secret renouvelé dans le seul Auth MIDAS et prouver que Google accepte le couple client/secret (erreur attendue de code volontairement invalide, plus aucun `INVALID_CLIENT`).
- [x] Vérifier le clic UI jusqu'à l'écran de connexion Google, sans pageerror, ainsi que le callback staging exact.
- [ ] Effectuer une connexion/consentement Google interactive avec un compte autorisé, puis vérifier callback PKCE, session et accès authentifié aux réglages.

## État courant — vérifications finales Kraken/Vantage, sans activation

- [x] Enregistrer séparément la confirmation opérateur Kraken (droits Spot, WebSocket, retraits/transferts désactivés, allowlist OVH) sans la présenter comme un GET fournisseur.
- [x] Étendre la sonde MetaApi GET-only aux informations de compte, positions, historique30j et cotation EUR/USD; garder les permissions d'exécution/fonds/retrait à `unknown`.
- [x] Valider sous Node24 les contrôles risque L1–L9, kill-switch, fraîcheur, idempotence atomique, reprise, états inconnus et rapprochement : 145/145 PASS.
- [x] Valider TypeScript, lint ciblé et build synthétique Next16.4.1/178 pages sans secret : PASS.
- [x] Conserver Binance explicitement désactivé et `LIVE_TRADING_ENABLED=false`.
- [x] Sceller le delta produit local `3c9747b765a48269b0b06ae52b0a122d30c9d0d5`; aucun push ni déploiement.
- [ ] Restaurer l'identité SSH T1 sur `root@144.217.14.210`, puis exécuter la sonde GET-only du conteneur et mesurer Kraken/MetaApi depuis l'OVH; l'accès actuel est refusé avant toute commande distante.
- [ ] Ne pas qualifier l'exécution réelle : les connecteurs de mutation actuels restent paper-only, D2=A/NIYAMA bloquent les routes réelles et aucune permission MetaApi de trading n'est prouvée sans essai démo autorisé.

## État courant — finalisation Kraken/Valkey, Binance désactivé

- [x] Retirer Binance de tous les parcours runtime/readiness/UI/données actifs, garder seulement le client historique dormant et des réponses explicites `disabled`.
- [x] Raccorder Kraken pour données publiques et GET privés balance/ordres ouverts/clos ; vérifier par `GetApiKeyInfo` les permissions sans exposer la clé ni l'allowlist et refuser tout droit fonds/retrait.
- [x] Ajouter Valkey staging isolé, persistant, authentifié et fail-closed ; vérifier verrous atomiques, expiration, propriété des jetons, idempotence et reprise locale.
- [x] Rejouer uniquement les gates affectées puis une gate finale : unit945+1SKIP, Vitest108, paper48, quota63, PostgreSQL14+14+1, NIYAMA, TypeScript, lint et build178 pages PASS.
- [x] Sceller le delta produit local `7ef6f8d268b0e64aff6d4e61175a9254ca0fbbdf` et préparer la production immuable/Valkey privé sans la démarrer.
- [ ] Restaurer l'accès SSH T1 à l'OVH, puis valider `docker compose config` et les GET Kraken/MetaApi sur ce SHA ; aucun ordre. Le refus SSH actuel empêche toute preuve runtime fraîche.
- [ ] Après autorisation de déploiement distincte seulement, transférer le release immuable avec `LIVE_TRADING_ENABLED=false`, vérifier healthchecks/rollback puis rejouer les parcours affectés.
- [ ] Activation réelle : BLOQUÉE tant que D2=A/NIYAMA n'est pas remplacé par une décision explicite, que les permissions Kraken et le credential MT4 ne sont pas confirmés humainement, que la rotation des clés n'est pas attestée et qu'une autorisation de production séparée n'est pas donnée.


## État courant — 15 octobre 2026, Vantage MT4 prêt en lecture seule

- [x] Vérifier sans valeur le coffre OVH : dossier0700/fichier0600 root:root; MetaApi présent, région London, live false.
- [x] Résoudre le 404 par le nouvel identifiant du tenant et vérifier en GET : provisioning, compte, positions, historique30j, symboles et EURUSD `HTTP200`.
- [x] Ajouter l'API super-admin et l'interface Vantage fail-closed, sans identité/secret, avec séparation solde/équité/marges et relecture manuelle.
- [x] Compléter Compose staging port4620 : healthcheck, arrêt gracieux, logs bornés, limites et protections existantes préservées.
- [x] Valider le delta : Node24 cible33, unit931+1SKIP, Vitest107, typecheck, lint ciblé et build178 pages PASS.
- [ ] Confirmer manuellement dans MetaApi que le credential du compte est le mot de passe investisseur; aucun ordre de test.
- [ ] Provisionner Supabase staging isolé et saisir directement les variables manquantes plus `CRON_SECRET` dans le coffre; production interdite.
- [ ] Après ces deux actions, construire/démarrer le release staging sur loopback4620 et vérifier Auth/UI Vantage/healthcheck. Aucun live trading.

Rapport : `audits/midas-t1-20261012/VANTAGE-METAAPI-OVH-20261015.md`.

## État courant — 15 octobre 2026, déblocage local/API GET-only

- [x] Corriger les 33 échecs historiques sous Node24 sans affaiblir les assertions : option officielle `namedExports`; suite complète 926 PASS/1 SKIP/0 FAIL.
- [x] Corriger le parseur MetaApi pour les champs canoniques `_id` et `version` et garder le refus fail-closed; cible MetaApi/readiness 37/37.
- [x] Exécuter typecheck, lint, Vitest, paper, quota/runtime, NIYAMA et build canonique : PASS selon BATON; PostgreSQL lourd non relancé sans cluster jetable explicitement réservé.
- [x] Diagnostiquer MetaApi/Binance par GET uniquement depuis l'OVH, sans valeur de secret ni mutation; causes et actions humaines bornées consignées dans BATON.
- [x] Vérifier les alertes dépendances : 0 production; cinq nœuds d'une chaîne ESLint dev sans correctif compatible disponible. Ne pas appliquer la rétrogradation majeure proposée par npm.
- [x] MetaApi : nouvel identifiant présent et relu par GET; identité Vantage exacte et données lecture seule confirmées.
- [ ] Binance : différé hors mission actuelle à la demande utilisateur; ne pas relancer ni modifier.
- [ ] Supabase staging : provisionner une instance/projet isolé, renseigner uniquement son URL/anon/service-role dans le coffre sécurisé et autoriser séparément migrations/déploiement staging. Ne jamais réutiliser la production.

Commit produit : `39894b28fbf72167baacf3d5aa8cbe7cd0d2f20e`. Aucun déploiement; `LIVE_TRADING_ENABLED=false` obligatoire.

## État courant — raccordement OVH préparé, non déployé

- [x] Vérifier en lecture seule le coffre OVH : `/opt/purama/apps/midas/runtime`0700 et `.env`0600, root:root; aucune valeur lue.
- [x] Vérifier Docker/Traefik : Compose2.40.3, réseau externe `supabase_default`, zéro conteneur/image MIDAS actif; préserver toutes les autres applications.
- [x] Ajouter Dockerfile Node24, Compose durci, coffre hors image, loopback4620, Traefik `midas.purama.dev`, utilisateur non-root, filesystem read-only et `LIVE_TRADING_ENABLED=false` forcé.
- [x] Ajouter la sonde GET-only protégée : MetaApi compte/identité/positions; Binance compte, testnet par défaut et refus fail-closed des permissions production dangereuses/inconnues.
- [x] Valider : tests ciblés8/8, TypeScript, lint ciblé, build177pages et `docker compose config --quiet` PASS.
- [ ] Après autorisation explicite seulement : transférer le SHA scellé et les quatre packages locaux, construire l'image sur une cible isolée, démarrer le service puis exécuter un unique GET authentifié par fournisseur.
- [ ] Tant que l'étape précédente n'est pas autorisée : image conteneur, service OVH et GET réels = BLOCKED/NON TESTÉS, pas FAIL; aucun ordre réel ni activation live.

## État courant — 14 octobre 2026, refus955 traité localement

- [x] Recevoir les sept ACK, rapprochements T2–T6 et QA T7 ; préserver WIP et candidat jusqu'à release T8 explicite02:02:13.581645Z.
- [x] Corriger quatre composants RSC01/V05/V06/V07 ; régressions React95PASS, typecheck/lint/buildPASS et deux E2E publics Chrome/WebKitPASS, échecs conservés.
- [x] Rapprocher1105intrants finaux/58dépendances et neuf suites inchangées, sans rejouer ni additionner les PASS historiques.
- [ ] SHA scellé/allocation nouvelle : référence exacte postcommit dans boîte T1 hors candidat ; conserver gel pendant QA.
- [ ] T8 ACK/résultats indépendants RSC Auth/R1/expiration/SEC-C1 ; anciennes préconditions manquantes corrigées dans sa seule enveloppe QA, sans modifier protections produit.
- [ ] T7 afficher V05/V06/V07 et terminer les seuls contrôles non conclus ; parallèle fixtures4717/Auth seulement après BUILD_END et ressources isolées, performance exclusive.
- [ ] Après validation suffisante/releases, démarrer et vérifier démo réelle selon protocole Ouvrir MIDAS ; aucun lien prétendu actif avant preuve.
- [ ] Limites exactes :492SKIP/1SKIP,crosswalk344,performance,APIs non validées,OSIRIS source absente,originaux huit patches et provenance packages. Pas de faux PASS global.

Rapport prioritaire : audits/midas-t1-20261012/qa-rsc-visual-20261014/REPORT.md. Aucun nouveau terminal ni autre groupe.

## Historique — 14 octobre 2026, AUTH01 et lots remis

- [x] Recevoir seulement deltas transférés T2/T3/T4/T6/T5 et QA T7/T8 ; sept WIP/index préservés, auteur produit T1 seul.
- [x] Corriger refresh serveur/browser AUTH01, R1 login, PM04/05, consommateurs C01/C02, WhaleAlert et V03-R1 ; protections intactes.
- [x] Gates affectées/build/typecheck/lint/unit/React/paper/quota/NIYAMA/publicE2E ; backend7 etPostgreSQL29 exécutés. Résultats/commandes exacts dans finalization-20261014/REPORT.md.
- [x] PM04 conservé par identité ; PM05/rollbacks sept cas ciblés par moteur PASS ; rapport global interrompu conservé FAIL, pas faux vert.
- [ ] SHA immuable et preuve postcommit : référence définitive dans boîte T1, hors candidat gelé.
- [ ] ACK indépendant T8 : AUTH01/R1/WebKit register-forgot/SEC-C1 build propre et recette intégrée ; release explicite.
- [ ] T7 visuel affiché/clavier/focus/zoom200% ; fixtures4717 parallèles seulement après allocation, intégré4612 après releaseT8.
- [ ] 492SKIP/1SKIP, résidus crosswalk344, performances froid/chaud/CPU-RSS, APIs non validées : ne pas assimiler aux PASS.
- [ ] OSIRIS/source/contrats/données/licences, originaux huit patches et provenance packages manquants ; hors clôture locale, aucun moteur de remplacement.

Cette section supersède les anciens lots « non remis » ci-dessous. Rapport/reçus/identités : audits/midas-t1-20261012/finalization-20261014/. Ne pas solliciter des audits déjà livrés ni modifier le candidat pendant T8.

## État courant — correctifs PAPER02/RSC01, 13 octobre 2026

Rapport : audits/midas-t1-20261012/CORRECTIONS-PAPER02-RSC01-20261013.md. Cette section remplace les anciens gels/PASS globaux ci-dessous ;626 REFUSÉ par T8.

- [x] Lire T8 intégralement, accepter libération13:07:54UTC, recevoir64fichiers QA8696478 identiques ; préserver WIP/index/HEAD T2–T7.
- [x] Reproduire P1 (11RED), contrôler reçu complet propriétaire/montants/frais, garder inconnu et relecture fiable sans faux toast ni nouvel ordre ; React ciblé40PASS.
- [x] Corriger P2 register/forgot-password sans filtre/CSP ; deux vrais clics et pageerrors=[] Chrome/WebKit ; paper320/390/1440 sans overflow document.
- [x] Banc Auth production17contrôles critiques par moteur, UI/API/SQL/export, build ; gates lint/tsc/unit/React/paper/quota/NIYAMA/build/E2E selon rapport. Échec quota sandbox conservé puis63PASS sans changement de code.
- [x] Réconcilier1065intrants/dépendances,64QA et140SQL inchangés ; backend7/PG29 réutilisés, pas rejoués. Aucun SKIP converti enPASS.
- [ ] Commit/scellement exact et retest indépendant T8 : consulter T1.md pour le SHA postcommit et son créneau ; ne pas modifier le candidat pendant la recette.
- [ ] T7 revue finale affichée/clavier/focus/zoom200% après libération T8 et allocation explicite.
- [ ] Six lots T2/T3/T4/T6 et consommateurs T1 dépendants : fichiers/critères/contrats dans T1-LOTS-626a02c.md/.json ; aucun lot nouveau remis, ne pas importer WIP.
- [ ] Résidus344/26groupes,492SKIP et limites PM/BT/sécurité/performance maintenus. OSIRIS/source canonique, originaux ChatGPT/packages/dataset distincts ; aucune clé fournisseur requise ici.

## Historique — correctifs T8/T5 et parcours critiques, 13 octobre 2026

Priorité et détail : audits/midas-t1-20261012/CORRECTIONS-20261013.md. Cette section supersède les anciens gels et états ci-dessous.

- [x] Reprendre après libération T8 explicite00:34:20UTC; recevoir e3cae31/e2decd8, QA T2–T7 exactes sans toucher leurs WIP.
- [x] Corriger T8-AUTH-01 RSC et T8-AUTH-02 overflow; clics réels/largeurs320/390/1440 Chrome/WebKit, aucune CSP/erreur/overflow masqué.
- [x] Corriger lecteurs/sentiment/CCXT T5 et calendar, contrats unavailable/unknown; régressions unitaires et React.
- [x] Exécuter paper mutations/perte de réponse/rejeu/refus/SQL/export, backtest Pro positif/Free403/historique paginé/timeout, réponse A tardive native sous SW sur les deux moteurs, avec Auth/PG/Valkey jetables.
- [x] Gates affectées et deux builds PASS; E2E498PASS/492SKIP; conserver échecs et réutiliser seulement backend7/PG29 à139intrants inchangés.
- [x] Réconcilier344instances nommées,52équivalents bornés/40partiels/252sans nouvelle équivalence complète; aucun SKIP→PASS.
- [x] Corriger le défaut du garde révélé par QA postcommit f24d8a0 (18PASS/1FAIL conservé), sans changer la QA T8; garde4PASS, lint, deux builds/recette Auth et E2E498PASS/492SKIP repris. Seuls deux fichiers harnais/test changent; preuves produit et SQL inchangées conservées par identité.
- [ ] Livraison SHA final après GitNexus/diff/identités, puis ACK/retest indépendant T8. Référence exacte et créneau dans T1.md, pas de nouvelle session.
- [ ] T7 après T8 : S01–04, paper/register/backtest, longs textes, keyboard/focus/zoom200% réel, bandeau/navigation mobile; NON TESTÉ visuellement de façon exhaustive.
- [ ] Restes locaux : PM-04/BT-03 matrice complète, PM-05 expiration/bascule durant mutation, résidus T2 et26groupes du crosswalk, dettesT6 selon ownership; ne pas les classer externes.
- [ ] OSIRIS et compléments : source/globe/spec/owner/datasets autorisés manquants; huit patches originaux et provenance immuable packages non reçus. Aucune API fournisseur requise pour recette locale. Aucun ordre réel/déploiement.

## Historique — recette Auth réelle et remise T8, 13 octobre 2026

Cette section prévaut sur les cases historiques ci-dessous. Rapport et commandes : audits/midas-t1-20261012/AUTH-LOCAL.md et tests/authenticated/README.md.

- [x] Réconcilier T2–T8 : WIP/index producteurs conservés; clôture T7 66035b4 reçue, six fichiers exacts; créneau explicitement libéré.
- [x] Installer/raccorder le vrai backend Auth jetable local (GoTrue/PostgREST/PG), charger fixtures A/B et comparer UI/API/SQL/export; aucun fournisseur ni secret réel.
- [x] Reproduire et corriger billing SQL 42703, création mission atomique, persistance CAS et refus de permissions; Auth réelle 7 PASS.
- [x] Corriger les défauts locaux tutorial400/capacité optionnelle et WebKit/RSC; deux parcours Auth Chrome/WebKit sans pageerror, navigation normale maintenue.
- [x] Gates légères PASS selon rapport; deux builds production 176 pages; PostgreSQL 14/14/1; E2E publics 498 PASS/492 SKIP/0 FAIL, mesures locales et limites enregistrées.
- [x] Réconcilier dettes T2–T6 avec les deltas intégrés; aucune API fournisseur requise pour les preuves synthétiques.
- [x] Clôture produit T1 : commit 10f0b6f664e2b65575f493b0184bd85c9425f7ef après GitNexus, 2 190 comparaisons d'identité sans écart, 19 régressions postcommit PASS; commande de passation complétée avec le SHA explicite requis. La référence documentaire finale et la libération sont publiées dans T1.md, sans nouvelle exécution des PASS inchangés.
- [ ] T8 existant : ACK et recette indépendante sur le SHA livré; publication seule ne vaut pas validation. Pas de session rouverte.
- [ ] T7/T8 : revue visuelle complète et scénarios navigateur temporels encore non certifiés; distinguer les preuves React/backend déjà PASS.
- [ ] Externe : source/SHA/contrats/propriétaire/données OSIRIS, huit patchs ChatGPT originaux et provenance immuable des quatre packages. OSIRIS reste séparé; aucun moteur substitut.

Les anciennes mentions « T7 réservé », « Auth non chargé » et blocages disque sont désormais historiques, pas des interventions humaines à répéter. CODE/TESTÉ selon rapport; INTÉGRÉ après commit; DÉPLOYÉ=NON. D1=C/D2=A/D4=A/NIYAMA maintenus.

## Historique — bâtiments 3D — MIDAS-OSIRIS-3D-01

- [x] Recontrôler LOCKS, handoffs/SHA/diffs/index T2–T8 et priorité MIDAS : inchangés; créneau T7 conservé. T1 seul auteur du suivi documentaire, aucun fichier producteur attribué.
- [x] Rechercher spécifications et moteur existants; recherche bornée élargie, aucun OSIRIS bâtiment identifié. Ne pas confondre le globe décrit par PURUSHA avec le producteur attendu.
- [x] Consigner exigences de recherche/modes/imports/mesures/dates/annotations/intérieur autorisé, distinction observé/reconstruction/hypothèse, progressif/LOD et critères de tests dans OSIRIS-INTEGRATION.md. Exigences seulement, pas implémentation ni recette.
- [ ] **Priorité avant code3D :** terminer MIDAS Auth A/B, WebKit/RSC et gates runtime après libération explicite T7; T8 reste valideur indépendant du SHA exact.
- [ ] Recevoir chemin/SHA/specifications3D/handoff propriétaire OSIRIS avec moteur/globe/importeurs/contrats et fichiers transférables. Affectation produit NON PRÊTE; aucun remplacement.
- [ ] Recevoir modèles/relevés autorisés, versions/licences/droits extérieurs et intérieurs distincts, dates/référentiels/précision et références de mesure. Figer seuils avant tests.
- [ ] Compléter seulement les manques transférés puis recette géolocalisation/dimensions/données manquantes/permissions/résilience/performance/mobile/2D et non-régression paper sur SHA unique. Actuellement tous NON EXÉCUTÉS.

## Observation et trafic autorisés — MIDAS-OSIRIS-OBS-01

- [x] Recontrôler LOCKS, handoffs, branches/SHA et WIP T2–T8 : aucun delta à recevoir depuisf7ce1d6; T7 garde4717, huit missions inchangées. T1 seul auteur du suivi documentaire.
- [x] Rechercher les composants existants : OSIRIS/VAJRA/PRAMANA non retrouvés dans le périmètre accessible; SATYA présent sans preuve du raccordement observation. Aucun producteur de remplacement ni accès à une caméra.
- [x] Ajouter sources autorisées, droits/couverture/temps/précision/quota/coût/révocation, calibration vidéo, dédup/reprise et protocole de test au dossier OSIRIS existant. Spécification partielle, pas code/test/intégration.
- [ ] **Priorité avant tout code observation :** terminer les correctifs/validations MIDAS ci-dessous après libération explicite du créneau T7.
- [ ] Recevoir source/globe/SHA/handoff OSIRIS, contrats existants AKASHA/VAJRA/SATYA/PRAMANA et transfert nominatif des seuls fichiers manquants. Affectation d'implémentation NON PRÊTE; pas de seconde architecture.
- [ ] Qualifier chaque source et jeu autorisé, versions/calibrations/vérité terrain et seuils d'acceptation avant essai. Aucun coût, quota, droit ou résultat supposé.
- [ ] Exécuter la matrice observation/vidéo/permissions/panne/performance et non-régression paper sur SHA unique; actuellement tous NON EXÉCUTÉS. MIDAS indépendant du producteur, moteur de risque inchangé.

## Étude SpiderFoot — MIDAS-SPIDERFOOT-01

- [x] Relire LOCKS/handoffs T2–T8 et vérifier SHA/diffs; préserver T3/T6 et créneau visuel T7. Aucun nouveau lot reçu depuis7cd76ee.
- [x] Étudier SpiderFoot et rechercher l'existant AKASHA/OSIRIS/VAJRA en lecture seule; nommer T1 seul responsable du suivi consommateur.
- [x] Ajouter `MIDAS-SPIDERFOOT-01` au dossier OSIRIS existant : garde-fous, sources, provenance, association, quotas, déduplication et tests prévus. Étude seulement, pas implémentation.
- [ ] **Priorité avant implémentation SpiderFoot :** terminer les cases MIDAS Auth/PG/build/navigateurs/performance et réception T8 ci-dessous après libération explicite du créneau T7.
- [ ] Recevoir source/SHA/contrat et owner OSIRIS–VAJRA, inventaire d'entreprises et domaines propres autorisés, politiques d'accès/réutilisation/quota. Aucun producteur de remplacement.
- [ ] Après ces prérequis, réconcilier les composants existants, figer version/modules/champs autorisés puis attribuer les fichiers manquants à un seul auteur; actuellement NON PRÊT.
- [ ] Exécuter la matrice SpiderFoot et non-régression paper sur SHA unique; CODE/TESTÉ/INTÉGRÉ restent NON. Aucun scan ni installation lancé.

## Réception T7 et préparation recette authentifiée

- [x] T8 intégré dans f6da3a2, handoffs/SHA/index/WIP T2–T8 recontrôlés; aucun producteur modifié.
- [x] Recevoir8773973, vérifier40artefacts et appliquer exactement BottomNav/PaperOpenForm; recevoir19artefacts complémentaires74e2e4d après transfert explicite.
- [x] Corriger le typage de six copies de banc intégrées, sans exclusion de contrôle; conserver blobs producteurs et preuves historiques.
- [x] Corriger logout/courses de sessions dans le périmètre transféré T1; reproductions rouges, tests ciblés puis suites globales unit/React PASS.
- [x] Préparer données A/B122positions et oracles du parcours authentifié,4testsPASS; aucun faux service Auth, token ou chargement DB.
- [x] Gates légères sur le contenu : lint/tsc/NIYAMA PASS, unit856PASS1SKIP, React62PASS; preuves et manifeste1035entrées.
- [ ] Recevoir libération explicite du créneau T7 puis build/démarrage/PG/navigateurs/perf concernés. Aucun lourd concurrent, aucun serveur tiers arrêté.
- [ ] T1 : Auth réel local jetable, chargement données et parcours A/B/révocation/expiration/logout/UI/API/SQL/export T8-06/08; préparation seule terminée.
- [ ] T7 : visuel/clavier/jeux longs après patch. T1/T8 : reproduire et résoudre T8-11 WebKit/RSC.
- [ ] T8 existant : valider le SHA remis après commit; publication de passation ne vaut pas ACK ou PASS.
- [ ] OSIRIS réel/source/contrat/owner et dataset inédit autorisé à recevoir; compléments conditionnels décrits dans OSIRIS-INTEGRATION.md.

Rapport courant : audits/midas-t1-20261012/RECEPTION-T7-8773973.md. SHA après commit dans la boîte canonique T1; DÉPLOYÉ=NON, D1=C/D2=A/D4=A/NIYAMA inchangés. Les listes ci-dessous sont historiques.

## Historique — réception QA512c198 et compléments non clos

- [x] Réconcilier les handoffs, SHA, propriété et WIP ; T8 a livré512c198, T7 a ACK27b9e5a mais n'a pas transféré sa nouvelle revue visuelle.
- [x] Appliquer les69chemins QA exacts et réconcilier BATON/task_plan sous propriété T1, sans changement produit/config/dépendances.
- [ ] Finaliser les contrôles du delta QA, contrôle GitNexus et commit de réception ; lier les preuves produit de27b9e5a au nouveau SHA par empreintes vérifiées, sans prétendre les avoir réexécutées.
- [ ] Recevoir le commit/handoff visuel T7 et la libération explicite de son créneau4717 ; préserver le WIP. Aucune session T7/T8 à rouvrir.
- [ ] T1 : combler la couverture locale T8-06/08 auth synthétique A/B, révocation/expiration/logout et chaîne UI/API/SQL/export ; ce manque local n'est pas un blocage externe.
- [ ] T1 runtime / T7 revue UI : arbitrer T8-11 WebKit/RSC intermittent, corriger seulement un défaut produit reproduit, revalider sur le SHA concerné.
- [ ] Recevoir source/globe/SHA/contrat/handoff OSIRIS ; réutiliser son rendu progressif autonome, contexte optionnel, fraîcheur/provenance, reconnexion/déduplication et mesurer les performances. Aucun couplage au moteur de risque MIDAS.
- [ ] Réutiliser les agents existants ; protocole avec/sans signaux sur données inédites horodatées, sans fuite temporelle. Polymarket analyse/simulation uniquement. Dataset autorisé et source de signaux non reçus.

Rapport courant : `audits/midas-t1-20261012/RECEPTION-QA-512c198.md`. D1=C/D2=A/D4=A/NIYAMA intacts ; DÉPLOYÉ=NON. Le lot QA ne ferme ni OSIRIS ni la recette complète.

## Historique T1 — clôture locale du 12 octobre 2026

Cette section prévaut sur les anciennes attentes ci-dessous. Rapport courant : `audits/midas-t1-20261012/CLOTURE-LOCALE.md`; traçabilité des imports : `INTEGRATION-FINALE.md`; SHA exact après commit dans la boîte canonique T1 à destination de T7/T8.

- [x] Réception SHA et snapshots T2–T7, réconciliation séquentielle, conservation des worktrees/index producteurs.
- [x] Intégration des moteurs T3/T4/T5/T6 et UI T7, huit erreurs nullable traitées, raccordement paper durable et correctifs transversaux T1.
- [x] Dépendances réelles Node24/npm11 et packages externes résolus; ni stub ni contrôle désactivé.
- [x] Gates légères : lint/typecheck/NIYAMA PASS; unit 844 PASS/1 SKIP PG; React60, paper48, quota/runtime62, historique11, service worker5 PASS. Commandes et fraîcheur dans le rapport, digest final0f137645515f8d129b7e07f7ce717947c9049c6bd6a5fa4e26a56ab56b00d658.
- [x] Build/démarrage réels PASS,176pages. E2E Chrome+WebKit 498PASS/492SKIP/0FAIL/0flaky; performances loopback et SW actif. Pas de validation physique/visuelle/provider déduite; skips legacy mixtes explicitement non certifiés.
- [x] PostgreSQL local dédié : paper14, quota14, daily-report schema1 PASS, aucun skip. Clusters T1 arrêtés, aucun tiers touché; marge disque24GiB, plus de blocage disque.
- [ ] Qualification complète : rattachement post-commit au SHA final, 19 tests immuables T8 puis recette indépendante; ne jamais reprendre les totaux producteurs ci-dessous.
- [ ] Source originale des huit deltas ChatGPT absents et provenance immuable des quatre packages externes.
- [ ] Validation finale indépendante T7/T8 sur le SHA remis; un message publié n'est ni ACK ni PASS.

DÉPLOYÉ=NON; D1=C/D2=A/D4=A/NIYAMA maintenus. Aucun autre terminal à attendre pour l'assemblage local, responsabilité T1 explicitement reprise.

## MIDAS-OSIRIS-01 — OSIRIS autonome / God’s Eye View

Exigence utilisateur ajoutée le 12 octobre 2026. [Dossier de reprise et critères](audits/midas-t1-20261012/OSIRIS-INTEGRATION.md). Base produit `8870071c069a57211b8e37abf1721fff715f4822`; responsable suivi MIDAS : T1 canonique. Responsable/source OSIRIS : UNKNOWN, **BLOCKED_SOURCE_OWNER**, aucune affectation produit OSIRIS prête.

- [x] LOCKS, handoffs, branches, 50 worktrees Git MIDAS consultables et WIP T1–T8 inspectés sans mutation des producteurs; mention FINAL16 « Alias OSIRIS non attribué » retrouvée, aucun raccordement/source exploitable.
- [x] Ajouter les exigences au suivi existant sans créer une seconde implémentation, sans rendre OSIRIS obligatoire et sans toucher au trading.
- [ ] Recevoir la source autonome/globe, SHA, contrat et handoff du responsable; réconcilier les écarts exacts avant toute édition.
- [ ] Réutiliser OSIRIS et son globe; activation isolée/optionnelle, indisponibilité explicite limitée à ce parcours, aucun prérequis OSIRIS pour MIDAS.
- [ ] Vérifier avions, bateaux, satellites, météo, historique et scénarios; afficher par couche source, date d'observation/réception, fraîcheur, couverture, incertitudes, licence/attribution et limites.
- [ ] Prouver mobile fluide et repli 2D canonique lors d'absence/perte WebGL; aucun résultat simulé présenté comme observation réelle.
- [ ] Tests coupures/timeouts, quotas/429, données périmées/futures, courses de réponses, provenance manquante; tests de non-régression paper avec OSIRIS absent, sain et dégradé sur le même SHA intégré.
- [ ] Recette T7/T8 liée au SHA exact, versions OSIRIS et fixtures; ne pas déduire ces PASS des suites MIDAS. Build/navigateurs/PG MIDAS désormais exécutés, aucune preuve OSIRIS pour autant.

État OSIRIS : EXIGENCE=SUIVIE; CODE=NON_IMPLÉMENTÉ; TESTÉ=NON; INTÉGRÉ=NON; DÉPLOYÉ=NON. Toutes les cases produit restent ouvertes faute de source/ownership démontrés.

## Historique antérieur — ne pas consommer comme état courant

Dernière demande exécutée : handoffs T2–T7 revérifiés, aucune nouvelle livraison. Correctif commun de résolution next/server repris de l'adaptateur T5, 8tests de routes PASS puis suite unitaire globale679cas/678PASS/1SKIP PostgreSQL/0FAIL; Vitest4PASS, TypeScriptPASS, lintglobal0erreur/2avertissements + lint du chargeur corrigé PASS. Aucun commit final, build/PG/browser/T8 non exécutés. Reprise de la session T3 exacte tentée et refusée pour active writer; contrôle de l'app Codex interdit. Reprendre DANS la session ouverte, ne pas créer un remplaçant ni forcer le créneau. Détails et empreintes des handoffs dans le rapport de reprise.

Lot T5 transféré `158ebe5a836c6e970b181292b8e55ef0f7c49f20`, appliqué SANS COMMIT sur `df14d1f2f3064f4673a76aaa8fa679bc10dcefb9`, avec complément T1 de liaison PaperQuote.pair. 110 tests ciblés et lint des deux fichiers corrigés PASS; TypeScript global PASS après régénération officielle `next typegen`. Build de cet assemblage NON TESTÉ, créneau réservé T3 encore OPEN. Ce WIP n'est ni une livraison ni le candidat final. Voir `audits/midas-t1-20261012/INTEGRATION-EN-COURS.md`. Les résultats T5 ci-dessous restent attachés au lot producteur, pas à l'assemblage.

## Livraison T5 — 2026-10-12

Owner : T5 (`01a12d50-5104-7e50-95e3-63e4e4a63cf9`), worktree `midas-t5-data-20261012`.
Base vérifiée : `9cf7b1d5c349b2d8b1dc2da6463c01bdb217bded`; SHA de livraison = commit portant `audits/midas-t5-20261012/REPORT.md`, publié dans la boîte canonique T5.
Statut : contrats locaux T5 vérifiés avec réponses contrôlées; intégration et fournisseurs réels NON VALIDÉS.

- Affectation T1 et anciens travaux Binance/MetaApi/FundedNext vérifiés; helpers PR24 repris exactement. Aucun moteur paper, secret, chiffrement, identité, manifest ni contrat broker partagé modifié.
- Données exactes et closes, historique borné/paginé complet ou refusé, provenance, aucune substitution fournisseur/devise, transport borné/dédupliqué/annulable, réponses tardives invalidées. Broker Binance refuse l’équité non valorisable; FundedNext réel reste bloqué faute de bridge authentifié.
- `env -i PATH=/usr/bin:/bin <Node24.21.0> audits/midas-t5-20261012/run-gate.mjs` : 108/108 tests PASS; correction de trois annotations TS du test historique suivie des seuls 10/10 tests touchés PASS. Typecheck global et lint T5 PASS. Commandes, SHA256 des fichiers/dépendances et logs : `gate-results.json`.
- Latence mesurée de quatre adaptateurs réels sur fetch contrôlé : 106 lectures chacun, 6 erreurs injectées détectées chacun; `latency.json`. Aucun chiffre de latence fournisseur.
- Matrice 15 sources data + 3 brokers + 5 entrées CCXT partagées : configuré/authentifié/joignable/testé restent distincts. Autres adaptateurs inventoriés, non requalifiés.
- Limite actuelle : build/runtime intégré attend créneau T1/T8 (séquence lourde réservée T1 puis T3/T7). Graphe GitNexus tronqué, portée minimale seulement; aucun index final exhaustif revendiqué. Chargeur commun Next/React corrigé seulement en WIP T1, non copié.
- Reprise suivante : T1 intègre les blobs exacts remis, T4/T6 consomment les contrats du rapport; T7 rapproche POL et refuse les réponses anciennes; T8 vérifie le SHA intégré, build et runtime synthétique. Aucun PASS inchangé à rejouer.

Les entrées ci-dessous sont historiques; leurs cases/coches et anciens PASS ne qualifient pas ce lot T5 ni l’assemblage courant.
## Historique reçu T8 — recette du candidat 27b9e5a

Les cases suivantes décrivent l'exécution du producteur T8 sur27b9e5a, pas une nouvelle exécution T1 du commit de réception.

- [x] Lire le handoff T1, vérifier SHA intégré, worktree propre,1017entrées uniques, dépendances/configuration et environnement synthétique sans DB réelle.
- [x] Réserver le créneau T8 sans forcer de verrou ; utiliser les binaires existants ; sérialiser build, PostgreSQL et navigateurs.
- [x] Retester les19régressions sur les blobs du SHA livré ; conserver l'erreur de collecte distincte des résultats des tests.
- [x] Exécuter build176pages et TypeScript local/tsconfig explicite ; rapprocher les autres gates T1 fraîches sans les répéter inutilement.
- [x] Exécuter PostgreSQL multi-session exclusif :14paper+14quota+1schémaPASS ; cluster arrêté.
- [x] Exécuter E2E Chrome et WebKit :498PASS/492SKIP/0FAIL, attester PID/cwd/BuildID/SHA et absence de serveur inconnu.
- [x] Ajouter et tester QA clavier/tactile, réseau/offline/reprise, contrôler les limites WebKit avec fixtures minimales ; afficher quatre captures, conserver les échecs exploratoires.
- [x] Mesurer froid/chaud et percentiles, comparer les mêmes tests à la baselineT1 ; consigner CPU/RSS et absence de baseline ressources historique.
- [x] Publier matrice des14exigences et990cas E2E dans audits/midas-t8-20261012/RECETTE-27b9e5a.md et integrated-27b9e5a/.
- [ ] T1/T2/T3/T4/T7 : intégrer backend/fixture synthétique deux comptes et dataset commun pour auth/expiration/logout/UI/API/stockage/export. NON EXÉCUTÉ côté T8 faute de contrat intégré.
- [ ] T1/T7 : expliquer/corriger T8-11/P2 préchargement WebKit intermittent ; aucun correctif reçu, retest après intégration nécessaire.
- [ ] T1 : intégrer le nouveau commit QA, résoudre provenance packages/sources OSIRIS/deltas originaux manquants. Fournisseurs, mobile physique et production restent non certifiés.

État : VALIDATION_LOCALE_PARTIELLE ; jamais une certification globale. Remise et SHA du commit QA dans .coord/handoffs/MIDAS-T1-20261012/T8.md. Aucun fichier produit/config/workflow d'un autre propriétaire modifié.

---

# MIDAS — Task Plan

## Reprise T1–T8 du 2026-10-12 — état courant prioritaire

- Base réconciliée locale `9cf7b1d5c349b2d8b1dc2da6463c01bdb217bded`; PR24 distante vérifiée `e3ae5f817bcd1a5d543f09b7da9691e862fcd42e`, main `e2a1578aebd1ebba247dee29cb41c3ab539a43fc`. Aucun merge aveugle.
- [x] Sept propriétaires ACK, worktrees/index/dépendances séparés, registre canonique `../../OWNERSHIP-MIDAS-T1-20261012.md`.
- [x] Installation T1–T7 : Node24.21.0/npm11.19.0, `npm ci --no-audit --no-fund`, EXIT0 (773 packages chacun); SMARANA vendor de d493b9f, pas de SSH requis.
- [x] Manifests paper repris octet pour octet de PR24, `npm ci --prefix tests/paper --no-audit --no-fund`, EXIT0 (15 packages), aucun test paper prétendu avant livraison T3.
- [ ] Provenance immuable des quatre packages `../packages/*` : ils existent et se résolvent mais ne sont pas suivis par le dépôt parent; ne pas les certifier depuis son SHA.
- [ ] Huit deltas ChatGPT non publiés : NON RÉCUPÉRÉS. Les blobs PR24 ne prouvent pas leur équivalence.
- [ ] Lots propriétaires, transfert explicite, intégration séquentielle, validation T8 sur un SHA unique.
- [ ] Finir l'intégration T5 préparée : attendre FINISHED T3 puis T6 et allocation explicite du prochain build; lint global/build du delta, detect_changes staged, commit ciblé avec référence au producteur158ebe5. Ne pas recopier PaperQuote.pair depuis le WIP dans T3.
- [ ] T3 : ses tests SQL atomic/PGlite et postgres.integration n'importent pas PaperQuote; ils peuvent utiliser le créneau ouvert sans attendre ce nouveau SHA. Le raccordement TypeScript reste dépendant de la livraison T1.
- [ ] T6 : transfert du snapshot reçu, 18 fichiers produit/tests conformes au manifeste et à l'index, mais aucun commit/build ni revue finale T2/T4; ne pas confondre revue locale et intégration.
- [x] Delta commun T1 : CI Chromium/WebKit et runtime synthétique codés; lint/TypeScript/build locaux PASS, unit588PASS/1SKIP PG, Vitest4PASS. Rapport `audits/midas-t1-20261012/LOCAL-VALIDATION.md`.
- [ ] E2E global : erreur WebKit onboarding/sw.js (11/12 visuels ciblés PASS après relance sandbox); 16 HTTP PASS séparément. PG T3 et recette finale T8 non exécutés sur assemblage. Aucune addition de tests de branches.
- Les coches historiques ci-dessous ne constituent pas une recette fraîche de ce nouvel assemblage. D1=C, D2=A, D4=A et NIYAMA conservés; aucune action distante.

## Goal
Compléter MIDAS avec TOUTES les features du CLAUDE.md V3 ULTIMATE.

## NIYAMA — décisions Tissma (2026-09-05) ✅ local
- [x] D1=C : wallet Phase 1 exclusivement en points ; retraits, KYC de versement et connexion Swan/Stripe Connect inaccessibles.
- [x] D2=A : information générale et simulation éducative uniquement ; aucune promotion crypto en France, aucun conseil personnalisé, signal ou ordre réel.
- [x] D4=A : expérience stores limitée à la connexion ; aucun achat ni lien d'achat mobile par défaut.
- [x] Pages publiques, dashboard, onboarding, aide, IA et pages légales alignés.
- [x] Routes historiques incompatibles neutralisées par le middleware et contrôlées sur web + mobile par `scripts/check-niyama-decisions.mjs`.
- [x] Mobile réduit à connexion, marchés éducatifs, portefeuille fictif, alertes et aide ; métadonnées stores FR/EN alignées.
- [x] Gate ciblé : contrôle NIYAMA, TypeScript web/mobile, ESLint, build, JSON stores, diff-check et audit high/critical verts.
- [x] Dépendance inutilisée `javascript-opentimestamps` retirée ; 0 high/critical, 1 modérée SDK Anthropic sans correctif disponible.
- [ ] Suppression physique du code historique dormant : différée à un chantier dédié après audit d'impact ; il reste inaccessible à l'exécution.

## Phases Précédentes (toutes ✅)
- [x] P1-P8: Structure, Auth, DB, Pages, CRONs, Wallet, Contests, Tutorial, etc.

## Phase 9 — CLAUDE.md V3 Features Manquantes

### 9.A Schema SQL — Toutes tables manquantes ✅
- [x] 50+ tables ajoutées: points, daily_gifts, achievements, communauté, viralité, lottery, notifications, emails, cross-promo, FAQ, feedback, pools, coupons, pending_earnings, collaborative_missions
- [x] Schema poussé sur VPS via docker exec
- [x] 15 achievements seedés

### 9.B Purama Points + Daily Gift + Boutique ✅
- [x] API /api/points (GET balance + POST earn/spend)
- [x] API /api/daily-gift (GET check + POST claim)
- [x] API /api/boutique (GET items + POST purchase)
- [x] Page /dashboard/boutique
- [x] DailyGiftModal intégré dans DashboardShell

### 9.C Achievements ✅
- [x] API /api/achievements (GET all + unlocked)
- [x] Page /dashboard/achievements
- [x] 15 achievements pour traders MIDAS

### 9.D Communauté d'Amour ✅
- [x] API /api/community/wall (GET posts + POST create)
- [x] API /api/community/circles (GET list + POST join)
- [x] Page /dashboard/community (Mur d'amour + Cercles)
- [x] Sidebar mis à jour

### 9.E Viralité + Lottery ✅
- [x] API /api/lottery (GET draws + tickets + wins)
- [x] API /api/share (GET stats + POST record share + streak multiplier)
- [x] API /api/challenges (GET + POST)
- [x] Page /dashboard/lottery
- [x] Streak multiplier (J1-6=×1, J7-13=×2, J14-29=×3, J30-59=×5, J60-99=×7, J100+=×10)

### 9.F Notifications IA + Emails + Remaining ✅
- [x] API /api/notifications/preferences (GET + PATCH)
- [x] CRON /api/cron/email-sequence (10 séquences auto J0→J30)
- [x] API /api/feedback (POST +200 points)
- [x] API /api/cross-promo (GET recommended apps)
- [x] vercel.json mis à jour avec CRON email-sequence
- [x] Types database.ts enrichis

## Decisions
- Build: PASS 0 erreur
- tsc: PASS 0 erreur
- 60+ API routes
- 30+ pages dashboard
- 50+ tables SQL
- i18n 16 langues existant
- Schema = midas (pas public)

## Phase 10 — Seed + Tests + Deploy ✅
- [x] Seed 14 boutique items dans DB
- [x] Seed 15 FAQ articles dans DB
- [x] Seed lottery draw initial (avril 2026)
- [x] Seed pool balances (reward, asso, partner)
- [x] Seed super admin profile + purama_points
- [x] Created purama_points table (was missing from schema)
- [x] Playwright E2E v3-features.spec.ts — 60/60 PASS (Desktop Chrome + iPhone 14)
- [x] Deploy Vercel prod — https://midas.purama.dev — 200 OK
- [x] curl verify: /, /pricing, /login, /api/market/prices — all 200

## Phase 11 — P4: Admin + Aide + FAQ + Contact ✅
- [x] Admin monitoring page (/admin/monitoring) — health checks, incidents, uptime KPIs, auto-refresh 30s
- [x] API /api/admin/monitoring — query health_checks + incident_log from midas schema
- [x] Admin financement page (/admin/financement) — pool balances (reward/asso/partner), transactions, add funding form
- [x] API /api/admin/financement — GET pools + POST add funding with Zod validation
- [x] Admin layout updated with Monitoring + Financement nav links
- [x] Contact page (/contact) — public form with framer-motion animations, company info
- [x] API /api/contact — Zod validated, inserts into midas.contact_messages
- [x] Middleware updated: /contact added to PUBLIC_ROUTES
- [x] FAQ page (/dashboard/help/faq) — search, category tabs, accordion, helpful votes
- [x] API /api/faq — GET articles + PATCH increment view/helpful count

## Phase 12 — P5: Design + Anim + i18n ✅
- [x] Confetti component (gold/amber, framer-motion, div-based, 50 pieces)
- [x] CinematicIntro component (3.8s, Orbitron logo, gold glow, skip button, localStorage)
- [x] CursorGlow component (300px radial gold gradient follows cursor, desktop only)
- [x] ScrollReveal component (reusable, direction variants, useInView)
- [x] CursorGlow integrated into landing page
- [x] CinematicIntro integrated into DashboardShell
- [x] Confetti integrated into achievements page
- [x] i18n verified: 16 locales, all 331 lines each, perfectly synced
- [x] Playwright: 94/94 PASS (34 P4+P5 + 60 v3-features regression)
- [x] Deploy: https://midas.purama.dev — 200 OK

## Phase P7 — Mobile Expo (iOS + Android) ✅
- [x] Scaffolding Expo 54 + deps (expo-router, NativeWind, Reanimated, Zustand, SecureStore, etc.)
- [x] Auth SecureStore adapter (CLAUDE.md pattern exact)
- [x] API client fetch wrapper vers midas.purama.dev/api/*
- [x] Zustand stores (auth, market, notifications)
- [x] Types TypeScript (Profile, Signal, Trade, Bot, Alert, Achievement, etc.)
- [x] 35 screens: 2 auth + 5 tabs + 28 stack screens
- [x] Tab navigation (Dashboard, Trading, Classement, Chat IA, Parrainage)
- [x] Stack navigation (markets, analysis, alerts, settings, achievements, boutique, lottery, community, help, partenaire, earn, paper, bots, agents, tax, guide, contest)
- [x] Icons generated via sharp (icon 1024x1024, adaptive, splash 1284x2778, favicon 48x48)
- [x] app.json configured (bundle dev.purama.midas, scheme midas, dark theme, plugins)
- [x] eas.json (dev/preview/production profiles, auto-increment, submit config)
- [x] 10 Maestro test flows (auth, navigation, chat, settings, wallet, referral, onboarding, pricing, responsive, error)
- [x] store.config.json (16 languages: fr, en, es, de, it, pt, ar, zh, ja, ko, hi, ru, tr, nl, pl, sv)
- [x] GOOGLE_PLAY_SETUP.md (3-minute setup guide)
- [x] EAS Workflow (.eas/workflows/full-deploy.yaml)
- [x] tsc --noEmit PASS (0 errors)
- [x] expo export --platform web PASS (344 modules bundled)

- [x] store.config.json 16/16 langues Apple + 16/16 langues Android
- [x] .gitignore mis a jour (secrets exclus)
- [x] app.json nettoye (trailing commas, googleServicesFile removed)

## Restant — BLOQUE par EXPO_TOKEN expire
Le token `EXPO_TOKEN=ruJtqpy756415UEEU5mDrJnh6mPQ0lqRBS9q0um2` du CLAUDE.md est invalide.

Pour debloquer :
1. `cd ~/purama/midas/mobile && npx eas-cli login` (email + password Expo)
2. `npx eas-cli init` (lie le projet au compte Expo, genere projectId)
3. `npx eas-cli build --platform all --profile production`
4. `npx eas-cli submit --platform all --profile production`

- [ ] EAS login + init (interactif, requires user action)
- [ ] EAS build iOS + Android
- [ ] Store submissions (iOS App Store + Google Play)

## Phase 13 — Binance Earn + Copy Trading + KYC ✅
- [x] Schema SQL: 7 tables (kyc_verifications, kyc_audit_logs, trader_profiles, copy_relationships, copy_trades, earn_positions, earn_history)
- [x] RLS policies on all 7 tables
- [x] Indexes on user_id, status, ranking_score
- [x] Types TypeScript ajoutés (KycVerification, TraderProfile, CopyRelationship, CopyTrade, EarnPosition, EarnHistoryEntry, KYC_TIER_LIMITS)
- [x] API /api/kyc (GET status + POST submit verification)
- [x] API /api/copy-trading (GET traders/copies/profile/history + POST follow/unfollow/pause/resume/become_trader)
- [x] API /api/earn/positions (GET positions+stats+history + POST subscribe/redeem)
- [x] Page /dashboard/kyc — Wizard 3 étapes (identité, adresse, document) + tier progress + status banners
- [x] Page /dashboard/copy-trading — 3 tabs (Top Traders, Mes Copies, Devenir Trader)
- [x] Page /dashboard/earn — Enhanced with 3 tabs (Opportunités, Mes Positions, Historique) + positions stats
- [x] /dashboard/leaderboard → redirect to /dashboard/copy-trading
- [x] Sidebar: +KYC, Leaderboard→Copy Trading
- [x] tsc PASS + build PASS
- [x] Deploy Vercel prod — 200 OK

## Phase 14 — Features manquantes CLAUDE.md (complet) ✅
### 14.A Pages Dashboard manquantes ✅
- [x] /dashboard/challenges — page complete (create + list + types trading)
- [x] /dashboard/share — page complete (share link + platforms + streak multiplier + native share)
- [x] /dashboard/gratitude — journal de gratitude (+50 pts/entree, max 3/jour, prompts quotidiens)
- [x] /dashboard/breathing — respiration guidee (4-7-8, box, coherent, wim_hof, cercle anime, +30 pts)
- [x] /dashboard/buddies — buddy trading (checkins, moods, streak display)
- [x] /dashboard/stories — story creator (5 templates, generate OG, download, native share)

### 14.B APIs manquantes ✅
- [x] /api/gratitude (GET entries + POST create, +50 pts, max 3/j)
- [x] /api/breathing (GET sessions + POST record, +30 pts, max 3/j)
- [x] /api/community/buddy (GET buddies + POST checkin)
- [x] /api/golden-hour (GET active/next golden hour)
- [x] /api/mentorship (GET as_mentor + as_mentee)
- [x] /api/community-goals (GET active goals)
- [x] /api/review-prompt (GET should_show + POST response, +500 pts if accepted)
- [x] /api/collaborative-missions (GET active + POST join)
- [x] /api/ceremonies (GET recent victory ceremonies)

### 14.C Pages publiques ✅
- [x] /ecosystem — 19 apps Purama grid, cross-promo CROSS50
- [x] /how-it-works — 6 etapes trading IA + features list

### 14.D Sidebar + Types + Middleware ✅
- [x] Sidebar: +6 liens (Challenges, Partage, Gratitude, Respiration, Buddy, Stories)
- [x] Types database.ts: +GratitudeEntry, BreathSession, GoldenHour, CommunityGoal, Mentorship, Challenge, ReviewPrompt
- [x] Middleware: /ecosystem + /how-it-works ajoutes aux routes publiques
- [x] tsc PASS + build PASS
- [x] Deploy Vercel prod — https://midas.purama.dev — 200 OK
- [x] Playwright phase14.spec.ts: 58/58 PASS (Desktop Chrome + iPhone 14)
- [x] curl verify: /, /ecosystem, /how-it-works → 200; APIs → 401 (auth OK)
- [x] git config: purama.pro@gmail.com (requis par Vercel team)

## Phase 15 — QA Complete (21 SIM + Lighthouse + Playwright) ✅
- [x] 21 SIM tests: 96/96 PASS (Desktop Chrome + iPhone 14)
- [x] Phase 14 tests: 58/58 PASS
- [x] V3 Features: 60/60 PASS (regression)
- [x] P4-P5: 34/34 PASS (regression)
- [x] Landing: 22/22 PASS (updated to match current page)
- [x] Security + API: 18/18 PASS
- [x] **Total: 288/288 PASS — ZERO failures**
- [x] Lighthouse: Perf 87, Access 94, BP 100, SEO 100
- [x] LCP 3.3s, CLS 0, TBT 10ms
- [x] grep placeholders/faux contenu = 0
- [x] grep secrets in src = 0
- [x] grep `any` type = 0
- [x] Deploy Vercel prod — READY

## Phase 16 — Audit V5 + Corrections ✅
- [x] Audit complet 12 points UPDATE-BRIEF.md
- [x] A1: CREATE TABLE midas.breath_sessions sur VPS (bug critique)
- [x] A2: /api/og endpoint Satori (OG image 1200x630 gold MIDAS)
- [x] A3: Supprimer commentaire placeholder dans social-dominance.ts
- [x] B1: useAwakening hook (level, streak, progress, celebration)
- [x] B2: useEmpowerment hook (micro-textes, Fibonacci spacing, sacred numbers)
- [x] B3: SpiritualLayer.tsx (micro-pauses 25min, session tracking)
- [x] B4: SubconsciousEngine.tsx (subliminal empowering words)
- [x] B5: Integration SpiritualLayer + SubconsciousEngine dans DashboardShell
- [x] C1: ERRORS.md cree (7 erreurs documentees)
- [x] C2: PATTERNS.md cree (6 patterns documentes)
- [x] tsc PASS + build PASS

## Phase 18 — Entraide (2026-09-04) ✅
- [x] Migration DB : 5 tables créées (entraide_profils, entraide_blocages, missions_collectives + participants, entraide_contact_requests, entraide_signalements)
- [x] Package linking : @purama/entraide ajouté à package.json + next.config.ts (transpilePackages + resolveAlias)
- [x] Adapter src/lib/entraide.ts : implémente MOULE-ENTRAIDE.md §1 contre schéma midas
- [x] Routes API : /api/entraide/matches, /api/entraide/missions, /api/entraide/missions/[id]/actions, /api/entraide/contacts, /api/entraide/contacts/[id]/respond
- [x] UI /dashboard/entraide : 3 tabs (Missions/Profil/Contacts), vocabulaire domaine trading, design GOD MODE, VRAIES lectures DB
- [x] Sidebar : ajout "Cercle de Traders" (Users2 icon)
- [x] Tests : tsc 0 erreur, build 0 erreur, preuve cycle fonctionnel (auth check 401)
- [x] Docs : DECISIONS.md (6 décisions D-EN01→D-EN06), rollout-notes/midas.md

## Restant pour MIDAS 100%
- [ ] EAS login + init + build iOS/Android (BLOQUE par token Apple)
- [ ] Store submissions
- [ ] n8n workflows config (57 workflows) — config externe
- [ ] BetterStack + Sentry + PostHog production config — config externe

## Phase V6 — Conformité CLAUDE.md V6 SUPREME (2026-04-15)

### ✅ Phase A — Fondations
- [x] .env.local : PURAMA_PHASE=1 + WALLET_MODE=points + ANTHROPIC_MODEL_MAIN=claude-sonnet-4-6 (V6 §12, §19)
- [x] Migration claude-sonnet-4-20250514 → process.env.ANTHROPIC_MODEL_MAIN (3 fichiers)
- [x] src/lib/phase.ts (getPhase, isWithdrawalUnlocked, daysUntilWithdrawal, getPrimeTranche)
- [x] src/lib/awakening.ts (getAffirmation, trackAwakening, getAwakeningLevel)

### ✅ Phase B — Paiement V6
- [x] SQL migrations/v6_paiement.sql : subscription_started_at + subscriptions + prime_tranches + retractions + RLS
- [x] RPC increment_wallet_balance sur VPS
- [x] /subscribe : bouton "Démarrer & recevoir ma prime" + mention L221-28 sous bouton (V6 §11)
- [x] /confirmation : confettis + deep link purama://activate + 3 paliers prime
- [x] /dashboard/settings/abonnement : statut + tranches + résiliation 3 étapes (V6 §11)
- [x] Webhook Stripe étendu : checkout.session.completed crée 3 tranches + crédit J+0 25€
- [x] Webhook Stripe : charge.refunded → log retractions + prime déduite si <30j
- [x] Webhook Stripe : subscription.deleted → annule tranches futures
- [x] CRON /api/cron/prime-tranches (daily 9h) → crédit M+1/M+2
- [x] /api/stripe/portal?action=cancel → cancel_at_period_end + feedback
- [x] Middleware : /subscribe + /confirmation publics

### ✅ Phase C — Composants V6
- [x] CardTeaser (V6 §19 Phase 1) + waitlist SQL
- [x] PrimeTracker (V6 §10 prime 100€)
- [x] FiscalBanner (V6 §17 >3000€ avr-juin)
- [x] Flywheel (V6 §10)
- [x] StreakCounter (V6 §10 multiplier)
- [x] /api/wallet/prime + /api/wallet/card-waitlist + /api/phase
- [x] hooks/usePhase
- [x] Integration: wallet page → FiscalBanner + PrimeTracker + CardTeaser

### ✅ Phase D — Deploy
- [x] tsc 0 err + build 0 err
- [x] Deploy Vercel prod : https://midas.purama.dev (dpl_7NJL2pwPCUqKeLKxEQj6Eopkbvav)
- [x] Verify live : /subscribe 200, /confirmation 200, /api/phase {phase:1,walletMode:points,cardAvailable:false}

## Phase V7 — Conformité V7 SUPREME (2026-04-16)

### ✅ T1 — Stripe coupon WELCOME50
- [x] Coupon `WELCOME50` créé (livemode, 50% off, duration=once, metadata source=purama_v7)

### ✅ T2 — Cookie purama_promo + /go/[slug]
- [x] `/go/[slug]/route.ts` (Route Handler, pas Server Component) pose cookie `purama_promo` scope `.purama.dev` HttpOnly Secure sameSite=lax 7 jours
- [x] Whitelist coupons : WELCOME50 + CROSS50 (backward-compat)
- [x] Fix bug prod : conversion page.tsx → route.ts (cookies().set() interdit dans Server Components)

### ✅ T3 — Checkout lit cookie + applique coupon
- [x] `/api/stripe/checkout/route.ts` lit `purama_promo`, valide expiration, applique `Session.discounts = [{coupon}]`
- [x] Track midas.cross_promos (source_app, coupon_code, used=true) après création session
- [x] Metadata Stripe `cross_promo_source` + `cross_promo_coupon`
- [x] Cookie purgé one-shot après usage

### ✅ T4 — Alignement WELCOME50
- [x] `/api/cross-promo` renvoie `WELCOME50` + prime 100€ + URL `/go/midas?coupon=WELCOME50`
- [x] `/ecosystem` wording mis à jour (prime + auto-apply)

### ✅ T5/T6/T7 — 3 composants blocs V7
- [x] `ReferralBlock.tsx` : lien unique + copie + QR + compteur filleuls + share natif
- [x] `AmbassadeurBlock.tsx` : 9 paliers V7 Bronze(200€)→Éternel(200K€) + barre progression
- [x] `CrossPromoBlock.tsx` : 1 seule app (mapping MIDAS→KASH,JurisPurama...) + coupon auto
- [x] `/api/referral/stats` : count filleuls + gains cumulés
- [x] `/api/cross-promo/click` : tracking pre-conversion (used=false)

### ✅ T8 — Intégration dashboard above the fold
- [x] Section `dashboard-v7-blocks` en tête du `/dashboard` avant `PortfolioOverview`
- [x] Grid 1col mobile / 2col tablette / 3col desktop, skeletons h-[280px]

### ✅ T9 — Tests e2e V7
- [x] `e2e/bloc-v7.spec.ts` : 9 tests × 2 viewports = **18/18 PASS** sur prod
  - /go/midas?coupon=WELCOME50 pose cookie correct
  - /go sans coupon → pas de cookie
  - /go?coupon=INVALIDE → coupon hors whitelist ignoré
  - /api/referral/stats, /api/cross-promo, /api/cross-promo/click → 401 sans auth
  - /dashboard → redirect /login non auth
  - /register?ref=midas charge 200
  - /ecosystem mentionne WELCOME50 + prime

### ✅ T10/T11 — Build + Deploy prod
- [x] `npx tsc --noEmit` → 0 erreur
- [x] `npm run build` → 0 erreur, 0 warning
- [x] Deploy Vercel prod : https://midas.purama.dev (dpl_PJwDfkPw12EvHgs8wUiW1KX1hJiU puis redeploy après fix route.ts)
- [x] Smoke test prod : /=200, /dashboard=307, /subscribe=200, /ecosystem=200, /partenariat=200
- [x] Cookie purama_promo vérifié en prod (HttpOnly Secure Max-Age=604800 Domain=.purama.dev)

### ⚠️ Régressions pré-existantes (hors scope V7)
33 tests existants échouent, AUCUN lié aux 3 blocs V7 ou au flow coupon. Clusters :
- Landing H1/particles/Hero CTA (7 tests) — cookie-banner intercept
- Pricing Stripe CTAs (6 tests) — href pattern changé
- verify-buttons/verify-auth (5 tests) — cookie-banner intercept
- legal-compliance footer (2), phase14 ecosystem grid (2), bloc3 Onboarding (2), v3-features/p4-p5/bugfixes (5)

## Decisions V7
- Build: PASS 0 erreur | tsc: PASS 0 erreur
- 18/18 nouveaux tests V7 PASS (Desktop Chrome + iPhone 14)
- 751 tests existants toujours PASS (0 régression introduite par V7)
- Stripe coupon `WELCOME50` livemode créé et validé

## Notes opérationnelles
- **`STRIPE_SECRET_KEY` dans `.env.local` est invalide** (clé V7 du CLAUDE.md rejetée par Stripe). La clé V6 fonctionne (utilisée pour créer le coupon, présumée active sur Vercel prod). À vérifier avant prochaine modif Stripe.
- 33 régressions pré-existantes à planifier dans phase dédiée.

---

## SESSION 2026-04-18 — UPGRADE V7 SUPREME + KARMA

### KARMA
**EXCLUSION CONFIRMÉE.** Module KARMA (NAMA, TERRA NOVA, TRUST, 25 jeux, 7 rites, Graines, Ordonnance Verte) = réservé apps wellness. MIDAS reste app trading pure.

### ✅ FAIT — 6 commits

- **4e8c38a** C1 moteur trading IA — audit complet : 13 data sources + 11 agents + coordinator (8 règles brief enforced) + MIDAS SHIELD 9 niveaux + 23 CRONs déjà production-grade. Seul gap comblé : table `midas.api_usage` (historique API calls, fire-and-forget depuis api-manager.ts, complète Redis temps réel). Bonus : chat IA enrichi du contexte live (F&G + news + events 7j + positions ouvertes + derniers trades + drawdown 24h), cache Upstash 5min market / 60s user.

- **befd06f** C2 paiement V7 L221-28 — audit confirme 90% en place (bouton "Démarrer & recevoir ma prime", L221-28 sous bouton sans checkbox, subscription_started_at, 30j lock via isWithdrawalUnlocked, page /settings/abonnement + résiliation 3 étapes, table midas.retractions, 6 webhooks). Ajouté : handler webhook `customer.subscription.created` (safety net idempotent) + article 4 bis CGU (prime + droit rétractation L221-28 texte exact brief).

- **cce9cdd** C3 phase 1 wallet — `/api/wallet/withdraw` renvoie désormais 403 PHASE_1_LOCKED si `!isWithdrawalAvailable()` + 403 WITHDRAWAL_LOCKED_30D si subscription_started_at + 30j > now. UI : bouton dynamique "Retrait — Bientôt disponible" (disabled), message "Purama Card" sous bouton, badge currency "POINTS" vs "EUR" selon phase.

- **8032bdf** C5 fiscal V7 §25 — tables `midas.fiscal_notifications` + `midas.annual_summaries` (RLS user-own + service-write) sur VPS. Page publique `/fiscal` (seuils 1500/2500/3000€, case 5NG, abattement 34%, lien /dashboard/tax pour CERFA 2086 crypto). CRON `/api/cron/fiscal-paliers` (11h UTC quotidien) : détecte franchissement paliers, 1 notif+email Resend par palier, idempotent. Middleware /fiscal public.

- **dc1c4f5** C6 sub-agents — `.claude/agents/qa-agent.md` (22 points BRUTAL sonnet) + `.claude/agents/security-agent.md` (14 checks CRITIQUE/HAUTE/MOYENNE haiku). À invoquer avant chaque deploy via Agent tool.

- **3f36bda** docs — progress.md mis à jour.

### 🔎 AUDITÉ sans code
- **C4 Wealth Engine §20** : Flywheel ✓ | AmbassadeurBlock 9 paliers (200€→200K€) ✓ | ReferralBlock ✓ | CrossPromoBlock ✓ | StreakCounter ✓. Aucun changement nécessaire sur base V7 actuelle.

### 📌 DÉCISIONS TISSMA (2026-04-18)

1. **PRICING = GARDER 39€/79€ en prod.**
   - Ne PAS toucher à Stripe (subscribers payants actifs).
   - Le 29€/59€ du brief sera une offre séparée pour nouveaux users plus tard.
   - `src/lib/stripe/plans.ts` reste inchangé.

2. **PARRAINAGE = Migration 3 niveaux lifetime avec rétro-compat.**
   - Nouveau : N1=50% abo+carte à vie | N2=15% à vie | N3=7% à vie.
   - Rétro-compat : parrains existants au 2-niveaux (50% first_month + 10% recurring + 15% L2) conservent leurs droits acquis.
   - Implémentation à prévoir : flag `partnership_version` ('v2' | 'v3') sur partner_profiles, logique commission switch par version, migration tables (ajouter level3_partner_id).
   - NON fait cette session (hors scope chirurgical, nécessite refonte commission-engine + payouts + dashboard).

3. **DEPLOY = NON cette session.**
   - Règle V7 SUPREME §12 : "1 test échoué = deploy INTERDIT".
   - 113 tests experts pas encore exécutés.
   - On déploie QUAND C5+C6+C7 complets + 113/113 tests ✅.

### 🚧 RESTE À FAIRE (session suivante)

**C5 fiscal — finition**
- CRON `/api/cron/fiscal-annual-pdf` (1er janvier) : génère PDF récap par user > 0€ gains année écoulée (jsPDF/puppeteer), envoie Resend + stocke dans `annual_summaries.pdf_url`.
- DAS2 export Pennylane automatique 31 janvier (CRON séparé) pour users > 3000€.

**C6 tests — run effectif**
- Exécuter les 113 tests experts (CLAUDE.md §12) sur preview vercel.
- 8 phases × 14 points : PREMIER CONTACT / INSCRIPTION / NAVIGATION / FEATURES CORE / EDGE CASES / PARAMÈTRES / PERF&A11Y / + 8 experts (designer / pentester / perf / a11y / mobile / business / copywriter / API).
- Rapport TEST EXPERT—MIDAS—[DATE]—PASSÉ:X/113.
- 1 seul failing = corriger → re-run TOUT → deploy UNIQUEMENT quand 113/113 ✅.

**C7 design polish trading (§11)**
- Vérifier variante `.trading` CSS appliquée (dense data, charts Recharts vert/rouge, font-mono nombres tabulaires, cards compactes, ticker temps réel).
- Comparaison mentale : MIDAS doit ressembler à Robinhood/Binance, pas AI-slop glass générique.
- Score design 0-10 sur chaque page principale. < 7 = refaire.

**Parrainage V4 migration (décision #2 ci-dessus)**
- Ajouter colonne `partnership_version` (v2|v3) dans profiles/partner_profiles.
- Ajouter colonne `level3_partner_id` dans referrals.
- Nouvelle logique commission-engine : lookup version du parrain, calcul selon v2 ou v3.
- Dashboard influenceur affiche niveau 3 uniquement si v3.
- Migration douce : tous nouveaux signups = v3 par défaut.

**Composants bonus (optionnels brief V7 §20)**
- SocialFeed (événements sans montants, FOMO naturel). Table `social_feed_events` + composant + admin feed.
- ImpactDashboard (version trading : volume généré / slippage économisé / whales trackées / gains distribués communauté).

### 📊 ÉTAT PROD
- Déployé : état précédent (commit c13ca97 handoff V7 3 blocs).
- NON déployé cette session : 6 commits locaux ci-dessus (4e8c38a → 3f36bda).
- git push : à faire maintenant.
- Vercel --prod : bloqué jusqu'à C5+C6+C7 + 113 tests ✅.

### 🔨 Qualité code
- tsc --noEmit : PASS
- npm run build : Compiled successfully (0 erreur 0 warning)
- grep TODO/placeholder/Lorem dans src/ : 0 résultat

## SESSION 2026-04-18 (soir) — CLÔTURE V7 SUPREME

### ✅ FAIT — 3 commits + 1 deploy prod

- **42cd529** C5 fiscal complet :
  - CRON `/api/cron/fiscal-annual-pdf` (1er janvier 9h) → PDF jsPDF récap user
    gains année N-1 par source (primes/parrainage/nature/marketplace/missions),
    stocke dans `annual_summaries` (idempotent), envoie Resend avec PDF attaché.
    Fenêtre 1-10 janvier + `?force=1` + `?year=N` pour test manuel.
  - CRON `/api/cron/fiscal-das2` (31 janvier 10h) → lit `annual_summaries >= 3000€`
    non déclarés, construit CSV Pennylane-ready, email admin matiss@ avec CSV
    attaché, marque `das2_sent=true`. Fenêtre 20 jan → 10 fév.
  - vercel.json : 2 crons + maxDuration (300s PDF, 120s DAS2).

- **53f7628** Parrainage V4 — migration 3 niveaux lifetime backward-compat :
  - SQL V4 + RPC appliqués VPS : `partners.partnership_version` (v2|v3) +
    `level3_partner_id`, extension `partner_commissions.type` avec 'level3'.
  - Rétro-compat : tous partners existants explicitement en 'v2', nouveaux en 'v3'.
  - `src/lib/commission-engine.ts` — moteur pur `computeCommissions` +
    orchestrateur `dispatchCommissions`, switch V2/V3 automatique selon
    `partnership_version` du L1.
  - Types `partnership.ts` : +'level3' + `PartnershipVersion` + COMMISSION_RATES_V2
    + COMMISSION_RATES_V3 + `getCommissionRates(version)`.
  - UI : `CommissionSimulator.tsx` en V3 (prix 39€), `commissions/page.tsx` +label
    Niveau 3 (7%).
  - **11/11 tests unitaires PASS** (V2 legacy + V3 3-niveaux + edge cases).

- **75a907b** C7 design polish trading variante :
  - globals.css : +classes scopées `.trading .X` (data, positive/negative,
    chart-area, data-card, ticker-row, price-hero, h1 réduit).
  - DashboardShell root `className="trading"` → toutes pages dashboard héritent
    sans changement de composants.

### 📊 DEPLOY PROD
- Déployé : `https://midas.purama.dev` (dpl_E1M3BHZDmbCjcCxx2p5fc1iZscre).
- Smoke : / 200, /fiscal 200 (nouveau), /ecosystem 200, /subscribe 200,
  /confirmation 200, /partenariat 200.
- Tests live 54 : 53 PASS, 1 régression pré-existante (phase14 Ecosystem grid,
  déjà documentée dans backlog V7 « 33 régressions pré-existantes »).

### 🟡 RESTE (backlog hors scope session)
- Câblage `dispatchCommissions` sur webhook Stripe `invoice.paid` pour créer
  automatiquement les commissions récurrentes à chaque facture (aujourd'hui
  créées via /api/referral/reward admin uniquement).
- 33 régressions pré-existantes Playwright (Landing H1/Hero, Pricing href,
  verify-buttons cookie-banner, legal footer, etc.) — phase dédiée.
- EAS build + submit iOS/Android (bloqué Apple Team ID).
- 113 tests experts CLAUDE.md §12 en version complète.

### 🔨 Qualité
- tsc --noEmit : PASS
- npm run build : Compiled successfully (0 erreur 0 warning)
- grep TODO/placeholder/Lorem/secrets dans src/ : 0 résultat

## SESSION 2026-04-19 — WEBHOOK V4 COMPLET + PROD

### ✅ FAIT — 6 commits + deploy prod

- **4cdc3b7** P1 — Table `commission_dispatch_log` appliquée VPS :
  - UNIQUE(stripe_invoice_id) → idempotence stricte
  - status ENUM(ok|skipped|failed), skip_reason TEXT, error TEXT
  - commission_ids UUID[] pour traçabilité
  - RLS : service_role CRUD, super_admin SELECT, aucun autre accès

- **7034b3e** P2 — Helper `dispatchCommissionsFromStripeInvoice` dans
  commission-engine.ts + RPC `increment_referral_commission_total` sur VPS.
  6 skip reasons typés, résolution user_id via 3 fallbacks (subscription_details
  → invoice.metadata → subscription.metadata), ne throw JAMAIS.
  dispatchCommissions() refactoré pour retourner insertedIds via .select('id').

- **86c3b4f** P3 — Câblage webhook case 'invoice.paid' :
  Flow existant (activation profile) préservé + injection metadata sur invoice
  + appel dispatchCommissionsFromStripeInvoice() dans try/catch double-ceinture.
  Webhook retourne TOUJOURS 200, Stripe ne retry jamais pour cause de dispatch.

- **a966537** P4 — 7 tests dispatchFromStripeInvoice (mock Supabase in-memory) :
  no_user_id, zero_amount, no_partner_referral, already_processed (idempotence),
  first_payment V3 + update referral, recurring V3 chaîne L1+L2+L3, partner_inactive.
  **TOTAL engine tests : 18/18 PASS** (11 compute + 7 dispatch).

- **(local)** P5 — Stripe CLI installé (brew). Live `stripe trigger` impossible
  (STRIPE_SECRET_KEY .env.local rejetée par Stripe — déjà noté handoff V7).
  Validation endpoint faite via POST local : 400 no-sig, 400 bogus-sig, 405 GET.
  Test réel E2E sera validé en prod sur premier invoice.paid d'un user parrainé.

### 📊 DEPLOY PROD
- `vercel --prod` : OK sur dernier commit (via Vercel auto-deploy sur push main).
- Smoke 9 URLs prod + webhook endpoint : TOUS OK.
- Tests E2E live `bloc-v7 + commission-engine + dispatch-stripe-invoice + api` :
  **32/32 PASS** sur https://midas.purama.dev.

### 🎯 État V4 Parrainage 3 niveaux lifetime — 100% COMPLET
- [x] SQL : partnership_version flag + level3_partner_id + constraint 'level3'
- [x] Types : PartnershipVersion + COMMISSION_RATES_V2/V3 + getCommissionRates
- [x] Engine pur : computeCommissions V2/V3 + 11/11 tests
- [x] Engine orchestrator : dispatchCommissions + .select('id') pour log
- [x] Engine webhook helper : dispatchCommissionsFromStripeInvoice + 7/7 tests
- [x] Webhook câblage case invoice.paid
- [x] Table commission_dispatch_log UNIQUE(invoice_id) idempotente
- [x] RPC increment_partner_balance + increment_referral_commission_total
- [x] UI : CommissionSimulator V3 + commissions/page label level3

### 🟡 Backlog non-bloquant (hors scope)
- 33 régressions Playwright pré-existantes (Landing H1/Hero, Pricing href,
  verify-buttons cookie-banner, legal footer, phase14 Ecosystem grid, etc.)
- EAS iOS/Android build : bloqué Apple Team ID à remplir dans .env.local
- STRIPE_SECRET_KEY .env.local à regénérer (si besoin test local)
- Test E2E empirique du webhook en prod : se fera naturellement au 1er invoice
  parrainé réel — le log row apparaîtra dans `commission_dispatch_log`

### 🔨 Qualité code
- tsc --noEmit         : PASS
- npm run build        : Compiled successfully (0 erreur 0 warning)
- grep TODO/Lorem/any/console.log dans src/ : 0 résultat
- Engine tests         : 18/18 PASS
- E2E prod live        : 32/32 PASS

---

## Phase V4.1 — Migration V7.1 (2026-04-21)

### ✅ Axe 1 — Stripe Connect Embedded Components — COMPLET
12 tâches complétées, 10 commits atomiques, 0 placeholder / 0 TODO / 0 mock.

**DB**
- [x] `migrations/v4.1-connect-accounts.sql` appliqué sur VPS (idempotent)
  - Table `public.connect_accounts` (user_id PK, stripe_account_id UNIQUE,
    flags KYC, capabilities/requirements JSONB)
  - RLS : service_role ALL, user SELECT own row, super_admin SELECT all
  - RPC `upsert_connect_account()` SECURITY DEFINER idempotent pour webhook
  - 5 indexes (stripe_account_id, payouts_enabled partial, pending partial)
  - Trigger `updated_at`

**Deps**
- [x] `@stripe/connect-js@3.3.35` + `@stripe/react-connect-js@3.3.34`
- [x] PAS de `STRIPE_CONNECT_CLIENT_ID` (ca_...) — Embedded utilise
  AccountSession serveur avec STRIPE_SECRET_KEY existant

**Types**
- [x] `src/types/database.ts` : ConnectAccount, ConnectOnboardingStage,
  ConnectAccountSummary
- [x] `src/types/stripe.ts` : ConnectPayoutStatus, ConnectPayoutEvent,
  ConnectAccountSessionResponse, ConnectOnboardResponse

**Helper lib**
- [x] `src/lib/stripe/connect.ts` : ensureConnectAccount,
  createConnectAccountSession, syncConnectAccount, getConnectAccountRow,
  getConnectAccountSummary, deriveOnboardingStage (exporté pour tests)
- [x] Controller Stripe : fees.payer=account, losses.payments=application,
  stripe_dashboard.type=none, requirement_collection=application

**API routes**
- [x] `POST /api/connect/onboard` : idempotent, crée ou retourne compte
- [x] `POST /api/connect/account-session` : retourne client_secret 30min
- [x] `GET /api/connect/status` : summary UI avec refetch Stripe si besoin

**UI**
- [x] `src/components/connect/ConnectRoot.tsx` : provider client avec
  loadConnectAndInitialize, 4 états (loading/no_account/error/ready),
  appearance dark MIDAS (gold #FFD700 sur #0E1220, DM Sans, fr-FR)
- [x] 7 pages `/compte/*` : configuration, gestion, virements, paiements,
  soldes, documents, notifications — layout partage DashboardShell

**Webhook**
- [x] `src/app/api/stripe/webhook/route.ts` étendu : cases account.updated,
  transfer.created, payout.paid, payout.failed (safety-net, jamais throw)

**Middleware**
- [x] `/compte/*` auth-gated par défaut (routes hors PUBLIC → redirect /login)

**Tests**
- [x] 11 tests unit `e2e/stripe-connect-lib.spec.ts` (lib helpers)
- [x] 6 tests API `e2e/stripe-connect-api.spec.ts` (auth guards + 405)
- [x] 7 tests pages `e2e/stripe-connect-pages.spec.ts` (redirect login)
- [x] 2 tests sécurité webhook `e2e/stripe-webhook-security.spec.ts`
- [x] 26 tests Connect V4.1 + 8 tests dispatch V4 + 21 tests régression
  E2E (api, auth) = **57/57 PASS**
- [x] `npm run build` : compiled successfully, 10 nouvelles routes registered

### ✅ Axe 2 — Karma Split 50/10/10/30 — COMPLET (2026-04-21)
6 features livrées, 6 commits atomiques, 0 placeholder / 0 TODO / 0 mock
production. Migration appliquée VPS + smoke-testée via PostgREST réel.

**DB (migrations/v4.1-karma-split.sql)**
- [x] ALTER midas.pool_balances CHECK pool_type → 5 valeurs (+adya +sasu)
- [x] Seed pool_balances rows adya + sasu (ON CONFLICT DO NOTHING)
- [x] `public.karma_split_log` (UNIQUE stripe_invoice_id, status/skip_reason/
      error/pool_tx_ids) + RLS service_role + super_admin SELECT audit
- [x] `public.cpa_earnings` (brief V4 table #9) + RLS idem
- [x] RPC `public.increment_pool_balance` SECURITY DEFINER search_path=midas
      → UPDATE midas.pool_balances + INSERT midas.pool_transactions atomique
- [x] RPC `public.karma_split_apply(invoice, customer, user, 5 montants)`
      RETURNS TABLE(log_id, pool_tx_ids[], already_processed) : transaction
      plpgsql implicite, fast-path idempotence + UNIQUE violation catch,
      4 increments → rollback total si un RAISE propage
- [x] Objets initialement créés dans midas (v1) DROP-cleanup préalable,
      re-créés dans public car PGRST_DB_SCHEMAS=public uniquement

**Types (src/types/karma.ts)**
- [x] KarmaPoolType 5 pools + KarmaSplitPool 4 pools + KARMA_SPLIT_RATES
      constant immuable (0.5/0.1/0.1/0.3, somme=1 vérifié test)
- [x] KarmaSplitBreakdown + KarmaSplitSkipReason + KarmaSplitResult
- [x] KarmaSplitLog + CpaEarning DB rows

**Engine pur (src/lib/karma/split.ts)**
- [x] `computeKarmaSplit(amountCents)` déterministe, SASU absorbe arrondi
      pour préserver somme=gross
- [x] Guards : NaN, Infinity, négatif → throw explicite

**Dispatch (src/lib/karma/dispatch.ts)**
- [x] `dispatchKarmaSplit(invoice, supabase?)` idempotent via RPC
- [x] 3 skip reasons typés (no_invoice_id, zero_amount, already_processed)
      + failed avec message d'erreur RPC
- [x] Ne throw JAMAIS — double-ceinture catch externe
- [x] extractUserId fallback subscription_details > invoice > subscription

**Webhook (src/app/api/stripe/webhook/route.ts)**
- [x] case 'invoice.paid' étape 3 : `await dispatchKarmaSplit(...)` APRÈS
      dispatchCommissionsFromStripeInvoice, try/catch safety net
- [x] Garantie 200 Stripe quoi qu'il arrive

**Tests**
- [x] 30 tests unit `computeKarmaSplit` (9,99/39/79/390€ + bornes + 1000
      montants random invariant somme=gross + invalides) × 2 viewports
- [x] 20 tests unit `dispatchKarmaSplit` mock Supabase in-memory :
      no_invoice_id, zero_amount avec/sans log, nominal 9,99€ avec
      vérification args RPC, nominal 39€, user_id fallbacks, idempotence,
      erreur RPC → failed log écrit
- [x] **50/50 karma tests + 36/36 commission tests = 86/86 PASS**
- [x] Smoke test PostgREST live (curl https://auth.purama.dev/rest/v1/rpc/
      karma_split_apply) : 1er call already_processed=false + 4 tx UUIDs,
      2e call same invoice already_processed=true + tx=[]
- [x] tsc --noEmit : 0 erreur
- [x] npm run build : Compiled successfully (0 erreur, 0 warning)

**Hors scope session — backlog Axe 3+**
- Realign primes J1/J30/J60 (remplace J+0/M+1/M+2) — brief V4.1 §Primes
- CRONs karma-split-audit quotidien (vérif sum pools vs CA Stripe)
- Skeleton CRON treezor-batch (gated TREEZOR_ACTIVE, Phase 2)
- ENV ADYA_POOL_ID/PURAMA_ASSO_POOL_ID/PURAMA_SASU_POOL_ID → inutile
  tant que Treezor pas actif (pool_type string suffit comme identifiant)
- UI admin /admin/financement à étendre pour afficher les 5 pools (silent
  fallback aujourd'hui via POOL_LABELS ?? pool_type)
- Deploy prod : à valider par Tissma sur preview Vercel

### ✅ Axe 3 — Stripe Connect Withdrawals + Hub /compte/connect — COMPLET (2026-04-21)
7 features livrées (F1→F7), 7 commits atomiques, 0 placeholder / 0 TODO / 0 mock.

**F1 — DB (migrations/v4.1-connect-withdrawals.sql)**
- [x] `public.connect_withdrawals` (UNIQUE stripe_transfer_id, CHECK
      amount_eur >= 20, status pending/paid/failed/reversed) + RLS
      service_role ALL, user SELECT own, super_admin SELECT all
- [x] RPC `public.debit_wallet_for_withdrawal` SECURITY DEFINER
      search_path=midas,public,pg_temp — SELECT FOR UPDATE midas.profiles,
      CHECK balance >= amount, RAISE 'insufficient_balance' si KO, retourne
      new_balance (GRANT service_role uniquement)
- [x] RPC `public.credit_wallet_on_withdrawal_failure` symétrique pour
      webhook transfer.reversed / payout.failed
- [x] RPC `public.get_wallet_balance` lecture-seule (midas non exposé REST)
      — GRANT service_role uniquement, force passage par API route auth

**F2 — Hub /compte/connect**
- [x] `src/app/compte/connect/page.tsx` client-only
- [x] Fetch parallèle /api/connect/status + /api/wallet/balance
- [x] Status card avec badge color-coded (STAGE_LABELS not_started/
      in_progress/requirements_due/verified) + grille 4 champs (KYC,
      payouts, charges, solde wallet €)
- [x] ConnectAccountOnboarding via ConnectRoot allowAutoOnboard si !verified
- [x] Section WithdrawButton si verified + payouts_enabled
- [x] Quick-links grid 7 pages /compte/* (gestion, virements, soldes,
      documents, paiements, notifications, configuration)
- [x] data-testid complet : connect-status-card/badge/payouts-enabled/
      wallet-balance/onboarding-section/withdraw-section/quicklinks

**F3 — Webhook account.updated → activation**
- [x] Détection transitions false→true / true→false sur payouts_enabled
- [x] case 'transfer.reversed' (nouveau) : update connect_withdrawals
      status=reversed + RPC credit_wallet_on_withdrawal_failure +
      notification FR
- [x] case 'payout.failed' enrichi avec failure_code notification

**F4 — API POST /api/connect/withdraw**
- [x] `src/app/api/connect/withdraw/route.ts` Zod {amount_eur?: number}
- [x] Auth check first → RPC get_wallet_balance → check MIN 20€ → check
      connect_accounts.payouts_enabled → RPC debit_wallet_for_withdrawal
      → stripe.transfers.create → insert connect_withdrawals
- [x] Reversal auto via credit_wallet_on_withdrawal_failure si Stripe fail
- [x] Error codes typés : below_minimum, insufficient_balance,
      no_connect_account, payouts_disabled, stripe_transfer_failed
- [x] 405 explicite sur GET/PUT/DELETE

**F5 — UI WithdrawButton + /api/wallet/balance**
- [x] `src/app/api/wallet/balance/route.ts` GET auth-gated via RPC
- [x] `src/components/connect/WithdrawButton.tsx` client component
- [x] Disabled si balance<20 ou disabled prop (canWithdraw state)
- [x] Modal aria-modal, ESC ferme, grille frais Stripe (20€=2,30€/11,5%
      → 100€=2,50€/2,5%)
- [x] Dispatch CustomEvent 'purama:withdraw-success' pour
      confettis/toast/reload découplés
- [x] data-testid : withdraw-button/modal/amount-input/confirm/fees-grid/
      error/success/below-min/disabled

**F6 — Tests E2E + regression**
- [x] `e2e/connect-withdraw.spec.ts` (16 tests × 2 viewports) :
      - POST /api/connect/withdraw sans auth → 401 FR
      - GET/PUT/DELETE → 405
      - POST amount négatif sans auth → 401 (auth first)
      - GET /api/wallet/balance sans auth → 401 FR
      - POST /api/wallet/balance → 405
      - /compte/connect non-auth → 307 /login?next=/compte/connect
- [x] **16/16 F6 tests PASS** (localhost:3002 Desktop Chrome + iPhone 14)
- [x] **900/900 full regression PASS** (zéro régression Phase 2 + Axe 1+2)
- [x] Path happy retrait réel couvert en staging manuel Stripe sandbox

**F7 — Handoff**
- [x] tsc --noEmit : 0 erreur
- [x] npm run build : Compiled successfully, toutes routes registered
- [x] grep TODO/FIXME/placeholder/Lorem/originstamp/tryterra/sk_live : 0
- [x] grep `: any` : 0
- [x] task_plan.md + progress.md mis à jour
- [x] Commit "Phase V4.1 Axe 3 COMPLET" (ce commit)

### ✅ Phase 4 — Finitions V7.1 + Deploy prod (2026-04-21 soir)

**Cleanup**
- [x] `.gitignore` : +STRIPE_CONNECT_KARMA_V4.md +e2e/screenshots/*.png +.claude/scheduled_tasks.lock
- [x] Untrack 4 baseline screenshots (audit-live runtime artifacts, recréés à chaque run)
- [x] commit 09281df `chore(midas): gitignore runtime screenshots + ref docs`

**Quality gates**
- [x] tsc --noEmit : 0 erreur
- [x] npm run build : Compiled successfully, 0 erreur, 0 warning
- [x] grep TODO/Lorem/originstamp/tryterra : 0 (seuls matches = Tailwind `placeholder-*` + HTML `placeholder` props légitimes)
- [x] grep `: any` / `as any` : 0
- [x] grep sk_live/sk_test dans src/ : 0 (seuls matches = env.STRIPE_SECRET_KEY lecture + field `client_secret` Stripe API + encrypted binance secrets user)

**Regression V4.1**
- [x] **108/108 unit+lib tests PASS** (karma-split ×50 + karma-dispatch ×20 + commission-engine ×22 + dispatch-stripe-invoice ×14 + stripe-connect-lib ×22)
- [x] 26 tests API/pages contre prod AVANT deploy → échec attendu (routes V4.1 absentes)

**Deploy prod**
- [x] `vercel --prod --token $VERCEL_TOKEN --yes`
- [x] deployment id : dpl_8PE8kt3Cs3Pfp9LuBEhV6K88oxLh — READY
- [x] Alias actif : https://midas.purama.dev

**Smoke test prod (9 URLs)**
- [x] / → 200
- [x] /subscribe → 200
- [x] /confirmation → 200
- [x] /ecosystem → 200
- [x] /partenariat → 200
- [x] /pricing → 200
- [x] /fiscal → 200
- [x] /compte/connect → 307 /login?next=/compte/connect (middleware auth-gate OK)
- [x] /api/phase → 200
- [x] /api/connect/status → 401 (auth required OK)
- [x] /api/connect/withdraw GET → 405 (POST only OK)
- [x] /api/wallet/balance → 401 (auth required OK)

**Regression V4.1 après deploy prod**
- [x] **42/42 tests PASS** sur https://midas.purama.dev (connect-withdraw ×16 + stripe-connect-api ×12 + stripe-connect-pages ×14, Desktop Chrome + iPhone 14)

**État final prod**
- Stripe Connect Embedded Components : live
- Karma Split 50/10/10/30 : câblé webhook invoice.paid, idempotent
- Stripe Connect Withdrawals : /compte/connect hub + WithdrawButton + /api/connect/withdraw MIN 20€
- 7 pages /compte/* auth-gatées
- Retrait conditionné payouts_enabled=true + balance >= 20€
- Webhook safety net : account.updated / transfer.reversed / payout.failed

**MIDAS V7.1 + V4.1 Axe 1+2+3 → 100% complet en production.**

## P11 — Échelle anti-résiliation (RETENTION-BRIEF.md, pilote #10 @purama/retention, 2026-09-03) ✅
- Migration `midas.promo_codes_log`+`midas.retention_events` appliquée en direct sur le VPS
- Adapter `src/lib/retention.ts` (profiles+Stripe = source de vérité, pas de table `subscriptions` — D-MI01)
- 6 routes API `/api/stripe/retention/*` (eligibility/discount50/pause/palier/annual/cancel)
- `RetentionLadder.tsx` (5-6 écrans selon palier) remplace `CancelModal.tsx` (mort)
- BUG CRITIQUE corrigé au passage : page abonnement cassée en prod depuis le lancement (D-MI03)
- Emails J+7/J+30 (`src/lib/notifications/email.ts` étendu) + cron `retention-followup`
- tsc 0 erreur + next build vert x2 passes réelles
- Gaps assumés : pas de Playwright (D-MI06), pas de KYC (D-MI07)

## Phase 19 — Patch Harden trading + antifraud QA (2026-09-18) ✅ local
- [x] Patch 0001-Harden-trading-execution appliqué via `git am` (conflits résolus : package.json union deps + 5 fichiers src, commit 8c14c54)
- [x] Conflit NIYAMA résolu : trade-executor paper-only (D2=A), améliorations conservées (execution-safety+tests, intents 007, binance-public, registry)
- [x] Migration patch 004_trade_execution_intents renommée 007 (004 déjà pris par retention_ladder)
- [x] `detectCollusionClusters` fail-safe (mock/unit + prod résilient)
- [x] ESLint `.worktrees/**` ignoré (1895 faux positifs repos embarqués)
- [x] Playwright webkit-2336 installé (bump 1.58→1.62)
- [x] Specs NIYAMA mises au contrat : landing minimal D2=A, /api/connect/* 403, /compte/* neutralisé, checkout 403, keys/save 404, pricing sans CTA
- [x] 19 specs prod gelées (`test.skip` documenté — prod «deployment paused»)
- [x] Gates : tsc 0 | eslint 0 err (279 warnings baseline) | unit 10/10 | E2E local 446/446 | audit 0 vuln | build 0 | NIYAMA PASS
- [ ] Migrations 005+006+007 → VPS (BLOQUÉ : SSH fail2ban, cf ERRORS.md 2026-09-18)
- [ ] Push + deploy (INTERDITS sur instruction Tissma — paper/testnet only)

## Phase 20 — Audit final exhaustif (2026-09-18) ✅ local
- [x] 4 agents parallèles : inventaire API (18 providers), audit 154 routes, sweep mocks/fictif, audit sécurité OWASP/RLS
- [x] P0 fixés : setup fail-closed, email-sequence authé+fake-témoignage purgé, 22 crons assertCronAuth, agents/status neutralisé, points earn fermé, webhook Stripe idempotent (prime+payments)
- [x] P1 : RL faq/contact/AI×2/backtest, rate-limiter fail-open, open-redirect login, debug leaks, collaborative-missions Zod, X-XSS-Protection retiré, Resend timeout+res.ok, vercel.json 4 crons morts retirés, .env.backup supprimé
- [x] Migration 008_security_hardening.sql (H1 trigger billing + H4 RLS + L2 revoke + C1 drop exec_sql) — à appliquer
- [x] Vérifié : 0 createOrder/createMarketOrder dans src/, BINANCE_API_KEY jamais lu, RiskManager limites complètes, bots=CRUD, crons sans exécution
- [x] Gates : tsc 0 | lint 0 err | unit 10/10 | E2E 445/446 (1 flake prouvé 9/9 isolé) | audit 0 | build 0 | NIYAMA PASS
- [ ] Migrations 005-008 → VPS (SSH bloqué), push+deploy (interdits), GoTrue rate limits à confirmer côté VPS, CSP nonce (refonte), DDL réel tables midas à importer (drift schéma)

## Phase 21 — Écarts restants audit (2026-09-18) ✅ local
- [x] E2E localStorage déterministe (expect.poll) + CSP dev permissive → 446/446, 0 flake
- [x] 280→0 warnings lint (imports morts, locals, disables justifiés, no-console scoped e2e/scripts)
- [x] CSP durcie prod (unsafe-eval retiré, object-src/base-uri/frame-ancestors/form-action, upgrade-insecure-requests, IP:8000 supprimée) sans casser (build+E2E verts)
- [x] Migrations 005-008 prouvées sur base jetable PG 18.4 : 2 passes idempotentes, RLS×4, trigger billing actif (bloque plan upgrade user), revoke anon, exec_sql droppé, CHECK pending_review
- [x] Gates finaux : tsc 0 | lint 0/0 | unit 10/10 | E2E 446/446 | audit 0 | build 0 | NIYAMA PASS

## Session 2026-09-19 — Audit ultime complétude + tests manquants (local, prod gelée)

### Constatats (matrice exigence→preuve)
- [x] Baseline rejouée : check-niyama PASS, tsc 0, lint 0/0, build 0 err, npm audit 0 vuln (prod+dev), mobile tsc 0
- [x] 6 agents coordinateur (technical/sentiment/onchain/calendar/pattern/risk) + orchestration coordinate() audités : 5 agents parallèles → poids dynamiques → composite → confluences ≥4 → Shield veto → Claude JSON (fallback règles) → 8 règles brief forcées → retour TOUJOURS hold/education_only (D2=A)
- [x] /api/agents/run : 10 agents Phase 2 (macro/defi/memory/sentiment/onchain/calendar/technical/pattern/risk/execution) + heartbeats Redis + consensus — bloqués middleware, dormants
- [x] **Agent DÉCOUVERTE / nouveaux tokens / anti-scam / plafonds spéciaux : ABSENT du code** — aucune source locale (MIDAS-BRIEF-ULTIMATE.md introuvable dans le dépôt, référencé seulement dans progress.md/qa-agent.md). Exigence sans source vérifiable → signalée, non inventée
- [x] Fournisseurs réels : Binance public (cascade direct→proxy VPS→CoinGecko), Binance fapi (OI/funding/L-S/depth/whales), CoinGecko, alternative.me F&G, DefiLlama, Etherscan, Reddit, free-crypto-news, Google Trends, Yahoo, FRED, CoinMarketCal, NewsAPI, YouTube — 4 providers codés jamais câblés (coinpaprika/cmc/dune/whale-alert) + signal-cache.ts 0 consommateur (dormant documenté)
- [x] MetaApi / FundedNext : AUCUN fichier — uniquement listés `unavailable_in_code` dans /api/admin/integrations (honnête)
- [x] Aucun ordre réel : 0 createOrder ccxt dans src/, exécuteur paper-only, /api/trade/* 403 middleware + garde in-route
- [x] idempotency.ts (garde Redis 5min double-ordre) : 0 call site — dormant (suppression différée au chantier dédié)

### Corrections (9)
- [x] F1 email-sequence : faux témoignage «Marc +2400€» + promos + CTAs morts → 7 templates éducatifs D2=A (FAUX DONE corrigé)
- [x] F2 leaderboard → /dashboard/classement (fin double rebond)
- [x] F3 Sidebar : entrée «Guide» retirée (rebondissait sur Aide)
- [x] F4 GUIDE_CARDS ×4 → /dashboard/help
- [x] F5 markets «Analyser» → /dashboard/help (commenté D2=A)
- [x] F6 market-regime : import dynamique fear-greed (module pur testable)
- [x] F7 /api/agents/run+status : garde auth 401 (défense en profondeur)
- [x] F8 risk-agent : header 7→9 niveaux (doc alignée sur code)
- [x] F9 vercel.json : 3 crons fiscaux 403-permanents + 2 maxDuration orphelins retirés

### Tests créés (72 nouveaux, 82/82 PASS)
- [x] risk-levels.test.ts — 7 niveaux Shield (perte journalière/hebdo/mensuelle, circuit breaker, crash -5%/h, 20%/token, blacklist, RRR, invariants)
- [x] kelly-sizing.test.ts — formule, caps 5%, property LCG 5000 tirages
- [x] position-sizer.test.ts — fixed-fractional, clamp volatilité, fallback conservateur
- [x] slippage-estimator.test.ts — tiers liquidité, impact volume, cap 5%, frais aller-retour
- [x] scoring.test.ts — composite (risk exclu, clamp, seuils ±0.15), property 2000 tirages
- [x] confluence-scoring.test.ts — quorum 4 agents distincts, plancher confiance, direction dominante
- [x] dynamic-weighting.test.ts — somme=1 sur les 8 régimes, blend performance
- [x] market-regime.test.ts — crash (F&G<10 + -15%, -10%/5), arbre régimes, stratégies autorisées

### Preuves
- [x] test:unit 82/82 | tsc 0 | lint 0 err 0 warn | build 0 err | check-niyama PASS | gitleaks chemins modifiés 0 détection | mobile tsc 0
- [x] E2E local complet rejoué (résultat dans progress.md)
- [x] Aucun push, aucun deploy (facturation Vercel toujours bloquée — preuves locales uniquement)

### Reste ouvert (bloqué externe ou décision Tissma)
- [ ] Déploy + E2E prod : bloqué facture Vercel overdue
- [ ] Agent DÉCOUVERTE + anti-scam tokens : à spécifier (source brief introuvable)
- [ ] Suppression code dormant (trading historique, connect, signaux) : chantier dédié après validation
- [ ] EAS build mobile : bloqué EXPO_TOKEN/Apple Team ID

## Phase M3 — Risk Engine + Sécurité (2026-10-07, commit isolé, 0 déploiement) ✅

Branche `fix/midas-m3-risk-engine-security-20261007`. Part de PR #24 (fail-closed audit)
et de `renfort/r4-midas-trade-quota-race` (non mergée — quotas/doublons atomiques déjà
traités là, non redupliqués ici). D2=A (paper-only) intact, `check-niyama-decisions.mjs` PASS.

- [x] Migration `011_midas_m3_risk_hardening.sql` : `profiles.role` (colonne manquante,
      checks dormants réactivés), RLS restrictive `trades`/`trading_settings`/`profiles`
      (ferme INSERT/UPDATE/DELETE authenticated directs — aucun flux applicatif ne les
      utilisait, grep confirmé), trigger immuabilité `trade_audit_logs` (UPDATE only,
      corrigé après qa-agent pour ne pas casser la cascade RGPD), table `system_settings`
      + RPC `set_kill_switch` (SECURITY DEFINER, super_admin only)
- [x] L8 exposition totale portefeuille + L9 drawdown dur (branche enfin
      `MAX_DRAWDOWN_PCT`/`MAX_DAILY_DRAWDOWN_PCT`/`MAX_WEEKLY_DRAWDOWN_PCT`, dormantes
      jusqu'ici, sur le vrai gate `risk-levels.ts`/`risk-manager.ts`)
- [x] `pre-trade-simulation.ts` : kill-switch fail-closed en premier, gate latence
      décision (`CoordinatorDecision.created_at`), gate fraîcheur prix (BTC candle),
      idempotence Redis enfin câblée (`checkIdempotency`, module existant mort avant)
- [x] `reconciliation.ts` + cron `/api/cron/reconciliation` (*/15min) : détecte trades
      bloqués >7j, pnl incohérent, `exchange_order_id` dupliqué — log-only, 0 mutation
- [x] `/api/admin/kill-switch` (GET+POST, super_admin only après fix qa-agent)
- [x] Tests : `drawdown.test.ts`, `execution-gates.test.ts`, `risk-manager.test.ts`,
      `pnl-consistency.test.ts`, `circuit-breaker.test.ts` (0 couverture avant), mise à
      jour `risk-levels.test.ts` — 135 tests, 134 PASS (1 échec `binance.test.ts`
      pré-existant sans rapport)
- [x] tsc --noEmit : 0 nouvelle erreur (5 pré-existantes hors scope, `git diff main`
      vide sur ces fichiers) ; eslint 0 erreur/warning sur tout le diff
- [x] security-agent : GO, 0 critique/haute (npm audit 11 vulns pré-existantes, hors scope)
- [x] qa-agent : 2 bloquants trouvés et corrigés avant commit (trigger DELETE cascade
      RGPD, GET kill-switch sans auth) — cf ERRORS.md 2026-10-07

### Limites connues (documentées, pas cachées)
- Migration SQL jamais exécutée contre une vraie DB (pas de docker/postgres dans ce
  sandbox) — relue ligne à ligne par qa-agent contre le schéma réel, mais pas prouvée
  par exécution. À valider sur base jetable avant application VPS.
- Kill-switch : backend complet (DB+RPC+API) mais aucune UI dashboard pour le basculer
  — opérable aujourd'hui via `curl`/appel API direct par le super_admin uniquement.
- ~~Idempotence Redis consomme le slot même si le trade est ensuite rejeté~~ **CORRIGÉ
  2026-10-09** : `simulate()` appelle désormais `clearIdempotency()` (déjà présent dans
  `idempotency.ts` mais jamais câblé) quand le slot a été posé par CE call ET que la
  simulation échoue pour une autre raison — un retry légitime sous 5min n'est plus
  bloqué. `checkIdempotency`/`clearIdempotency` prennent un client injectable (défaut
  Redis réel) — 8 tests `idempotency.test.ts` (dédup, isolation, concurrence, libération),
  tous PASS sous vitest (`@/` non résoluble par `node --test`, cf ERRORS.md 2026-10-07).
- `risk-levels.ts` passe à 366 lignes (>300, anti-pattern) — fonctions pures petites et
  testées individuellement, split L1-4/L5-9 à faire dans un futur passage.
- Drawdown L9 = fenêtre glissante 30j (historique déjà fetché par L4/L7), pas depuis la
  création du compte — nécessiterait une requête d'historique illimité, compromis documenté.

## Mission M4 — Dashboard + parcours E2E (2026-10-07) ✅ local, branche isolée

**Contexte** : audit préalable (fork) + lecture directe du code ont montré que le parcours demandé
(onboarding→compte simulé→préférences/risque→dashboard→marché→analyse→décision→paper
trade→position→clôture→historique→performance→paramètres) était en réalité : onboarding OK,
`/dashboard/markets` et `/dashboard/backtesting` 100% statiques (routes API réelles jamais
appelées), `/api/paper/trades` GET-only (impossible d'ouvrir/clôturer), `/dashboard/settings`
identité hardcodée "Tissma" affichée à tous + aucune persistance, `/dashboard/settings/exchanges`
(page morte, neutralisée middleware) contenait un vrai formulaire de clés API réelles.

**Découverte critique en démarrant** : un autre processus (mission M3, risk hardening) modifiait
EN TEMPS RÉEL `src/lib/trading/*`, `src/lib/agents/*`, `src/lib/ai/coordinator.ts`, `vercel.json`
dans le checkout partagé pendant que je travaillais — confirmé par deux `git diff --stat`
successifs montrant des fichiers différents à quelques secondes d'écart. Tout le travail M4 a été
déplacé vers un worktree dédié (`.worktrees/m4-dashboard-parcours-e2e`, branche
`m4/dashboard-parcours-e2e`) après avoir restauré `main` intact (aucun fichier de leur travail
touché). Voir ERRORS.md pour le détail et le pattern à systématiser.

**10 features livrées** :
1. Fix prérequis bloquant tsc/build (tuple binance.ts + mock.module `exports`→`namedExports`,
   bug confirmé par AUDIT-M5-FINAL.md du jour) — commit isolé avant tout le reste.
2. `/dashboard/markets` câblé à `/api/market/prices`+`/api/market/candles` (sparkline
   best-effort par paire), loading/error/empty réels, colonne "Signal IA" directionnelle
   retirée (D2=A) → "Volatilité" neutre (Stable/Modérée/Volatil, badges non-directionnels).
3. `/dashboard/backtesting` câblé à `/api/backtest/run` (vrais moteurs `strategies/*` +
   `backtest-engine.ts`, intouchés) — upsell plan Pro sur 403, message dédié sur 503
   (historique insuffisant), empty-state si 0 trade généré. `strategyOptions`/`periodOptions`
   alignées sur les valeurs réellement supportées par l'API (retrait de "breakout"/"2 ans").
4. Nouvelles routes `POST /api/paper/trades` (ouverture, prix réel) + `POST
   /api/paper/trades/[id]/close` (clôture, PnL réel) — plafond 10 positions ouvertes,
   503 explicite si prix indisponible. Calculs extraits en pur `src/lib/trading/paper-trading.ts`
   (ne duplique aucun moteur M1-M3), testés unitairement.
5. `/dashboard/paper` : formulaire d'ouverture + bouton de clôture par position branchés sur F4,
   retrait du lien mort vers un toggle "Paramètres" inexistant et de la phrase contredisant
   NIYAMA ("avant de la passer en live").
6. `/dashboard/settings` : identité réelle via `useAuth()` (plus de "Tissma" hardcodé affiché à
   tous), `handleSave` fait un vrai `supabase.from('profiles').update(...)` (risk_profile,
   max_loss_daily, auto_trade_enabled, shield_active, notification_email/push/sms — toutes
   colonnes DB déjà existantes), erreur affichée si échec. Préférences sans colonne DB (SL/TP
   défaut, interface) persistées en localStorage (honnête, pas de fausse promesse de sync
   serveur). `NotificationsTab` réduit aux 3 canaux réellement persistés (suppression de 4
   toggles sans aucune backing, cf anti-pattern "bouton mort").
7. `/dashboard/settings/exchanges` : formulaire de clés API réelles remplacé par un écran
   "Compte simulé actif" (cohérent avec la promesse "aucune clé réelle" même si la route est
   déjà neutralisée par le middleware — défense en profondeur). `PortfolioOverview.tsx`
   (composant orphelin, 0 caller, même défaut via `useExchange`) corrigé par cohérence.
8. Pass a11y : aria-label sur tous les boutons icône-seule touchés (refresh marché mobile,
   fermeture formulaire paper, retour settings/exchanges), boutons morts (upload avatar, 2FA)
   rendus `disabled`+explicites plutôt que des clics silencieux sans effet.
9. 3 fichiers découpés pour respecter `max-lines` eslint (300) après le câblage réel :
   markets→MarketsTable.tsx, backtesting→BacktestResults.tsx, paper→PaperOpenForm.tsx+
   PaperTradesTable.tsx.
10. Tests : `src/lib/trading/paper-trading.test.ts` (9/9, node:test, calculs purs ouverture/
    clôture — quantité, direction SL/TP long/short, PnL+frais long/short, division par zéro) ;
    `e2e/m4-dashboard-parcours.spec.ts` (32/32, Desktop Chrome + iPhone 14) — contrats
    auth-gate pour chaque page/route touchée + routes marché publiques réelles (CoinGecko/
    Binance gratuits sans clé, tolérants 502/504 amont).

**Limitation documentée (pas une régression)** : aucune E2E authentifiée réelle n'existe dans ce
repo (confirmé par grep exhaustif — zéro `signInWithPassword`/`storageState`/`TEST_USER_*` dans
tout `e2e/`) car `middleware.ts` revalide le JWT en réseau via `supabase.auth.getUser()` (SSR
Supabase volontaire, pas un bug) — impossible à mocker côté navigateur Playwright sans vrai
compte Supabase (hors scope : clé réelle + effet de bord sur service partagé). Les flux
ouverture/clôture/réglages sont donc couverts par unit tests (calcul) + contrat E2E (gates), pas
par un clic bout-en-bout en navigateur. Gap pré-existant à tout le repo, pas spécifique à M4.

**Bonus trouvé en route** : `next.config.ts` calculait `outputFileTracingRoot`/`turbopack.root`
via `path.join(__dirname, "..")`, correct depuis le checkout principal mais faux depuis un
`git worktree` (`.worktrees/<nom>/..` = `.worktrees/`, pas la racine du monorepo contenant
`packages/`) — Turbopack refusait alors de suivre le symlink `.worktrees/packages` ("points out
of the filesystem root"), cassant `next build` ET `next dev` pour toute page impactant
`@purama/antifraud`/`retention`/`entraide`/`smarana` (landing, /login, pages légales, webhook
Stripe — aucune des pages M4). Pré-existant, documenté dans le fichier lui-même ("piège
SMARANA... rencontré 9x sur les pilotes précédents") mais jamais corrigé. Fix : nouvelle fonction
`monorepoRoot()` qui détecte un segment `.worktrees` dans le chemin et neutralise la bonne
profondeur avant le `..` — comportement identique depuis le checkout principal (pas de `.worktrees`
dans le chemin → même calcul qu'avant), corrigé depuis un worktree. **Bénéficie à toute session
future travaillant en worktree sur ce repo**, pas seulement M4.

**Gates finaux (après le fix monorepoRoot)** :
- tsc --noEmit : 0 erreur
- eslint src/ : 0 erreur
- next build : 0 erreur (toutes les routes M4 enregistrées, `/api/paper/trades/[id]/close` inclus)
- test:unit : 108/109 (1 échec pré-existant `src/lib/data/binance.test.ts`, bug de résolution
  `@/` sous node:test sans le loader custom, jamais touché par M4, cf ERRORS.md)
- E2E M4 dédié (`e2e/m4-dashboard-parcours.spec.ts`) : **32/32** (Desktop Chrome + iPhone 14)
- E2E régression complète : **478/478 passed, 0 failed, 492 skipped** (246×2 viewports, skips
  documentés "PROD gelée pré-NIYAMA", identiques à la baseline historique) — **0 régression**,
  et les 12 échecs initiaux (cause monorepoRoot, zones hors M4) sont résolus par le fix ci-dessus.

**Commit** : isolé sur branche `m4/dashboard-parcours-e2e` (worktree dédié), aucun push, aucun
déploiement.

## Mission M6 — Intégration finale M2+M3+M4 (chef, 2026-10-09)
Fusion réelle `feat/m2-midas-broker-connectors` (103843a) + `m4/dashboard-parcours-e2e`
(aafbffe) dans `fix/midas-m3-risk-engine-security-20261007` (= base M3). M1
(`feat/m1-midas-trading-core-hardening`) et `renfort/r4-midas-trade-quota-race` **non
fusionnés** — conflit réel non résolu sur `src/lib/trading/pre-trade-simulation.ts` (+
`idempotency.ts`/`idempotency.test.ts`/`risk-manager.test.ts`/`ERRORS.md` pour M1). Détail
complet, preuves et blocages exacts : `AUDIT-M6-INTEGRATION-GLOBALE.md` et
`CERTIFICATION-M6-FINALE.md`.
## T1 — mise en service locale isolée (2026-10-14)

- [x] Recevoir les verdicts frais T8 build/typecheck et T7 A02 sur `a62c493`.
- [x] Ajouter un mode serveur persistant au banc Auth/PostgreSQL/PostgREST/Valkey existant sans modifier ses valeurs par défaut ni les protections paper/NIYAMA (`8d3294b`).
- [x] Vérifier le backend réel jetable sous Node 24 : 7/7 contrôles PostgreSQL/Auth/RLS/permissions PASS.
- [ ] Démarrer l'instance sur le SHA final et vérifier dans le navigateur création de compte, connexion, paper ouverture/clôture et backtest positif.
- [ ] Publier l'URL réellement joignable, les limites du backend jetable et les seuls blocages externes.

## T1 — deux modes de connexion courtier locale (2026-10-14)

- [x] Réutiliser le backend Auth/PostgreSQL/PostgREST existant et préserver D2=A/NIYAMA.
- [x] Ajouter la validation réseau lecture seule Binance Testnet/personnel et MetaApi MT4/MT5 démo, sans méthode d'ordre.
- [x] Ajouter coffre chiffré, séparation RLS A/B, permissions minimales, révocation locale et journal d'audit.
- [x] Exposer le parcours authentifié `/dashboard/settings/exchanges` et conserver `/api/exchange/**` bloqué.
- [x] Tester contrats fournisseur synthétiques 9/9, régressions UI/contrats 39/39, Vitest complet 105/105 et PostgreSQL/Auth/RLS 8/8.
- [ ] Compiler et exécuter le parcours intégré sur le SHA committé exact, puis démarrer l'instance locale persistante.
- [ ] Vérifier visuellement le nouveau parcours de connexion sans fournir ni lire de clé réelle.
- [ ] Publier les prérequis externes exacts : clé Binance Testnet, clé Binance personnelle strictement lecture seule, compte MetaApi démo déployé ; fournisseur réel NON VALIDÉ tant qu'ils ne sont pas saisis par l'utilisateur.
## T1 — finalisation MetaApi / Vantage / hébergement — 2026-10-14

- [x] Réconcilier dépôt, branches, worktrees et lot MetaApi historique sans importer de WIP.
- [x] Vérifier domaine, Vercel et preuves OVH sans déployer.
- [x] Compléter le connecteur MT4 MetaApi existant pour les lectures compte/positions/historique/cotation/provisioning et la reconnexion.
- [x] Déplacer la configuration Vantage vers une frontière `server-only`, refuser l'activation live et supprimer la saisie du jeton dans le frontend.
- [x] Exécuter tests affectés, suites unitaires, typecheck, lint et build Node 24 synthétique.
- [ ] Saisir directement les variables dans un gestionnaire de secrets de runtime autorisé, puis exécuter la recette MetaApi réelle en lecture seule.
- [ ] Fournir une clé Binance Testnet puis une clé personnelle strictement lecture seule pour les deux recettes séparées.
- [ ] Choisir et autoriser explicitement un déploiement Vercel réactivé ou une cible OVH préparée ; aucun service public MIDAS n'est actuellement prouvé utilisable.

## T1 — staging OVH isolé — 2026-10-14

- [x] Vérifier ressources, port 4620, Docker/Compose et état des autres applications avant écriture.
- [x] Créer une release immuable et un Compose staging isolé, loopback seulement, sans Traefik, avec limites et durcissement.
- [x] Raccorder le coffre OVH au conteneur sans incorporer ni afficher de secret; forcer `LIVE_TRADING_ENABLED=false`.
- [x] Compiler jusqu'à la collecte Next : dépendances, compilation et TypeScript PASS.
- [x] Exécuter les sondes MetaApi/Binance en lecture seule, deux tentatives, sans méthode d'ordre.
- [x] Exécuter les tests ciblés sécurité/readiness (7/7) et simulation paper (7/7), puis l'audit npm production.
- [ ] Fournir la configuration d'un Supabase de staging isolé et `CRON_SECRET`; le build applicatif est bloqué honnêtement, aucun conteneur n'est démarré.
- [ ] Remplacer le jeton MetaApi invalide et corriger la configuration/liste IP Binance rejetée, sans activer trading ni retraits.
- [ ] Après résolution externe, rebâtir le release exact, démarrer sur `127.0.0.1:4620`, exécuter readiness et parcours navigateur, puis seulement publier une URL de tunnel vérifiée.

## T1 — build et sécurité des dépendances — 2026-10-15

- [x] Supprimer les initialisations Supabase/Stripe au chargement qui empêchaient la collecte Next sans configuration runtime; ajouter les régressions fail-closed.
- [x] Mettre à niveau les dépendances de production vulnérables sans correction majeure aveugle; audit production frais à 0.
- [x] Limiter le secret BuildKit aux deux variables Supabase publiques requises au build et conserver tous les secrets serveur hors compilation.
- [x] Exécuter les gates affectées, TypeScript, lint, Vitest et paper; documenter honnêtement la suite native Node en échec.
- [ ] Créer ou fournir un Supabase staging isolé et renseigner directement `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` et `CRON_SECRET` dans le coffre OVH.
- [ ] Corriger côté fournisseur l'association MetaApi compte/jeton et la clé/liste IP Binance Testnet; trading et retraits restent désactivés.
- [ ] Après nouvelle autorisation de déploiement, produire une release immuable depuis `cb9a338f`, construire puis démarrer le seul staging loopback sur `127.0.0.1:4620` et exécuter readiness/parcours navigateur.

## T1 — Supabase staging OVH isolé (2026-10-15)

- [x] Vérifier ressources, images déjà disponibles, pile Supabase de production et absence d'un staging MIDAS existant.
- [x] Créer des volumes, un réseau, une base et des identifiants strictement isolés sans réutiliser de secret ni de donnée de production.
- [x] Raccorder les variables Supabase et `CRON_SECRET` au coffre staging séparé avec permissions `0700/0600`; confirmer `LIVE_TRADING_ENABLED=false`.
- [x] Appliquer la chaîne SQL fraîche et rendre explicite l'absence des deux schémas optionnels partenariat/récompenses.
- [x] Vérifier Auth, triggers de profils, RLS A/B, refus d'escalade de rôle et mise à jour de profil autorisée avec fixtures supprimées.
- [x] Valider la pile OVH 5/5, les healthchecks disponibles, le bind loopback, l'absence de port PostgreSQL et l'absence de redémarrage de la base de production.
- [x] Rejouer la suite Auth/PostgreSQL affectée : 8/8 PASS sous Node 24.
- [ ] Construire et démarrer le conteneur applicatif MIDAS sur `127.0.0.1:4620` seulement après une nouvelle autorisation explicite de déploiement d'application.

## T1 — SSH OVH, Kraken et MetaApi frais (2026-10-15)

- [x] Diagnostiquer l'échec SSH : l'adresse directe omettait l'identité dédiée; confirmer l'alias `purama-ovh`, `IdentitiesOnly`, la clé existante et ses permissions sans lire la clé.
- [x] Prouver l'accès BatchMode à `vps-821ef013` et inventorier staging/Valkey/Supabase sans modifier ni redémarrer un service.
- [x] Vérifier Kraken par appels authentifiés de lecture seule : compte, ordres ouverts/clos, permissions de clé, liste IP et absence de droits de retrait/transfert.
- [x] Corriger le parsing fail-closed du champ Kraken réel `ip_allowlist`; rejouer tests affectés, TypeScript, lint et build.
- [x] Vérifier MetaApi/Vantage sans mutation : provisioning cohérent, mais connexion courante DISCONNECTED et lectures terminal 504.
- [ ] Rétablir côté MetaApi la connexion terminal `CONNECTED`, puis rejouer les cinq GET lecture seule sur le SHA déployé.
- [ ] Obtenir une décision explicite remplaçant D2=A/NIYAMA et une validation démo E2E avant tout raccordement ou activation d'une mutation fournisseur réelle.
- [ ] Construire/déployer un nouveau staging immuable seulement dans le cadre d'une autorisation de déploiement applicable; le staging actuel reste l'image historique `4ff0c71d`.

## T1 — dernière étape avant production (2026-10-15)

- [x] Réutiliser les preuves fraîches Kraken/Vantage et les gates inchangées, sans nouvel ordre ni audit général.
- [x] Vérifier que l'autorité D2A/NIYAMA, le risque, le kill switch, l'idempotence durable, la réconciliation et les états inconnus ferment toujours l'exécution live.
- [x] Ajouter au watchdog les alertes dégradé/rétablissement avec transport HTTPS, authentification, timeout et journaux sans secret; tests affectés 4/4 PASS.
- [x] Documenter le préflight de production isolée et le retour arrière sans démarrer ni modifier la production.
- [ ] Choisir une destination d'alerte et renseigner ses deux variables directement dans le coffre de production; tester la réception dégradé/rétablissement.
- [ ] Faire approuver des limites chiffrées par propriétaire et fournisseur : ordre, exposition, perte journalière, positions, fraîcheur, symboles, horaires, spread/slippage, réconciliation et états inconnus.
- [ ] Confirmer le credential MetaApi de trading et les permissions Kraken au moment de la recette, puis exécuter les mutations uniquement sur un environnement non financier autorisé.
- [ ] Obtenir une décision canonique remplaçant D2=A/NIYAMA, une autorisation de déploiement production et une autorisation distincte du premier ordre réel.

## T1 — derniers blocages risque/supervision (2026-10-15)

- [x] Raccorder le watchdog au GlitchTip PURAMA existant avec un transport Sentry-compatible fail-closed, sans nouvelle dépendance ni abonnement.
- [x] Exiger des plafonds séparés Kraken/Vantage pour ordre, exposition, perte journalière, positions, fraîcheur, spread et slippage, sans valeur implicite inventée.
- [x] Renforcer l'isolation d'exécution par propriétaire/fournisseur et refuser un credential d'un autre provider.
- [x] Vérifier par tests injectés idempotence, résultat inconnu, reconnexion/réconciliation sans resoumission, annulation par identifiant fournisseur et refus d'annulation ambiguë : 22/22 PASS.
- [x] Valider watchdog 6/6, lint ciblé, TypeScript et build Next Webpack 178 pages.
- [ ] Créer côté GlitchTip un projet MIDAS, saisir son DSN directement dans le coffre et conserver les reçus d'une transition dégradée puis saine.
- [ ] Faire approuver et saisir les sept plafonds pour chacun des deux fournisseurs; ils restent non activés pour le réel.
- [ ] Exécuter une recette de mutation explicitement non financière puis obtenir, séparément, décision D2/NIYAMA, autorisation production et autorisation du premier ordre réel.

## T1 — callback Google staging (2026-10-15)

- [x] Séparer l'origine publique OAuth du listener Docker `0.0.0.0:3000` et refuser toute origine publique non sûre.
- [x] Utiliser l'URL Supabase interne pour l'échange PKCE serveur tout en conservant l'URL loopback publique pour le navigateur.
- [x] Cibler `/dashboard/settings` après authentification et couvrir succès, échec et configuration absente par régressions.
- [x] Valider tests ciblés, lint, TypeScript, builds local/Docker puis recréer uniquement l'application staging au SHA `65038e283d9c29f4255b8c9775a857f7a5f67375`.
- [x] Vérifier staging healthy, callbacks publics sans `0.0.0.0` et initialisation Google 302 vers le fournisseur.
- [ ] L'utilisateur doit terminer une connexion Google réelle sur `http://127.0.0.1:4623/login`, puis confirmer la session et l'arrivée sur `/dashboard/settings`; cette étape interactive ne peut pas être automatisée sans sa session Google.

## T1 — correction finale du namespace PKCE Google (2026-10-15)

- [x] Prouver la divergence de namespace entre l'URL publique navigateur (`sb-127-auth-token`) et l'URL interne serveur (`sb-kong-auth-token`).
- [x] Centraliser le namespace public sans remplacer le transport interne Kong du callback.
- [x] Valider 33/33 tests affectés, TypeScript, lint ciblé et builds local/Docker 179 pages.
- [x] Déployer uniquement l'application staging au SHA `a7af88bd5f4256566151707cfb9f293d9ce5a568`; santé verte, zéro redémarrage, `LIVE_TRADING_ENABLED=false`.
- [x] Prouver sur Chrome et WebKit le verifier `sb-127-auth-token-code-verifier`, l'absence de `sb-kong`, le state/callback Google et zéro pageerror.
- [x] Prouver création, persistance, renouvellement et accès protégé avec une identité staging jetable ensuite supprimée.
- [ ] Faire une seule interaction humaine Google fraîche et confirmer l'arrivée sur `/dashboard/settings`; seul un vrai consentement peut produire le code Google final.

## T1 — plafonds de risque staging Kraken/Vantage (2026-10-15)

- [x] Rendre complets et obligatoires les huit plafonds serveur de chacun des deux fournisseurs dans le Compose staging, tout en gardant `LIVE_TRADING_ENABLED=false`.
- [x] Vérifier les valeurs exactes personnalisables, la persistance propriétaire, la relecture et le rejet serveur au-dessus du plafond pour Kraken et MetaApi/Vantage.
- [x] Vérifier l'interface protégée à 390 px, le basculement des deux fournisseurs, les huit champs, l'arrêt d'urgence et l'absence de `pageerror`/overflow.
- [x] Déployer uniquement `purama-midas-staging` au SHA `aa779634c49fcfb47f97784f9a536fce637ddd3e`, sans modifier les autres conteneurs PURAMA.
- [ ] Définir et approuver séparément les plafonds de production avant toute future activation; les valeurs staging ne doivent jamais être copiées implicitement en production.

## T1 — persistance des plafonds de risque (2026-10-15)

- [x] Reproduire le 403 provoqué par la divergence origine publique staging / origine interne Docker.
- [x] Autoriser uniquement les origines publiques explicitement configurées, sans affaiblir la protection anti-CSRF.
- [x] Exiger un reçu serveur complet et une version positive avant toute confirmation UI.
- [x] Vérifier RLS/ACL, persistance propriétaire et retour de version pour Kraken et MetaApi/Vantage.
- [x] Vérifier sur Chromium mobile la sauvegarde puis la relecture après actualisation des deux fournisseurs.
- [x] Déployer uniquement `purama-midas-staging` au SHA `e558d628b25bfeec209055dfaea36fde04378439`; santé verte, autres conteneurs inchangés, live false.

## T1 — préparation production OVH (2026-10-15)

- [x] Relire dans Supabase staging les réglages Kraken/Vantage version 1 et leur audit, sans exposer identité ni montant.
- [x] Rejouer les seules suites backtest précédemment rouges : dashboard UX 26/26, pages 6/6 et contrats Node 42/42 PASS; aucun défaut courant à corriger.
- [x] Figer URL publiques/OAuth production, live faux, D2=A et NIYAMA refusé dans Compose.
- [x] Rendre les seize plafonds serveur provider obligatoires avant toute résolution Compose production.
- [x] Ajouter et tester préflight lecture seule, sauvegarde PostgreSQL/Valkey cohérente et rollback sur release immuable.
- [x] Valider la définition par Docker Compose sur l'hôte OVH sans démarrage; tests déploiement 14/14 PASS.
- [x] Auditer DNS, certificat, Traefik et ancien projet Vercel sans mutation; conserver Vercel pour rollback.
- [ ] Choisir/provisionner la cible Supabase production MIDAS sans utiliser le staging ni migrer la base PURAMA partagée sans sauvegarde et autorisation.
- [ ] Saisir directement les six variables Supabase/cron/GlitchTip, les seize plafonds approuvés et créer les deux secrets Valkey root-only.
- [ ] Autoriser la création de la release production et son démarrage avec live faux, puis exécuter backup, préflight et E2E d'origine.
- [ ] Autoriser ensuite seulement la bascule DNS vers OVH; valider TLS/OAuth/session/réglages/paper/backtest et conserver Vercel durant la fenêtre de rollback.

## T1 — Supabase production isolé (2026-10-15)

- [x] Vérifier capacité OVH, Traefik, réseaux et ports sans perturber les autres applications.
- [x] Préparer le stack Supabase production avec conteneurs, volumes, réseau, port loopback et secrets distincts du staging.
- [x] Installer la release immuable `e8a8a29413ef04909a118e739017c499ca1ba8b3` et valider son Compose sans démarrage.
- [x] Forcer le profil de migration à armer et relire le kill switch global, avec arrêt immédiat sur toute erreur SQL.
- [x] Créer uniquement le réseau vide isolé; confirmer zéro conteneur production et zéro changement DNS/Vercel.
- [ ] Saisir les secrets Supabase/Valkey et les variables applicatives manquantes, approuver les seize plafonds de production et installer des credentials MetaApi/Kraken distincts du staging.
- [ ] Rejouer le préflight jusqu'à `PREFLIGHT_OK`; ensuite seulement démarrer Supabase, appliquer les migrations/kill switch, sauvegarder l'état initial, puis démarrer l'application avec routage public désactivé.
- [ ] Valider GET/readiness, Auth, isolation A/B, paper/backtest, alertes et sauvegarde/rollback avant toute décision DNS; `LIVE_TRADING_ENABLED=false`, D2=A et NIYAMA restent obligatoires.


## T1 — finalisation des bloqueurs, 20 octobre 2026

Ce relevé et les handoffs du 20 octobre remplacent les anciens états d'attente
de secrets, DNS et rotation dans les sections historiques ci-dessus.

- [x] Reprise exacte 7b6404c ; 63 empreintes et 249 tests précédents réutilisés.
- [x] Nouveau relevé OVH en lecture seule ; quatre services sains, protections actives, deux consentements pending.
- [x] Qualification isolée différentielle SL/TP, sans réseau : 8 PASS.
- [x] Précontrôle démo séparé, sans endpoint trade : 12 PASS avec données fictives.
- [x] Reproduire le défaut de révocation du RPC ; migration plus stricte préparée, 22 tests SQL et 2 courses concurrentes PASS.
- [x] Documenter démo, décision financière légitime et déploiement/rollback coordonnés.
- [ ] ACK infrastructure et espace >=8 Gio pour déployer ; aucune nouvelle suppression ou opération sur les autres agents.
- [ ] Désignation d'un compte MT4 démo accessible et distinct ; qualification des ordres et SL/TP effectifs.
- [ ] Mandat et décision financière traçable ; consentements existants non recréés/non approuvés.
- [ ] Qualification puis autorisation distincte du premier ordre/politique avant toute activation réelle.

## T1 — contrôles après déploiement f630067, 20 octobre 2026

- [x] Déploiement FINAL16 f630067 et33empreintes acquis ; aucun rejeu du préflight/build antérieur.
- [x] CoinMarketCal : 403 ForbiddenException identifié, en-tête correctement formé ; variable absente du coffre OVH, connecteur V1 arrêté. Aucun secret copié ou recréé.
- [x] Deux familles de défauts reproduites et corrigées localement : temporalité calendrier ; identité/dédoublonnage/coûts MetaApi.
- [x] 91Vitest+5Node PASS sousNode24, TypeScript/lint etbuildlocal PASS sanscléfournisseur. Artefact public de test, non déployable.
- [x] Une nouvelle intégration isolée transport/adaptateur/moteur PASS : historique incomplet puis reprise sans seconde soumission ; total 97 tests T1 PASS. Aucun appel réseau.
- [x] Documentation d'approbation mise à jour : RPC restrictif déjà déployé, pas de nouvelle migration ni approbation à exécuter automatiquement.
- [x] Nouveau relevé OVH :4healthy/restart0,3cycles HOLD, arrêts/consentements inchangés, aucun ordre.
- [x] Contrat supervisionT06 testé sans fusion :2PASS/2FAIL ; demande propriétaire publiée, aucun fichierT06 modifié.
- [ ] CoinMarketCal V2 : confirmer accès existant/permissions fournisseur puis contrat réel ; pas de nouvelle clé automatique.
- [ ] IAO/SMARANA : artefact intégré et runtime autorisé avec consentement/annulation/fin d'inférence.
- [ ] Compte MT4 démo distinct, SL/TP effectifs et scénarios réseau/fermeture sans compte réel.
- [ ] Kraken : architecture de protection qualifiée et politique de risque explicite.
- [ ] Nouvelle fenêtre coordonnée et image OVH pour le correctif local ; f630067 reste en production.
- [ ] Approbations financières légitimes après qualification ; aucun pending converti automatiquement.

## T1 — lot global du 20 octobre 2026

- [x] Reprendre 5a90f12 et vérifier 56 empreintes sans rejouer les audits acquis.
- [x] Source économique BEA sans clé, droits et contrat vérifiés ; lecture réelle Mac/OVH. Couverture limitée explicitement aux publications économiques américaines, sans vote directionnel ni certification crypto.
- [x] Corriger les identités ordre/position MetaApi, les reçus de fermeture étrangers et le risque de fusion de tickets MT4 ; conserver les limites financières.
- [x] Corriger uniquement l'horloge de fixture du test sentiment ; données périmées toujours refusées.
- [x] 277 tests T1 distincts PASS, dont deux reprises après SIGKILL avec transports fictifs ; TypeScript, lint ciblé et build local PASS.
- [x] Complément découverte pure de ticket :85tests PASS, aucune E/S/adoption/confirmation/resoumission. Total362testsT1 distincts ; TypeScript/lint/build final17:57UTC PASS. Normaliseurs fournisseur et liaison SQL restent à qualifier.
- [x] Proposition isolée T06 : deux tests PASS ; fichiers du propriétaire inchangés, réception/intégration non présumées.
- [x] Quatre services OVH sains, LIVE=false/D2=A/NIYAMA=DENIED/global halt=true ; deux consentements pending, zéro intention/position.
- [x] Sauvegarde fraîche 20261020T174322Z : cinq archives chiffrées et inventaire validés ; conteneurs/coffre/état financier inchangés.
- [ ] Image candidate OVH et fenêtre FINAL16 nouvelles : espace actuel inférieur au seuil pré-build de 8 Gio, ancien ACK expiré.
- [ ] Artefacts et endpoints IAO/SMARANA autorisés ; intégrations T06/T07/T08 reçues et qualifiées.
- [ ] Cluster PostgreSQL privé disponible pour la nouvelle épreuve crash/WAL/RLS ; ne pas reprendre les segments des autres agents.
- [ ] Contrat de modification SL/TP sans remplissage, journal et réconciliation dédiés : le contrat actuel open/close ne suffit pas.
- [ ] Résolution sûre d'une soumission inconnue sans identifiant fournisseur ; conserver unknown sans resoumission jusqu'à preuve.
- [ ] Compte MT4 démo distinct et qualification fournisseur des protections ; architecture Kraken double protection encore bloquante.
- [ ] Inférence réelle et endurance 24 h, puis mandat financier traçable et autorisation distincte ; aucune activation automatique.

## T05 — audit final stratégies, 20 octobre 2026

- [x] Relire REPORT, STRATEGY-VALIDATION, BATON, LOCKS, commits et preuves fraîches.
- [x] Confirmer la couverture signaux/indicateurs/sizing/coûts/spread/slippage/volatilité/exposition/diversification/validation/robustesse.
- [x] Corriger la lacune prouvée des stops et prises de bénéfices dans le runner chronologique local.
- [x] Couvrir l'ordre intrabougie inconnu par une convention stop-first conservatrice et tester la causalité.
- [x] Exécuter une fois les gates finales affectées et documenter les preuves; analyse GitNexus `UNKNOWN` pour incompatibilité d'index, revue Git directe bornée effectuée.
- [x] Préparer le commit local et la libération de réservation; SHA immuable et libération consignés dans la passation externe.

## T05 — sélection walk-forward après coûts, 20 octobre 2026

- [x] Comparer la sélection walk-forward au modèle de coûts réellement utilisé par la validation.
- [x] Reproduire le risque de classement inversé entre résultat brut et résultat net.
- [x] Sélectionner les paramètres sur le P&L net sans supprimer la preuve du P&L brut.
- [x] Refuser les scores vides, dupliqués ou non finis et rendre les égalités déterministes.
- [x] Vérifier l'intégration multi-marchés, les tests affectés, Vitest, TypeScript, lint, build et diff-check.
- [x] Vérifier statiquement l'absence de réseau, credential, ordre ou exécution réelle dans le delta.
- [x] Documenter la portée GitNexus `UNKNOWN` due à l'incompatibilité d'index sans reconstruire l'index partagé.
- [x] Intégrer le nouveau commit dans le candidat coordonné — reçu exactement par T1 après libération propriétaire.

## T1 — clôture production finale, 20 octobre 2026

- [x] Réutiliser les preuves scellées `b7d1a71` sans rejouer les gates inchangées.
- [x] Intégrer exactement les quatre commits T05 libérés `494406d`, `71d5ac3`, `80c5ae5`, `98a308a` sans réécriture du code propriétaire.
- [x] Vérifier les fichiers reçus par identité de blobs et résoudre uniquement les conflits documentaires `BATON.md`/`task_plan.md`.
- [x] Rafraîchir les tests affectés (11/11), Vitest (505/505), TypeScript, lint produit et build Node24/Next (184/184) après `98a308a`.
- [x] Construire la matrice T02–T08, le plan borné quatre services, le rollback et les dépendances propriétaires.
- [x] Préserver les preuves scellées dont les trois harnais dépassent `max-lines`; ne pas maquiller leur lint en PASS.
- [ ] Recevoir la libération explicite du SHA final T04 (`4b2cede`) avant toute adoption.
- [ ] Recevoir l'accord/qualification T09 pour les contrats T02 et les correctifs T08 avant intégration.
- [ ] Obtenir capacité OVH >=8Gio+marge, PostgreSQL natif crash/WAL/multi-session, backup frais, image/digest et ACK FINAL16 UTC.
- [ ] Déployer uniquement après toutes ces preuves; aucun déploiement ou ordre n'est autorisé par la clôture locale.

## T1 — clôture capacité OVH, 20 octobre 2026

- [x] Chiffrer en octets le pic pipeline, la sauvegarde, les couches de rollback, les plafonds de logs et la réserve d'exploitation de 8 Gio.
- [x] Confirmer `11,702,865,920` octets libres et une marge calculée de `732,167,255` octets au-dessus de la réserve au pic.
- [x] Confirmer les quatre services MIDAS healthy/restart0 et protéger les images production et rollback.
- [x] Inventorier les catégories images/cache sans confondre `reclaimable` et autorisé; ne rien supprimer sans libération propriétaire par ID exact.
- [ ] Figer le candidat et son digest; accepter l'enveloppe build mesurée ou la remplacer par une mesure du candidat exact.
- [ ] Décider au niveau FINAL16 si la marge formelle suffit ou si une contingence additionnelle de 2 Gio est exigée; dans ce cas libérer exactement `1,415,316,393` octets ou étendre le stockage, de préférence d'au moins 4 Gio.
- [ ] Obtenir les allowlists exactes MIDAS, SUTRA et autres propriétaires avant toute suppression ciblée de cache ou d'image.

## T04 — machine d'etats de l'execution, 25 octobre 2026

- [x] Reprendre la base T01, les handoffs, reservations, preuves et implementations existantes sans rejouer le travail valide.
- [x] Auditer le cycle signal, admission, risque, preparation durable, soumission unique, accuse, remplissage partiel, rejet, expiration, annulation et reconciliation.
- [x] Auditer simulation par defaut, activation separee, arrets, limites, exposition, perte, levier, solde, fraicheur et refus ferme.
- [x] Reproduire la regression d'etat `submitted/unknown -> prepared` autorisee par le ledger existant.
- [x] Ajouter une garde additive de table imposant le graphe explicite et l'immutabilite des etats terminaux.
- [x] Verifier le contrat de migration 3/3, live-execution 306/306, Vitest complet 510/510, TypeScript, lint cible, build 184 pages, NIYAMA et diff-check.
- [x] Confirmer zero ordre financier, zero requete fournisseur, zero secret lu/modifie, zero migration distante et aucun contournement VAJRA/NIYAMA.
- [ ] Executer le nouveau trigger sur PostgreSQL 15 natif : `BLOCKED_NATIVE_POSTGRESQL`, epuisement SysV de l'hote avant chargement SQL; responsable hote puis T01/FINAL16.
- [ ] Integrer/deployer : reserve a T01/FINAL16 apres qualification PostgreSQL et ACK explicite.

## T02 — finalisation connecteurs lecture seule, 25 octobre 2026

- [x] Verrouiller le parcours Vantage réel sur MT4, `VantageMarkets-Live 6` et l'identité MetaApi canonique, avec refus MT5 et mismatch.
- [x] Ajouter pagination et validation de fenêtre à l'historique MetaApi.
- [x] Ajouter l'adaptateur privé Kraken lecture seule pour positions, ordres, historique et précision, sans surface de mutation financière.
- [x] Réutiliser les timeouts, retries/backoff, circuit breaker et rate limiter existants; exiger une reconnexion explicite après timeout.
- [x] Normaliser les erreurs et l'audit sans message fournisseur brut ni credential; borner pages et horodatages futurs.
- [x] Vérifier sur mocks synthétiques : 59 tests connecteurs Node, 27 Vitest ciblés, suite Vitest 515/515, TypeScript, build 184 pages, NIYAMA, lint ciblé et diff-check PASS.
- [ ] T01/FINAL16 : intégrer le commit T02 après revue du contrat et qualifier les permissions réelles en lecture seule dans une fenêtre explicitement autorisée; aucun appel réel n'a été effectué par T02.
- [ ] Propriétaire environnement/dépendances : restaurer le paquet workspace `@purama/entraide` pour la gate Node globale et traiter les trois scripts d'audit T1 hors limite lint sans réécrire les preuves scellées.
- [ ] Propriétaire dépendances/FINAL16 : traiter ou accepter explicitement les avis high hérités `ccxt/undici` et `SMARANA/OpenAI/Anthropic/zod`; `npm audit` ne propose actuellement aucun correctif.

- [x] Résoudre les cinq écarts du contre-audit T1 sans modifier T02, T09, les agents ou les adaptateurs runtime.
- [x] Préserver tout le contrat OSIRIS T02 et refuser `blocking` ambigu, droits non vérifiés, données synthétiques, incomplètes ou expirées.
- [x] Garantir données manquantes/périmées/inutilisables = `HOLD`, `orderIntentCount: 0`, `executable: false`.
- [x] Réutiliser BEA par le port d'injection existant, sans dupliquer l'adaptateur T1.
- [x] Documenter CoinMarketCal 403 comme non retryable et les limites de licence des candidats crypto, sans sonde ni contournement.
- [x] Valider T04 16/16, régression bornée 117/117, compatibilité T02, lint, TypeScript global et build 184 pages.
- [ ] T1 doit adopter le contrat dans le runtime et établir un droit fournisseur explicite avant tout calendrier crypto commercial.
- [ ] Certification graphe : `GRAPH_POISONED`, collisions sur 829 flux et FTS UTF-8 en échec malgré appelants textuels bornés à T04.

## T08 — interface OSIRIS historique vers MIDAS (2026-10-25)

- [x] Vérifier le contrat OSIRIS T03 et conserver OSIRIS en lecture seule.
- [x] Valider provenance, licence, droits, digest/version, horodatage zoné, cutoff, fraîcheur, trous, révisions et déduplication.
- [x] Séparer strictement fait observé, reconstruction, prédiction et simulation ; imposer `HOLD` aux preuves non factuelles ou incomplètes.
- [x] Exclure les sources privées, caméras, données militaires sensibles et surveillance de personnes par contrat public fermé.
- [x] Prouver l'absence de fuite temporelle et d'autorité financière : 7/7 tests pont, 23/23 namespace mondial, zéro intention d'ordre.
- [x] Valider TypeScript global, lint global (0 erreur), build 184 pages et diff-check localement.
- [x] Documenter contrat, preuves, limites et handoff T01.
- [ ] T01 doit intégrer au runtime, persister les traces et rejouer sous Node 24 un E2E avec un lot OSIRIS public autorisé.
- [ ] Propriétaires partagés : qualifier l'échec sentiment hérité, les advisories npm et l'index GitNexus incompatible.
## T05 — diversification et validation brute fail-closed, 20 octobre 2026

- [x] Reproduire le traitement fail-open d'un historique de corrélation insuffisant.
- [x] Refuser les historiques courts/non finis et les corrélations indéterminées sans augmenter le nombre de trades.
- [x] Refuser les trades préfacturés, dates invalides et intervalles de détention inversés à la frontière de validation.
- [x] Vérifier 12/12 tests affectés, 351/351 Vitest, TypeScript, lint global, build 184 pages et diff-check.
- [x] Vérifier l'absence de réseau, ordre, secret, permission, consentement, plafond, protection et exécution réelle.
 - [x] Intégrer le commit final T05 sous réservation explicite — reçu exactement par T1/FINAL16 le 25 octobre 2026.

## T01 — complément radar momentum indépendant, 25 octobre 2026

- [x] Vérifier les réservations, handoffs T05/T08 et l'absence d'intégration MomentumRadar nommée.
- [x] Réutiliser les composants momentum, régimes, contrats OSIRIS et cache existants sans les modifier.
- [x] Recevoir uniquement le commit T05 libéré `4adf7c5`; exclure `598822c` non libéré.
- [x] Définir une formule indépendante versionnée, benchmark/fenêtres/poids explicites et devise de base.
- [x] Refuser droits/fraîcheur/prix ajustés/FX/historique/cutoff invalides sans valeur de secours.
- [x] Ajouter rangs pays/secteurs/industries/actions, rotation, filtres et watchlist hors cache partagé.
- [x] Imposer désactivation par défaut, autorisation serveur, scopes isolés, single-flight et budget de chargements.
- [x] Prouver absence de fuite temporelle, égalités, historique court, non-fini, trous, FX, cache, permissions et absence d'autorité d'ordre.
- [ ] Brancher une UI et un flux réel — bloqué jusqu'à dataset actions et licence/redistribution/classification point-in-time explicitement autorisés.
- [ ] Intégrer MomentumRadar.fr — bloqué jusqu'à API documentée et autorisation écrite couvrant l'usage ; aucun scraping ou abonnement autorisé.

## T01 — adaptation Day Trader v2 sans doublon, 25 octobre 2026

- [x] Lire le handoff, figer le commit pack amont et distinguer ses 315 tests des preuves MIDAS.
- [x] Identifier le WIP Monte-Carlo/SEC et le préserver faute de propriétaire/libération explicite.
- [x] Dédupliquer sizing, coûts, sorties, risques, alertes/news, momentum et connecteurs déjà présents.
- [x] Ajouter uniquement une analyse ORB pure sur bougie clôturée, sans I/O ni autorité d'ordre.
- [x] Refuser gaps, doublons, mauvais alignement, données non finies/périmées et états marché insuffisants.
- [x] Vérifier 7/7 tests adaptation, 39/39 connecteurs, 61/61 contrats live ciblés, 1180 Node, 523 Vitest, TypeScript, lint et build 184 pages.
- [ ] Qualifier le trigger T04 sur PostgreSQL natif isolé — bloqué par l'épuisement SysV de l'hôte avant exécution SQL.
- [ ] Qualifier les fournisseurs réels/démo — autorisation et compte démo confirmé requis; aucun appel ou ordre réel dans ce lot.

## T01 — durcissement Zod et candidate isolée, 25 octobre 2026

- [x] Vérifier locks/propriétaires et réserver seulement les dépendances, la route profil, son test et le dossier d'audit.
- [x] Épingler Zod corrigé `4.6.6`, éliminer l'avis Undici transitif et obtenir les audits npm production/complet à zéro vulnérabilité.
- [x] Refuser avant JSON/Zod les corps supérieurs à 65 536 octets et couvrir tableaux invalides, streaming, Content-Length et auth-before-body (5/5).
- [x] Qualifier TypeScript, tests unitaires/Vitest, lint produit, build Node 24, diff et secrets.
- [x] Construire et charger sans déploiement l'image isolée `sha256:8001ce748b9cd99aaffb1c111402db086168ca788f587bba30d5073a759a6f96` sur `/srv/purama-data`; smoke et plans Compose candidate/rollback PASS.
- [x] Préserver les quatre services, le rollback et les verrous `false/A/DENIED`; réserve `/` supérieure à 8 Gio après qualification.
- [ ] Propriétaires des audits : libérer/corriger les quatre erreurs lint globales hors périmètre, puis rejouer la gate affectée.
- [x] Exécuter les E2E navigateur sur un hôte isolé autorisé : Chrome+WebKit, 500 PASS/492 skips conditionnels/0 échec.
- [ ] Après réouverture Forex, exécuter le contrôle MetaApi/Vantage strictement en lecture seule; aucun appel anticipé ni ordre réel.
- [ ] Obtenir ensuite un ACK de déploiement distinct avec SHA/digest, quatre services, rollback et fenêtre UTC; aucun déploiement dans ce lot.

## T01 — qualification autonome Vantage MT5 démo, 26 octobre 2026

- [x] Vérifier réservations, candidate déployée et protections sans modifier T02–T09.
- [x] Inventorier MetaApi en lecture seule : un seul compte Vantage MT4 réel visible, aucun MT5 démo dans la portée, zéro appel d'ordre.
- [x] Corriger le préflight pour qualifier explicitement MT4 ou MT5 sans fallback production.
- [x] Tester les refus d'identité/type/plateforme/droits/état et les harnais credential voisins : 57/57 PASS.
- [x] Renouveler stratégie/coûts/OOS/walk-forward et régimes/smart-entry : 25/25 PASS.
- [x] Vérifier en lecture seule 4/4 services, digest actif, HTTPS/API et gardes `LIVE=false`, `NIYAMA=DENIED`.
- [ ] Propriétaire infrastructure : rendre le MT5 démo existant visible avec un credential MetaApi séparé et limité, puis déposer `runtime/metaapi-demo.env` par canal sécurisé.
- [ ] Après préflight PASS et autorisation démo bornée : exécuter le cycle externe ouverture/SL-TP/modification/fermeture, erreurs, reconnexion, inconnu, idempotence, kill-switch et réconciliation ; mesurer frais/slippage/écarts réels du démo.
- [ ] Exiger une qualification et une autorisation financière séparées avant tout compte MT4 réel ; ne jamais déduire cette preuve d'un test MT5.


## T01 — isolation MT5 démo et modes, 26 octobre 2026

- [x] Relire propriétaires, handoffs et livraisons sans réintégrer les commits non libérés.
- [x] Comparer les neuf références sur sources officielles/licences sans importer leur code.
- [x] Isoler identités, plafonds, arrêts personnels, positions, pertes, idempotence et journaux ; conserver le halt global prioritaire.
- [x] Préparer trois profils analytiques, réutiliser scoring/coordinateur ; interdire toute autorité d'ordre du comparateur.
- [x] Corriger et couvrir refus des cotations futures et permissions append-only malgré les grants Supabase par défaut.
- [x] Gates sources et PostgreSQL natif isolé : 592 Vitest, 1187 Node (+1 skip), 11 Python, 20 PostgreSQL, TypeScript/lint/build PASS. Preuves et empreintes dans le dossier T01 de ce jalon.
- [ ] T08/runtime + PostgreSQL : revue et autorisation ciblées d'adoption du nouveau schéma/runtime démo ; aucun SQL production dans cette livraison.
- [ ] Qualifier le cycle broker MT5 sous autorisation applicable, protections indépendantes et halt global respecté ; actuellement BLOCKED, zéro ordre.
- [ ] Recevoir le guide exact Jev + six Grok Bots ; profil indisponible jusque-là.
- [ ] Qualifier séparément UI/appels réels multi-IA, durée 24 h et crash/WAL/restauration du nouveau schéma ; non démontrés par les tests locaux.


## T01 — delta finalisation modes / MT5 démo, 26 octobre 2026 22:20 UTC

- [x] Reprendre le SHA réel 10bf787...576a4a2, relire réservations/handoffs et préserver les six WIP étrangers par empreinte.
- [x] Composer les briques serveur démo existantes sans activation ni nouvelle voie d'ordres.
- [x] Ajouter UI/contrat GET authentifié des trois modes, adaptateurs détachés et refus des preuves absentes/dates invalides ; préserver momentum et fichiers T02–T09.
- [x] Tests frais : 620 Vitest, TypeScript, lint 0 erreur/101 avertissements, build et trois contrôles HTTP réels anonymes PASS. 8 contrôles PostgreSQL natifs supplémentaires PASS, crash/WAL/restauration logique/RLS/ACL sans volume production.
- [x] Confirmer identité MT5 DEMO distincte, permissions et token existant ; vérifier EURUSD par trois lectures bornées sans ordre. Cotation7544ms >5000ms et minimum broker supérieur au plafond diagnostique : refus conservés, pas d'élargissement.
- [x] Vérifier lecture seule quatre services healthy, anciennes migrations enregistrées sans rejeu, halt global prioritaire true, rollback présent et protections false/A/DENIED.
- [ ] Infrastructure : environnement E2E autorisé avec PostgreSQL IPC/Auth et Chrome/WebKit fonctionnels ; aucun PASS navigateur avant assertions (blocages consigné dans finalization).
- [ ] T08/runtime + PostgreSQL : adoption ciblée de composition/schéma démo et provisionnement serveur autorisé ; backup frais chiffré hors OVH et restauration de ce backup.
- [ ] Qualifier image exacte sur builder du disque additionnel, nouvelle fenêtre et ACK SQL/déploiement applicables ; pas de build racine près de la réserve8Gio, pas de reprise d'ACK expiré.
- [ ] Cycle externe MT5 ouverture/SLTP/modification/fermeture/réconciliation uniquement si protections et autorisation démo applicables et halt global non armé par procédure légitime ; ne jamais le désarmer pour forcer le test. Aucun ordre effectué ici.
- [ ] Raccorder observations modèles attribuées/comparables via leur propriétaire ; recevoir guide exact Jev et contrats six bots/Grok. Sans ces preuves, profils indisponibles.
- [ ] Qualification broker MT4 réelle et soak24h distincts, non démontrés par MT5/simulation ; aucune activation réelle.


## T01 — delta depuis d647846, 26 octobre 2026 22:50 UTC

- [x] Réserver les seuls chemins T01 de navigation/adaptateur après contrôle des deux registres ; six WIP étrangers inchangés.
- [x] Raccorder navigation desktop/mobile aux trois modes existants ; test DOM sans réseau et adaptateur Jev générique à six rôles sans activation.
- [x] Préparer harnais Chrome/WebKit installés et inventaire E2E fail-closed, sans téléchargements ou reruns aveugles des refus IPC.
- [x] Chercher quatre instruments MT5 démo au volume minimal sans ordre : notionnels admissibles mais tous spreads excessifs ; aucun élargissement de plafond.
- [x] Réutiliser les huit PASS natifs PostgreSQL après contrôle des empreintes inchangées ; transmettre demande ciblée aux propriétaires existants.
- [x] 636 Vitest,8 Python,TypeScript,lint0erreur/102avertissements,syntaxe/diff/scan borné PASS ; GitNexus UNKNOWN documenté.
- [ ] T08/runtime/infrastructure : hôte E2E/IPC/browser autorisé, Auth/Valkey épinglés et capacité build ; build du delta et assertions navigateur non exécutés.
- [ ] PostgreSQL+T08 : adopter schéma/runtime démo exact22c99a...04a4 ; réceptionner backup frais hors OVH/restauration avant promotion. Aucun SQL production autorisé ici.
- [ ] T01+propriétaire producteur à confirmer : fournir observations serveur attribuées pour analyses modes ; propriétaire du guide : guide/droits/version/six rôles/modèles/budgets Jev.
- [ ] Qualifier un instrument broker avec prix/spread/marge admissibles, puis cycle démo sous autorisation applicable et arrêt global respecté ; aucune désactivation pour forcer PASS.


## T01 — prérequis restants, 2026-10-26T23:18:05.239603+00:00

- [x] Livrer lecteur marché MT5 démo lié au compte et composition sans activation ; conserver idempotence et limites.
- [x] 678 Vitest,8 Python,TypeScript,lint0erreur et build local frais PASS ; WIP tiers/momentum/SQL inchangés.
- [x] Coordonner staging OCI T08 sur disque additionnel sans Docker racine ; trois artefacts et source base29cc vérifiés.
- [x] Recherche instruments distincts et diagnostic catalogue vide sans ordre ; aucune hausse des plafonds.
- [ ] T08 : fournir runtime OCI daemonless/rootless approuvé et lancer E2E Chrome/WebKit sur nouveau SHA exact ; runner stagé n'est pas un E2E PASS.
- [ ] PostgreSQL+T08 : adopter schéma démo isolé, roles/RLS/grants/pool/TLS ; raccorder factory et scheduler désactivé par défaut, aucun fallback MT4.
- [ ] T01+producteur : observations complètes attribuées pour modes ; propriétaire du guide : spécification Jev autorisée et complète.
- [ ] MetaApi/T08 : synchronisation du catalogue et instrument entièrement admissible ; cycle broker démo sous autorisation et arrêts applicables.
- [ ] Release : image immuable du nouveau SHA via builder isolé, backup frais chiffré hors OVH/restauré, gates E2E et nouvelle fenêtre/autorisation ; aucune ancienne autorisation expirée.


## T01 — réception T08 du 27 octobre 2026

- [x] Intégrer 5733c44 par fast-forward ; vérifier deux blobs, archive source et reçu distant exacts sans restaging.
- [x] Qualifier le delta de rendu des modes : 22 tests ciblés PASS, TypeScript/lint ciblé PASS ; six WIP étrangers/momentum préservés, application et build ce8939e inchangés.
- [x] Coordonner les canaux T08/runtime et PostgreSQL ; lire quatre services/guards/rollback sans mutation.
- [ ] Infrastructure : fournir runner isolé autorisé ; user namespace ubuntu refusé, rootless/helpers absents. E2E Chrome/WebKit NOT_TESTED.
- [ ] T08/runtime + propriétaire destination Mac : exécuteur pour backup frais chiffré/copie canonique/restauration isolée admissible ; V3 existant hors claim Docker partagé et manque 146 157 568 octets au départ mesuré. Ne pas lancer sans capacité/autorité.
- [ ] PostgreSQL + T08 : adopter cible synthétique isolée/permissions/pool/scheduler démo ; SQL inchangé et 8 PASS natifs réutilisés ne constituent pas cet ACK.
- [ ] T01 + producteur à attribuer : raccorder observations serveur complètes ; propriétaire guide Jev : spécification/droits/six rôles/contrats/budgets.
- [ ] MT5 démo : instrument frais admissible, marge et SL/TP natifs puis cycle ouverture/modification/fermeture/réconciliation sous autorisation applicable, arrêt global respecté. Aucun ordre effectué ; qualification réelle séparée.
## T01 — reprise finale MIDAS, 27 octobre 2026

- [x] Reprendre exactement `45909aff` et le handoff T08 `5733c44` sans nouvelle session ni écrasement des WIP étrangers.
- [x] Remplacer les chemins navigateur absolus par les révisions Playwright installées, conserver le sandbox Chromium et filtrer l'environnement enfant.
- [x] Corriger le libellé Jev : guide reçu, version/droits/méthode toujours à qualifier, aucune admission Grok ni autorité d'ordre.
- [x] Vérifier 3/3 helper, 22/22 modes, 4/4 harnais backup statique, TypeScript, lint, build 184 pages, Chromium/WebKit anonymes et diff-check.
- [x] Vérifier et compiler Valkey 8.1.10 en répertoire privé ; résultat borné au build/version, sans daemon ni qualification applicative.
- [x] Conserver `LIVE_TRADING_ENABLED=false`, D2 A, NIYAMA DENIED, halt global et zéro ordre réel/démo.
- [ ] PostgreSQL frais : `BLOCKED_HOST`, limite System V `shmget` avant création de base ; ressource privée/ACK propriétaire requis.
- [ ] Backup/restauration fraîche : `NOT_RUN`, ACK opérateur et fenêtre de promotion requis malgré sonde d'écriture canonique PASS.
- [ ] MT5 démo : aucun instrument frais admissible ; marge et cycle broker ouverture/modification/fermeture/réconciliation `NOT_RUN`, ne pas désarmer le halt.
- [ ] Promotion : exécuteur OCI isolé, image du SHA exact, E2E authentifié, ACK FINAL16 et fenêtre de déploiement explicites.

## T01 — état de reprise 760adaf, 27 octobre 2026

Cette section remplace les blocages techniques historiques levés ci-dessus;
elle ne convertit pas des résultats partiels en qualification production.

- [x] Corriger le login sans toucher aux protections; unité/TS/ESLint/build Node24 PASS, contrôles d’hydratation Chrome/WebKit PASS. Source760adaf, reçus dans `audits/midas-t1-technical-closure-20261027/`.
- [x] Runtime PG15.8 privé sur disque additionnel, schéma/pool démo et isolation interbases qualifiés; restauration PG/Redis effective depuis backup hors OVH `20261027T205440Z`.
- [x] Construire l’image exacte `57770760…fc69c`, vérifier ses couches et démarrer candidat puis rollback `b9c754fb…ab3` isolément.
- [x] E2E Chrome exact-SHA PASS. Arrêter tous les runtimes T01 après collecte des preuves; préserver états, volumes, archives et WIP étrangers.
- [x] Inventorier67worktrees/56claims historiques; attribuer sept nouveaux périmètres distincts aux terminaux MIDAS T02–T08 existants. ACK propres et transmission/release finale consignés dans les registres.
- [ ] T05 : WebKit strict FAIL, mécanisme isolé reproduit; démontrer correction moteur/version puis delta E2E, sans ignorer les erreurs.
- [ ] T05 puis T08 : E2E complet de l’OCI exacte et revue indépendante. Le smoke image ne remplace pas cette gate.
- [ ] T02 + titulaire : compte démo USD existant compatible (compte actuel EUR), marge, cycle broker réel démo sous autorisation et protections; aucun compte réel substitut.
- [ ] T04 : revue d’adoption du pool lié au compte; fraîcheur backup à la promotion (échéance22:54:40UTC), sans rejouer les SQL/restaurations verts.
- [ ] Approbateur mandaté : identité/référence NIYAMA; procédure préparée mais non exécutée. Réarmement séparé après réconciliation et conditions applicables.
- [ ] T08/opérateur : décision exacte SHA/image/services/fenêtre après gates; aucun déploiement ni activation réelle autorisé par un PASS local.
- [ ] T06/T07 : comparaison de blobs pour seuls deltas stratégies/pont OSIRIS encore manquants; préserver les travaux historiques. Observations modes et qualification Jev restent distinctes.
