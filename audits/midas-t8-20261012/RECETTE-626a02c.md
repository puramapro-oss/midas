# Recette indépendante T8 — 626a02c — 13 octobre 2026

**ACK FINAL REFUSÉ : un P1 et un P2 produit reproduits.** Le candidat intégré `626a02c065a9d675130a9075d64363fb38e76d90` est resté propre et gelé. Les corrections possibles du harnais T8 sont testées; aucun fichier produit, harnais T1, configuration partagée ou verrou n'a été édité. Remise du commit QA et libération horodatée dans la boîte T8 de `.coord/handoffs/MIDAS-T1-20261012/`.

Le SHA QA de cette livraison n'est pas le SHA produit testé. Local : recette partielle avec défauts ouverts. Intégration : candidat T1 exécuté réellement, nouveaux artefacts QA pas encore reçus/intégrés par T1. Production, fournisseurs et appareils physiques : non testés, aucun déploiement.

## Identité et environnement

- Session T8 existante `01a12d50-29ec-7563-8c69-91eff4bc0dd8`; branche QA `codex/midas-t8-qa-20261012`, parent QA `e2decd8250c82cf071832086c4c6225df9c4704b`.
- Candidat : `/Users/matissdornier/purama/midas/.worktrees/midas-t1-integration-20261012`, branche `codex/midas-t1-integration-20261012`. Passation T1 du 13 octobre 02:42UTC lue, ACK publié à12:19:54UTC, créneau exclusif attribué par T1.
- Avant/après chaque exécution : HEAD, worktree propre, **1 058 intrants** comparés aux blobs626, quatre packages réellement résolus et lock installé vérifiés. Manifeste de référence `2026-10-13T02-30-55-902Z-publicE2E.json`, SHA256 `8f41b6510d00fa280fcab567950a97024fb958dd6d7e80574618794717abc532`; lock installé `ef6f03ce37d94d3735a2f01fc25219684ca27b9ab24276f653193db408ad2c93`. Voir [précontrôle](authenticated-626a02c/preflight.json) et les reçus de commandes.
- macOS26.7/25G229, arm64; Node24.21.0, Playwright1.62.1, Chrome151.0.7922.34 et WebKit26.5/iPhone14 émulé. Matériel Apple M4 Max/48GiB attesté sur cette machine à00:27UTC dans la preuve précédente; nouvelle lecture CPU/RAM refusée par le sandbox, OS/architecture revérifiés. Ce n'est pas un laboratoire isolé.
- GoTrue2.197.0, PostgreSQL18.4, PostgREST16.2 et Valkey8.1.10 réels **locaux**, bases neuves exclusives dans des répertoires temporaires distincts. Identités ordinaires A/B et droits Pro synthétiques acceptés; données marché brutes simulées. Aucun ordre réel, accès fournisseur, achat, `.env`, secret affiché ou migration distante. Aucun `npm ci`/binaire téléchargé : dépendances existantes rapprochées.
- Le runner T1 construit Next en production et démarre son propre serveur4611 + TLS4612, backend4643/4644/4645/5643. Aucune réutilisation du port3000. BuildID de l'exécution du banc T1 par T8 : `jmsqXxFf7xrn5h4n-1hSB`; chaque extension a son propre BuildID enregistré. Les processus enfants sont arrêtés par leur propriétaire.

## Résultats et provenance

La [matrice de24 exigences](authenticated-626a02c/requirements.json) lie exigence → parcours → assertion → résultat → preuve → SHA. Aucun total ci-dessous ne doit être additionné aux autres : les ensembles se recouvrent.

