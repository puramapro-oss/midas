# Qualification SQL T1 — 20 octobre 2026

**PASS local : 42 tests SQL sur 42**, avec PostgreSQL 18.3 embarqué dans PGlite 0.5.8. **BLOCKED : crash/WAL et concurrence multi-session PostgreSQL natifs**, le Mac utilisant encore 32 segments SysV sur 32. **NON DÉPLOYÉ : migration corrective nouvelle**, soumise au candidat et à la fenêtre FINAL16.

## Périmètre et reprise

Le harnais natif scellé `audits/midas-t1-global-finalization-20261020/execution/postgres-recovery.py` a été relu sans modification. Sa précédente tentative `shmget(size=56) -> No space left on device` n'a pas été répétée alors que la même capacité était épuisée.

Le relevé `capacity.json` prouve 37 GiB libres, PostgreSQL Homebrew 18.4 présent, `shared_memory_type=mmap`, `dynamic_shared_memory_type=posix`, `kern.sysv.shmmni=32` et 32 segments alloués. Un CPID correspond encore à PostgreSQL ; les autres CPID n'apparaissent plus dans `ps`, ce qui ne prouve pas leur propriété applicative ni une autorisation de suppression. Aucun segment, service ou paramètre kernel n'a été changé. PostgreSQL utilise un petit segment SysV même avec mmap ; changer le mécanisme dynamique ne corrige pas ce manque d'emplacements. [Documentation PostgreSQL](https://www.postgresql.org/docs/current/kernel-resources.html)

