# T1 — rollback Stripe, qualification du 21 octobre 2026

**Bilan global : BLOCKED pour l'image et le rollback opérationnel. PASS pour les sources exactes et la qualification native isolée. Aucun déploiement.**

## Identités reprises sans recodage

- Worktree T1 : `midas/.worktrees/midas-t1-integration-20261012`, branche `codex/midas-t1-integration-20261012`, départ propre `33bedba3cfb89d93749da731a37d166e6e73eed6`.
- Repli existant FINAL16 : **`5cad23907f92c1321b2aedb5781a5c4fb79f830f`**, arbre `d7f78a5c79d415a764471bb22f1794a4382d8fe4`, parent `2f604d31cf6039a602da022ebc089adb30e04082`.
- Douze fichiers ledger T08 repris exactement ; six dépendances directes identiques au candidat intégré. Aucune modification produit, de migration ou de branche propriétaire. Preuve : `candidate-pin.json`.
- Candidat intégré déjà construit : `ec8f1526d9c0a4673dc6836bd8135b24aa3348c3`, ID Docker `sha256:8a67b8de49baab1887cb7d0b58ca2bf14f1f7d7e98e577e982a61bf6e67c524c`, conservé. Cet ID **n'est pas** celui du repli.
- Image du repli : **NON CONSTRUITE**, aucun digest disponible. Le SHA Git ne tient pas lieu de digest d'image.

## Résultats vérifiés

| Contrôle | Résultat | Preuve |
|---|---|---|
| LOCKS et coordination | PASS, périmètre privé T1 ; ACK T08 et GO FINAL16 transport présents | `startup.md`, `T08-coordination.md`, `ACK-T08-NATIVE-HARNESS.md`, `GO-FINAL16-T1-NATIVE-TRANSPORT.md` |
| Identité du correctif existant | PASS, 12 blobs et 6 dépendances | `candidate-pin.json` |
| PostgreSQL natif, concurrence, ACL, crash et reprise | PASS, **26 contrôles** | `native-tests.json`, `native-tests.py` |
| Deux transports × deux releases | PASS, **17 contrôles**, 12 types, 13 effets fictifs dont un incertain conservé en quarantaine | `transport/seed-results.json` |
| Dump/restauration logique | PASS, **6 contrôles**, journal/effets/ACL/fonctions identiques | `native-restore.json` |
| Rejeu après restauration | PASS, **3 contrôles**, 64 requêtes, 13 effets strictement inchangés, zéro doublon | `transport/replay-results.json` |
| Sécurité des signatures et authentification interne | PASS, HMAC réel local avec valeurs fictives ; refus avant claim | `transport/seed-results.json` |
| Fin de test / non-interférence | PASS, seul conteneur jetable T1 retiré, aucun volume créé, conteneurs tiers inchangés | `native-teardown.json` |
| Protections des quatre services MIDAS | PASS, healthy, LIVE=false, D2=A, NIYAMA=DENIED | `native-teardown.json` |
| Construction, digest, tests image-à-image | **BLOCKED capacité** | `build-gate.json`, `BUILD-AND-ROLLBACK.md` |

Total : **52 contrôles natifs/transports PASS**, plus vérification des sources, syntaxe Python et lint du harnais. Les tests produit précédemment réussis ne sont pas relancés ni additionnés à ce total.

Le banc utilise PostgreSQL **15.8**, image existante `sha256:af083ef64d0408c8f098ee6f5c364a59b26f36fbc0f3a334a62c5c1d57362e9b`, correspondant à la version de la dépendance MIDAS. Réseau `none`, zéro port, aucun volume hôte/partagé, racine read-only, utilisateur postgres, données et dump fictifs en tmpfs 512 Mio, mémoire 1 Gio/CPU 1/PID 128. Aucun téléchargement ni installation. Le contrôle `df` du tmpfs figure dans `native-tests.json`.

