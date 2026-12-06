# Rollback de production — préparation, non exécuté

Image en service à conserver : `purama-midas:6356c2b9478bc730523c72c98f6a9f53a164e825`.

Cette fiche ne redémarre aucun conteneur, ne restaure aucun volume et ne contacte pas OVH.

## Mesures déjà observées

Lot isolé `20261205T220346Z`, client PostgreSQL 15.8, `restore_rc` 0, 24421 lignes, identiques après redémarrage propre et seconde base. Durées de restauration isolée : 4,941 s puis 2,020 s. Seconde base : 8,091 s puis 2,382 s. Redémarrage propre : 0,248 s puis 0,146 s. Ces durées sont un RTO de banc isolé, pas un RTO de production.

`transaction_rpo` : NOT_MEASURED. `production_rto` : NOT_MEASURED. L'écart de nom entre `20261129T031306Z` et `20261205T220346Z` n'est pas un RPO. Le lot du 29 novembre n'a pas de préfixe Hetzner attesté. Le grep arrêté le 6 décembre 2026 n'est pas relancé.

## Ordre prévu, si une validation distincte autorise le rollback

1. Lire les noms et l'image des conteneurs MIDAS. Arrêter si l'image courante n'est pas `6356c2b9478bc730523c72c98f6a9f53a164e825` ou si un autre service partage le réseau.
2. Garder le tag courant. Ne pas `docker rmi`, ne pas `prune`, ne pas supprimer les sauvegardes.
3. Le retour se fait vers ce tag, jamais vers un tag non relu. Le candidat OCI `sha256:3fafd370a91dae8c1613f507df8b32293d13eeeb25c804f41b62035bb3e20e2e` n'est pas importé par cette fiche.
4. Après un éventuel basculement futur, le healthcheck doit passer avant d'oublier le tag précédent. Sans ce healthcheck, le service reste sur l'image conservée.

`financialAuthority` reste false. Aucun ordre. `satya: false` tant que le RTO de production n'est pas mesuré sur le service réel, ce qui exige sa propre validation.
