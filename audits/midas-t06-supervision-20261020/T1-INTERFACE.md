# Interface T06 attendue de T1 — supervision MIDAS v2

T1 peut alimenter le fichier d'état lu par `supervision-runtime.mjs` sans importer ni modifier le périmètre T06.
Le contrat machine est `deploy/ovh/supervision-state.schema.json` et l'exemple sans secret est
`deploy/ovh/supervision-state.example.json`.

## Frontière

- T1 produit un instantané JSON atomique ; T06 le lit et ne modifie aucune source T1.
- Les sondes HTTP T06 ajoutent séparément `services` pour les noms canoniques `app`, `watchdog`, `live-worker`
  et `analysis-worker`.
- Les six agents sont exactement `technical`, `sentiment`, `onchain`, `pattern`, `calendar`, `risk`.
- `positions` décrit seulement la fraîcheur, le nombre et la source d'observation ; aucun solde, identifiant de
  compte ou donnée de position n'est requis.
- `orders` suit le même contrat agrégé et sans donnée d'ordre. `reconciliation` publie `observedAt`,
  `lastCompletedAt`, `pendingCount`, `failedCount` et une source opaque. Tout échec rend le composant critique.
- Chaque tâche doit porter un booléen explicite `financial`. Une valeur absente ou non booléenne est refusée
  pour la reprise automatique. Même une tâche non financière ne produit qu'un plan injecté, jamais un ordre.
- Files et circuits doivent publier leur propre horodatage. Une preuve absente, future ou périmée interdit READY.

## Sémantique READY

`readiness.state` vaut `READY` uniquement si les quatre services canoniques, les six agents, au moins un
fournisseur, les positions, les ordres, la réconciliation, toutes les files et tous les circuit breakers sont
frais et sains, et si l'état global est sain. Toute preuve manquante donne `NOT_READY` avec des causes explicites.

Cette v2 remplace la v1 reçue précédemment par T1. Un producteur v1 reste accepté par le parseur mais reçoit
volontairement `NOT_READY` (`orders_not_ready`, `reconciliation_not_ready`) jusqu'à publication atomique des
deux nouveaux objets requis. T1 doit donc adapter son producteur et ses tests de contrat avant intégration.

## Intégration et exploitation

T1 doit valider son payload contre le schéma avant publication atomique, puis configurer les quatre sondes
GET internes. Il ne doit pas transformer `unknown` en `healthy`. Le raccordement, le déploiement ou le
redémarrage restent soumis à coordination FINAL16 ; ce contrat local ne constitue ni ACK T1 ni preuve live.