PGlite 0.5.8 était déjà disponible dans `tests/paper/node_modules/@electric-sql/pglite` (25 MiB). Aucune installation, aucun nouveau service et aucun accès fournisseur. Le stockage synthétique privé est dans un dossier temporaire propriétaire en mode 0700, hors du dépôt. Le moteur est fermé après chaque exécution et les données sont conservées. PGlite permet le SQL et la persistance locale, mais ne fournit qu'une connexion exclusive : aucun PASS de concurrence multi-session n'en est déduit. [Documentation PGlite](https://pglite.dev/docs/), [API et options](https://pglite.dev/docs/api)

Le contrôle canonique a retourné `POLICY_OK`. Le slot lourd a été inscrit puis libéré uniquement par ce sous-agent, et chaque exécution PGlite est passée par `PURAMA_HEAVY_SLOTS=1 ~/.purama-perf/bin/purama-heavy`. Aucun build partagé, SSH, Docker, secret, compte réel ou ordre.

## Défauts prouvés et correction

La première exécution des cinq migrations existantes a donné **18 PASS / 3 FAIL** :

1. Une seconde ouverture MT4 pouvait fusionner deux tickets distincts : 0,006 unité sur `position-1` devenait 0,016 sur `position-2`.
2. Un reçu pouvait remplacer l'identifiant d'ordre déjà enregistré par un identifiant étranger.
3. Une opération `modify` injectée via le RPC interne était traitée comme une clôture et réduisait la position de 0,006 à 0,005.

Les gardes TypeScript existants bloquaient déjà ces situations dans leur parcours normal ; les tests ont démontré l'absence des gardes correspondants dans le journal SQL interne. Les rôles navigateur restent interdits sur ces RPC.

Une nouvelle migration uniquement, `supabase/migrations/20261020190000_live_execution_identity_guards.sql`, renforce les trois fonctions :

- `prepare_live_execution_intent_guarded` : opérations `open`/`close` seulement ; absence historique d'`operation` compatible avec `open`, mais null explicite refusé. Aucune nouvelle réservation MT4 sur un symbole déjà détenu ; clôture liée au ticket exact.
- `mark_live_execution_intent` : identifiants d'ordre et de position connus immuables ; premier accusé possible depuis `prepared`/`submitted` ; aucune adoption d'un ordre par une intention `unknown` sans identifiant. Un reçu NULL conserve l'identité connue.
- `apply_live_execution_fill` : refus de fusion MT4 et de modification déguisée en fill ; identité obligatoire pour le fill MetaApi et clôture du seul ticket détenu.

La première correction a obtenu **36/36 PASS**, conservés dans `green-v1-evidence.json`.

La revue numérique suivante a reproduit **deux autres défauts** : `averagePrice: "NaN"` et `fees: "NaN"` acceptés comme `numeric` PostgreSQL. `averagePrice: "Infinity"` était déjà refusé. Les gardes imposent désormais des nombres JSON pour les champs fournis `filledQuantity`, `averagePrice` et `fees` avant tout cast. Les frais absents conservent la valeur historique zéro. La deuxième preuve rouge contient **38 PASS / 2 FAIL**, dans `numeric-red-evidence.json`.

**Résultat final : 42/42 PASS.** Les signatures, formes de réponse et ACL sont conservées ; aucune opération, limite ou autorisation financière ajoutée. La migration ne modifie aucune ligne financière lors de son application ou de son rejeu.

## Preuves finales

| Contrôle | État | Preuve |
| --- | --- | --- |
| Six migrations exactes et PL/pgSQL exécutés | PASS | `sql-qualification-extra.json`, empreintes SQL incluses |
| Préparation, idempotence, rejet snapshot périmé | PASS | Tests nommés dans le rapport |
| Partiels, annulation avec fill en course, coûts non doublés | PASS | Reçus et quantités synthétiques |
| RLS entre deux UUID, interdiction navigateur, journal immuable | PASS | Requêtes réelles sur PostgreSQL embarqué |
| Rollback transactionnel sur erreur de reçu ou d'audit | PASS | Comparaison des lignes avant/après |
| Réouverture propre du stockage privé | PASS | `clean_embedded_close_and_reopen_preserves_committed_ledger` |
| Tickets MT4, identité du reçu, opération non prise en charge | PASS | Trois régressions rouges devenues vertes |
| Clôture partielle/complète, correction tardive de frais après disparition de la position | PASS | Journal quotidien et cumul exact après rejeu |
| Compatibilité du premier accusé depuis submitted, legacy open, frais absents et Kraken agrégé | PASS | Tests positifs distincts |
| Rejeu DDL avec lignes financières et ACL inchangées | PASS | Snapshot SQL non vide avant/après |
| `node --check`, contrôle whitespace | PASS | `static-checks.json` |
| Aucun appel réseau, ordre ou clé | PASS | Compteur réseau 0, fixtures uniquement |
| Crash/WAL du serveur natif | BLOCKED | SysV 32/32 ; aucun nouveau démarrage natif |
| Concurrence réelle de plusieurs sessions SQL | NON TESTÉ | Connexion PGlite exclusive |
| Modification SL/TP fournisseur | NON TESTÉ | Contrat distinct absent ; plan séparé |

`fsync=off` est observé dans PGlite : même avec `relaxedDurability=false`, cette qualification ne prouve pas une résistance à une coupure machine, une synchronisation WAL native ou une restauration OVH. Aucun test simulé/embarqué n'est présenté comme une exécution fournisseur.

## Impact, déploiement et rollback

GitNexus a été interrogé **avant** toute modification. Les trois fonctions SQL sont absentes du graphe : résultat `UNKNOWN`, jamais converti en faible risque. Le contexte `PostgresLiveExecutionLedger` donne un impact `MEDIUM`, 15 symboles, 5 liens directs et 2 familles de routes POST, avec réconciliation cron identifiée. Le graphe est deux commits derrière HEAD ; les sources SQL/ledger concernées n'ont pas changé entre ces commits. Les JSON d'impact sont conservés.

La revue manuelle a classé le changement **HIGH**, car il touche le journal financier et les parcours création/annulation/réconciliation. Le parent a communiqué cet avertissement puis donné son signal avant édition. Aucun rebuild concurrent de l'index.

SHA256 de la migration finale :
`539361fb69bd22ac81a8d91a59c3fe61661fda5beaf5ccd014c85e17277fadf1`.

Après accord FINAL16 portant explicitement sur cette migration et le candidat exact, sauvegarde fraîche et vérification des empreintes/ressources, la commande prévue, **depuis le répertoire source du candidat approuvé sur OVH**, est :

```sh
docker exec -i purama-midas-supabase-db-production \
  psql -X -U supabase_admin -d postgres --single-transaction \
  -v ON_ERROR_STOP=1 --file=- \
  < supabase/migrations/20261020190000_live_execution_identity_guards.sql
```

Cette commande n'a pas été exécutée. Le conteneur et les paramètres reprennent le déploiement T1 déjà documenté. Le déploiement doit vérifier les empreintes des lignes financières et des protections avant/après, puis effectuer les contrôles applicatifs autorisés.

Retour arrière prévu : revenir à l'image applicative approuvée précédente en **conservant la migration restrictive**, compatible avec les mêmes signatures. Ne pas restaurer automatiquement les fonctions vulnérables. En cas d'échec DDL, `--single-transaction` annule l'application complète. Conserver la sauvegarde et les fonctions précédentes dans le coffre de sauvegarde ; aucune donnée financière n'est supprimée ou réécrite. Un rollback d'image réellement exécuté n'est pas prouvé par ce sous-lot.

## Reprise des tests natifs

Le coordinateur de la machine doit d'abord attribuer et libérer au moins un emplacement SysV de manière sûre, ou fournir un runner natif déjà autorisé avec capacité IPC propre. Aucune suppression aveugle de segment et aucun changement kernel ne sont proposés.

Après capacité vérifiée, absence de conflit et réservation du slot lourd, le harnais scellé peut être réutilisé sans modification, depuis le worktree T1 :

```sh
PURAMA_HEAVY_SLOTS=1 ~/.purama-perf/bin/purama-heavy \
  python3 audits/midas-t1-global-finalization-20261020/execution/postgres-recovery.py \
  --extra-migration 20261020190000_live_execution_identity_guards.sql \
  --output /Users/matissdornier/purama/midas/.worktrees/midas-t1-integration-20261012/audits/midas-t1-blocker-resolution-20261020/execution/postgres-native-recovery.json
```

Ce harnais crée son propre cluster 0700, socket privé, écoute TCP vide, utilise uniquement des UUID fictifs et arrête uniquement son cluster. L'option de sortie absolue conserve les preuves historiques. Il reste à ajouter une qualification native multi-session et une procédure de modification SL/TP distincte ; voir `PROTECTION-MODIFICATION-TEST-PLAN.md`.

## Interventions restantes

- Coordination FINAL16 : candidat exact, sauvegarde et nouvelle fenêtre incluant cette migration ; aucun déploiement autonome dans ce sous-lot.
- Responsable de la machine de test : capacité IPC native pour les tests de crash/concurrence.
- Qualification fournisseur : compte démo distinct existant à rechercher et politique d'essai explicite, sans compte réel.
- Autorisation financière : indépendante des corrections SQL ; aucun consentement pending n'a été approuvé ou recréé.

Les autres services, worktrees, clés, volumes, sauvegardes, consentements, plafonds et arrêts sont restés intacts.
