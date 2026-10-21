# FINAL16 — paquet PostgreSQL MIDAS 170000 → 190000

Verdict : **PASS_PACKAGE / PASS_NATIVE_190000 / BLOCKED_BACKUP_OFFSITE / BLOCKED_ACK / NO_DEPLOY**.

Ce lot reprend le commit parent `2bc620b5ab73d05302ebd9ee92126fc6fbb37113` et le reçu T08
`/Users/matissdornier/purama/.coord/handoffs/FINAL16-20261012/MIDAS-LAST-COORDINATION-20261021/FROM-T08-BACKUP-PREFLIGHT-20261021.md`, SHA-256
`aab7773aa87eefeb2b43ae3ede475d45d83d1ece05a164cb7e4809436cb78ea5`.
Aucun SQL production, SSH, migration, rejeu Stripe, build, push, compose, redémarrage, déploiement, appel fournisseur ou ordre n'a été exécuté.

Validation locale du paquet : `POLICY_OK`; JSON valides; syntaxe Python compilable sans exécution; ordre `170000` puis `190000`, exclusion de `140000`, empreintes sources et gardes transactionnelles vérifiés statiquement; `git diff --check` PASS. La preuve PostgreSQL native fraîche est désormais fournie séparément par T08 et référencée ci-dessous.
Le contrôle GitNexus `detect-changes --scope staged` a été tenté avant commit, mais l'index existant est illisible par son propre runtime : version de stockage fichier `43`, build courant `42`. Aucun symbole produit n'est modifié par ce lot (sept nouveaux fichiers sous `audits/` seulement); l'index n'a pas été reconstruit, afin d'éviter une analyse lourde et une mutation transversale hors périmètre.

## État de production repris sans nouvel audit

- `20261020140000` : `EXACT_APPLIED/TRACKING_ABSENT`; corps SHA-256 `c69cfbe8f62cb82c988b7ce2066acd332eb8e1a202f2bb66bdde8900883ef5d4`. Il est explicitement exclu du paquet.
- `20261020170000` : `EXACT_MISSING/NOT_APPLIED`; source SHA-256 `a069c872885098168f24ea78fd6e582819062393126451eee41f78e2b602d09f`.
- `20261020190000` : `DIVERGENT_OLD_DEFINITIONS/NOT_APPLIED`; source SHA-256 `539361fb69bd22ac81a8d91a59c3fe61661fda5beaf5ccd014c85e17277fadf1`.
- Les quatre tables requises par `190000` existent avec RLS activée.
- Les SHA-256 des trois anciens corps observés par T08 correspondent exactement aux sources historiques attendues : `prepare` `a9fdb2ea89ab5fdc50c4408638486a60542a8d96928feaa36f874e1b022034cc`, `mark` `c0ff390c97d6b78ec1a95737d51903b47f00c5de55e81de503913309de38be7a`, `apply` `7c40631d1df366e1f67d6d8fa935bdc9afa3cced1207ec18a84ccd6106734f5f`.

## Contenu et ordre exacts

1. `preflight-production-readonly.sql` ouvre une transaction `READ ONLY`, borne les délais, inventorie version/réplica, relations/RLS, signatures/corps/ACL, transactions/verrous et dépendants, puis exécute `ROLLBACK`.
2. L'opérateur autorisé compare le reçu frais aux empreintes ci-dessus, confirme sauvegarde hors hôte/restauration et les deux ACK.
3. `apply-170000-190000.sql` refuse de démarrer sans les variables psql `FINAL16_APPROVED=on` et `POSTGRES_OWNER_APPROVED=on`.
4. Une seule transaction prend un verrou consultatif borné, fixe `lock_timeout=5s`, `statement_timeout=120s` et `idle_in_transaction_session_timeout=60s`, puis vérifie : `140000` exacte, `170000` entièrement absente, les trois anciens corps `190000` exacts, quatre tables/RLS présentes.
5. La transaction capture les quatre nombres de lignes live, applique **uniquement** `170000`, puis `190000`, contrôle table/RLS/fonctions/ACL, corps canoniques et invariance des nombres de lignes, puis COMMIT. Toute erreur psql ou postcondition ferme la session et annule la transaction.

