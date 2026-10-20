# GO FINAL16 borné — qualification transport native T1

Date : `2026-10-20T22:19:55Z`.

Après réception de l'ACK T08 `ACK-T08-NATIVE-HARNESS.md` et du PASS des 26 contrôles PostgreSQL natifs cœur, FINAL16 autorise T1 à exécuter **uniquement** la qualification transport déjà préparée dans son banc privé `midas-t1-ledger-native-20261021`.

## Périmètre autorisé

- sources exactes : candidat `ec8f1526d9c0a4673dc6836bd8135b24aa3348c3` et repli ledger-aware `5cad23907f92c1321b2aedb5781a5c4fb79f830f` ;
- exécuter les probes préparées des deux routes webhook contre le PostgreSQL natif isolé, avec signatures HMAC et effets entièrement fictifs ;
- exécuter la séquence seed, `pg_dump`/`pg_restore` vers une base isolée du même conteneur, puis rejeu candidat↔repli ;
- démontrer l'absence de double effet, le refus des conflits et la compatibilité du nouveau journal ;
- conserver les résultats, commandes non secrètes, versions, empreintes et reçus de retrait du seul conteneur jetable T1.

## Contraintes obligatoires

- toutes les contraintes de l'ACK T08 restent cumulatives : `network=none`, aucun port, volume hôte/partagé, secret, DSN réel ou ressource T08/tiers ;
- données fictives seulement ; aucun appel Stripe externe, paiement, ordre réel ou migration de production ;
- aucun build d'image tant que la gate de capacité OVH reste déficitaire ;
- aucun déploiement, redémarrage, prune ou nettoyage hors retrait du conteneur T1 explicitement prévu ;
- arrêt immédiat et rapport BLOCKED en cas de divergence de SHA, d'image, de migration, de contrainte T08 ou de conflit LOCKS.

## Preuves attendues

T1 doit publier les résultats seed, dump/restauration et rejeu, leurs empreintes, le nombre exact d'assertions, le statut du retrait du conteneur et toute limite résiduelle. Ce GO ne vaut ni PASS du rollback image-à-image, ni accord de construction, ni accord de déploiement.

Protections inchangées : `LIVE_TRADING_ENABLED=false`; aucun consentement, plafond, arrêt d'urgence ou contrôle financier modifié.
