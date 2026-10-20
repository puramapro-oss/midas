# Revue différentielle des propriétaires — T1, 20 octobre 2026

Base T1 contrôlée : `2f604d31cf6039a602da022ebc089adb30e04082`.
Les anciens rapports restent inchangés. Cette reprise vérifie les nouveautés,
sans rejouer les suites globales ni modifier les worktrees producteurs.
Les 21 chemins reçus/corrigés sont ensuite enregistrés par le parent dans
`ec8f1526d9c0a4673dc6836bd8135b24aa3348c3` ; cette sous-tâche n'a créé aucun commit.

## Résultat effectif

| Lot | Verdict | Réception T1 |
|---|---|---|
| T07 Alertes/Signaux | PASS inchangé | Six blobs déjà identiques ; aucun nouvel import |
| T08 Checkout/souscription | PASS local corrigé | Neuf fichiers reçus, puis correctif T1 borné sur trois composants et leur fixture |
| T08 erreur SQL silencieuse | PASS corrigé dans la nouvelle livraison | Deux contre-exemples composés avec le ledger ne finalisent plus l'événement |
| T08 rollback Checkout | PASS simulé corrigé | UUID brut identique dans nouvelle/ancienne route |
| T08 ledger/transports/migration | PASS local, BLOCKED pour promotion | Douze blobs exacts reçus atomiquement, 20 tests ciblés et 18 contrôles SQL/intégration PASS |
| Rollback vers binaire pré-ledger | FAIL reproduit | L'ancien routeur redistribue un événement déjà completed |
| IAO/SMARANA | BLOCKED artefact/runtime | Références et archive consommée inchangées |

Aucun paiement, ordre, compte fournisseur, secret, consentement, plafond,
migration distante, déploiement, build, installation ou reindex effectué.

## Livraison exacte T08

HEAD initial revu : `b2e623e3c1591b8d12a82a793ef91e1c2d35bbac`.
Actualisation : `efef067c8f1108f06c198e444b340c4411a41d7a`, documentaire seulement ;
les 22 blobs produit/test/documentation concernés sont identiques.

- Produit initial : `a73dbb056fc66b10fc1f6ee0643aceef913e04d2`.
- Persistance et rollback Checkout : `f88c4f634fa22a742ab6b668a823ece3b2c6699a`.
- Récupération souscription : `45362cf15388863f44e82b8b55730b7759ff807c`.
- Base productrice : `316a07070bafbc55a72fcd2745862595d73cbbb5`.

Le claim T08 est libéré et son handoff offre le transfert local. Le handoff
interdit de dissocier les deux transports webhook, le handler, le ledger et
sa migration ; cette frontière reste groupée. Le SHA long UI `45362cf197...`
mentionné dans le premier reçu est une coquille documentaire : le commit Git
réel ci-dessus est utilisé. Aucun commit incertain n'a été importé.

`t08-manifest.json` : 22 chemins, 22 bases compatibles, aucun conflit ni
édition concurrente aux chemins visés. Neuf chemins Checkout/UI ont reçu
l'accord du parent ; `checkout-import.json` conserve leur copie initiale
exacte. Les transports, handlers, migration et `docs/CLIENTS-API.md` global
n'ont pas été pris avec ce premier sous-lot. Puis, sur mandat explicite du
parent, les douze chemins atomiques ledger/migration ont été reçus depuis
`efef067`, après relecture des bases et impacts. `ledger-import.json` donne
les SHA exacts. `docs/CLIENTS-API.md` global reste exclu : il ne constitue pas
une certification du candidat combiné ni de son rollback.

Le helper transmet maintenant le UUID brut, stable au rollback. L'identité,
le prix et les paramètres Stripe restent construits par le serveur depuis
la session. L'UUID est obligatoire ; un ancien client sans UUID échoue avant
effet. Le contrôle de stockage préexistant et NIYAMA restent en place.
La portée du UUID n'est plus dérivée de l'utilisateur : un UUID réutilisé
avec des paramètres serveur différents doit être refusé par Stripe. Ce
contrat fournisseur est représenté explicitement dans notre simulation,
pas certifié par un appel Stripe réel.

## Défaut T1 nouvellement démontré et corrigé

Après le retour au UUID brut, `SubscribeClient` conservait sa référence lors
d'un changement de plan ou de période sans démontage. Deux cas React réels
échouaient : nouveau payload mais même UUID, donc refus possible pour une
nouvelle intention. `checkout-intent-before.log` conserve ces deux FAIL.