| Ensemble | Résultat | Nature de la preuve |
|---|---|---|
| Build Auth production et démarrage | PASS | Exécutés indépendamment par T8 sur626, répétés seulement quand le banc des extensions relance sa base/build |
| TypeScript local, `tsconfig.json`, `--noEmit --incremental false` | PASS,5,62s | Nouvelle exécution, compilateur installé |
| Quota et garde runtime | **63 PASS /0FAIL /0SKIP** | Nouvelle exécution nécessaire : le garde de build lu par le test avait changé |
| NIYAMA | PASS | Nouvelle exécution;26 fichiers lus hachés, dont neuf absents du précédent manifeste |
| Banc Auth T1 exécuté par T8 | Chrome PASS; WebKit FAIL |16 assertions critiques complétées par moteur, puis assertion finale WebKit échouée sur deux pageerrors RSC |
| Extensions T8, dernière preuve valide par scénario | **30 PASS /2FAIL /0SKIP**,32 scénarios | Agrégat explicite de plusieurs tentatives sur le même candidat; ce n'est pas une exécution unique verte. Deux FAIL = reçu incomplet, un par moteur |
| E2E publics Chrome/WebKit | **498 PASS /492SKIP /0FAIL /0flaky** | Preuve T1 réutilisée après identité exacte de1 058 intrants/config/dépendances; pas nouvelle exécution T8 |
| Lint et build public keyless |0erreur/51warnings; buildPASS | Preuves T1 réutilisées, zéro divergence d'intrants |
| Unit /React /paper /historique /SW /fixtures Auth |877PASS+1SKIP /65 /48 /11 /5 /4PASS | Preuves T1 réutilisées, frontières précisées dans `reuse.json` |
| PostgreSQL multi-session et backend |29PASS et7PASS historiques | **NON RÉEXÉCUTÉS**;140 intrants sélectionnés rapprochés c6→626, y compris la migration omise par le carry T1. Les nouvelles mutations navigateur utilisent bien du PostgreSQL réel distinct |

[Réutilisation détaillée](authenticated-626a02c/reuse.json) : les anciennes gates unit/React/paper/historique/SW diffèrent globalement sur deux fichiers de tests (`guard.test.mjs`, `build-guard.cjs`); aucun lien identifié vers ces fichiers depuis ces suites. Qualification : réutilisation bornée par intrants, pas « exécuté sur626 » ni certification exhaustive du graphe. Quota consomme le garde modifié : rejoué. NIYAMA lit huit fichiers mobile et `vercel.json` absents du manifeste : rejoué. La sélection SQL de139 fichiers omettait `migrations/v7.0-entraide.sql`, lu par backend.mjs : ajouté, hash comparé au manifeste historique et aux deux commits. Le1SKIP unitaire daily-report reste SKIP; sa preuve PG distincte n'en change pas le statut.

Toutes les tentatives sont conservées dans [la matrice indépendante](authenticated-626a02c/independent-matrix.json) et les journaux : bindEPERM initial avant build; course modale/barrière T8; erreur UUID SQL du harnais; attente d'événement de requête non observable sous SW; mauvais choix de paire déjà admise; lecture de jeton WebKit502 et contrôle suivant sans fixture visible. Corrections T8 : attente des modales, rejet de barrière capturé sans contourner l'assertion, casts SQL, observation du vrai reçu au proxy, paireETH pour le scénario distinct, probe GET limité à trois lectures si502. **Dernier WebKit :401 dès la première lecture**, puis reprise200 au même UUID. Aucune répétition automatique de POST métier. Quota62PASS/1FAIL TLS dans sandbox est conservé; même code/commande sous les droits locaux du banc =63PASS.

## Parcours vérifiés et limites

- **Auth/permissions** : mauvais mot de passe réellement400 GoTrue;16 méthodes/routes anonymes réellement401 et9redirections307; droits de missions/organisateur et compte étranger refusés; Pro ordinaire contre Free403; restrictions NIYAMA403. Logout normal invalide le refresh (400); panne Auth : session locale retirée, parcours privé refusé, relogin possible. Révocation serveur pendant panne Auth **UNKNOWN**.
- **Paper positif** : ouverture UI→201→SQL/intention/audit, prix100,05USDT, quantité0,99950024, frais0,1; clôture UI/API/SQL/net/export une fois. RejeuUUID200 sans nouveau cours, corps différent409, actions parallèles et bouton doublé; perte de réponse après COMMIT puis réconciliation identique. A/B UI/API/SQL/export concordent (B2positions/net−24USDT), user_id forgé ne sélectionne pas A.
- **Mutation A→B** : ouverture201 et clôture200 réellement committées retenues au proxy; changement de compte, B inchangé, A retrouve sa position après reconnexion. Les réponses POST sont **CANCELLED_BEFORE_DELIVERY**, donc preuve d'annulation/isolation/réconciliation; aucune livraison tardive POST revendiquée.
- **Expiration pendant ouverture inconnue** : délai natif20s, expiration réelle du jeton, ancien accès401, renouvellement navigateur, intention conservée; vérification au même UUID200,1intention/1audit sur Chrome et WebKit. Expiration avec refresh définitivement révoqué **non exécutée**.
- **Lecture A tardive et SW natif** : A120positions retenues, B2/net−24, contrôleurSW actif, libérationA, événement serveur `finish`, observation DOM sans fuite et caches privés vides sur deux moteurs. Limite : pas d'accusé de consommation du corps dans le navigateur; observation bornée, pas preuve universelle. Aucun AbortController neutralisé.
- **Erreurs** : cours périmé/indisponible, historique crash incomplet, kill/risk/verrou refusent sans écriture. Pour ouverture paper et backtest,401/403/429/500/200malformé injectés **après refus métier réel** vérifient les états UI inconnus/erreur et reprise. Ce ne sont pas des statuts fournisseur/auth/quota réellement produits; Retry-After et toutes variantes de clôture non couverts exhaustivement.
- **Backtest** : profilPro annuel4h sur3pages d'historique brut; oracle zéro trade et capital10000. CasDCA positif : P&L net316,1701666666667USDT, frais13,663166666666667,1trade, oracleT4 indépendant, pas d'écriture paper SQL. Historique incomplet503, délai natif30s, double action bloquée puis reprise. Pro→Free403 et résultat masqué observés, mais issue terminale de la réponse retardée non attendue dans ce test T1. Stockage/export de backtest : **aucun contrat accepté implémenté**, ne pas inventer une équivalence avec export paper.
- **UI/mobile** : paper document=viewport320/390/1440 sur Chrome et WebKit; région du tableau focusable; capture390 inspectée. Ancien débordement390→1002 non reproduit. Revue visuelle/contraste/clavier exhaustif T7 reste distincte. iPhone14 est une émulation WebKit, aucun appareil physique.

