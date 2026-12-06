# Stockage — optimisation non destructive

Aucun fichier de sauvegarde, layout OCI, dump ou volume PostgreSQL n'est supprimé par cette préparation.

Ordre autorisé plus tard, chacun avec une mesure avant et après :

1. Caches d'outils reproductibles (`~/Library/Caches/ms-playwright`, caches npm) seulement si le disque interne passe sous le seuil déjà observé et si aucun test ne les utilise.
2. Worktrees `prunable` listés par `git worktree list` seulement après confirmation que leur branche est publiée ou abandonnée. Cette session n'en retire aucun.
3. Rapports Playwright et journaux de plus de 14 jours sur le SSD, hors `preuves/` et hors lots `20261129T031306Z` et `20261205T220346Z`.

`checks/storage-report.mjs` affiche `df` et refuse `--delete`. Les artefacts volumineux nouveaux restent sur `/Volumes/PURAMA BACKUP`.