Commandes préparées, non exécutées :

```sh
psql -X -v ON_ERROR_STOP=1 -f audits/midas-t1-postgresql-package-20261021/preflight-production-readonly.sql
psql -X -v ON_ERROR_STOP=1 \
  -v FINAL16_APPROVED=on -v POSTGRES_OWNER_APPROVED=on \
  -f audits/midas-t1-postgresql-package-20261021/apply-170000-190000.sql
```

La seconde commande ne doit être lancée qu'après les deux ACK nominatifs, dans la fenêtre accordée, sur la cible confirmée par l'autorité PostgreSQL. Aucun DSN ou secret n'est enregistré ici.

## Compatibilité, transaction et rollback

- `170000` ajoute uniquement le journal `stripe_webhook_events` et ses trois RPC service-only; aucune ligne Stripe n'est rejouée par la migration.
- `190000` remplace uniquement trois RPC existantes; elle ne réécrit aucune ligne. Les nouvelles gardes conservent les signatures et retours consommés par l'application.
- Les DDL et postconditions sont atomiques. Le `NOTIFY pgrst` de `190000` n'est livré qu'au COMMIT.
- Avant COMMIT, toute erreur annule `170000` et `190000` ensemble. Après COMMIT, il n'existe volontairement aucune down-migration destructive : le rollback est applicatif et conserve schéma/journal.
- Le seul rollback compatible est `5cad23907f92c1321b2aedb5781a5c4fb79f830f` / `purama-midas@sha256:3226cbfff30847c18d5fff3305ea0e1f537bfe333c1e4b5c8ffd832875b06e16`. L'ancien binaire `f630067…` est interdit après création du journal.
- Le candidat est `ec8f1526d9c0a4673dc6836bd8135b24aa3348c3` / `purama-midas@sha256:8a67b8de49baab1887cb7d0b58ca2bf14f1f7d7e98e577e982a61bf6e67c524c`.
- Ces RepoDigests sont locaux et ne prouvent aucun push registre.

## Test PostgreSQL natif frais 190000

Commande tentée localement :

```sh
python3 audits/midas-t1-postgresql-package-20261021/native-190000-qualification.py
```

La tentative locale historique reste **BLOCKED avant initdb**, `0` test exécuté. macOS a refusé le segment SysV minimal :
`shmget(... size=56) = No space left on device`; le message PostgreSQL précise qu'il ne s'agit pas d'un manque d'espace disque, mais d'une limite d'identifiants/mémoire partagée. Le reçu exact est `native-190000-result.json`. Aucun processus PostgreSQL n'a démarré; le répertoire vide `/private/tmp/midas-t1-pg190000-101qnng3` a été retiré après constat, donc aucune fixture ni processus n'est orphelin.
Le délai observé avant cette tentative venait de l'attente du sémaphore lourd, interrompue avant lancement du harnais. La tentative directe a échoué en moins d'une seconde; aucun timeout interne n'a expiré. Le harnais borne chaque sous-processus à 45 s par défaut et chaque `pg_ctl` à 20 s.

T08 a ensuite exécuté une copie immuable du même harnais, SHA-256 `cb59d216ac76cbdcb6b6b8be8d13a48ea989d33f4bf77eecb9a530d27240c626`, depuis le commit `225c61666a147686a3d6ae44593b916ae1630064`, sur PostgreSQL `15.8` jetable, réseau `none`, sans volume et avec données synthétiques. Résultat frais : **10/10 PASS**, exit `0`, stderr `0` octet; 16 préparations concurrentes sérialisées en 1 insertion et 15 refus stale; 16 écritures cumulatives sans double comptage; deux crashs immédiats avec récupération WAL; ACL et refus fail-closed PASS. Cluster, conteneur et staging ont été supprimés.

