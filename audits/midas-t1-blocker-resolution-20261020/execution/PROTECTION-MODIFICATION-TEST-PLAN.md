# Modification des protections — tests restant à implémenter

Ce plan n'ajoute ni opération financière, ni endpoint `trade`, ni politique de risque. Les contrôles ci-dessous sont **NON TESTÉS** tant que le contrat de modification n'existe pas. Les tests isolés de clôture, annulation et comptabilité présentés dans `sql-qualification*.json` ne prouvent pas une modification SL/TP chez le courtier.

Référence conservée : `audits/midas-t1-global-finalization-20261020/execution/REMAINING-CONTRACTS.md`. L'API et `LiveExecutionIntent` ne prennent en charge que `open` et `close`. Une nouvelle opération ne doit jamais réutiliser le reçu d'un fill ; le nouveau garde SQL refuse explicitement les opérations non prises en charge.

| Gate | Cas à préparer | Résultat requis |
| --- | --- | --- |
| Contrat et politique | Stop conservé/resserré, TP conservé ; stop retiré/élargi, modification d'entrée ou volume | Politique explicite avant implémentation ; aucune autorisation déduite d'un consentement existant |
| Identité | Utilisateur, connexion, compte et ticket exacts ; deux positions homonymes | Refus d'un ticket étranger ou absent ; aucune attribution par symbole seul |
| Autorisation | Consentement pending/révoqué, client distinct, arrêt persistant, D2A/NIYAMA indisponibles | Aucune mutation ; décision explicable et journalisée |
| Prix et fraîcheur | Quote périmée/future, spread anormal, marché fermé, tick/stops/freeze inconnus ou incompatibles | HOLD/refus avant appel fournisseur |
| Protection | Écart minimum, précision, gap et stop non garanti, garantie de remplacement | Aucune suppression préalable d'une protection sans remplacement qualifié |
| Journal avant appel | Échec INSERT, journal indisponible, payload réutilisé sous la même clé | Aucune mutation ; rollback de la transaction |
| Réconciliation | Timeout avant/après acceptation, reçu HTTP200 sans état final, no-changes contradictoire | Relecture exacte du ticket ; état inconnu sans nouvelle mutation automatique |
| Quantités et coûts | Accusé de modification sans fill | Position, exposition, PnL et frais inchangés |
| Concurrence SQL native | Changement de version, fill/fermeture en parallèle, deux workers | CAS atomique ; une seule transition de modification ; aucun deadlock non résolu |
| Crash SQL natif | Arrêt après journal et après acceptation avant reçu ; reprise | Pas de double mutation ; conservation WAL et identité vérifiées |
| Démo distincte | Compte MT4 démo Vantage, token démo séparé, compte et instruments vérifiés | Ouverture/modification/SL/TP/clôture qualifiées selon une politique d'essai explicite |

Harnais existants à réutiliser :

- `deploy/ovh/metaapi-demo-preflight.py` : contrôle d'identité en lecture seule, pas un exécuteur de démo.
- `deploy/ovh/METAAPI-DEMO-QUALIFICATION.md` : procédure de qualification fournisseur.
- `src/lib/live-execution/metaapi-protection.ts` : protections à l'ouverture seulement ; les règles de modification sous freeze restent distinctes.
- `sql-qualification.mjs` : vrai moteur PostgreSQL embarqué pour DDL, PL/pgSQL, RLS et transactions, uniquement avec données fictives.
- `audits/midas-t1-global-finalization-20261020/execution/postgres-recovery.py` : cluster natif privé et reprise après arrêt brutal, toujours bloqué par les emplacements SysV.

La disponibilité d'un compte démo n'a pas été revérifiée dans ce sous-lot : aucun OVH, coffre ou fournisseur n'a été consulté. Une configuration déjà créée doit être recherchée par le responsable T1 avant toute demande de création. Les permissions du token réel ne constituent pas une autorisation d'essai sur le compte réel.
