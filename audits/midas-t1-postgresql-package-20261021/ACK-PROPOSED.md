# ACK proposé — FINAL16 MIDAS — non accordé

Fenêtre proposée, sous réserve de tous les prérequis ci-dessous : **2026-10-22 02:00–03:00 UTC**.

## Autorité PostgreSQL / infrastructure

> **ACK POSTGRESQL — MIDAS — 2026-10-22 02:00–03:00 UTC.** Je suis le propriétaire PostgreSQL/infrastructure autorisé pour la cible MIDAS. J'ai vérifié un préflight frais, produit par `preflight-production-readonly.sql`, sans verrou incompatible, transaction longue, dépendant externe incompatible ni maintenance concurrente. Je confirme que `20261020140000` reste exactement appliquée et ne sera pas rejouée, que `20261020170000` est exactement absente et que les trois anciennes définitions attendues de `20261020190000` sont encore actives. Je confirme une sauvegarde fraîche, sa copie hors OVH et une restauration isolée réussie avec leurs chemins non secrets et SHA-256. J'autorise uniquement la transaction `20261020170000`, puis `20261020190000`, avec `lock_timeout=5s`, `statement_timeout=120s`, postconditions avant COMMIT et arrêt sur toute dérive. Je n'autorise ni down-migration, ni restauration production, ni modification de consentement, plafond, arrêt d'urgence, secret ou donnée financière.

Autorité attendue : propriétaire PostgreSQL/infrastructure désigné par FINAL16 (T08 pour le contrôle indépendant, ou remplaçant humain explicitement nommé). **Statut actuel : ACK ABSENT.**

Preuve technique désormais disponible : qualification native `190000` T08 **10/10 PASS**, reçu SHA-256 `aa74c0f1e149529f228c4061917bf317e3ab9a96d064fef21a41100d24395317`, et préflight production `READ ONLY` sans transaction, verrou ou dépendance bloquante. Cette preuve ne vaut pas ACK. La chaîne fraîche backup chiffré + copie hors OVH + restauration isolée demeure `NOT_RUN/BLOCKED_OFFSITE_DESTINATION`; l'ACK PostgreSQL ne peut donc pas encore être donné selon le texte ci-dessus.

## Autorité FINAL16 / production

> **ACK FINAL16 — déploiement MIDAS — 2026-10-22 02:00–03:00 UTC.** J'autorise, après l'ACK PostgreSQL ci-dessus et un préflight sauvegarde/capacité/santé frais PASS, le déploiement atomique du seul candidat `ec8f1526d9c0a4673dc6836bd8135b24aa3348c3`, référence Docker locale `purama-midas@sha256:8a67b8de49baab1887cb7d0b58ca2bf14f1f7d7e98e577e982a61bf6e67c524c`, strictement limité à `app`, `watchdog`, `live-worker`, `analysis-worker`. Le seul rollback applicatif autorisé après migration est `5cad23907f92c1321b2aedb5781a5c4fb79f830f`, référence Docker locale `purama-midas@sha256:3226cbfff30847c18d5fff3305ea0e1f537bfe333c1e4b5c8ffd832875b06e16`; le schéma et le journal restent en place. Maintenir `LIVE_TRADING_ENABLED=false`, `MIDAS_D2_DECISION=A`, `NIYAMA_LIVE_EXECUTION=DENIED`. Aucun ordre, paiement, consentement, plafond, secret, autre application, volume ou base hors transaction explicitement autorisée.

Autorité attendue : coordinateur humain FINAL16 / Matiss, après ACK PostgreSQL. **Statut actuel : ACK ABSENT.**

Ces textes sont des demandes d'autorisation préparées, pas des autorisations.
