# Recette indépendante T8 — 998299f — 13 octobre 2026

**Verdict : PAPER02 et RSC01 acceptés dans le périmètre testé ; ACK global REFUSÉ pour T8-998-AUTH-01, P1 de recette locale reproduit deux fois sur WebKit.** Les autres lacunes de la matrice restent ouvertes. Aucune déclaration de fonctionnement complet.

Sujet produit **998299f5281983dd3bdddce44a983eabb6bbf4c1**, worktree T1 `midas-t1-integration-20261012`, propre/gelé avant et après chaque commande. Branche QA existante `codex/midas-t8-qa-20261012`, parent86964786340fe2b6137a1f0384cde19c0f87d4a0 ; session01a12d50-29ec-7563-8c69-91eff4bc0dd8. ACK20:08:41UTC dans la boîte T8. Aucun fichier produit/config partagé modifié. Le SHA QA remis séparément ne remplace pas le SHA produit testé.

## Identité et commandes

[Précontrôle](authenticated-998299f/preflight.json) :1 065 intrants/config comparés aux blobs committés, quatre packages réellement résolus et leur contenu, lock installé,26 fichiers lus par NIYAMA ; mêmes vérifications après chaque exécution. Aucune installation implicite. POLICY_OK et environ26,5GB disponibles au départ. Mac arm64, Node24.21.0, Playwright1.62.1, Chromium151.0.7922.34/WebKit26.5. PostgreSQL18.4, GoTrue2.197.0, PostgREST16.2, Valkey8.1.10 locaux réels, identités A/B et marché synthétiques. [Environnement](authenticated-998299f/environment.json).

Commandes exécutées depuis le worktree T8 :

```sh
python3 -B audits/midas-t8-20261012/candidate-998299f.py preflight
python3 -B audits/midas-t8-20261012/candidate-998299f.py authenticated initial
python3 -B audits/midas-t8-20261012/candidate-998299f.py mutations initial
python3 -B audits/midas-t8-20261012/candidate-998299f.py webkitExpiry diagnostics
python3 -B audits/midas-t8-20261012/reconcile-998299f.py
```

Les trois commandes Auth construisent en production puis démarrent leurs propres enfants sérialisés. Nouvelle base jetable par commande, pas de réutilisation de3000 ou serveur tiers. Le runner des extensions remplace uniquement l'import du banc navigateur en mémoire, sans modifier T1. Toutes les attentes/POST vont au loopback autorisé. Chaque serveur et cluster de ces commandes est arrêté par son propre runner à la fin.

Démarrage local confirmé, depuis le worktree **T1** :

```sh
env -i PATH=/private/tmp/midas-t1-node24-20261012.NRxe8k/node-v24.21.0-darwin-arm64/bin:/opt/homebrew/bin:/usr/bin:/bin  NEXT_TELEMETRY_DISABLED=1  MIDAS_AUTH_DIRECTORY=/private/tmp/midas-t1-auth-20261013.DRRYpD  MIDAS_VALKEY_DIRECTORY=/private/tmp/midas-t1-valkey-20261013.0pGK2c/valkey-8.1.10/src  PLAYWRIGHT_BROWSERS_PATH=/private/tmp/midas-t1-node24-20261012.NRxe8k/playwright-browsers  MIDAS_QA_SOURCE_SHA=998299f5281983dd3bdddce44a983eabb6bbf4c1  node tests/authenticated/run-local.mjs
```

C'est un démarrage de recette : il initialise un backend jetable, build puis lance `next start --hostname 127.0.0.1 --port 4611` et TLS4612, exécute les navigateurs et ferme ses enfants. Aucun serveur persistant laissé ouvert. BuildID de la première exécution :`AFccBa6247lVdsrjRsjiV`. Les variables générées d'Auth éphémère ne sont ni affichées ni committées ; aucun `.env` consulté.

## Gates exécutées et réutilisées

| Ensemble | Résultat et provenance |
|---|---|
| Build Auth production/démarrage | PASS indépendant sur998299f ;176pages, backend neuf réel local |
| Banc Auth, Chrome et iPhone14/WebKit |17contrôles critiques par moteur PASS, plus oracles Auth/permissions/UI/API/SQL/CSV/PDF/logout/SW du banc ; zéro pageerror et zéro requête fournisseur |
| Extensions indépendantes T8 |19PASS/1FAIL distincts après retest WebKit ; premières preuves et échecs préservés |
| TypeScript local /lint | Preuves T1 réutilisées par hashes exacts :tscPASS, `tsconfig.json`, compiler installé ; lint0erreur/60warnings |
| Unit /React /paper /quota /NIYAMA | Preuves T1 réutilisées :877PASS+1SKIP /79PASS /48PASS /63PASS /PASS |
| Build public et E2E public | Preuves T1 réutilisées :176pages ;498PASS/492SKIP/0FAIL/0flaky |
| PostgreSQL multi-session /backend |29PASS /7PASS **historiques, NON RÉEXÉCUTÉS** ;140 intrants et quatre artefacts identiques c6→998 |

