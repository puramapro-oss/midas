# Demandes de coordination préparées — aucun ACK présumé

## T08 / propriétaire base / FINAL16

Réception Checkout/UI sur `b2e623e`, équivalent produit `efef067` : neuf fichiers,
puis correction T1 des nouvelles intentions scoped compte/plan/période.
Les anciens FAIL SQL silencieux et rollback Checkout sont corrigés dans
`f88c4f6` et vérifiés sur les vrais blobs actuels ; ne plus les reporter comme
blocages actifs. Régression nouvelle intention : RED 2 cas → GREEN 8 cas.
Le patch et les SHA finaux sont dans ce dossier pour reprise propriétaire.

Actualisation après mandat de réception atomique : les douze chemins
ledger/migration `efef067` sont désormais reçus exactement dans T1. Les
20 tests ciblés et les 18 contrôles SQL/intégration PGlite sont PASS.
`ledger-import.json` fixe le lot ; `LEDGER-ROLLBACK-CONTRACT.md` fixe les
conditions de promotion et les limites de preuve. Aucune migration OVH ni
image de repli n'a été produite dans cette sous-tâche.

Reste indépendant : le binaire pré-ledger redistribue un événement pourtant
completed dans le ledger. Preuve `differential-results.json` : nouvelle route
zéro appel handler, ancienne route un appel. Le handoff efef067 recommande
encore un retour au précédent binaire ; cette instruction doit être corrigée.

Proposition précise : qualifier une image de repli ledger-aware construite
sur la base T1 et les douze fichiers atomiques du manifeste, garder les
mêmes table/RPC, tester duplicate, traitement incertain, collision, reprise
et erreurs SQL sur les deux transports. La migration/ACL doit être prouvée
sur la cible par le propriétaire base avant promotion. Sans digest/repli
qualifiés, conserver le blocage de déploiement, pas inventer un gate de pause.

Le sous-lot Checkout garde NIYAMA, stockage et authentification serveur.
Aucun paiement, token, consentement ou plafond ne doit être modifié pour
qualifier ce code. Les tests des paramètres Stripe restent simulés.

## T07 / FINAL16

Reçu documentaire `4aeb48a` vérifié ; six blobs produit déjà exacts dans T1,
aucune nouvelle intégration demandée. Reste à attribuer : banc navigateur
isolé et i18n dashboard/RTL après claim approprié. Aucun travail tiers repris.

## FINAL16 T03/T04/T16 — IAO et SMARANA

Références et paquet consommé inchangés. Fournir un artefact intégré,
versionné et consommable avec ports/runtime autorisés, identité/tenant,
consentement et révocation mémoire, annulation, quotas/budget et reçu de fin.
La livraison OSIRIS T03 documentaire n'est pas un runtime IAO. Ne demander
aucune nouvelle clé ni installation lourde pour masquer cette dépendance.
