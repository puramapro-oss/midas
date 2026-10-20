# MIDAS T1 — résolution des bloqueurs, 20 octobre 2026

**Résultat global : BLOCKED.** Candidat local qualifié `95347ef7ac4adf16f4b6f54d068584077798bd13`, incluant `2abbc0e` ; la production conserve `f630067fcbf7a4e51aa8a111da992094e26216e5`. Aucun nouvel ordre, token, consentement, plafond, arrêt, service partagé ou déploiement n'a été modifié. Les comptes de tests et les décisions sont dans `qualification.json`.

## Reprise et livraisons

Le lot reprend `234e77b` et les preuves scellées `877371a`. Les 121 fichiers de preuve et 48 sources Git ont été vérifiés. Les sources couvertes par les 362 tests T1 précédents sont inchangées : ces tests n'ont pas été rejoués. Les nouveaux contrôles portent sur les défauts et interfaces affectés, pas sur une recertification intégrale des applications PURAMA.

Le commit `2abbc0ea4f9114cdc9ffe43aff53754eece505c8` contient :

- Une nouvelle migration renforçant les identités du journal d'exécution et les validations numériques ; cinq défauts SQL reproduits puis corrigés.
- Le contrôle sémantique des réponses du watchdog, sa limite de lecture et ses erreurs expurgées.
- La réception exacte du noyau T06 corrigé `30abb26`, dans le watchdog existant, sans second superviseur.
- Les trois fichiers Alertes T07 `b8135a7`, qui présentent honnêtement leur simulation locale et valident la saisie.
- La fermeture des imports Docker des trois workers, testée avant toute image OVH.

La livraison T07 Signaux `cfa43dd7`/`69a04381`, libérée en réponse à la demande T1, a été reçue exactement dans trois fichiers, au commit T1 `95347ef`. Sept tests UI et trois régressions temporelles passent. Les versions rejetées et leurs contre-exemples restent conservés comme historique dans `dependencies/`.

## Matrice des fonctions

| Fonction | État prouvé | Preuve et limite |
| --- | --- | --- |
| HTTPS public `/login`, `/api/status` | PASS réel | HTTP 200, TLS vérifié à 18:20 UTC ; `runtime-rollback.json` |
| Quatre services MIDAS | PASS réel de santé | Healthy, zéro redémarrage, même image validée ; lecture 18:26 UTC. Cela ne prouve pas 24 h d'endurance |
| Token MetaApi chargé et identité Vantage | PASS réel en lecture | Coffre/runtime cohérents ; MT4 REAL, `tradeAllowed=true`, `investorMode=false` ; aucun secret exposé |
| Cotation ETHUSD et calcul de marge | PASS ponctuel | Cinq HTTP 200 à 18:36 UTC ; cotation 758 ms, spread 10,2514 bps, notionnel minimal 24,3994 USD, marge BUY/SELL 0,05 USD ; `market-current.json` |
| SL/TP MetaApi | BLOCKED qualification fournisseur | Déclarés dans la spécification ; aucune preuve d'ouverture, modification, déclenchement ou clôture chez le fournisseur dans ce lot |
| Kraken lecture et permission | PASS antérieur conservé | Preuves de la release f630067 ; aucun nouvel appel invariant ni nouvelle clé |
| Kraken protections simultanées | BLOCKED | Validation séparée SL ou TP antérieure ; `cl_ord_id` refusé avec Conditional Close ; double protection atomique non qualifiée, garde conservée |
| Intégrité SQL ordres/positions/coûts | PASS isolé | 42 tests de PL/pgSQL effectif, six migrations, PGlite PostgreSQL 18.3 ; aucune base de production écrite |
| Partiels, annulation, clôture et frais | PASS isolé | Reçus synthétiques, identité exacte, frais tardifs et rejeu ; pas une exécution broker |
| Modification de protections | BLOCKED technique | Opération distincte non implémentée/qualifiée de bout en bout ; rejet SQL fail-closed, plan `execution/PROTECTION-MODIFICATION-TEST-PLAN.md` |
| Ordre incertain et reprise | PASS de refus sûr ; BLOCKED adoption | Contrat pur de découverte antérieur, aucune adoption ou resoumission automatique ; rapprochement fournisseur durable encore à qualifier |
| Crash et concurrence SQL natifs | BLOCKED environnement | SysV 32/32 sur le runner Mac ; PGlite `fsync=off`, connexion unique. Aucun PASS WAL, coupure machine ou multi-session déduit |
| Watchdog et T06 | PASS local ciblé | HTTP 200 dégradé et anomalies de réconciliation désormais détectés, fraîcheur/latence/quotas de lecture contrôlés, déduplication d'alertes conservée |
| Supervision 24/7 complète | BLOCKED | Le nouveau résumé couvre les endpoints seulement ; pas une certification de toutes les données, six agents, reprise native ou endurance |
| Calendrier BEA | PASS antérieur, couverture partielle | Lecture publique réelle Mac/OVH et 29 tests conservés ; contexte neutre, aucune couverture crypto inventée |
| CoinMarketCal V2 | BLOCKED fournisseur/configuration | Ancien accès vérifié HTTP 403 et clé absente du coffre OVH ; droits V2 existants à confirmer, aucune répétition ni nouvelle clé |
| Six agents et HOLD | PASS de dégradation sûre ; BLOCKED IA complète | Trois dernières analyses réelles HOLD, modèle `unavailable_fallback`, `completion_verified=false` ; quatre observations admises, calendrier indisponible, risque indépendant |
| IAO / SMARANA / IA personnelle | BLOCKED propriétaire | Artefact canonique et ports gouvernés de mémoire, annulation/fin et runtime d'inférence non reçus. Aucun modèle lourd, moteur parallèle ou abonnement ajouté |
| OSIRIS / T04 | FAIL contrats, livraison exclue | Deux tests de composition PASS, cinq FAIL et trois diagnostics TypeScript : contradictions perdues, métadonnées synthétiques/expiration effacées, booléen manquant accepté |
| Interface Alertes | PASS local | Quatre tests affectés et lint ; alertes explicitement fictives/locales, pas de promesse de notification réelle |
| Interface Signaux | PASS local | Dix tests affectés : dates futures, intervalles inversés et expiration manquante restent inconnus ; aucun PASS navigateur authentifié déduit |
| Stripe / T08 | FAIL contrats, livraison exclue | Erreur SQL résolue ignorée avant `completed` ; changement de clé checkout pouvant créer deux sessions au rollback pour une intention |
| Isolation et journal d'audit | PASS isolé ciblé | RLS entre deux UUID, rôles navigateur interdits, journal immuable, annulation transactionnelle sur erreur. Aucun parcours client commercial global certifié |
| Consentements propriétaire | PASS de persistance ; BLOCKED approbation | Deux `pending`, trois acceptations légales, aucune révocation ni référence d'approbation ; RPC restrictif service_role seulement, non invoqué |
| Sauvegarde et rollback | PASS préparation antérieure / lecture | Backup chiffré 17:43 UTC et copie hors OVH vérifiés précédemment ; images/Compose/protections revérifiés. Aucune restauration ou bascule nouvelle exécutée |
| Livraison OVH | BLOCKED capacité et coordination | Pas d'image nouvelle ni d'ACK couvrant le candidat et sa migration |