Ces ensembles ne s'additionnent pas. [Neuf gates réconciliées](authenticated-998299f/reuse.json) : zéro divergence parmi1 065 intrants, dépendances et lock. T1 exécutait ses gates précommit avec HEAD626 et WIP correspondant exactement aux blobs998 : ce n'est pas une exécution historique de998. Le FAIL quota sandboxTLS62PASS/1FAIL reste conservé à côté du rerun63PASS, sans édition source. Pour NIYAMA, les26 fichiers lus restent exactement ceux de l'exécution T8 précédente ([supplément](authenticated-998299f/niyama-supplement.json)). SQL :140 intrants incluant migration v7.0-entraide, sans faux PASS nouveau. Les nouvelles mutations navigateur ont bien interrogé PostgreSQL réel jetable.

## Résultats fonctionnels du banc Auth

[Rapport brut](authenticated-998299f/owner-report.json) : mauvais mot de passe/refus401, accès anonymes/routes protégées, droits Pro/free et compte étranger, logout même pendant panne Auth, aucun cache privé SW, pagination120A/2B, netB−24USDT. Paper : ouverture/clôture avec montants/frais SQL, UUID/rejeu sans doublon, panne/périmé/incomplet/crash sans mutation, limites de risque/kill-switch, reçus perdus et reprise. Backtest : résultat zéro avec oracle, historique partiel refusé, timeout natif/double action/paramètres préservés, scénario positif DCA oracleT4 **316,17016667USDT**, ancien résultat non affiché au changement de compte. Aucun stockage/export backtest inventé.

RSC01 : clics effectifs `/register` et `/forgot-password`, pageerrors=[] sur deux moteurs ; aucune exception filtrée. PAPER02 : corruption aval200minimal après refus réel503, SQL resteopen, absence de toast, P&L masqué, relecture GET200 et fermeture encore bloquée. Ensuite vraie clôture complète, P&L net et export concordants. Les extensions T8 vérifient séparément les variantes et les transitions affectées.

Débordement : document=viewport320/390/1440 sur les deux moteurs. Capture `owner-webkit-paper-390.png` affichée par T8 ; vérification bornée, revue exhaustive/focus/zoom/clavier reste T7. Console :43 erreurs réseau/refus injectés Chrome et41WebKit conservées ; aucune affirmation consolezero. `upstreamErrors=[]`, appels externes0.

## Extensions indépendantes et défaut restant

[Matrice exigence → parcours → test → résultat → SHA](authenticated-998299f/requirements-matrix.json) :71 lignes d’oracles/scénarios, avec provenances explicites ; ces lignes ne sont pas des suites additionnables. [Tentative initiale](authenticated-998299f/extension-initial-report.json) :Chrome10PASS, WebKit4PASS/6FAIL. [Diagnostic WebKit seul](authenticated-998299f/extension-diagnostic-report.json) :9PASS/1FAIL. Résultats distincts finaux :**19PASS/1FAIL**, zéro SKIP dans ces20scénarios. Brut sur30exécutions :23PASS/7FAIL ; cinq FAIL initiaux sont des assertions de clôture bloquées par la perte de session. Il n’existe aucune exécution complète verte des extensions. Les20 anciens cas T8 `PAPER_UI_ERROR`/`BACKTEST_UI_ERROR` exclus par le focus ne sont **pas rejoués ni requalifiés** ; les scénarios de faute réellement exécutés dans le banc Auth restent séparés.

PAPER02 : T8 vérifie en plus du reçu minimal trois reçus amputés (`user_id`, `quote_amount`, `fees`) à partir d’une forme de reçu réel. La corruption synthétique intervient seulement après refus réel503, ne crée aucune exécution SQL. Alerte « Clôture non confirmée », aucun toast de succès, P&L masqué, relecture200, clôture encore bloquée, exactement unPOST et SQLopen/frais/P&L inchangés. Ces trois variantes passent Chrome et WebKit. Vraie clôture finale200, toast, frais/P&L et export net concordent ensuite sur les deux moteurs. WebKit a été explicitement reconnecté avant ces assertions ; cela ne répare pas l’échec d’expiration.

SW : contrôleur natif actif, ancienne lecture A réellement terminée côté serveur après passage B, DOM de B inchangé, aucun cache privé. Limite conservée : pas d’accusé de lecture du corps par le navigateur. Mutations ouverture/clôture A→B : commitSQL confirmé, compteB intact et récupérationA ; réponses **CANCELLED_BEFORE_DELIVERY**, donc aucune preuve de POST terminal livré tardivement.

