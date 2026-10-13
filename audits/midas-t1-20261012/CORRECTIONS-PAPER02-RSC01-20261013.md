# T1 — correctifs du candidat refusé 626a02c

Date : 13 octobre 2026. Base : `626a02c065a9d675130a9075d64363fb38e76d90`.
Auteur unique : T1 canonique, assemblage `codex/midas-t1-integration-20261012`.
Le SHA immuable et la liaison postcommit sont publiés dans la boîte canonique `.coord/handoffs/MIDAS-T1-20261012/T1.md` du dépôt PURAMA. Ce rapport est une preuve du contenu précommit, pas une exécution d'un SHA futur.

## Corrections livrables

- **T8-626-PAPER-02/P1** : `src/app/dashboard/paper/paper-close-receipt.ts` valide l'enveloppe API existante et réutilise `recordedTradeDto` pour les montants, frais, P&L et dates. Propriétaire Auth, position, montants d'entrée et actions doivent concorder. Un HTTP200 ne suffit plus. Aucun second moteur financier.
- `src/app/dashboard/paper/page.tsx` exige ce reçu avant tout toast. Sinon état inconnu, statistiques retirées et relecture authentifiée `no-store` avec Actualiser. Une position encore ouverte ne débloque pas une nouvelle clôture automatique. Changement de compte : démontage/annulation, réponse tardive ignorée.
- `paper-ui.test.tsx` : reçu valide et douze variantes invalides, dont le reçu minimal T8, mauvais propriétaire/id, frais absents/négatifs/inférieurs aux frais d'entrée, montants changés, P&L non fini, mauvaise origine et action étrangère. **RED 11 FAIL/29 PASS → GREEN 40 PASS**. Logs `corrections-20261013/paper02-{red,green}.log` conservés.
- **T8-626-RSC-01/P2** : `src/app/login/page.tsx` désactive seulement le préchargement spéculatif des liens register/forgot-password. Les deux vrais clics sont exercés dans `tests/authenticated/browser-acceptance.mjs`. Aucun filtre pageerror, suppression d'exception, changement CSP ou service worker.
- `tests/authenticated/incomplete-close-regression.mjs`, raccordé dans `critical-journeys.mjs`, reprend exactement la corruption aval T8 : vrai backend503, réponse substituée200 incomplète, SQL reste open, aucun toast de succès, état inconnu puis vrai GET200 toujours open. Réponse positive complète, UI/API/SQL/frais/net et export exercés ensuite. Aucune API financière simulée par un faux POST métier.
- Le libellé de performance trompeur `coldMs` devient `firstAfterLoginMs`. Il ne désigne pas un vrai démarrage froid.

Les sept fichiers produit/test ci-dessus constituent tout le delta fonctionnel. API, SQL, droits de production, contrats partagés, manifests, lockfile et CI inchangés. D1=C, D2=A, D4=A et NIYAMA conservés. La compétence impeccable a guidé uniquement l'état d'erreur honnête et la vérification responsive, sans refonte.

## Réception et propriété

Libération T8 explicite `2026-10-13T13:07:54.601200+00:00`, intégralité du handoff lue. **86964786340fe2b6137a1f0384cde19c0f87d4a0** reçu : 64 chemins sous `audits/midas-t8-20261012/` importés à l'identique, sans écraser BATON/task_plan de T1. Les échecs et captures de626 restent des preuves de REFUS, pas des PASS de ce correctif.

Contrôle détaillé : `corrections-20261013/paper02-rsc01-reconciliation.json`. T2 e4b24a1, T3 9b22205, T4 fee8c02, T5 21848e5, T6 9cf7b1d, T7 b00f155, T8 8696478. HEAD, index, WIP et empreintes des sept producteurs vérifiés ; T2–T7 inchangés depuis l'allocation de12:25UTC. T3 conserve69 entrées, T6 83 dont76 indexées. Aucun nouveau lot produit T2/T3/T4/T6 livré avec transfert ; aucun ancien WIP importé.

Les six lots/28 chemins de `T1-LOTS-626a02c.md/.json` restent mono-auteur : T2 sécurité, T3 PM-04/05/rollback, T4 BT-03/04, T6 sources/scoring/bus. Pas de nouvel audit demandé, session relancée ou droit repris par silence. Git-dir/index/builds distincts ; quatre chemins ../packages résolus pour chaque worktree.

## Exécutions fraîches, sérialisées

