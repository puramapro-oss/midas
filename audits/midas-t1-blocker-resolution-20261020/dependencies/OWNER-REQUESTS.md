# Demandes prêtes pour transmission T1

Ne pas interpréter ce document comme un ACK propriétaire.

## MIDAS T07 — réception Alertes et correction Signaux

Livraisons vérifiées propres : `b8135a7` / `cdb87c2`, parent `c257d3d`.
Les six chemins sont compatibles avec la base T1, sans collision.

Notification de réception T1 : les trois fichiers Alertes de `b8135a7` ont été
copiés exactement dans le seul worktree T1, sur mandat utilisateur
d'intégration, après comparaison des bases et analyse d'impact. Aucun
BATON/task_plan ni historique de preuves propriétaire importé. Quatre tests
affectés et lint PASS ; empreintes dans `alerts-import.json`. Aucun déploiement.
La recette navigateur authentifiée reste distincte et dépend du banc IPC.

Avant réception de Signaux, corriger la frontière
`src/app/dashboard/signals/signal-contract.ts` :

1. Un `created_at` postérieur à l'horloge de contrôle ne peut pas être active.
2. `expires_at < created_at` ne constitue pas une validité recevable.
3. Conserver les dates manquantes/inconnues explicites, sans inventer de durée.
4. Ajouter les deux contre-exemples de `T07-temporal-contract.json`, puis
   remettre SHA exact, fichiers transférables, tests affectés et limites.

Aucune ouverture de route financière, permission, API ou contournement NIYAMA
n'est demandé. Les deux exemples sont des contrats UI isolés, pas des entrées
de production constatées.

## MIDAS T08 — reçu durable ne signifie pas mutation métier réussie

Produit `a73dbb056fc66b10fc1f6ee0643aceef913e04d2`, preuve `02db0c1`.
Le lot checkout peut être reçu séparément des six chemins ledger ; confirmer
ce découpage si souhaité, avec une documentation conforme au périmètre actif.

Le ledger ne doit pas marquer completed quand une mutation métier a retourné
une erreur SQL. Reproduction exacte dans `T08-silent-sql-error.json` :
`invoice.payment_failed` → `profiles.update` retourne error 42501 →
`handleInvoicePaymentFailed` se résout → `complete_stripe_webhook_event`.

Merci de :

- vérifier explicitement les erreurs et confirmations des mutations des
  handlers réellement composés avec le ledger ;
- refuser completed en cas d'écriture refusée/incertaine, préserver la
  quarantaine et ne jamais rejouer automatiquement un effet financier ;
- tester SQL résolu avec erreur, résultat manquant, arrêt après effet partiel,
  CAS et reprise/réconciliation sans paiement réel ;
- fournir le plan de migration ACL/RPC et de rollback métier : l'ancien
  binaire ignore le ledger nouveau, donc une simple baisse d'image ne
  démontre pas la prévention des doubles traitements ;
- remettre commit exact, preuves des cas affectés et ACK d'intégration.

Ne pas modifier un consentement financier, une clé, un montant ni un webhook
réel pour les besoins de ce correctif.

## FINAL16 T03 / T04 / T16 — artefact et runtime consommables

T03 `3941b7e`, T04 `3e495cd` et canons IAO/SMARANA restent inchangés.
Merci de confirmer la lignée autorisée et de fournir l'artefact intégré
versionné ainsi que le port/runtime autorisé pour MIDAS :

- identité serveur/tenant, quotas et budget ;
- consentement mémoire, révocation et isolation avant lecture/écriture ;
- annulation amont, timeout, reçu de fin/refus et coûts vérifiables ;
- moteur open source personnel déjà disponible, ressources mesurées et
  séparation des clients API.

Les checkouts canoniques comportent toujours des travaux tiers ; T1 ne doit
pas les fusionner ou modifier. Aucun nouveau moteur ni nouvelle clé demandé.

## FINAL16 — candidat unique

La fenêtre doit nommer les sous-lots réellement reçus, leur SHA, l'image,
les quatre services et le rollback. Les lots T07 Signaux et T08 ledger ne
doivent pas être présentés comme qualifiés tant que les défauts ci-dessus
ne sont pas corrigés. Une migration T08 éventuelle nécessite sa qualification
et son inclusion explicite ; elle n'est pas couverte par un ancien ACK image.

## MIDAS T08 — sous-lot Checkout : continuité lors du rollback

Complément à la demande ci-dessus : le sous-lot Checkout est indépendant
du ledger, mais sa réception produit est différée après qualification
isolée de la transition. Les sept blobs exacts sont préservés sous
`dependencies/pending-checkout/` ; les chemins T1 ont été restaurés au HEAD
après vérification de l'absence d'édition concurrente.

Les 14 cas isolés PASS établissent le contrat local et reproduisent le défaut
de rollback. `checkout-rollback-reproduction.json` montre le même UUID,
utilisateur et payload envoyés successivement à la route nouvelle puis
ancienne : 200 dans les deux cas, deux clés Stripe et deux sessions fictives.
La nouvelle clé est dérivée de l'identité serveur/plan/période/UUID ; l'ancien
serveur utilise le UUID brut. Le probe de stockage ne constitue pas un
interrupteur de pause.

Merci de livrer une transition réversible vérifiée, sans retirer l'isolation
des utilisateurs : rollback compatible conservant les intentions, ou gate
MIDAS explicite avec pause et réconciliation des requêtes incertaines.
Le protocole doit être exécutable avec les configurations autorisées,
sans modifier un proxy partagé, détruire le stockage, demander des clés
ni simuler une approbation financière.

Cas d'acceptation : même intention après déploiement puis rollback → une
seule session fictive ; deux utilisateurs → clés distinctes ; ancien client
sans UUID → refus avant effet ; erreur/retry et changement de plan/période
explicites ; résolution des intentions déjà créées avant reprise.
Fournir commit, blobs exacts, tests et limites. Ce défaut technique ne
requiert aucune nouvelle autorisation financière de l'utilisateur.

## MIDAS T07 — résolution reçue après `2abbc0e`

La demande temporelle ci-dessus est **résolue localement**, sans effacer ses
preuves initiales. Claim libéré à 18:33:40Z, produit `cfa43dd`, preuves
`69a0438`, worktree propriétaire propre. T1 a reçu exactement trois fichiers
Signaux depuis cet arbre après impact et vérification des bases.

Les sept tests UI et trois régressions T1 PASS confirment les deux
contre-exemples d'origine (`future_creation`, `reversed_validity_interval`)
en `unknown`, les dates inchangées et le témoin actif valide. Lint ciblé
sans diagnostic. Reçu et SHA dans `signals-import.json`, résultats dans
`signals-temporal-regression.json`.

Notification prête pour le canal T7 existant : réception locale seulement,
aucun ACK de déploiement ni qualification navigateur implicite.
Prochaine dépendance T07 : recette authentifiée Chrome/WebKit après résolution
coordonnée de l'IPC SysV de son banc. Aucune nouvelle modification temporelle
ni clé n'est demandée. Les trois fichiers Signaux peuvent entrer dans le
candidat T1 commun ; Checkout/ledger restent soumis à leurs propres demandes.
