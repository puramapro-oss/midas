# Libération de `/` après le déplacement Docker

Renommer `/var/lib/docker` ne rend pas ses blocs au disque racine. Cette fiche prépare la suppression des seuls répertoires `*.rollback-<horodatage>` une fois que les trois conditions suivantes sont vraies.

1. Le journal du déplacement contient `MOVE_OK` et `deleted=false`.
2. `/var/lib/docker` et `/var/lib/containerd` sont les bind mounts du disque de données, l'identifiant d'image relu est `sha256:b9c754fb5c5fbe1ca6217967f33a5285f69512d48c9704be60a208a216165ab3`, et les tailles en octets de la copie récupérable sont égales à celles des bind mounts.
3. La copie récupérable n'est ni le répertoire vivant, ni un lot `midas-technical-closure`, `restore-tests` ou `backup-staging`.

`bash deploy/ovh/docker-root-space-release.sh plan` affiche les deux chemins. Il ne supprime rien. `release` exige en plus `MIDAS_SPACE_RELEASE=1`. Sans cet argument, le script sort `SPACE_RELEASE_NOT_AUTHORIZED`. Aucune sauvegarde sous `/srv/purama-data` n'est un candidat de suppression.

Cette fiche n'est pas exécutée par le déplacement `20261206T200247Z`. Elle n'est pas la rotation des secrets, ni le déploiement, ni une activation financière. `financialAuthority` reste false. STOP3/B reste armé.