Correction T1 autorisée : l'intention des trois interfaces est maintenant
scopée par identité courante, plan et période. Un retry identique conserve
le UUID ; changement de compte/plan/période en crée un nouveau. L'identité
en cours de chargement ou absente ne démarre pas de demande dans la page
souscription. La session serveur reste la seule autorité. Le UUID backend
brut est inchangé ; aucune dérivation incompatible n'est réintroduite.

`SubscribeClient` utilise le hook d'authentification existant ; aucun second
système d'identité. Sa fixture est adaptée pour isoler ce hook dans les tests.
Pricing/UpgradePrompt réutilisent le hook qu'ils consommaient déjà. Aucun
secret personnel, consentement financier, paiement ou autorisation d'ordre
n'est lié à ces nouvelles références UI.

`checkout-t1-intent-correction.patch` distingue ces quatre fichiers des
blobs livrés. `checkout-final-sources.json` contient les SHA finaux : cinq
fichiers restent exacts T08, trois composants et une fixture portent le delta
T1. Les anciens manifestes de copie restent des reçus historiques.

## Tests exécutés dans cette reprise

| Contrôle | Résultat |
|---|---|
| SQL 42501 et résultat absent, vrais handler/ledger compilés depuis les blobs T08 | 2 PASS corrigés |
| Nouvelle/ancienne route Checkout, même UUID | 1 PASS corrigé, une session fictive |
| Deux utilisateurs, même UUID, conflit de paramètres Stripe simulé | 1 PASS borné, aucune URL de l'autre compte |
| Nouvelle/ancienne route webhook, événement completed | 1 test PASS de reproduction d'un FAIL métier résiduel |
| Vitest Checkout disponibilité et souscription après réception/correction | 7/7 PASS |
| Helper UUID/rollback | 2/2 PASS |
| Régression intention React : plan, période, compte, retry, identité indisponible | 8/8 PASS après deux FAIL avant correction |
| Ledger/persistence/security après réception atomique des douze chemins | 20/20 PASS |
| Migration SQL exacte et intégration des deux transports dans PGlite privé | 18/18 contrôles PASS |
| ESLint sources du sous-lot et banc différentiel | PASS, zéro diagnostic |
| Git diff-check | PASS |

Total : **42 tests réussis et 18 contrôles SQL/intégration réussis**, dont le
témoin négatif qui démontre que le rollback pré-ledger reste non qualifié.
Zéro réseau et zéro base externe. Le banc SQL utilise une base locale réelle
PGlite ; sa persistance est vérifiée par fermeture puis réouverture ordonnée.
La fixture Stripe n'est pas une preuve de paiement ou de garantie réelle du
fournisseur. Les tests isolés compilent les fonctions réellement livrées ;
les signatures et les effets financiers sont fictifs pour la reproduction
rollback. `differential-results.json` donne les empreintes, appels et limites.
Le premier chargement VM du banc ne prenait pas en charge l'import default
Stripe ; seul le banc a été corrigé (`esModuleInterop`), pas le produit.

Les suites propriétaire 24 contrats, 356 Vitest, build 184 pages, SQL local
et recettes précédentes sont relues, pas rejouées. Leurs limites restent
attachées au SHA producteur, sans prétendre certifier le candidat combiné.

## Graphe et portée