**T8-998-AUTH-01 — P1 de recette locale, T1 avec T2/T3.** [Reproduction et étapes de retest](authenticated-998299f/auth-expiry-defect.json). Dans WebKit/iPhone14, après un POST paper201 committé dont le reçu est retenu, l’UI passe à inconnu ; après expiration réelle (ancien token401), la fenêtre toujours visible ne possède plus de cookie Auth et affiche « Session expirée ». Next journalise deux `refresh_token_already_used`. Le diagnostic observe deux réponses `/auth/v1/token`200 à20:23:05.861/.885UTC puis400 à20:23:35.864 et20:25:05.869 ; aucun token/entête/corps secret enregistré. La capture initiale a été affichée par T8. Deux reproductions sur bases/builds frais du même998299f ; Chrome passe le même parcours. La reprise automatique du même UUID n’est donc pas validée sur WebKit.

Origine exacte **non établie** : concurrence de rotation client/serveur ou interaction avec le banc local GoTrue (JWT120s, rotation activée, reuse_interval0). Ces réglages acceptés sont inchangés ; T8 ne les affaiblit pas pour obtenir unPASS. Aucune fuite intercompte, double débit ou panne de production n’est déduite. T1 doit diagnostiquer avec T2/T3, corriger le propriétaire concerné, livrer un SHA immuable et faire rejouer expiration/reprise puis les flux Auth affectés. Ce blocage est local au candidat/banc, **pas un accès fournisseur manquant**. Aucun correctif produit T8.

## Les492SKIP restent492SKIP

[990 identités E2E publiques](authenticated-998299f/public-990.json), [rapprochement des492](authenticated-998299f/historical-492.json) :344 instances pertinentes/26groupes,82 assertions anciennes à réconcilier,62 assertions incompatibles NIYAMA,4 fournisseurs non exécutés. Chaque identifiant historique est retrouvé avec le même statut. Parmi344,52 équivalences locales **bornées**,40 partielles et252 sans nouvelle équivalence complète ; ces catégories ne sont pas des PASS et ne réécrivent pas les skips. Les mutations paper/backtest/SW sont aussi des exigences critiques hors344.

Non exécuté/encore partiel : inscription/recovery/admin complets, corps/UUID intercompte/rollbackHTTP (T2), expiration sans refresh utilisable et POST réellement livré tard (T3), panne/reprise amont/Retry-After et combinaisons paper (T3), reprise amont/paramètres tardifs backtest (T4), consommateurs/data/scoring/bus des lotsT6/T1. Un POST annulé avant livraison ne prouve pas un résultat terminal tardif. Six lots/28chemins producteurs non remis ; dépendances locales, pas un prétexte fournisseur. Les26groupes de la matrice conservent les résidus par assertion. Aucune restriction NIYAMA retirée.

## Performance

[Mesures et baseline](authenticated-998299f/performance.json), même protocole de navigation après login jusqu'à positions=2,11échantillons dont10répétitions par moteur, HTTP cache désactivé. Chrome premier130ms,p50/p95/p99=125/128/128ms ; WebKit148ms,140/151/151ms. Baseline626 :123ms,123/128/128 et138ms,137/149/149. Deltas p95 :0ms/+2ms ; aucune amélioration causale revendiquée. Ancien `coldMs` renommé honnêtement `firstAfterLoginMs`. **Vrai froid, distributions mutations/backtest et baseline comparable CPU/RSS NON MESURÉS**. Temps et RUSAGE enfants conservés ; RSS maximum d'un enfant attendu, pas somme simultanée des processus. iPhone14 émulé, pas appareil physique.

## Limites et remise

GitNexus T8 absent : impact tenté avant adaptation (`snapshot`, `authenticatedExtension`, `artifact`), repositorynotfound ; périmètre des imports contrôlé manuellement. Pas de certification exhaustive par un index T1 emprunté. Nouveau harnais uniquement dans l'audit T8 ; tests historiques préservés. Contrôles syntaxe, artefacts et motifs de secrets consignés dans `authenticated-998299f/validation.json`. `detect-changes` est tenté avant commit ; absence d’index T8 explicitement conservée, sans faux PASS graphe. `diff --check` strict signale neuf espaces/CR de progression dans les trois logs build bruts conservés exactement ; contrôle hors ces logs PASS, aucune retouche de preuve pour supprimer ces avertissements.

Local et intégration : ce candidat produit est réellement exécuté, le commitQA de cette recette reste à recevoir/intégrer par T1. Production/fournisseurs/appareils physiques : **NON TESTÉS**, aucun push/déploiement/achat/ordre réel. Remise, SHA QA et libération explicite horodatée après commit dans `.coord/handoffs/MIDAS-T1-20261012/T8.md` ; T7 attend sa réconciliation/allocation T1.