## Défauts reproductibles remis à T1

**T8-626-PAPER-02 — P1, confirmation UI erronée d'une clôture simulée.** Sur Chrome et WebKit, ouvrir une position réellement persistée, rendre la source locale indisponible, demander sa clôture. Le backend refuse503; la réponse aval est intentionnellement corrompue en200 avec seulement `{trade:{id,status:"closed",closed_at:<ISO>}}`. L'UI affiche « Clôture simulée confirmée. Actualisation de l’historique… » alors que SQL conserve `status=open`. Le test ne fabrique ni succès backend ni ordre réel : il démontre l'acceptation d'un reçu incomplet. Source T1 à examiner : `src/app/dashboard/paper/page.tsx:103–108`. Attendu : état inconnu, contrôle du reçu et relecture autoritative avant confirmation. Preuves : `mutations-corrected2-report.json`, `webkit-corrected3-report.json`, assertion `PAPER_CLOSE_INCOMPLETE_RECEIPT_MUST_REMAIN_UNKNOWN`, captures associées. Correctif propriétaire requis, retest sur nouveau SHA.

**T8-626-RSC-01 — P2, erreurs navigateur WebKit non interceptées.** Banc Auth complet T1 sur626 : `/register?_rsc=…` et `/forgot-password?_rsc=…` produisent « due to access control checks » et font échouer `pageErrors=[]`. Les quatre anciennes routes cgu/cgv/privacy/login ne sont pas observées en erreur ici; le problème global n'est pas clos. Aucun filtre de console ajouté. Reproduction : commande `authenticated` ci-dessous avec suffixe neuf. Preuve `owner-report.json`, deux erreurs exactes, journal et capture `owner-webkit-failure.png`. T1 corrige ses fichiers puis livre un nouveau SHA.

**Limite du banc T1 signalée :** une ancienne tentative de probe GET d'expiration a reçu502 du gateway local; pas de cause racine prouvée ni de défaut produit supplémentaire déclaré. Les sorties des enfants backend sont ignorées par le harnais T1, donc diagnostic limité. Le probeT8 corrigé conserve les statuts et reste borné. Autre limite : `coldMs` du banc nomme le premier échantillon après login/layout, pas un démarrage froid réel.

## Les492 SKIP restent492 SKIP

[990 identités publiques](authenticated-626a02c/public-990.json) et [réconciliation détaillée492/344](authenticated-626a02c/historical-492.json) : **344 instances pertinentes =172cas×2**,82anciennes assertions à réconcilier,62assertions incompatibles NIYAMA,4fournisseur/OAuth non exécutées. Les54 attendus à reformuler dans l'ancien classement ne sont pas supprimés du périmètre sans acceptation.

L'overlay T1 des344 proposait52équivalences locales bornées/40partielles/252sans nouvelle équivalence complète. Les assertions correspondantes ont été exécutées par T8 dans le banc Auth (mauvais identifiants, routes, shell, liens, logout), avec leurs limites et le FAIL global WebKit. Ces catégories **ne sont pas des PASS supplémentaires** et ne réécrivent aucun ancien résultat. Les mutations paper/backtest et SW sont des exigences critiques supplémentaires hors de ces344.

