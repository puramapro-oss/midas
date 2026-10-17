# MetaApi / Vantage MT4 — solution retenue et alternatives

## Décision

Conserver le compte Vantage MT4, son hébergement MetaApi et l'adaptateur MIDAS
existants. Faire autoriser l'accès REST au calcul de marge et au trading pour ce
seul compte, en conservant les lectures. Aucun nouveau compte, service ou
abonnement n'a été créé, et aucun token n'a été changé par cette mission.

Le token actuel reste utilisable pour lire. Les preuves du lot `6dd338d`
établissent un seul token distinct, un rôle lecteur et le refus explicite
`metaapi-api:rest:public:trade:calculateMargin`. Le compte répond HTTP 200 avec
`tradeAllowed=true`, `investorMode=false`. Ces preuves sont réutilisées ; aucun
nouveau calcul de marge sur le compte réel n'a été relancé sans changement des droits.

L'API publique documentée génère un nouveau token en réduisant les droits d'un
accès administrateur. Elle ne décrit pas d'élargissement du JWT lecteur existant.
L'interface publique expose la génération de token, le choix des méthodes et les
restrictions de ressource. Son bouton « Update » documenté dans les libellés de
cette page concerne un preset, pas la modification des droits d'un token émis.
Une possibilité interne au support MetaApi reste non vérifiée. MIDAS ne peut pas
resigner ce JWT et ne possède pas d'autre accès administrateur dans les sources
déjà inspectées. Ne pas utiliser RPC, un autre endpoint ou une estimation locale
pour contourner ce refus.