GitNexus ciblé avant réception et avant correction : huit handlers LOW,
un à deux appelants et flux HTTP chacun ; `Pricing.handleCheckout` LOW avec
un onClick direct. Routes/pages et plusieurs gestionnaires UI UNKNOWN,
confirmés par lecture des appels HTTP/JSX. Index en retard de onze commits,
aucune reconstruction. Aucun HIGH/CRITICAL ciblé retourné ; le rapport
producteur agrégé HIGH conserve sa portée plus large sur une autre base.
Les nouveaux helpers ledger/RPC sont UNKNOWN (absents de l'ancien index),
avec consommateurs relus dans les deux routes et handlers. Les fonctions
du banc SQL restent isolées dans ce dossier. Impacts complémentaires :
`ledger-import-impact.json` et `ledger-sql-probe-impact.json`.
Les effets financiers des handlers exigent néanmoins une recette dédiée.
Preuves : `gitnexus-query.json`, `t08-impact.json`, `checkout-intent-impact.json`.
Revue React du sous-lot : références locales, aucune persistance de secret,
gestion d'erreur accessible, loading libéré, source d'identité réutilisée,
aucun effet ajouté pour recréer en boucle les UUID.

## Migration, rollback et frontière atomique

`ledger-fallback-manifest.json` enregistre douze chemins atomiques reçus : deux
transports, deux handlers, helper de persistance, ledger, leurs tests et
`20261020170000_stripe_webhook_ledger.sql`.
La migration est additive dans `midas`, active RLS et réserve table/RPC au
service ; elle n'autorise aucun utilisateur ou ordre financier. Elle n'a
pas été appliquée à OVH dans cette sous-tâche.

`ledger-sql-results.json` prouve l'application des octets exacts, RLS,
ACL des trois RPC et table, refus `42501` pour anon/authenticated, service_role,
CAS sur token, collision de type/objet/empreinte, traitement incertain,
quarantaine, expiration, migration rejouable sans perte et réouverture.
Les deux routes produit et le vrai ledger partagent la même base : chacun
des douze types supportés produit un seul appel métier simulé malgré un
rejeu via l'autre transport (24 requêtes). Les signatures Stripe HMAC sont
calculées et vérifiées localement avec des valeurs fictives. L'absence RPC,
les signatures invalides et les états incertains refusent le dispatch.
Les handlers financiers de ce banc sont simulés ; leurs erreurs de
persistance sont testées séparément dans les 20 tests du lot.

La capacité PostgreSQL native est déjà bloquée à 32/32 segments SysV selon
le banc execution ; aucun nouvel initdb, arrêt de processus ou changement
système n'a été tenté. PGlite ne certifie ni concurrence multiprocessus
native, ni crash WAL, ni restauration OVH. Ce sont des limites actives,
pas des tests PASS implicites.

Le dernier handoff recommande encore de revenir au binaire précédent.
Notre reproduction montre pourquoi cela ne suffit pas : le nouveau routeur
reçoit `completed` et n'appelle aucun handler ; le routeur `2f604d3` reçoit
le même événement puis appelle le handler. Conserver les tables ne change
pas le comportement de cet ancien routeur. Le nombre de paiements réellement
dupliqués n'est pas testé ; la redistribution dangereuse est démontrée.

Aucun gate existant de pause des webhooks n'a été trouvé dans les routes,
middleware ou scripts MIDAS examinés. NIYAMA ferme Checkout, pas le transport
webhook public. Un arrêt de proxy partagé, retrait de clé, suppression de
schéma ou simple retour d'image ne constitue pas un protocole recevable.

**Plan techniquement préparé, pas encore exécuté :** produire une image de
repli fondée sur T1 `2f604d3` et les mêmes douze blobs ledger-aware, sans le
nouveau Checkout/UI. Tester les deux transports et les états completed,
processing, manual_review, collision et échec SQL sur candidat et repli.
Conserver la table/RPC pendant le rollback. Aucun retour à une image
pré-ledger après acceptation d'événements. Avant promotion, ce repli doit
posséder commit/source exacts, digest image, tests ACL/migration, sauvegarde
et fenêtre FINAL16. Ce plan n'est pas une image déjà construite ni un PASS
rollback de production. Les tâches restent techniques T1/base/FINAL16 ;
aucune nouvelle clé ou approbation financière n'est nécessaire pour les préparer.

Le patch source `ledger-aware-fallback.patch` a été vérifié puis appliqué
dans un index Git privé fondé sur `2f604d3`, sans modifier branche, index
partagé ou worktree. Arbre obtenu :
`d7f78a5c79d415a764471bb22f1794a4382d8fe4`. Ses douze blobs sont exacts T08.
Les six dépendances directes hors lot relues sont identiques entre cette
base et le candidat `ec8f152` (`ledger-fallback-source-proof.json`).
Ce PASS concerne la reconstruction des sources ; il ne transforme pas
un arbre Git en image ou en rollback opérationnel qualifié. Le contrat
détaillé et les responsabilités sont dans `LEDGER-ROLLBACK-CONTRACT.md`.

## Autres propriétaires

T07 `4aeb48a` ajoute uniquement son handoff final. Les six blobs sont déjà
identiques à T1 (`t07-no-product-delta.json`) ; zéro reprise de code. Recette
navigateur authentifiée et i18n dashboard restent à coordonner, sans falsifier
les anciens PASS composants.

IAO canonique `1082917` (17 chemins non committés), SMARANA `ee62f1b` (7),
T03 `3941b7e` et T04 `3e495cd` inchangés. Paquet consommé SHA-256
`7753de5ffba994ee028a4a077c8c42950b041774a10dd9726e58d2ec63c1cfec`.
Aucun nouveau reçu consommable IAO/SMARANA dans les handoffs vérifiés.
Ne reprendre ni WIP canonique, ni modèle, ni runtime propriétaire : exiger
l'artefact intégré avec identité/tenant, consentement mémoire, révocation,
annulation, budgets et reçu de fin. Sources conservées en lecture seule.
