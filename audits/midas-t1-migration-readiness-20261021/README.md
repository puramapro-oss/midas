# MIDAS T1 — audit de préparation des migrations

Date : 2026-10-21. Base documentaire : `32df885d6097f752b2e48358339fa29a32150639`.

## Verdict

**PASS_SOURCE / PASS_PRODUCTION_SCHEMA_PREFLIGHT / PASS_ISOLATED_STRIPE / BLOCKED_BACKUP_OFFSITE_RESTORE / BLOCKED_ACK.** Les trois migrations sont présentes, byte-identiques, dans le candidat `ec8f1526d9c0a4673dc6836bd8135b24aa3348c3` et le rollback ledger-aware `5cad23907f92c1321b2aedb5781a5c4fb79f830f`. Le reçu T08 frais `.coord/handoffs/FINAL16-20261012/MIDAS-LAST-COORDINATION-20261021/FROM-T08-BACKUP-PREFLIGHT-20261021.md`, SHA-256 `aab7773aa87eefeb2b43ae3ede475d45d83d1ece05a164cb7e4809436cb78ea5`, établit en lecture seule que `140000` est exactement appliquée malgré un tracking absent, `170000` est exactement absente, et `190000` n'est pas appliquée : les anciennes définitions attendues sont encore actives et divergent des corps canoniques. Le même reçu bloque la fenêtre : aucune copie hors OVH ni restauration fraîche, et le backup local existant est trop ancien. Aucun SQL, test, SSH, build ou déploiement n'a été exécuté pour cette mise à jour documentaire.

## État production frais

| Migration | Classification production | Décision |
| --- | --- | --- |
| `20261020140000` | **EXACT_APPLIED / TRACKING_ABSENT**. Fonction, signature, `SECURITY DEFINER`, `search_path`, garde-fous et ACL exacts ; corps DB/canon SHA-256 `c69cfbe8f62cb82c988b7ce2066acd332eb8e1a202f2bb66bdde8900883ef5d4`. | Ne pas rejouer et ne pas déduire l'état depuis le seul registre. |
| `20261020170000` | **EXACT_MISSING / NOT_APPLIED**. Table ledger et trois RPC absentes ; tracking absent. | Seule première migration éligible dans une fenêtre autorisée. |
| `20261020190000` | **DIVERGENT_OLD_DEFINITIONS / NOT_APPLIED**. Les trois anciennes fonctions existent, mais aucun corps canonique `190000` n'est appliqué. | Remplacer uniquement après `170000`, dans la même fenêtre autorisée et après ACK explicite. |

Les quatre tables prérequises de `190000` — `live_execution_intents`, `live_execution_events`, `live_positions`, `live_daily_risk` — existent et ont RLS activée. Les empreintes corps DB/canon observées sont respectivement : `prepare` `a9fdb2ea89ab5fdc50c4408638486a60542a8d96928feaa36f874e1b022034cc` / `82c468da849ae9a7a90208ff317f1011af3c4945244becc2c7ff7963e65d1a1e`, `mark` `c0ff390c97d6b78ec1a95737d51903b47f00c5de55e81de503913309de38be7a` / `301e7d98d0f42cba48b96c948962bb81c71ca3419287147a4a2fa3c4923e2bf5`, `apply` `7c40631d1df366e1f67d6d8fa935bdc9afa3cced1207ec18a84ccd6106734f5f` / `99a37c323cecef9b41bcb9018335655a170678be0dd45fae7f19803197b952a2`.

## Ordre et empreintes immuables

