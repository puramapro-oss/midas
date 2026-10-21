# Qualification fraîche image-à-image MIDAS T1

Verdict : **PASS** pour la qualification technique isolée post-build. Ce verdict n'autorise aucun déploiement.

Le test a exécuté les routes Next compilées contenues dans les images Docker exactes du candidat (`8a67b8d…`) et du rollback ledger-aware (`3226cbf…`) contre un PostgreSQL 15.8 natif jetable. La migration du journal Stripe issue de la source figée `5cad23907f92c1321b2aedb5781a5c4fb79f830f` a été appliquée uniquement à cette base synthétique.

- seed : 16 événements synthétiques acceptés une fois; journal `0 -> 16`, effets synthétiques `0 -> 16`, aucun doublon;
- dump/restore : dump custom `12 360` octets, SHA-256 `7801d6af50cab6cd9c65a29531e039afc26453bbb0306b8afa5bb06528690fd1`, snapshots source/restauré identiques (`fc4e7476…`);
- rejeu : 4 variantes (candidat/rollback × public/interne), 64/64 réponses duplicate, journal `16 -> 16`, effets `16 -> 16`, aucun groupe d'effet dupliqué;
- identité : routes compilées octet pour octet identiques entre candidat et rollback pour chaque transport;
- isolation : aucun appel fournisseur, paiement, ordre, donnée de production, migration de production, volume, push, déploiement ou redémarrage de service;
- teardown : PostgreSQL et réseau internes jetables supprimés, aucun conteneur de qualification restant;
- contrôle final : 4/4 services MIDAS healthy, 0 restart, `LIVE_TRADING_ENABLED=false`, `MIDAS_D2_DECISION=A`, `NIYAMA_LIVE_EXECUTION=DENIED`.

La réserve d'exploitation est restée PASS : plus basse mesure explicitement enregistrée `10 309 074 944` octets, supérieure à 8 Gio. La capacité reste toutefois sous le seuil contractuel d'un **nouveau build** (`10 970 698 665` octets); aucun nouveau build ne doit partir sans récupération ou provisionnement et préflight frais.

Le probe exact est `image-route-probe.mjs` (SHA-256 `84a00295fb5a0067c25690d264db92ce3fd4523c1a5505a7802503a06ca89a4a`). Les reçus JSON du seed, de la restauration, des quatre rejeux, du teardown et l'agrégat sont conservés dans ce dossier.
