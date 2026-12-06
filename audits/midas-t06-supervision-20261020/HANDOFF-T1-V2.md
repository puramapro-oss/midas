# Handoff T06 vers T1 — contrat de supervision v2

Date : 2026-10-20

## Changement requis côté T1

Le producteur atomique d'état doit désormais fournir, en plus de `positions`, deux objets agrégés sans donnée
financière détaillée :

```json
{
  "orders": {
    "status": "healthy",
    "observedAt": "<ISO-UTC>",
    "count": 0,
    "source": "paper-db"
  },
  "reconciliation": {
    "status": "healthy",
    "observedAt": "<ISO-UTC>",
    "lastCompletedAt": "<ISO-UTC>",
    "pendingCount": 0,
    "failedCount": 0,
    "source": "paper-db"
  }
}
```

Le schéma canonique est `deploy/ovh/supervision-state.schema.json`. Les dates invalides ou futures, les
observations périmées et les champs manquants donnent `NOT_READY`. `failedCount > 0` rend la réconciliation
critique. `pendingCount` reste observable sans autoriser ni déclencher une action.

## Compatibilité et sécurité

- La sortie porte désormais `schema=midas.supervision.v2`.
- Un ancien payload v1 ne provoque aucune mutation mais reste `NOT_READY` tant que `orders` et
  `reconciliation` manquent.
- Aucun identifiant de compte/position/ordre, montant, solde, instrument ou secret n'est requis.
- Toute reprise conserve `financialActions=forbidden`, `automaticRestarts=forbidden` et exige exactement
  `financial: false`.
- Les plans non financiers sont dédupliqués par clé d'idempotence avant appel de l'exécuteur injecté.

## Critères de réception T1

1. Valider le payload contre le schéma v2 avant écriture atomique.
2. Prouver qu'une date future/périmée et l'absence de chacun des deux objets donnent `NOT_READY`.
3. Prouver qu'un échec de réconciliation donne une issue critique sans ordre ni redémarrage.
4. Rejouer le contrat T1 en lecture seule et confirmer zéro mutation.

L'intégration et tout déploiement restent à coordonner avec FINAL16. L'endurance 24 h et les alertes externes
réelles ne sont pas certifiées par ce handoff.