| Ordre | Migration | SHA-256 | Effet attendu |
| ---: | --- | --- | --- |
| 1 | `20261020140000_live_approval_existing_consent.sql` | `1a9328af3c4cdc6cc659dc19cd5c1e0ff185a71d6322792d0a1e6f496e9d9d7e` | Remplace l'approbation live : rôle `service_role`, consentement `pending` existant verrouillé, identité compte/fournisseur exacte, aucune insertion ni résurrection d'une révocation. |
| 2 | `20261020170000_stripe_webhook_ledger.sql` | `a069c872885098168f24ea78fd6e582819062393126451eee41f78e2b602d09f` | Ajoute le ledger Stripe et ses RPC de claim/complete/quarantine ; RLS et ACL fermées ; doublons, conflits et états ambigus refusés sans rejeu automatique. |
| 3 | `20261020190000_live_execution_identity_guards.sql` | `539361fb69bd22ac81a8d91a59c3fe61661fda5beaf5ccd014c85e17277fadf1` | Remplace les RPC d'intention/fill : identité fournisseur stricte, CAS par révision, verrou par compte, monotonie des fills/frais et refus d'adoption d'ordre inconnu. |

L'ordre lexical canonique est `140000 -> 170000 -> 190000`. Puisque `140000` est déjà exactement appliquée, le lot futur doit appliquer **uniquement `170000`, puis `190000`**, sans rejeu de `140000`. `140000` et `190000` remplacent des fonctions créées par `20261016020000_live_execution_foundation.sql`; `190000` suppose aussi les colonnes/contrats de `20261017101500_live_account_admission.sql`. `140000` suppose `midas.live_trading_authorizations`, `midas.broker_connections`, `auth.role()` et les rôles Supabase. `170000` suppose le schéma `midas` et les rôles `anon`, `authenticated`, `service_role`, `postgres`.

## Transactionnalité et idempotence

Les `BEGIN` visibles sont ceux des corps PL/pgSQL, **pas** des transactions de migration. Aucun fichier ne contient une enveloppe SQL `BEGIN/COMMIT`. Les commandes utilisées sont transactionnelles dans PostgreSQL et aucune commande non transactionnelle (`CREATE INDEX CONCURRENTLY`, `VACUUM`, etc.) n'est présente. L'atomicité dépend donc du runner : l'opérateur PostgreSQL doit prouver que chaque migration, ou le lot ordonné des seules migrations manquantes, est enveloppé dans une transaction avec `lock_timeout` et `statement_timeout`, contrôles postconditions avant `COMMIT`, et rollback sur toute erreur.

- `140000` et `190000` sont rejouables au sens `CREATE OR REPLACE`, mais un rejeu inutile remplace les fonctions et `190000` émet `NOTIFY pgrst`; ne pas rejouer une version déjà enregistrée et byte-identique.
- `170000` utilise `CREATE TABLE IF NOT EXISTS`, ce qui **ne valide pas** la structure d'une table préexistante. Un nom existant avec colonnes, contraintes, RLS, ACL ou fonctions divergentes impose STOP, pas une réparation implicite.
- L'idempotence métier Stripe est prouvée en environnement isolé. Le reçu T08 satisfait le contrôle frais du schéma et des définitions production ; il ne remplace ni la sauvegarde/restauration fraîche, ni l'ACK d'application.

## Compatibilité candidat, rollback et autres applications

- Candidat et rollback contiennent les trois sources exactes : rollback applicatif vers `5cad239...` compatible avec le ledger conservé.
- L'ancienne image de production `f630067...` ne contient pas les migrations `170000` et `190000` et ne doit jamais être utilisée après migration du ledger Stripe. Le rollback autorisé est exclusivement l'image `sha256:3226cbfff30847c18d5fff3305ea0e1f537bfe333c1e4b5c8ffd832875b06e16` issue de `5cad239...`.
- Les objets sont bornés au schéma `midas`. La recherche source trouve les consommateurs produit attendus dans `src/lib/stripe/webhook-ledger.ts` et `src/lib/live-execution/postgres-ledger.ts`. Le reçu T08 confirme les ACL production restrictives et les quatre tables prérequises avec RLS ; il ne fournit pas un inventaire exhaustif de consommateurs tiers. La révocation de l'appel direct `apply_live_execution_fill(text)` à `service_role` est intentionnelle, mais tout consommateur tiers non inventorié casserait : l'ACK PostgreSQL doit confirmer l'absence de dépendant incompatible.
- Aucun down-migration ni restore de dump n'est prévu pour le rollback applicatif. Le schéma et le ledger restent en place afin d'éviter tout retraitement Stripe.