Restes explicites : admin withdrawals; inscription/recovery complète; exhaustivité liens/CTA/formulaires/onboarding/copies légales canoniques/contraste/clavier; toutes combinaisons de panne pendant clôture et backtest; perte de refresh pendant mutation; terminal réel des résultats backtest tardifs; UUID intercompte/corps forgé/rollbackHTTP audit dans le deltaT2. Les26groupes avec résidus exacts sont conservés. Aucun skip assimilé à une réussite.

## Performance mesurée

[Échantillons et ressources](authenticated-626a02c/performance.json), même protocole que la baseline T8c6 : navigation `/dashboard/paper` jusqu'à `positions=2`, cacheHTTP désactivé, processus déjà en cours,1premier échantillon +10répétitions. **Le libellé historique `coldMs` ne prouve pas un cold-start** : login/layout avaient déjà chargé la page. Véritable démarrage à froid et distributions des mutations/backtests non mesurés. Leurs durées de scénario contiennent les attentes de panne/expiration.

| Projet | Premier échantillon | p50/p95/p99 répétés | Baselinec6 premier,p50/p95/p99 |
|---|---:|---:|---:|
| Chrome |123ms |123/128/128ms |125,121/125/125ms |
| WebKit |138ms |137/149/149ms |152,135/145/145ms |

CPU enfants attendus sur le banc Auth complet :92,279s utilisateur/18,454s système; maximumRSS enfant2 245 705 728octets, **pas somme de l'arbre de processus**. Baseline comparable CPU/RSS non fournie; aucune économie revendiquée. Machine partagée,11échantillons seulement, aucun gain causal ni performance production certifiée. Les erreurs RSC restent FAIL malgré les métriques.

## Commandes confirmées et prochaine recette

Depuis le worktree T8, le runner garde un environnement vide de secrets hérités, vérifie les intrants avant/après et préserve les logs avec suffixe unique :

```sh
python3 audits/midas-t8-20261012/candidate-626a02c.py authenticated nouveau_suffixe
python3 audits/midas-t8-20261012/candidate-626a02c.py independent nouveau_suffixe
python3 audits/midas-t8-20261012/candidate-626a02c.py mutations nouveau_suffixe
python3 audits/midas-t8-20261012/candidate-626a02c.py webkitExpiry nouveau_suffixe
python3 audits/midas-t8-20261012/candidate-626a02c.py quota nouveau_suffixe
python3 audits/midas-t8-20261012/candidate-626a02c.py niyama nouveau_suffixe
python3 audits/midas-t8-20261012/candidate-626a02c.py typecheck nouveau_suffixe
```

**Démarrage local réellement confirmé**, depuis le worktree candidat, dans un créneau alloué (le banc build, démarre l'application sur `https://127.0.0.1:4612`, exécute la recette et arrête ses enfants à la fin; ce n'est pas un serveur laissé actif) :

```sh
env -i \
  PATH=/private/tmp/midas-t1-node24-20261012.NRxe8k/node-v24.21.0-darwin-arm64/bin:/opt/homebrew/bin:/usr/bin:/bin \
  NEXT_TELEMETRY_DISABLED=1 \
  MIDAS_AUTH_DIRECTORY=/private/tmp/midas-t1-auth-20261013.DRRYpD \
  MIDAS_VALKEY_DIRECTORY=/private/tmp/midas-t1-valkey-20261013.0pGK2c/valkey-8.1.10/src \
  PLAYWRIGHT_BROWSERS_PATH=/private/tmp/midas-t1-node24-20261012.NRxe8k/playwright-browsers \
  MIDAS_QA_SOURCE_SHA=626a02c065a9d675130a9075d64363fb38e76d90 \
  node tests/authenticated/run-local.mjs
```

Blocage de l'ACK final : **correctifs produit réservés à T1**, nouveau SHA propre et créneau à réconcilier. T8 ne les édite pas. Après remise : vérifier le delta du candidat et du harnais, rejouer les deux reproductions affectées (reçu complet/incomplet, RSC sans filtre), puis les résidus critiques acceptés. Les restrictions NIYAMA restent actives. T7 est libéré de l'exclusion T8 après le reçu de libération, mais doit réconcilier avec T1 le SHA et son créneau avant revue.

GitNexus : dépôt T8 absent de l'index local, impact/detect-changes ne peuvent pas certifier le graphe; couverture UNKNOWN, aucun graphe T1 emprunté ni reindex lourd. Vérification manuelle du périmètre QA et contrôle syntaxique dédiés dans les preuves. Aucun push, nouveau terminal, groupe, nettoyage ou arrêt de serveur tiers.
