# Disque OVH 500 Go — préparation, non exécutée

Lecture seule le 2026-12-06 à 18:23:15 UTC. Hôte `144.217.14.210`. Clé `~/.ssh/purama_vps_ed25519`, BatchMode, IdentitiesOnly, StrictHostKeyChecking. Aucune variable d'environnement affichée. Aucun redémarrage, aucun `docker system prune`, aucun `docker rmi`, aucune suppression de sauvegarde, aucun déplacement.

| Disque | Montage | Taille | Utilisé | Libre | Occupation |
|---|---|---|---|---|---|
| `/dev/sda1` ext4 | `/` | 193G | 178G | 15G | 93 % |
| `/dev/sdb` ext4 | `/srv/purama-data` | 492G | 94G | 398G | 20 % |

`/dev/sdb` est déjà attaché et monté. Il n'est pas en lecture seule. Aucun disque supplémentaire n'est commandé.

`du -x -d 1 /` : `/var` 92G, `/home` 50G, `/opt` 34G, `/usr` 2.1G, total 178G. `DockerRootDir` est `/var/lib/docker`, donc sur `/dev/sda1`. Les deux systèmes sont montés `rw,relatime`. Le détail des sous-dossiers de `/srv/purama-data` n'est pas encore lu : un `du` ciblé déjà lancé continue, sans second parcours.

Docker, même lecture : images 40.76GB dont 33.61GB reclaimable, cache de build 11.51GB dont 5.632GB reclaimable, volumes locaux 56.28GB dont 153.3MB reclaimable. Ces volumes sont presque tous actifs. Leur espace reclaimable n'autorise pas une suppression.

## Migration réversible, non lancée

1. Préserver PostgreSQL, les volumes Docker actifs, l'image `purama-midas:6356c2b9478bc730523c72c98f6a9f53a164e825`, les conteneurs en service et les sauvegardes.
2. Après une autorisation distincte de la fusion, de la rotation et de l'activation financière : copier seulement des artefacts ou journaux déjà identifiés vers un répertoire nouveau de `/srv/purama-data`, avec empreinte avant et après, puis vérifier le service avant de retirer la copie source.
3. Déplacer `DockerRootDir` ou une base vivante reste un changement de production. Il n'est pas autorisé par cette fiche.
4. L'espace libre de 398G rend un achat inutile. Le remplissage de `/` à 93 % ne justifie pas un prune.

Cette fiche ne se connecte pas pour écrire et n'ouvre aucun ordre. `financialAuthority` reste false. STOP3/B reste armé.
