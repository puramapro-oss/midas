# Déploiement OVH — préparation, non exécuté

Image en service à conserver : `purama-midas:6356c2b9478bc730523c72c98f6a9f53a164e825`.

Cette fiche ne se connecte pas à OVH, ne charge pas d'image, ne redémarre aucun conteneur et ne supprime rien.

## Espace disque

Le disque du VPS n'est pas lu ici : une session SSH sur l'hôte de production reste une action de déploiement, distincte de cette préparation. Aucune mesure OVH n'est donc déclarée.

Mesure locale déjà enregistrée le 2026-12-06T04:19:16Z : volume interne 26 Gi libres, PURAMA BACKUP 183 Gi libres. Ce n'est pas l'espace du VPS. Avant un déploiement autorisé, relire `df` sur l'hôte, garder l'image précédente, et arrêter si l'espace libre ne couvre pas l'image candidate plus l'image conservée.

## Ordre prévu, si une validation distincte autorise le déploiement

1. Relire le tag courant. S'il n'est pas `6356c2b9478bc730523c72c98f6a9f53a164e825`, arrêter.
2. Mesurer le disque. Ne pas `docker rmi`, ne pas `prune`, ne pas supprimer le tag précédent.
3. Le candidat documentaire `sha256:3fafd370a91dae8c1613f507df8b32293d13eeeb25c804f41b62035bb3e20e2e` n'est pas importé par cette fiche. Un conteneur construit localement par extraction de la couche `93bf46f2` n'a pas ce digest.
4. Le retour se fait vers le tag conservé. Le healthcheck doit passer avant d'oublier ce tag.

`financialAuthority` reste false. Aucun ordre. `satya: false`.