Reçu canonique T08 : `/Users/matissdornier/purama/.coord/handoffs/FINAL16-20261012/MIDAS-LAST-COORDINATION-20261021/t08-native-190000-result.json`, SHA-256 `aa74c0f1e149529f228c4061917bf317e3ab9a96d064fef21a41100d24395317`. Handoff : `FROM-T08-PG190000-AND-BACKUP-GATE-20261021.md`, SHA-256 `6678abca5b78e0e2284dd45aa1f5d4e3882eca808f5a54021af7b1bc2afb41d9`. Les cinq empreintes source concordent. Exclusions explicites : aucun `140000`, `170000`, rejeu Stripe ou image candidat/rollback n'a été exécuté par ce harnais; aucune production, requête fournisseur ou ordre n'a été touché. Le contrôle T1 détaillé est dans `T08-RECEIPT-VERIFICATION.md`.

Les preuves antérieures restent inchangées : PGlite `190000` 42/42 PASS; PostgreSQL natif Stripe `170000` 26/26 PASS (16 sessions, crash/WAL); qualification image-à-image Stripe 64/64 doublons sans double effet. Conformément à la consigne, aucun de ces tests Stripe PASS n'a été rejoué.

## Checklist broker et exploitation 24/7

| Contrôle | État | Condition de passage |
|---|---|---|
| Connexion MT4/MetaApi candidat, lecture seule | NOT_RUN | Compte démo isolé, identité du compte confirmée, zéro ordre réel. |
| Ouverture/fermeture démo avec identité ticket/position | NOT_RUN | Gate distinct explicitement autorisé, réconciliation du ticket et du ledger. |
| SL/TP natifs | NOT_RUN | Prouver création et lecture des protections sur démo; `operation=modify` reste refusée par `190000`. |
| Perte de réponse/reconnexion | NOT_RUN | Aucun resubmit aveugle; état `unknown`, réconciliation par identité durable, adoption interdite sans contrat. |
| Réconciliation journal ↔ broker | NOT_RUN | Zéro position/orphelin non expliqué, aucune divergence quantité/frais/ordre/position. |
| Watchdog | NOT_RUN frais | Conserver `LIVE=false`, D2=A, NIYAMA=DENIED; vérifier alertes sans action financière autonome. |
| Logs | NOT_RUN frais | Corrélation request/durable key, aucune donnée secrète, rétention et rotation validées. |
| Latence/charge | NOT_RUN | Mesures p95/p99, saturation contrôlée et soak 24 h sur banc non réel. |
| Supervision 24/7 | BLOCKED_HUMAN | Astreinte nommée, canaux/alertes, runbook incident, seuils DB/WAL/disque/API et accusé de réception. |
| Six agents | NOT_RUN | Santé, heartbeat, backpressure et reprise de chacun sans autoriser le trading réel. |

## Bloqueurs avant tout ACK de déploiement

1. **Sauvegarde** : backup frais chiffré, copie hors OVH et restauration isolée vérifiée; le reçu T08 est `BLOCKED_OFFSITE_DESTINATION`, la destination canonique n'étant pas inscriptible depuis son runtime. Responsable : exécuteur backup disposant du droit d'écriture hors OVH / propriétaire infrastructure.
2. **ACK PostgreSQL** : texte nommé et signé après réception de la chaîne backup/restore fraîche. Responsable : propriétaire PostgreSQL/infrastructure désigné par FINAL16.
3. **ACK FINAL16** : autorisation humaine explicite de la fenêtre et des quatre services seulement, après backup/restore PASS et ACK PostgreSQL. Responsable : coordinateur FINAL16 / Matiss.
4. **Qualité opérationnelle broker** : les contrôles MT4/SLTP/reconnexion/réconciliation/soak/astreinte ci-dessus restent NOT_RUN ou BLOCKED_HUMAN. Ils ne peuvent pas être transformés en PASS documentaire.

La fenêtre **2026-10-22 02:00–03:00 UTC** est seulement proposée dans `ACK-PROPOSED.md`; elle n'est ni réservée ni autorisée. Aucun déploiement ne doit commencer avec les statuts actuels.
