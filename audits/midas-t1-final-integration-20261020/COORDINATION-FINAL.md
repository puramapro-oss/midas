# T1 MIDAS — candidat intégré et construit, promotion bloquée

Date : 2026-10-20T21:04:21.088006+00:00

- SHA produit : `ec8f1526d9c0a4673dc6836bd8135b24aa3348c3`.
- Image locale OVH : `purama-midas:ec8f1526d9c0a4673dc6836bd8135b24aa3348c3`.
- Digest Docker vérifié : `sha256:8a67b8de49baab1887cb7d0b58ca2bf14f1f7d7e98e577e982a61bf6e67c524c` (image config ID, aucun manifest de registre publié).
- Tests : TypeScript/lint PASS ; Node 1 091 PASS, zéro FAIL, un SKIP pour absence de base PostgreSQL native de test ; Vitest 510 PASS ; SQL Stripe isolé 18 PASS ; build local 184 pages ; build OVH et smoke sans réseau PASS.
- Sauvegarde : `/opt/purama/apps/midas/backups/20261020T204046Z`, cinq objets chiffrés vérifiés et copie hors OVH contrôlée.
- Production : f630067 inchangée, quatre services healthy, aucun redémarrage, HTTPS login/status 200. Aucun ordre, paiement, migration distante ou déploiement. LIVE=false, D2A, NIYAMA, plafonds, arrêts et consentements inchangés.

## Actions de coordination indispensables avant promotion

1. **FINAL16 / infrastructure / T08** : réserver un harnais PostgreSQL natif isolé (32/32 segments SysV utilisés sur le Mac). Ne retirer aucune ressource d’un autre terminal. Reprendre les tests de concurrence/crash sur les migrations exactes, sans utiliser la base de production comme banc.
2. **FINAL16 / responsable capacité OVH** : après construction du candidat il reste 10,599,284,736 octets ; le budget conservateur pour un autre build complet exige 10,970,698,665 octets. Déficit du build suivant : 371,413,929 octets. Réserver cette marge ou un constructeur existant autorisé. Aucune suppression supplémentaire effectuée ni autorisée implicitement.
3. **T1 / T08** : le rollback pré-ledger est FAIL démontré (événement completed redistribué). Le patch `owners/ledger-aware-fallback.patch` et son arbre privé sont vérifiés. Après capacité disponible, produire le commit/image de repli, qualifier les deux transports et les états incertains. Ne pas retirer le ledger ou ses gardes SQL.
4. **FINAL16** : seulement après ces gates, émettre un ACK écrit avec SHA/digests du candidat et du repli, migrations et empreintes, fenêtre UTC, quatre seuls services MIDAS. L’ancien ACK f630 n’est pas réutilisable.
5. **T09** : les deux incompatibilités des profils/projections T02 restent à corriger dans son périmètre. Aucun connecteur T02/T09 n’a été copié dans T1.
6. **IAO / SMARANA** : livrer l’artefact et les interfaces gouvernées versionnés ; les nouvelles preuves T1 ne qualifient pas l’inférence personnelle autonome.
7. **T06** : v2 reçue avec évaluateurs et Docker. Alimenter/qualifier les observations ordres et réconciliation ; les seules sondes HTTP restent endpoint_observations_only, fullQualification=false.

Le lot T04 `4b2cede` est reçu après libération R2. T1 lui signale deux corrections locales : dates de modification après réception/horloge refusées, métadonnées copiées avant freeze. T05 `4adf7c5` est reçu exactement. T07 n’a pas de delta produit. Tous les worktrees propriétaires sont préservés.

Rapport : `/Users/matissdornier/purama/midas/.worktrees/midas-t1-integration-20261012/audits/midas-t1-final-integration-20261020/README.md`.
Plan : `POST-BUILD-ROLLBACK-PLAN.md` dans ce dossier ; résultats machine : `result.json`.

Statut : **CANDIDATE_BUILT / PRODUCTION_READY=BLOCKED**. Aucun consentement pending approuvé ; aucun ordre réel ou démo. La qualification fournisseur et l’autorisation financière restent des gates distinctes.
