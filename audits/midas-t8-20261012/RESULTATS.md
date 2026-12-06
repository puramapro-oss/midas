> État courant : [recette indépendante du candidat intégré27b9e5a](RECETTE-27b9e5a.md). Le rapport ci-dessous conserve la livraison historique sur df14 ; ses défauts guard/réconciliation ont maintenant été retestés sur le SHA livré.

# T8 — livraison des reproductions indépendantes

État au 2026-10-12 : **QA locale livrable, recette intégrée BLOQUÉE**.
T1 annonce toujours `SHA_FINAL_INTEGRE=NONE`, `T8_FINAL_VALIDATION=WAITING`.
Ce document actualise le précontrôle historique sans transformer les résultats des autres branches en preuves T8.

## Identité des preuves

- Branche QA : `codex/midas-t8-qa-20261012`, base `9cf7b1d5c349b2d8b1dc2da6463c01bdb217bded`.
- Sujet exécuté : **objets Git committés** de `df14d1f2f3064f4673a76aaa8fa679bc10dcefb9`, commit commun T1, expressément NON final.
- Blob réconciliation : `b58fd3a49902a171d4fdd8aca3d6adf5d7ec4002`.
- Blob garde : `0082649fb57a30baefdfbccafccb51f4f97c0f45`.
- Environnement : macOS 26.7 arm64, Node **24.21.0** déjà installé par T1, aucun npm/install/binaire téléchargé par T8. Métadonnées et empreintes des trois fichiers QA : `qa-run.json`.
- Environnement enfant limité à `PATH` et `MIDAS_QA_SOURCE_SHA`. Aucun fichier `.env*` lu, aucun secret hérité par le processus de test, aucune connexion réelle.
- Réconciliation pure importée après suppression des types par Node ; dépendance runtime refusée. Garde exécuté dans une VM avec fs/net/fetch factices ; même ses chemins défaillants ne peuvent joindre une DB ni lire un fichier réel.
- Aucun fichier produit, configuration Playwright, workflow, moteur paper, lockfile ou dépendance modifié. Aucun WIP propriétaire consommé.

Le SHA des tests est celui du commit contenant ce dossier, transmis dans le handoff T8. Le SHA **du sujet** est différent et imprimé dans chaque fichier TAP. Une future exécution doit fournir explicitement son SHA complet ; aucun repli silencieux sur HEAD.

## Résultat effectivement exécuté

Commande depuis le worktree T8 :

```sh
env -i PATH=/usr/bin:/bin:/opt/homebrew/bin \
  MIDAS_QA_SOURCE_SHA=df14d1f2f3064f4673a76aaa8fa679bc10dcefb9 \
  /private/tmp/midas-t1-node24-20261012.NRxe8k/node-v24.21.0-darwin-arm64/bin/node \
  --test --test-concurrency=1 --test-reporter=tap \
  audits/midas-t8-20261012/runtime-isolation.test.mjs \
  audits/midas-t8-20261012/reconciliation-regressions.test.mjs
```

**19 tests : 6 PASS, 13 FAIL, 0 SKIP, 0 annulé, 0 TODO ; exit 1.**
`qa-regressions.tap` conserve les erreurs réelles. `matrice-tests.json` relie chaque cas au SHA, au fichier et aux exigences. Les FAIL sont des défauts reproduits, jamais comptés comme des succès du produit.
Seuls les espaces de fin de ligne du TAP ont été retirés pour le contrôle Git ; les empreintes avant/après sont conservées dans `qa-run.json`, sans modification de résultat, message ou durée.

Trois `node --check` : PASS. Durée mesurée du processus complet : **200,088458 ms**, une exécution ; durée TAP 173,283709 ms. Ce sont des coûts de tests locaux en mémoire, PAS la latence d'un parcours, d'un adaptateur ou d'un fournisseur. Aucune baseline applicative, percentile, mesure à froid/chaud ou ressource applicative n'est revendiquée.

## Défauts attribués et reprise demandée

