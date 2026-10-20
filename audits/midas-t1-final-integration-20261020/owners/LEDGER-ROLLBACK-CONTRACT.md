# Contrat de repli Stripe — réception locale T1

État : **PASS sources/SQL isolés ; BLOCKED promotion et rollback d'image**.
Ce document ne crée ni image, ni worktree, ni gate de pause, et n'applique
aucune migration distante.

## Frontière reçue

Les douze fichiers de `ledger-import.json` sont copiés exactement depuis
T08 `efef067c8f1108f06c198e444b340c4411a41d7a`. La migration est
`supabase/migrations/20261020170000_stripe_webhook_ledger.sql`, SHA-256
`a069c872885098168f24ea78fd6e582819062393126451eee41f78e2b602d09f`.
Les deux routes webhook, leurs handlers canoniques modifiés, ledger,
assertion de persistance, tests et migration constituent le lot atomique.
Les corrections Checkout/UI indépendantes sont listées dans
`checkout-final-sources.json` et ne changent pas le UUID brut côté serveur.

## Interdiction démontrée

Après le premier événement pris en charge par ce ledger, **ne pas revenir
au binaire pré-ledger `2f604d3`, `f630` ou équivalent**. Ces versions ignorent
les reçus `completed` et redistribuent l'événement. Conserver la table seule
ne les rend pas compatibles. Le témoin négatif est enregistré dans
`differential-results.json` : zéro dispatch nouveau, un dispatch ancien pour
le même événement. Le dispatch est simulé ; aucun paiement n'a été effectué.

Un retour de sauvegarde du ledger à une date antérieure au traitement perdrait
également les reçus. Aucun effacement/down migration/restauration partielle
de cette table n'est un rollback acceptable après des effets métier.

## Invariants du repli autorisable

1. Les deux transports du repli utilisent le ledger et les mêmes règles
   d'attribution, signature, authentification interne et erreurs de persistance.
2. Le schéma et ses trois RPC demeurent compatibles ; le ledger courant est
   conservé. Le repli conserve les états `completed` et `manual_review`.
3. `processing`, `manual_review`, collisions de type/objet/empreinte, RPC absent
   et résultat SQL incertain refusent toute redistribution automatique.
4. Un opérateur habilité réconcilie les effets inconnus avant une action métier
   distincte ; aucun script ne remet automatiquement les lignes à zéro.
5. Les routes publique/interne partagent la même base et le transport interne
   conserve le corps signé. Une sérialisation différente entraîne un refus
   de collision d'empreinte ; elle ne doit jamais devenir une autorisation
   de retraitement.
6. Secrets, NIYAMA, D2A, consentements, plafonds et arrêt d'urgence demeurent
   inchangés. Ce contrat ne permet aucun ordre financier.

## Recette locale prouvée

`ledger-targeted-tests.log` : 20 tests PASS (persistance, ledger, sécurité).
`ledger-sql-results.json` : 18 contrôles PASS sur la vraie migration PGlite,
avec ACL/RLS, CAS, collisions, expiration/quarantaine, réapplication,
réouverture persistante et deux transports réels. Douze types d'événements
produisent douze appels métier simulés, malgré vingt-quatre requêtes entre
les deux transports. Les signatures HMAC sont réelles et locales, les
clés exclusivement fictives. Zéro réseau, paiement ou ordre.

Les handlers du banc SQL sont remplacés par des compteurs ; les tests Node
du lot vérifient séparément les vrais handlers et erreurs de persistance.
PGlite ne démontre pas les transactions concurrentes multiprocessus, un
crash PostgreSQL/WAL, une restauration OVH ou le fonctionnement d'une image
de repli. Le banc natif est déjà bloqué par les segments SysV 32/32 ; aucun
processus tiers ne doit être arrêté pour contourner cette limite.

Le patch `ledger-aware-fallback.patch` est applicable à la base `2f604d3`,
ce qui a été vérifié avec `git apply --cached --check` dans un index privé.
L'application dans ce même index produit l'arbre
`d7f78a5c79d415a764471bb22f1794a4382d8fe4` : les douze blobs sont identiques
au lot testé et six dépendances directes hors lot identiques au candidat
`ec8f152`. Preuve `ledger-fallback-source-proof.json`. Aucun commit, image,
build ou worktree supplémentaire n'a été créé. La compatibilité d'une image
de repli et le basculement entre conteneurs restent non prouvés.

Rejeu du banc privé, sans action distante :

```sh
/private/tmp/midas-t1-node24-20261012.NRxe8k/node-v24.21.0-darwin-arm64/bin/node audits/midas-t1-final-integration-20261020/owners/ledger-sql-qualification.mjs
```

## Conditions encore nécessaires avant promotion

- T1/FINAL16 : qualifier et épingler un artefact de repli qui satisfait les
  six invariants. Une base minimale possible est T1 `2f604d3` augmentée des
  douze blobs exacts du manifeste. Cette recette de source n'est pas une
  image construite. Aucun second artefact n'a été construit dans cette tâche.
- Responsable base : vérifier sur une cible isolée compatible avec OVH
  l'application additive, les ACL réelles, concurrence et restauration,
  puis une sauvegarde fraîche et l'état des migrations avant application
  coordonnée. Les écritures métier traitées ne peuvent être annulées en
  perdant leur ledger.
- FINAL16 : autoriser une fenêtre et un périmètre explicites pour la
  migration et les seuls services concernés. Épingler candidat/repli par
  digest et vérifier les deux transports après promotion et repli.
- T08 : corriger son conseil documentaire de retour au binaire précédent
  lorsqu'il s'agit d'une version pré-ledger.

Aucun mécanisme existant de pause ciblée des webhooks n'a été identifié dans
MIDAS. NIYAMA ne ferme pas ces récepteurs. Le retrait d'une clé, une modification
du proxy partagé ou une panne artificielle ne remplace pas un protocole de
repli. Tant qu'un artefact compatible n'est pas qualifié, la promotion du lot
reste **BLOCKED**, même si le build candidat passe.