## Preuves de tests réutilisées, sans répétition

- PostgreSQL natif 15.8 isolé : `native-tests.json`, **26/26 PASS**, dont 16 sessions concurrentes, trois reprises après crash avec `fsync=on`, `full_page_writes=on`, `synchronous_commit=on`, WAL redo observé, rollback de transaction non validée et quarantaine des effets ambigus. Limite explicite : crash de processus en tmpfs, pas panne physique/power-loss.
- Transport/restauration Stripe : seed synthétique, dump/restore et rejeu natifs PASS. La qualification fraîche image-à-image scellée par `fresh/result.json` prouve 16 effets, dump de 12 360 octets (`7801d6af...`), snapshot restauré identique, puis 64/64 réponses de doublon, 16 lignes ledger et 16 effets inchangés, zéro groupe d'effet dupliqué.
- Couverture `190000` : 42/42 tests SQL isolés antérieurs couvrent identités, transactions, partiels, frais tardifs, annulation, RLS et rejeu. **NOT_RUN natif pour `190000` spécifiquement** : le harnais natif 26/26 ci-dessus charge et exerce `170000`, pas les RPC d'exécution de `190000` sous multi-session/crash/WAL.
- Couverture `140000` : 22 tests SQL et deux courses concurrentes sont rapportés dans `ERRORS.md`/preuves antérieures. **NOT_RUN frais dans ce lot** et aucune invocation production.
- Restauration production : **NOT_RUN**. Les dumps isolés synthétiques ne qualifient pas le backup de la future fenêtre.

## Qualité opérationnelle restante

| Domaine | Statut vérifiable | Limite / décision restante |
| --- | --- | --- |
| E2E candidat `ec8...` | **NOT_RUN** | Les E2E publics/authentifiés disponibles sont antérieurs ; aucun parcours navigateur frais sur l'image candidate n'est prouvé. |
| Charge/endurance | **NOT_RUN** | Aucun soak 24 h, volume concurrent représentatif, p95/p99 ou saturation contrôlée sur candidat. |
| MetaApi sans ordre | **PASS historique ponctuel / NOT_RUN candidat** | 15/15 lectures/calcul de marge HTTP 200, 284–929 ms, zéro `/trade`; cette preuve du 20/10 ne qualifie ni l'image `ec8...`, ni SL/TP, ni exécution, ni endurance. |
| Watchdog | **PASS local ciblé / NOT_RUN candidat runtime** | 26 tests watchdog/intégration/packaging antérieurs ; le runtime candidat n'a pas été démarré. `fullQualification=false`, actions financières et redémarrages automatiques interdits. |
| Reconnexion fournisseur | **BLOCKED** | Refus sûr d'adoption/resoumission démontré ; aucune coupure/reconnexion MetaApi avec rapprochement durable de ticket n'est qualifiée. Compte démo/fournisseur et scénario propriétaire requis, sans ordre réel. |
| Logs | **PASS borné ancien runtime / NOT_RUN candidat** | Les contrôles prévoient logs bornés et expurgés ; aucun flux candidat déployé ni endurance ne produit une preuve fraîche. |
| Latence | **PASS mesure ponctuelle / NOT_RUN charge** | MetaApi 284–929 ms et ETHUSD 758 ms sont des points historiques, pas des SLO p95/p99 ni une preuve sous charge. |
| Six agents | **PASS dégradation sûre / BLOCKED qualification complète** | Dernières analyses HOLD, `unavailable_fallback`, `completion_verified=false`; producteurs complets d'état T06, IAO/SMARANA et endurance absents. Ne pas fabriquer les observations. |

## Préflight restant obligatoire

Le reçu T08 frais satisfait l'inventaire du schéma cible : `140000` exactement appliquée, `170000` absente, `190000` non appliquée avec anciennes définitions identifiées, quatre tables prérequises et RLS présents. La divergence de `190000` est donc classée et attendue, pas une ambiguïté de version : elle autorise seulement son remplacement explicite après `170000`, jamais une réparation implicite.

