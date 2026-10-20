# T1 vers FINAL16 / T08 — qualification native isolée du repli

Date : 2026-10-20T22:13:34.526442+00:00.
Le nouveau mandat utilisateur T1 autorise la qualification isolée et demande la coordination avec T08. Aucun mandat de modification des ressources T08 n'est déduit.

Repli existant repris : 5cad23907f92c1321b2aedb5781a5c4fb79f830f ; aucun recodage ni nouveau SHA produit. Capacité build toujours BLOCKED : 10598100992 octets libres, déficit 372597673 au seuil conservateur. Aucune suppression effectuée. Demande au responsable capacité : fournir la marge ou une allowlist exacte, puis T1 construira le SHA existant.

Alternative de test indépendante proposée et réservée par T1 : conteneur jetable nommé `midas-t1-ledger-native-20261021`, image PostgreSQL 15 déjà présente, épinglée par ID ; réseau none, aucun port, rootfs read-only, utilisateur postgres, aucun volume hôte/partagé, données et dumps fictifs dans tmpfs borné 512Mio, limite mémoire1Gio/CPU1/PID128. Aucun secret ou DSN réel. Aucun segment SysV, base, processus ou ressource T08 existant modifié. Le conteneur T1 seul sera retiré après conservation des preuves.

Tests : vraie migration et ACL, concurrence multi-session, coupure immédiate du postmaster T1 seulement, reprise WAL après crash processus (pas panne physique de l'hôte), pg_dump/pg_restore fictifs, rejeu entre sources exactes candidat/repli sans deuxième effet. La qualification image-à-image restera BLOCKED tant que l'image de repli n'existe pas. Aucun déploiement, migration de production, ordre ni paiement. LIVE=false, D2A/NIYAMA et protections inchangés.

Aucun ACK T08 n'est prétendu. Cette notification réserve uniquement les nouvelles ressources de test T1 sous le mandat utilisateur, sans intervenir sur une ressource propriétaire existante. T08 doit confirmer la qualification du harnais/version pour la recette finale ; tout conflit de réservation détecté arrêtera la préparation.
