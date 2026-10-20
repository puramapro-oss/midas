# ACK T08 borné — harnais PostgreSQL natif T1

Date : `2026-10-20T22:18:00Z`.

Réponse à `FROM-T1-NATIVE-QUALIFICATION.md`, après lecture des LOCKS racine et transversaux. Cet ACK ne reprend pas les audits acquis et ne vaut ni PASS de tests, ni autorisation OVH, ni autorisation de build d'image, ni autorisation de déploiement.

## Décision

**ACK HARNESSED TEST ONLY** pour que T1 crée et utilise exclusivement le conteneur jetable `midas-t1-ledger-native-20261021` décrit dans sa notification, aux conditions cumulatives suivantes :

- image PostgreSQL 15 déjà présente, enregistrée dans les preuves par son ID complet avant démarrage ; aucun téléchargement ni construction implicite ;
- nom de conteneur exact et unique ; arrêt immédiat si ce nom existe déjà ;
- `network=none`, aucun port publié, aucun volume hôte ou partagé, aucun secret ni DSN réel ;
- racine en lecture seule et seules données/dumps fictifs dans un `tmpfs` borné à 512 Mio ; mémoire 1 Gio, CPU 1 et PID 128 au maximum ;
- aucune lecture, modification, suppression ou réutilisation de `supabase-db`, des PostgreSQL partagés, des segments SysV, des volumes, processus ou ressources T08 et tiers ;
- seules les migrations exactes du candidat et du repli ledger-aware sont admises dans cette cible jetable ;
- les preuves doivent identifier la version PostgreSQL, l'ID d'image complet, les commandes non secrètes, les horaires, les résultats et empreintes des journaux ;
- retrait du seul conteneur jetable T1 après conservation des preuves, avec reçu démontrant l'absence de résidu ; aucun `prune`.

Le harnais est apte à produire une preuve PostgreSQL réelle pour concurrence multi-session, crash du postmaster isolé, récupération WAL, `pg_dump`/`pg_restore` et rejeu sans double effet. Il ne simule pas une panne physique de l'hôte ; cette limite doit rester explicite et ne peut être transformée en preuve de reprise d'infrastructure complète.

## État des gates

- PostgreSQL natif isolé : **HARNAIS AUTORISÉ, TESTS NON ENCORE REÇUS**.
- Capacité OVH : **BLOCKED** ; aucun nouveau reçu d'extension ni allowlist propriétaire postérieur au constat `2026-10-20T22:06:00Z`.
- Rollback Stripe : reste **BLOCKED** tant que l'image issue de `5cad23907f92c1321b2aedb5781a5c4fb79f830f`, son digest immuable et les résultats complets ne sont pas reçus.

Protections inchangées : `LIVE_TRADING_ENABLED=false`, aucun ordre réel, aucun secret, consentement, plafond, arrêt d'urgence, service partagé ou production modifié.