La chaîne de sauvegarde reste **BLOCKED_OFFSITE_DESTINATION**. Le backup OVH `20261021T031258Z` a des manifestes locaux valides, mais il est âgé d'environ 36 528 secondes au contrôle, dépasse la fraîcheur de 7 200 secondes, n'a pas de copie hors OVH correspondante et n'a pas de preuve de déchiffrement/restauration fraîche. Avant ACK, un exécuteur autorisé à écrire dans `/Users/matissdornier/.local/share/midas/recovery` doit produire la sauvegarde fraîche, la copie hors hôte et la restauration isolée vérifiée. Le préflight de fenêtre doit aussi reconfirmer capacité, WAL/espace, sessions/verrous, santé 4/4 et protections.

## Texte d'ACK requis

> **ACK POSTGRESQL — MIDAS migrations — [début UTC, fin UTC]**. Je suis l'autorité PostgreSQL de la cible `[identité non secrète]`. Le reçu `.coord/handoffs/FINAL16-20261012/MIDAS-LAST-COORDINATION-20261021/FROM-T08-BACKUP-PREFLIGHT-20261021.md`, SHA-256 `aab7773aa87eefeb2b43ae3ede475d45d83d1ece05a164cb7e4809436cb78ea5`, confirme : `20261020140000` `EXACT_APPLIED/TRACKING_ABSENT` et exclue de tout rejeu ; `20261020170000` `EXACT_MISSING/NOT_APPLIED` ; `20261020190000` `DIVERGENT_OLD_DEFINITIONS/NOT_APPLIED`, avec anciennes définitions identifiées et prérequis RLS présents. Le reçu de sauvegarde `[chemin + SHA-256]` confirme en outre sauvegarde fraîche, copie hors hôte et restauration isolée PASS. Je confirme l'absence de dépendant externe incompatible, verrou long ou maintenance concurrente et j'autorise uniquement l'application transactionnelle de `20261020170000`, puis `20261020190000`, avec délais bornés et postconditions avant COMMIT. Aucun consentement, plafond, arrêt d'urgence, secret, ordre réel, down-migration ou restauration production n'est autorisé. Le rollback applicatif conserve le schéma/ledger et utilise uniquement `5cad23907f92c1321b2aedb5781a5c4fb79f830f` / `sha256:3226cbfff30847c18d5fff3305ea0e1f537bfe333c1e4b5c8ffd832875b06e16`.
>
> **ACK FINAL16 — déploiement MIDAS — [début UTC, fin UTC]**. J'autorise le gate atomique du candidat `ec8f1526d9c0a4673dc6836bd8135b24aa3348c3` / `sha256:8a67b8de49baab1887cb7d0b58ca2bf14f1f7d7e98e577e982a61bf6e67c524c`, limité aux services `app`, `watchdog`, `live-worker`, `analysis-worker`, après ACK PostgreSQL ci-dessus et préflight frais PASS. Rollback exclusivement ledger-aware ci-dessus. Maintenir `LIVE_TRADING_ENABLED=false`, `MIDAS_D2_DECISION=A`, `NIYAMA_LIVE_EXECUTION=DENIED`; aucun ordre, paiement, consentement, plafond, secret, autre application ou volume.

Autorités indispensables : (1) le propriétaire explicite de PostgreSQL production/T08 INFRA pour l'ACK base et migrations, après reçu de sauvegarde complet ; (2) `FINAL16-20261012:T01-chef`, sur mandat explicite de Matiss, ou un remplaçant explicitement désigné, pour la fenêtre et le déploiement. T1 signe les SHA/digests et exécute uniquement après ces deux ACK. **Le reçu d'inventaire production existe, mais aucun ACK PostgreSQL ni FINAL16 frais couvrant ces migrations et cette fenêtre n'est présent. La capacité d'écrire la copie hors OVH et le reçu sauvegarde/restauration associé restent les blocages techniques immédiats.**
