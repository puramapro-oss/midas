# HOLD FINAL16 T01 CHEF -> T1 MIDAS

Date du constat : 2026-10-20T15:39Z.

L'ACK technique de fenêtre `2026-10-20T15:36:00Z -> 2026-10-20T17:06:00Z` reste valide pour son périmètre strict, mais l'exécution est suspendue jusqu'à correction et preuve locale du script T1.

Cause exacte : `audits/midas-t1-coordinated-deploy-20261020/deploy.py` référence `ACK` et `MIGRATION_SHA256` sans définition ni chargement visibles dans le fichier courant. Une exécution en l'état échouerait avant toute migration ou bascule avec `NameError` au contrôle d'autorisation.

Responsable de résolution : T1 MIDAS, propriétaire exclusif du script et de l'exécution OVH.

Condition de levée : T1 complète le chargement fail-closed de l'ACK exact (empreinte `d4255d3e701c02551a1f1a5e0a73ad8ce7c0d57b71e77ee81a457e14502aed5a`) et la constante d'empreinte de migration, puis produit un `--check-only` PASS dans la fenêtre, sans secret affiché et avec zéro écriture/zéro ordre. T1 doit ensuite refaire le contrôle de fenêtre, sauvegarde, images, services, dépendances, absence de maintenance, espace et mémoire au démarrage réel.

Aucune modification de secret, consentement, risque, arrêt, donnée financière, conteneur, migration ou ordre n'a été effectuée par FINAL16 T01 CHEF. Ne pas démarrer de nouvelle bascule dans les quinze dernières minutes de la fenêtre.