| ID | Impact / gravité | Reproduction et résultat sur df14 | Propriétaire et retest |
|---|---|---|---|
| T8-07a | Élevé, intégrité du contrat broker dormant | Trois contradictions terminales renvoient `mark_canceled` ou `mark_filled` au lieu de `alert_mismatch` ; une réponse partielle plus ancienne renvoie `update_fills`. **4 FAIL**, 2 contrôles cohérents PASS | **T1** : réconcilier d'abord les correctifs tiers existants `3e542c9`/`fadf37f` et confirmer l'arbitrage attendu. T8 n'en réécrit aucun. Retester le blob intégré avec ces six cas |
| T8-09 | Élevé, blocage de la preuve d'isolation | Le garde laisse passer les lectures promises/callback/stream, chemin Buffer et URL encodée d'un nom `.env`. **5 FAIL** ; lecture synchrone string interdite et source ordinaire permise : 2 PASS | **T1**, propriétaire du garde : fermer les chemins pertinents ou fournir un confinement indépendant attesté ; retest sur son SHA. Les noms de fichiers de test sont factices, aucune fuite réelle observée |
| T8-10 | Élevé, blocage de l'exclusion d'une DB réelle | Socket loopback5432, host implicite, socket Unix et fetch loopback hors service réservé acceptés par le garde. **4 FAIL** ; host externe socket/fetch refusé : 2 PASS | **T1**, avec T3 pour la réservation du cluster : démontrer une destination exclusivement synthétique et l'absence d'accès au PostgreSQL tiers. Retester sans ouvrir ces connexions réelles |
| T8-01 | Bloquant recette intégrée | Aucun SHA final livré ; T8 sans installation locale, créneau lourd T3 encore OPEN | **T1** : remettre un candidat intégré exact, le worktree/installation/configuration et un créneau T8. Le silence des propriétaires ne vaut pas transfert |
| T8-06/08 | Élevé, couverture non démontrée | Auth A/B/expiration/logout, montants UI/API/stockage, pannes intégrées, reprises, parcours critiques et performances restent sans preuve T8 | **T2/T3/T4/T7**, coordination T1 : livrer les contrats synthétiques puis permettre leur recette intégrée |

Les tests du garde expriment la condition nécessaire à la mission « aucune base réelle / aucun `.env` ». Ils ne prétendent pas que le garde Node promet une isolation OS : T1 indique explicitement le contraire. Son insuffisance comme preuve autonome ne démontre aucune connexion effectuée. Le module broker se décrit comme dormant et non raccordé aux routes ; aucun impact trading réel déduit.

## Matrice exigence → parcours → test → résultat → SHA

`NR` = NON EXÉCUTÉ par T8. Aucun test ignoré n'est un succès.