Node24.21.0/npm11.19.0 ; Playwright1.62.1, Chromium151.0.7922.34 et WebKit26.5. Build Auth de production, GoTrue2.197.0/PostgreSQL18.4/PostgREST16.2/Valkey8.1.10 jetables exclusivement. Aucune clé fournisseur.

Commande Auth exécutée depuis l'assemblage T1 :

```sh
env -i PATH=/private/tmp/midas-t1-node24-20261012.NRxe8k/node-v24.21.0-darwin-arm64/bin:/opt/homebrew/bin:/usr/bin:/bin \
  NEXT_TELEMETRY_DISABLED=1 \
  MIDAS_AUTH_DIRECTORY=/private/tmp/midas-t1-auth-20261013.DRRYpD \
  MIDAS_VALKEY_DIRECTORY=/private/tmp/midas-t1-valkey-20261013.0pGK2c/valkey-8.1.10/src \
  PLAYWRIGHT_BROWSERS_PATH=/private/tmp/midas-t1-node24-20261012.NRxe8k/playwright-browsers \
  node tests/authenticated/run-local.mjs
```

Résultat `corrections-20261013/midas-auth-local-5H7MKu/report.json` et reçu d'import voisin : **PASS Chrome et WebKit, 17 contrôles critiques chacun**, build176pages, buildId `Io90oEfEhMb1AI0dLTxU_`. PageErrors non filtrées=[], externalRequests=[], upstreamErrors=[]. Les consoleErrors de pannes/refus volontairement injectés restent visibles ; ne pas annoncer « console sans erreur ». Premier démarrage sandbox : bind4611 EPERM avant backend, même commande réexécutée avec autorisation locale et PASS. Tous les enfants du banc arrêtés par son teardown, aucun processus tiers arrêté.

Paper document=viewport à320/390/1440 sur les deux moteurs. Capture WebKit390 effectivement affichée/inspectée : pas de débordement document ; table à défilement interne. Ce contrôle ne remplace pas la revue exhaustive T7 clavier/focus/zoom/bandeau/navigation.

Navigation paper après login : premier127ms Chrome/143ms WebKit ; dix observations suivantes, p50/p95/p99=128/133/133ms et156/239/239ms. Même processus, cache HTTP désactivé et appareil émulé ; aucun gain causal, démarrage froid réel, percentile de mutation/backtest ni baseline comparable CPU/RSS revendiqué.

Gates exécutées avec le runner existant :

```sh
env -i PATH=/private/tmp/midas-t1-node24-20261012.NRxe8k/node-v24.21.0-darwin-arm64/bin:/usr/bin:/bin \
  node audits/midas-t1-20261012/run-integration-gates.mjs <label>
```

Chaque label est lancé séparément/en série. Commande effective complète, dates, statut, 1065 intrants et dépendances dans chaque JSON `integrated-gates/` ; logs voisins non tronqués. Digest commun **ea535e3cd38d29f62d024ffab20dca94b67eb59a711c04c28087bf6aa7abe946**.

| Label | Preuve (préfixe 2026-10-13T) | Résultat |
|---|---|---|
| lint | 17-42-32-094Z | 0 erreur,60 avertissements (51 antérieurs +9 QA importée) |
| typecheck | 17-43-01-643Z | PASS |
| unit | 17-43-07-996Z | 877 PASS,1 SKIP |
| react | 17-43-23-231Z | 79 PASS |
| paper | 17-43-27-453Z | 48 PASS |
| quota | 17-43-28-636Z | 62 PASS,1 FAIL sandbox TLS, conservé |
| quota | 17-47-08-752Z | 63 PASS, même code hors restriction sandbox |
| niyama | 17-47-09-723Z | PASS |
| publicBuild | 17-47-09-874Z | PASS176pages |
| publicE2E | 17-47-17-740Z | 498 PASS,492 SKIP,0 FAIL,0 flaky ; Chrome +iPhone14 |

Échec quota : OpenSSL refusé sur `/dev/stdout` par le sandbox (« Invalid synthetic local TLS fixture »). Après diagnostic et autorisation, même test sans changement produit passe. Aucune garde réseau, assertion, CSP, quota ou permission affaiblie.

## Preuves conservées, non rejouées

Backend7 et PostgreSQL multi-session29 de T8/c6 : **140 intrants égaux**, incluant schema.sql et migration v7.0-entraide. Les quatre hashes de rapports/logs historiques et les quatre digests packages correspondent à `authenticated-626a02c/reuse.json`. Réutilisation bornée, pas nouvelle exécution ; les nouvelles mutations navigateur ont en revanche utilisé une vraie base PG jetable. Les autres anciens résultats ne sont pas ajoutés à ces compteurs.