Les 16 sessions SQL concurrentes ont attribué exactement un claim. Les 16 rejeux après complétion n'ont redistribué aucun effet. Les ACL refusent les rôles anon/authenticated ; les RPC autorisées utilisent service_role uniquement dans la base fictive. Deux arrêts immédiats du postmaster sont suivis d'une reprise WAL native avec fsync/full_page_writes/synchronous_commit actifs. Les claims et effets durables survivent, les états incertains sont mis en revue manuelle. La perte d'une connexion pendant une transaction non commitée annule son claim.

Le dump fictif a une taille de 13 568 octets et l'empreinte `e38313e660199df986f3d67109a88e00c1b9eaaa3cd16f69cc6323d0e2b7c4ef`. Les 20 lignes du journal et les fonctions/ACL ont été comparées avant/après restauration. Les 64 rejeux couvrent les 12 événements completed et les quatre états de refus sur les quatre combinaisons source/transport. Les compteurs d'effets n'ont aucune contrainte d'unicité qui masquerait un doublon.

## Défaut rencontré et corrigé

Le premier essai du **harnais neuf** perdait les options de socket au redémarrage (`/run/postgresql` read-only). `native-tests-attempt1.stderr` conserve cet échec. Le harnais réapplique désormais explicitement les options du socket `/tmp` et les paramètres de durabilité ; la recette a été rejouée avec succès sur les seuls fixtures T1. Aucun correctif Stripe n'a été réécrit. GitNexus impact `UNKNOWN` pour ces nouveaux symboles d'audit absents de l'index ; revue directe limitée aux appelants du harnais, aucun appelant produit. Aucun FAIL reproductible restant dans le périmètre exercé.

## Limites et blocage exact

La preuve porte sur les sources exactes compilées en VM, les signatures locales et de vraies RPC PostgreSQL. Les handlers métier sont remplacés par des écritures fictives durables. Elle ne constitue pas une preuve de paiement Stripe, de trading, de serveur Next en image, de rollback image-à-image, de panne électrique/physique de l'hôte ou de restauration d'une sauvegarde de production. Aucune connexion aux bases T08/production, aucun consentement, clé, limite ou arrêt d'urgence modifié.

Dernière mesure : **10 603 732 992 octets libres**, seuil **10 970 698 665**, déficit **366 965 673 octets**. Réserve d'exploitation inchangée : 8 Gio. Aucun build lancé sous le seuil ; aucun cache, image, sauvegarde, volume ou donnée partagé supprimé. Les trois scripts image-only sont repris octet pour octet de la procédure déjà validée ; leurs empreintes figurent dans `build-helper-reuse.json`.

**Seule intervention externe nécessaire pour poursuivre cette mission : FINAL16/T08 capacité doit fournir la marge disque requise ou une liste exacte de ressources libérables avec accord de leurs propriétaires.** La mesure doit être rafraîchie avant construction. Les ACK reçus autorisent le banc privé ; ils ne lèvent pas cette gate.

Après cette intervention, T1 peut construire le SHA figé, enregistrer son digest et qualifier l'image en environnement isolé. Aucun nouvel accord financier ni nouvelle clé n'est nécessaire pour ces tests. Tout déploiement reste exclu de cette mission et nécessitera un mandat distinct.

## Règles de reprise

Le retour applicatif conserve le ledger courant et les migrations restrictives. Ne jamais revenir au binaire pré-ledger f630/2f604 après exposition du journal, ni restaurer une ancienne base pour annuler un déploiement d'image. Une reprise après sinistre doit réconcilier les effets externes postérieurs à la sauvegarde. Les états pending/processing/manual_review et les protections ne sont pas approuvés ou remis à zéro par ce dossier. Détails : `BUILD-AND-ROLLBACK.md`.

Le sémaphore partagé a été libéré ; le banc temporaire a été retiré après capture des preuves. Production f630 et image candidate intégrée conservées. Aucun déploiement, migration de production, paiement ni ordre réel effectué. `LIVE_TRADING_ENABLED=false` reste obligatoire.
