# Déplacement Docker et containerd vers /srv/purama-data — non exécuté

Lecture seule le 2026-12-06. Hôte `144.217.14.210`. Aucun `systemctl`, aucun `tune2fs`, aucun `mkfs`, aucun `rsync` vers l'hôte, aucun `docker system prune`.

## Inventaire

| Fait | Valeur lue |
|---|---|
| Docker | 29.1.3, cgroup systemd, runtime runc |
| Pilote réel | `overlayfs` |
| Snapshotter | `/var/lib/containerd/io.containerd.snapshotter.v1.overlayfs` |
| `overlay2` | absent de `/var/lib/docker` |
| Racine Docker | `/var/lib/docker` sur `/dev/sda1` |
| containerd | `/var/lib/containerd`, sans `/etc/containerd/config.toml` |
| `daemon.json` | clés `log-driver` et `log-opts` seulement. Pas de `data-root` |
| Conteneurs | 144 dont 14 démarrés |
| Volumes | 19 |
| Réseaux | 13 |
| Images | 143 |
| Image en service | `purama-midas:6356c2b9478bc730523c72c98f6a9f53a164e825`, id `sha256:b9c754fb5c5fbe1ca6217967f33a5285f69512d48c9704be60a208a216165ab3`, 95735258 octets |

`/var/lib/docker` contient `buildkit`, `containers`, `engine-id`, `network`, `plugins`, `rootfs`, `runtimes`, `swarm`, `tmp`, `volumes`. Les couches d'images sont dans le content store containerd, pas dans un répertoire `overlay2`. Changer seulement `data-root` laisserait les couches sur le disque plein et séparerait le graphe.

## Disque additionnel

`/dev/sdb`, 500G, ext4, UUID `eb97ed04-f6ad-43e4-b3f0-9d2b0d54d367`, monté `rw,relatime` sur `/srv/purama-data`. fstab : `defaults,nofail,x-systemd.device-timeout=30s`. `nofail` laisse démarrer l'hôte si le disque manque. Docker n'a aujourd'hui aucun `RequiresMountsFor`.

Système de fichiers propre. Features : `ext_attr`, `extent`, `metadata_csum`. Options par défaut : `user_xattr`, `acl`. Erreurs : `Continue`, pas `remount-ro`. Bloc 4096. Réservation 0.

`/dev/sda` et `/dev/sdb` annoncent tous les deux `ROTA=1`. Ordonnanceur de `sdb` : `mq-deadline`. Aucun test d'écriture n'a été lancé. Le débit est NON TESTÉ. Le déplacement se justifie par les 398G libres, pas par un gain de performance mesuré.

Les 94G déjà sur `/srv/purama-data` restent en place. La copie tient dans les 398G libres. Les originaux restent sur `/` jusqu'à une validation séparée : le taux de 93 % ne baisse donc pas au moment de la copie.

## Fenêtre, quand une autorisation existera

1. Arrêter `docker.socket`, `docker.service`, puis `containerd.service`. Ne pas arrêter un seul des deux.
2. Sauvegarde cohérente, services arrêtés, vers `/srv/purama-data/docker-engine/pre-STAMP/`. Y placer l'inventaire pris avant l'arrêt (`docker ps -a`, volumes, réseaux, images avec digest), la copie de `/etc/docker/daemon.json`, les unités `docker.service` et `containerd.service`, et la ligne fstab. Puis `rsync -aHAX --numeric-ids` si `rsync --version` n'est pas openrsync et que l'aide contient `--acls` et `--xattrs`. openrsync ne reçoit jamais `--extended-attributes`. Pas de `--remove-source-files`. Les deux arbres vont dans `/srv/purama-data/docker-engine/STAMP/`.
3. Comparer les liens durs, les liens symboliques, les modes, les propriétaires numériques et les empreintes. Comparer `getfattr -d -m -` sur un échantillon de couches `overlayfs`, y compris un marqueur `trusted.overlay` s'il existe. Toute divergence arrête la fenêtre avant le renommage. Les attributs `trusted.overlay` sont NON TESTÉ sur ce Mac : openrsync ne les copie pas. L'image `sha256:b9c754fb5c5fbe1ca6217967f33a5285f69512d48c9704be60a208a216165ab3` doit rester présente des deux côtés.
4. Renommer les originaux en `rollback-STAMP`. Ne pas les supprimer.
5. Monter les copies en bind sur `/var/lib/docker` et `/var/lib/containerd`.
6. Poser le même drop-in dans `docker.service.d` et `containerd.service.d` : `RequiresMountsFor=/srv/purama-data`, `ConditionPathIsMountPoint=/srv/purama-data`, `ExecStartPre` du garde. Le garde refuse `/dev/sda1`, un système autre qu'ext4, une cible autre que `/srv/purama-data`, et un montage `ro`.
7. Démarrer containerd, puis Docker. Vérifier les 14 conteneurs qui étaient démarrés, les 19 volumes, les 13 réseaux, l'identifiant d'image, et une lecture `SELECT 1` de la base. Si une vérification échoue : démonter les bind, restaurer les noms `rollback-STAMP`, redémarrer. La copie sur `/srv/purama-data` et les originaux restaurés restent jusqu'à une décision humaine. Aucune suppression dans cette fenêtre.

`tune2fs -e remount-ro` sur `/dev/sdb` est une écriture de système de fichiers. Elle n'est pas dans le script et n'est pas lancée. `nofail` n'est pas retiré : l'hôte doit pouvoir redémarrer pour SSH si le disque manque. Seuls Docker et containerd restent arrêtés dans ce cas.

`deploy/ovh/docker-root-move.sh` répond `PRODUCTION_MOVE_NOT_AUTHORIZED` sans l'argument `isolate`. Il ne contient pas de client SSH. Le banc `isolate` copie une fixture sous le répertoire temporaire, prouve le lien dur, le lien symbolique, le mode, la conservation de l'original et le retour du pointeur.

Cette fiche n'est pas une autorisation. Elle n'est pas la fusion de la PR #44, ni la rotation des secrets, ni un ordre. `financialAuthority` reste false. STOP3/B reste armé.