## Tests et défauts corrigés

Le candidat de ce lot comporte **82 tests PASS** : 42 SQL, 26 watchdog/intégration/packaging, 4 Alertes et 10 Signaux. Les 14 tests Checkout isolés supplémentaires sont des tests de diagnostic, dont un contre-exemple de rollback : ils ne certifient pas une intégration fonctionnelle de T08. Les sept tests différentiels T04 donnent deux PASS et cinq FAIL. Les essais rouges intermédiaires ne sont pas additionnés à ces comptes.

Les trois défauts SQL initiaux sont la fusion de deux tickets MT4, le remplacement d'un identifiant d'ordre connu et une opération `modify` traitée comme clôture. La revue numérique a ensuite reproduit l'acceptation des chaînes `"NaN"` comme prix ou frais. Les cinq défauts sont corrigés et les preuves rouges sont conservées. Les gardes TypeScript existants n'exemptent pas les RPC internes de validation.

Le watchdog acceptait un HTTP 200 malgré un corps dégradé ou des anomalies de réconciliation. Les sondes bornées lisent désormais le contrat de chaque endpoint et retournent des motifs fixes. Le résumé T06 est limité à `endpoint_observations_only`, avec `fullQualification=false` et actions financières/redémarrages automatiques interdits.

TypeScript, lint ciblé et build local sont vérifiés sur les sources finales selon les reçus de ce dossier. Le build utilise une configuration publique synthétique `.invalid`, sans clés fournisseur : **cet artefact n'est pas déployable**. Le Dockerfile est contrôlé par un test de fermeture des imports ; la nouvelle image OVH n'est pas construite.

GitNexus a été exécuté avant édition des symboles et avant les commits. Les trois fonctions SQL ne sont pas indexées : UNKNOWN, avec revue manuelle HIGH annoncée avant modification ; le ledger appelant a un impact MEDIUM. Le delta principal compte 13 fichiers/209 symboles/deux flux UI, MEDIUM ; le delta Signaux trois fichiers/89 symboles, LOW. La comparaison historique à `main`, répétée après rafraîchissement privé de l'index, est CRITICAL et tronquée : 2 589 fichiers/13 689 symboles/580 flux. L'extraction des processus signale également des plafonds de parcours. L'absence d'un flux dans le graphe ne prouve donc pas son inexistence ; aucune certification exhaustive du dépôt n'est revendiquée.

Le contrôle final du dossier de preuves donne 125 fichiers/455 symboles de harnais, aucun flux produit affecté, LOW. Les fichiers JSON de résultat et de manifeste ajoutés après ce contrôle ne changent aucun code exécuté. Les journaux bruts conservent leurs espaces de progression et lignes finales : le contrôle whitespace du produit et des preuves hors `.log` passe, sans réécrire ces sorties pour les faire paraître différentes.

