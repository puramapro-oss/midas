# Disque OVH 500 Go — préparation, non exécutée

Lecture seule le 2026-12-06 à 18:23:15 UTC. Hôte `144.217.14.210`. Clé `~/.ssh/purama_vps_ed25519`, BatchMode, IdentitiesOnly, StrictHostKeyChecking. Aucune variable d'environnement affichée. Aucun redémarrage, aucun `docker system prune`, aucun `docker rmi`, aucune suppression de sauvegarde, aucun déplacement.

| Disque | Montage | Taille | Utilisé | Libre | Occupation |
|---|---|---|---|---|---|
| `/dev/sda1` ext4 | `/` | 193G | 178G | 15G | 93 % |
| `/dev/sdb` ext4 | `/srv/purama-data` | 492G | 94G | 398G | 20 % |

`/dev/sdb` est déjà attaché et monté. Il n'est pas en lecture seule. Aucun disque supplémentaire n'est commandé.

`du -x -d 1 /` : `/var` 92G, `/home` 50G, `/opt` 34G, `/usr` 2.1G, total 178G. `DockerRootDir` est `/var/lib/docker`, donc sur `/dev/sda1`. Les deux systèmes sont montés `rw,relatime`.

`du -x -d 1 /srv/purama-data`, terminé le 2026-12-06, lecture seule, un seul parcours :

| Chemin | Taille |
|---|---|
| `midas-technical-closure-f6d3c37-20261027` | 41G |
| `midas-candidate-builds` | 27G |
| `restore-tests` | 17G |
| `backup-staging` | 5.7G |
| `midas-e2e-runner` | 2.2G |
| `midas-image-preservation-20261111-0140` | 1015M |
| `midas-t05-offline-base-20261130-r2` | 650M |
| `midas-releases` | 284M |
| `migration-nonmidas-20261110-2225` | 20M |
| `migration-20261030` | 2.2M |
| `midas-preservation-20261110-2246` | 1.5M |
| `midas-iso-6356c2b9478b` | 248K |
| `migration-staging` | 4.0K |

Total lu : 94G. Ces répertoires restent en place. Aucune sauvegarde, aucun essai de restauration, aucune image de conservation et aucune clôture technique ne sont supprimés.

Docker, même lecture : images 40.76GB dont 33.61GB reclaimable, cache de build 11.51GB dont 5.632GB reclaimable, volumes locaux 56.28GB dont 153.3MB reclaimable. Ces volumes sont presque tous actifs. Leur espace reclaimable n'autorise pas une suppression.

## Migration réversible, non lancée

1. Préserver PostgreSQL, les volumes Docker actifs, l'image `purama-midas:6356c2b9478bc730523c72c98f6a9f53a164e825`, les conteneurs en service et les sauvegardes.
2. Après une autorisation distincte de la fusion, de la rotation et de l'activation financière : le seul déplacement qui libère `/` est `DockerRootDir`, aujourd'hui sur le disque plein. Le faire exige une copie vérifiée vers un répertoire nouveau de `/srv/purama-data`, un essai de démarrage isolé, puis le retour à `/var/lib/docker` si le service ne revient pas. Les 94G déjà présents sur le disque de données ne sont pas la source de ce déplacement.
3. Déplacer `DockerRootDir` ou une base vivante reste un changement de production. Il n'est pas autorisé par cette fiche.
4. L'espace libre de 398G rend un achat inutile. Le remplissage de `/` à 93 % ne justifie pas un prune.

Cette fiche ne se connecte pas pour écrire et n'ouvre aucun ordre. `financialAuthority` reste false. STOP3/B reste armé.
