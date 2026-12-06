# Remise T09 → T01 — clients et sécurité

**DONE_LOCAL**. Lot atomique depuis `e020582db6a4157cef0d1320df4e2401bcd36199`, branche `codex/midas-t09-clients-security-20261025`, worktree `midas/.worktrees/midas-t09-clients-security-20261025`.

SHA exact du commit qui contient cette remise :

```sh
git log -1 --format=%H -- audits/midas-t09-clients-security-20261025/TO-T01.md
```

Le SHA est également donné dans la réponse de livraison. Aucun push/merge/déploiement. Réception T01 non présumée. Revue et intégration du commit entier demandées, avec attention aux fichiers partagés depuis la base.

- 10 groupes de défauts démontrés corrigés : origine CSRF, erreurs sensibles, notifications, préférences, état UI, limiteur de requêtes, liaison Checkout serveur, export actuel, ACL légales et courses de suppression.
- Sévérité maximale **élevée** ; risque de graphe **CRITICAL** du limiteur traité par tests et inspection ciblés. Détails et limites dans `REPORT.md`.
- **239 tests Node + 54 Vitest**, **31 contrôles SQL PGlite**, **14 contrôles HTTP/Chrome** PASS. Build Next et TypeScript PASS, lint ciblé PASS. Baselines rouges conservées ; aucune simulation assimilée à un paiement ou OAuth réel.
- Migration **proposée, non exécutée sur une cible partagée** : `20261025093000_client_legal_write_boundary.sql`. La route de suppression nouvelle exige son RPC service_role ; appliquer/qualifier la migration avant le code, sans fallback non atomique. Données, termes juridiques et délai de 30 jours inchangés.
- Aucun changement de secret, approbation financière, plafond ou arrêt d'urgence. `LIVE_TRADING_ENABLED=false`, D2A/NIYAMA conservés ; Checkout public reste interdit par NIYAMA.

T01/DB : qualifier concurrence native schedule/cron, ACL réelles, migration et compatibilité du rollback. Le retour au code précédent réintroduit la course de suppression ; suspendre les seules suppressions MIDAS si nécessaire, conserver ACL/fonction et toutes les données.

ONE ID : confirmer l'instance Auth dédiée avant toute exploitation du cron `deleteUser`, ou fournir le contrat de suppression commun. VAJRA : livrer contrat/runtime versionnés pour permissions/révocation/budgets. Release : OAuth complet et Stripe test coordonnés restent distincts. Aucune nouvelle clé ni saisie de secret demandée.

Les fichiers de preuves et leurs empreintes sont répertoriés dans `SHA256SUMS.json`. L'artefact de build utilise `.invalid` et n'est pas destiné à être déployé.