`SHA256SUMS.json` scelle les preuves ; `PRODUCT_SHA256SUMS.json` compare 64 sources à leurs blobs Git du candidat. Les sous-manifestes propriétaires et les preuves anciennes ont aussi été revalidés dans `integrity-review.json`. Depuis le worktree T1 :

```sh
python3 audits/midas-t1-blocker-resolution-20261020/verify-evidence.py
```

Ce vérificateur ne charge aucune clé et n'effectue aucun appel réseau, ordre ou écriture financière.

## Coordination et déploiement unique

La demande existe dans le canal FINAL16 T01 :
`.coord/handoffs/FINAL16-20261012/T01/MIDAS-DEPLOYMENT-WINDOW-20261020/FROM-T1-POSTDEPLOY-DEPENDENCIES.md`.
FINAL16 T08 INFRA en reçoit la mise à jour dans son canal existant. Les demandes de correction T04, T08 et d'artefact IAO/SMARANA sont déposées dans les handoffs correspondants ; aucune réception ou approbation propriétaire n'est inventée.

À 18:26 UTC, OVH dispose de **7 239 663 616 octets libres**. Le gate avant build est **8 589 934 592 octets** : manque **1 350 270 976 octets**, avant marge. Aucun fichier, cache partagé, volume, sauvegarde, secret ou segment IPC tiers n'a été supprimé. Une entrée de cache MIDAS de 390,7 Mo déjà identifiée ne démontre pas une capacité suffisante et ne justifie pas un nettoyage global.

Le plan `deployment-plan.json` borne le futur changement aux services Compose `app`, `watchdog`, `live-worker`, `analysis-worker` et à la nouvelle migration restrictive. Une nouvelle fenêtre doit préciser début/fin UTC, commit, image/digest, migration et absence de maintenance concurrente. L'ancien ACK f630067 a expiré à 17:06 UTC et ne couvre pas ce lot.

Séquence après levée des gates : vérifier capacité/réservations, qualifier les gates SQL natives restantes, construire l'image avec configuration de production protégée, vérifier image/Compose, actualiser la sauvegarde chiffrée et sa copie hors site, obtenir l'ACK exact, appliquer la migration transactionnelle, recréer uniquement les quatre services sans dépendances, vérifier HTTPS/REST/RPC, guards, empreintes des lignes financières, logs et stabilité. Aucun ordre ni approbation de consentement.

Rollback prévu : image **f630067**, digest `sha256:a348a758059fd5825c6bc58ca87981372a515cd29b74afb04ceb710f0c1ca91f`, sur ces quatre services uniquement. **Conserver la migration restrictive et le coffre courant**. Aucune restauration de dump financier pour un rollback applicatif ; aucun retour automatique aux fonctions SQL vulnérables. Le test de rollback réellement exécuté reste distinct de cette préparation.

## Interventions restantes

1. **FINAL16 T08 INFRA / T01 CHEF** : fournir la capacité prouvée ou un runner de build autorisé, puis une fenêtre écrite couvrant le candidat exact et la migration. La demande unique est déjà transmise.
2. **Responsable du runner de test** : fournir un emplacement IPC natif sûr ou un runner PostgreSQL autorisé pour les gates crash/concurrence ; aucun segment d'un autre terminal n'est repris.
3. **Propriétaires T04, T08, IAO/SMARANA** : corriger les contrats précisément documentés et livrer des SHA qualifiés. Ce sont des dépendances techniques coordonnées, pas des clés à demander à l'utilisateur.
4. **Titulaire Vantage/MetaApi** : désigner un compte MT4 démo existant distinct dans Vantage → comptes de trading et MetaApi → MetaTrader accounts. La configuration privée prévue est absente ; utiliser le canal sécurisé existant, jamais Codex. La procédure et les champs nécessaires sont dans `deploy/ovh/METAAPI-DEMO-QUALIFICATION.md`.
5. **Administrateur de l'accès CoinMarketCal existant** : confirmer son droit V2 ou obtenir une réponse fournisseur. Le repli BEA reste partiel ; aucune souscription ou clé nouvelle n'est présumée nécessaire.
6. **Responsable financier mandaté, après qualification** : décision traçable par compte/fournisseur avec référence réelle, puis opérateur serveur habilité pour le RPC existant. Le rôle Google propriétaire ou SQL `service_role` ne crée pas un mandat. Les consentements ne sont ni recréés ni approuvés par ce lot.

Les étapes techniques de modification SL/TP, d'adoption d'ordre incertain et de qualification fournisseur restent à achever à partir des contrats validés et du compte démo, sans abaisser le risque. Une autorisation distincte est encore nécessaire avant toute activation ou premier ordre réel. Les détails sont dans les deux procédures financières/démo et le plan d'exécution de ce dossier.

**MIDAS personnel, clients, Kraken réel, Vantage réel, IA open source et autonomie 24/7 restent BLOCKED.** HTTPS et les lectures MetaApi sont réellement opérationnels. Les garanties D2=A, NIYAMA=DENIED, `LIVE_TRADING_ENABLED=false` et arrêt global actif sont conservées ; les arrêts individuels restent exactement à leur baseline, Kraken false et MetaApi true.