| Exigence | Parcours / preuve | Test | Résultat T8 | SHA du sujet |
|---|---|---|---|---|
| 1. Traçabilité | Objet Git immuable, commande, environnement, empreintes | committed-source + métadonnées/TAP/matrice | 19 cas tracés ; candidat final absent | df14d1f2 complet ci-dessus |
| 2. Réutilisation / lacunes | Contrats existants inchangés ; nouveaux cas limites | 2 fichiers QA autonomes | 6 PASS / 13 FAIL | df14d1f2 |
| 3. Installation / tsc / lint / build / start | Worktree et dépendances du candidat exact | Commandes ci-dessous | NR ; pas d'installation T8 | final absent |
| 4. Auth / expiration / logout / A-B / refus | Deux identités synthétiques et révocation serveur | QA-AUTH proposé au précontrôle | NR | final absent |
| 5. Éducatif/paper / marché / analyses / historique / export | Parcours autorisés avec contrats intégrés | E2E existantes + QA intégré à compléter | NR | final absent |
| 6. Montants | Jeu unique UI/API/stockage/export | QA-AMOUNTS avec T3/T4/T7 | NR | final absent |
| 7. Pannes / reprise / doubles actions / inconnu | Réponses terminales contradictoires et périmées | reconciliation-regressions | 2 PASS / 4 FAIL, portée fonction pure seulement | df14d1f2 |
| 8. Navigateurs | Desktop Chrome et iPhone14/WebKit | Projets Playwright T1 | NR | final absent |
| 9. Serveur du bon SHA | Garde avant démarrage + identité serveur | runtime-isolation ; attestation serveur encore absente | 4 PASS / 9 FAIL ; aucun serveur lancé | df14d1f2 pour le garde |
| 10. Clavier / focus / mobile / console | Parcours navigateur complet | E2E existantes et compléments attendus | NR | final absent |
| 11. Performance | Froid/chaud/ressources/baseline | Protocole dans PRECONTROLE | NR ; durée du runner exclue | final absent |
| 12. PostgreSQL multi-session | Cluster jetable exclusif avec T3 | tests/paper et test:postgres | NR ; créneau T3 ouvert | final absent |
| 13. Défauts / propriétaires / retest | Reproductions exécutables et handoff T1 | T8-07a/09/10 | Défauts reproduits ; correctifs intégrés non remis | df14d1f2 |
| 14. NIYAMA | D1=C/D2=A/D4=A et refus conservés | check-niyama + scénarios intégrés | NR ; aucun contrôle modifié par T8 | final absent |

## Commandes applicatives et prérequis

Toutes **NON EXÉCUTÉES par T8 sur un candidat intégré** : `npm ci`, `npm run test:unit`, `npm run test:paper`, `node scripts/check-niyama-decisions.mjs`, `npm run test:postgres --prefix tests/paper`, `npm run lint`, `npm run build`, `npm run test:e2e` et **`./node_modules/.bin/tsc --noEmit --project tsconfig.json --incremental false`**. Le compilateur doit être celui du worktree validé. `test:all` ne remplace pas PostgreSQL multi-session. Installation T8 absente = gates dépendantes NON EXÉCUTÉES.

Corrections constatées dans le commit commun T1 par lecture des blobs : scripts paper/typecheck élargis, test:unit inclut src/app, port loopback4611 réservé, refus d'URL externe, `reuseExistingServer:false`, démarrage production synthétique et workflow Chromium/WebKit. Les écarts de configuration du précontrôle ne doivent donc pas être annoncés inchangés. Leur bon fonctionnement sur le candidat final reste à vérifier.

T1 rapporte sur son propre état 11/12 tests navigateur PASS et un FAIL WebKit `sw.js` ; **résultat déclaré par T1, non exécuté ni certifié ici**. Les autres résultats T1/T2–T7 ne sont pas additionnés aux 19 cas T8.

Les quatre packages externes `file:../packages` ne sont pas suivis dans le Git parent selon la rectification T1. Leur provenance immuable reste **UNKNOWN** : la référence au SHA parent dans PRECONTROLE ne lie pas leur contenu. Les huit deltas ChatGPT non publiés demeurent non récupérés selon T1.

**Commande de démarrage local confirmée par T8 : aucune.** La commande candidate T1 `node tests/midasquota/local-runtime.mjs start 4611`, après son build synthétique, devra être confirmée sur le worktree et SHA final avec ses garanties d'isolation. Aucun serveur inconnu port3000 réutilisé.

## Contrôle du lot et livraison

GitNexus impact tenté avant ajout : dépôt/index `midas-t8-qa-20261012` absent. Détection avant commit consignée dans `gitnexus-precommit.json` ; aucune couverture du graphe prétendue. Aucun index lourd lancé pendant le créneau T3. Revue directe limitée aux nouveaux tests et aux documents T8 ; aucun symbole produit édité. Le lot corrige la couverture QA, il conserve les régressions produit FAIL à transmettre.

Le commit QA local ne certifie ni l'intégration, ni une installation, ni un fournisseur, ni la production. Le handoff T8 donne son SHA exact, les défauts destinés à T1 et le blocage externe. Aucun push, déploiement ou ordre.