GitNexus626 reindexé avant modifications ; impact PaperWorkspace LOW/1 appelant, LoginContent LOW/1 appelant ; symboles non résolus signalés UNKNOWN, analyse directe complémentaire. Graphe partiel (924 candidats d'entrée et1170 callees écartés,13 parcours tronqués), pas de certification exhaustive. Detect-changes staged avant commit :107 fichiers,13 symboles (dix fonctionnels attendus et trois sections documentaires), risqueLOW, aucun processus retourné ; les nouveaux helpers ne sont pas encore des nœuds du graphe626. Contrôle manuel des sept fichiers et blobs QA effectué.

Les preuves précommit seront reliées aux blobs du SHA final, sans les renommer en exécutions du futur SHA. Les19 régressions QA immuables seront exécutées avec ce SHA explicite ; résultat et gel dans le reçu postcommit de T1. T8 doit encore donner son ACK indépendant.

## Reste exact, non clos

- **T8** : retest indépendant PAPER02/RSC01 et limites des parcours critiques ; aucune validation finale indépendante à ce stade. Ancienne extension626 :30PASS/2FAIL sur plusieurs tentatives, pas un run global vert.
- **T7** : revue réellement affichée S01–04/register/paper/backtest, clavier/focus/zoom200%,320/390/1440, bandeau et navigation mobile. Après libération T8 et allocation explicite, pas de navigateur privé.
- **T2** : UUID intercompte/corps forgé/real-close/rollback HTTP et gardes admin/résidus sécurité. **T3** : PM-04 combinaisons restantes/reprise/Retry-After ; PM-05 expiration sans refresh utilisable et terminal tardif réellement livré. **T4** : BT-03 amont/reprise et BT-04 paramètres tardifs. Les PASS aval401/403/429/500/malformed déjà scellés par T8 ne prouvent pas la panne amont ; les réponses POST annulées A→B ne prouvent pas une livraison tardive.
- **T6** : sources macro/defi/onchain, scoring/confluence, bus ; consommateurs T1 après contrat transféré. Les lecteurs/sentiment/CCXT corrigés auparavant ne ferment pas ces dettes. D2 fermé n'est pas une correction.
- **344 instances/26groupes** : crosswalk T8 et overlay626 conservés sans reclassement opportuniste ; 52 équivalents bornés/40partiels/252sans nouvelle équivalence complète dans cet overlay. Les492 SKIP restent492 SKIP (344pertinents/82anciens/62NIYAMA/4provider). Aucun stockage/export backtest ni attente juridique inventés.

Ces restes locaux sont des travaux d'équipe et de validation, pas un besoin de clé réelle ni une intervention utilisateur. Les allocations détaillent déjà chemins/auteurs/dépendances/critères et transfert WRITES_STOPPED=YES ; seuls les lots remis peuvent être intégrés.

## Dépendances externes distinctes

1. Propriétaire OSIRIS : fournir chemin canonique, SHA, source/globe/specifications et contrats/handoff nominatifs OSIRIS–AKASHA–VAJRA–SATYA/PRAMANA, ainsi que données/licences autorisées. Recherche bornée documentée dans OSIRIS-INTEGRATION.md, aucun moteur retrouvé à remplacer ; OSIRIS reste séparé.
2. Propriétaire de l'ancien environnement ChatGPT : exporter les huit fichiers originaux/diff et SHA mentionnés dans la mission. Leur récupération originale n'est pas prouvée ; des chemins homonymes locaux ne prouvent pas cette origine.
3. Propriétaires des quatre packages : fournir références immuables accessibles pour CI/hors Mac. Les sources et hashes locaux fonctionnent ; npm ci hors de ce Mac n'est pas certifié par cela.
4. Propriétaire des données prévisionnelles : livrer dataset inédit autorisé/versionné et protocole accepté avant comparaison avec/sans signaux. Aucun nouveau moteur/agent ni accès Polymarket réel.

Aucune de ces dépendances ne bloque cette recette synthétique locale. CODE/TESTÉ : delta T1 ci-dessus. INTÉGRÉ : au SHA remis après commit. DÉPLOYÉ=NON. Clôture globale NON CERTIFIÉE tant qu'ACK indépendant, revue T7 et exigences restantes manquent.
