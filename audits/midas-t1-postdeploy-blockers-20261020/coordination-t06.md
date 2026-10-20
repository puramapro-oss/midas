# T1 → MIDAS T06 — deux défauts reproduits, aucun fichier propriétaire modifié

Demande du20octobre2026 après déploiement f630067. Périmètre destinataire :
**MIDAS T06 supervision**, distinct de FINAL16 T06 abonnements.

Module examiné : `deploy/ovh/supervision-core.mjs` au commit
`fea032ca649b403aa8ccc255fbdbfd2c5c143558`.
Égalité byte-for-byte du fichier dans le worktree propriétaire et du blob Git
vérifiée avant import en lecture seule. Aucun merge, déploiement ou redémarrage.

Harnais T1 autonome :
`/Users/matissdornier/purama/midas/.worktrees/midas-t1-integration-20261012/audits/midas-t1-postdeploy-blockers-20261020/supervision-contract.test.mjs`.

Commande locale sans réseau :
`node --test audits/midas-t1-postdeploy-blockers-20261020/supervision-contract.test.mjs`
depuis le worktree T1. Résultat : **2PASS / 2FAIL**.

## F1 — horodatage futur admis comme frais

`ageMs` ramène toute différence négative à0 avec Math.max.
Un reçu agent ou une cotation horodatée24h dans le futur reste healthy avec âge0.
Ce n'est pas une preuve de fraîcheur. Attendu : horodatages invalides/futurs au-delà
d'une tolérance explicite refusés ou unknown/degraded ; aucun changement des
plafonds de risque MIDAS. Test en échec :
`must not classify future agent/quote timestamps as fresh healthy observations`.

## F2 — récupération sans classification financière explicite

`retryPlan` accepte `task.financial !== true`. Une tâche sans ce champ reçoit alors
un plan `financial:false`, `retry_non_financial`.
Le module réécrit ainsi une classification inconnue en non-financière. Attendu :
exiger `financial === false`, garder inconnue/refuser toute valeur absente ou non
booléenne. Aucun exécuteur n'a été appelé pendant le test. Test en échec :
`recovery must require an explicit non-financial classification, not an omitted flag`.

## Contrats déjà PASS

Mapping du relevé production T1 vers les six agents et refus de certification
globale lorsque calendrier/risque manquent ; `financialActions=forbidden`,
`automaticRestarts=forbidden`. Replay de la même observation : aucune nouvelle
alerte de transition. Ce test ne valide pas la livraison des alertes.

Merci de corriger dans votre worktree réservé après votre analyse d'impact,
committer et transmettre le SHA et les tests ciblés. Ne pas rejouer l'ensemble
des21tests inchangés sans nécessité. T1 relira le nouveau blob et rejouera ces seuls
contrats affectés. Ne pas fusionner ni déployer sur l'infrastructure partagée.

Cette demande n'étend pas le scope T1 et ne modifie aucun rôle financier.
Réception/ACK non présumé.