Sources : [gestion des tokens](https://github.com/metaapi/metaapi-javascript-sdk/blob/main/docs/tokenManagementApi.md),
[écran de génération](https://app.metaapi.cloud/api-access/generate-token),
[calcul de marge](https://metaapi.cloud/docs/client/restApi/api/calculateMargin/).

## Correction MIDAS préparée

- Le transport REST sait appeler le calcul de marge avec les mêmes identifiants,
  le même compte et la région déjà configurée. Réponses strictement numériques,
  délai borné, aucune relance automatique et aucun repli sur `/trade`.
- L'admission serveur exige le calcul avant une nouvelle ouverture et une marge
  libre strictement supérieure à la marge requise. Une marge faible ne remplace
  jamais le contrôle du montant notionnel. Les prix utilisés sont conservateurs.
- Les indicateurs du compte doivent confirmer un accès autorisant le trading et
  exclure le mode investisseur. Ce contrôle reste distinct des droits du token.
- Un calcul réussi ne modifie jamais `METAAPI_TRADING_PERMISSION_CONFIRMED`, les
  consentements, D2A, NIYAMA, l'arrêt global ou les plafonds.
- Fermeture et annulation ne déclenchent pas un calcul réservé aux nouvelles
  ouvertures. Leurs contrôles d'identité, de droits et d'approbation restent actifs.
- Les requêtes du transport d'exécution refusent les redirections HTTP, afin de
  ne pas transmettre le header d'authentification à une cible redirigée.

La marge disponible reste une observation, pas une réservation auprès du broker.
Une activité externe au compte peut la modifier avant l'ordre ; le rejet du
broker et la réconciliation restent nécessaires. Les frais, gaps et stops non
garantis ne sont pas effacés par ce contrôle.

## Alternatives comparées et simulations

| Option | Ce qui a été testé | Limite / coût | Décision |
| --- | --- | --- | --- |
| MetaApi existant, droits corrigés ou token réémis pour le même compte | Contrat réel déjà attesté en lecture ; tests MIDAS sur marge, droits, refus, annulation, reçus et reprise | Permission externe encore absente. Pas de nouvel hébergement requis ; facture actuelle non accessible par ce token | Retenu : minimum de changements et de nouvelles dépendances |
| DWX Connect, EA MT4 open source | Client Python amont figé exécuté hors ligne : commandes d'ouverture protégée, modification, fermeture partielle/complète, doublons, saturation et lecture partielle | Terminal MT4 permanent nécessaire ; aucune compilation MQL ni connexion Vantage de ce bridge testée | Repli possible, pas prêt pour la production |
| MTsocketAPI MT4 | Contrat JSON simulé via socket Unix isolée : réponse fragmentée, rejet et fermeture partielle | Binaire propriétaire non exécuté. Terminal permanent et licence réel nécessaires | Non retenu : coût et qualification supplémentaires |

DWX, commit amont `ca43c7ba5c0a4dcc5d7906e68f64f5e5be56b142`, licence BSD-3-Clause :
les essais montrent que deux demandes métier identiques produisent deux commandes
distinctes. Une file pleine peut ne produire ni commande ni reçu d'échec. Un JSON
de snapshot incomplet peut interrompre la lecture. Le journal durable MIDAS,
l'identité du compte, les contrôles de risque et une reprise robuste devraient
être adaptés avant tout raccordement. Le code MQL4 emploie les opérations du
terminal et ne montre pas de filtre de nom de broker ; cela ne certifie pas son
fonctionnement sur Vantage. Aucun EA n'a été installé.

Les reçus documentés MTsocketAPI ne donnent pas à eux seuls volume exécuté,
prix et frais. La fermeture partielle peut retourner un autre ticket. Les
simulations confirment qu'il faut une réconciliation spécifique, pas mapper
aveuglément un accusé de réception vers une exécution confirmée MIDAS.

Tarifs publics consultés le 17/10/2026 : MTsocketAPI Retail 24 EUR/mois, connexion
locale et un compte réel ; Professional 59 EUR/mois pour connexions distantes.
L'offre gratuite est réservée au démo. Hébergement du terminal en supplément.
MetaApi affiche 30 USD/mois hors taxes pour Regular, avec facturation d'usage
additionnelle ; ce n'est pas une vérification de la facture de ce compte. Le
tableau dynamique des prix d'usage n'était pas disponible. Aucun montant zéro
affiché par son calculateur incomplet n'est retenu comme coût réel.
DWX n'a pas de licence payante, mais son hébergement et sa maintenance ne sont
pas gratuits par hypothèse. L'éligibilité à un remboursement VPS Vantage n'est
pas attestée et ne justifie aucun dépôt ni hausse de volume.

Sources : [DWX Connect](https://github.com/darwinex/dwxconnect),
[MTsocketAPI MT4](https://www.mtsocketapi.com/doc4/),
[tarifs mensuels MTsocketAPI](https://www.mtsocketapi.com/pricing-monthly.html),
[tarifs MetaApi](https://metaapi.cloud/),
[VPS Vantage](https://www.vantagemarkets.com/trading-platform/forex-vps/).

## Action externe nécessaire pour les permissions

Dans [MetaApi → API Access → Generate token](https://app.metaapi.cloud/api-access/generate-token),
le titulaire peut préparer un accès limité au compte Vantage existant. Si le
support confirme une modification sur place, la privilégier ; sinon réémettre
uniquement le token d'accès, jamais le compte MT4 ni son mot de passe.

Configuration minimale pour l'adaptateur REST MIDAS, selon le manifeste déjà
validé : application `metaapi-rest-api`, service `rest`, rôles `reader` et
`writer`, groupe `trade`, méthodes `calculateMargin` et `trade`. Restreindre la
ressource à `account` et à l'identifiant du compte existant. Conserver les
méthodes de lecture déjà accordées ; ne pas sélectionner toutes les ressources
ni ajouter l'administration/provisioning pour résoudre ce problème. Les droits
de trading d'une application RPC ne remplacent pas les droits REST.

Conserver le token lecteur jusqu'à validation du remplacement et de la reprise.
Saisie exclusivement privée sur OVH, par la procédure sécurisée MIDAS existante,
jamais dans Codex. Choisir une durée de validité compatible avec une exploitation
continue et une rotation planifiée, pas le défaut SDK de 24 heures par oubli.

Ensuite : installation atomique avec sauvegarde et retour arrière, contrôle des
lectures et un seul calcul de marge sans `/trade`, contrôle de portée au compte,
préflight. Le succès ne vaut ni approbation financière ni qualification réelle
des ouvertures/stops/fermetures.

## État financier inchangé

Les deux consentements restent pending. Aucun plafond n'a été augmenté.
Le minimum EURUSD précédemment mesuré dépasse le plafond approuvé ; les autres
instruments examinés ne satisfaisaient pas tous les contrôles de spread et de
fraîcheur. Un autre transport ne résout pas ces contraintes du compte.

Les tests de cette étude sont des simulations, à l'exception des preuves de
lecture fournisseur déjà conservées et des vérifications d'exploitation OVH.
Le rapport de coordination enregistre séparément la release effectivement
déployée, les tests, le préflight et le rollback. Aucun ordre réel envoyé.
