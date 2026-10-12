# État courant — SQL livré, raccordement TypeScript bloqué T1

COMMIT_SQL=9b2220591a67b30aebf5dd8df01cef9b1123fed6
TRANSFERT_SQL_T1=YES
T1_HEAD_VERIFIE=df14d1f2f3064f4673a76aaa8fa679bc10dcefb9

Le commit SQL contient les trois migrations, la suite autonome et ses preuves.
PGlite29/29 PASS; PostgreSQL18 multi-session14/14 PASS, zéro skip; lint MJS PASS.
Sources et preuves relues via git show du SHA:13 empreintes source et5 preuves
conformes. Deux migrations PR24 et trois manifests T1 inchangés octet pour octet.
Cluster local neuf5643/midas_ci arrêté; HEAVY_SLOT_T3=FINISHED. Aucune migration
distante. La migration additive est préparée pour intégration, appliquée seulement
aux bases jetables de test. Le SQL seul ne doit pas être déployé: adaptateurs et
revue T2 encore requis. Graphe partiel, aucune qualification intégrée.

Les32 fichiers TypeScript WIP sont inchangés après commit (SHA256 vérifiés).
La suite paper mixte48/48 PASS couvre29 SQL +19 frontières TS simulées; les19
ne qualifient pas ce commit, qui ne contient pas les adaptateurs TS.
Le raccordement attend le SHA T1 PaperQuote.pair: T1.md le déclare
NOT_DELIVERED et interdit de copier son WIP. Aucun autre import substitutif.
Détail livré: SQL-DELIVERY.md; SHA et demandes T1/T2/T4/T6/T7 dans le handoffT3.
DISK_PRESSURE12GiB/99%; aucun nettoyage. Pas de build/validation intégrée revendiqués.

---

## Historique antérieur à la reprise — les statuts SQL ci-dessous sont supersédés

# T3 — état de travail, pas une livraison qualifiée

Date : 2026-10-12. Branche `codex/midas-t3-paper-20261012`.
HEAD/base : `9cf7b1d5c349b2d8b1dc2da6463c01bdb217bded`. **COMMIT_T3=NONE**.
WIP local de l'affectation T1 uniquement; aucune qualification intégrée, SQL,
provider, navigateur ou production. POLICY_OK au démarrage.

## Réconciliation et changements préparés

La matrice `reconciliation.md` conserve la comparaison M3/PR24. Le SET NX EX,
le verrou utilisateur, les quotas glissants 24h de 010, L8/L9 et les contrôles
M3 de complétude sont conservés. Les huit deltas ChatGPT non publiés restent
NON RÉCUPÉRÉS; cette correction locale n'en revendique pas l'équivalence.

- Gardes USDT, montants finis, précision et tailles; décisions/données invalides
  refusées. Aucun nouveau seuil métier. Risk-agent garde ses neuf niveaux sur
  entrée valide; entrée invalide refusée avant calcul. Execution-agent décrit
  ses hypothèses de simulation, sans remise maker ni route optimale inventées.
- Identité UUID stable, requête comparée au ledger avant nouvelle simulation ou
  cotation; reçu confirmé rejoué, résultat inconnu conservé. Adaptateur manuel
  sans UUID créé côté serveur, stop/target explicites et intention persistée.
- SQL additive : mutex profil commun aux ouvertures/observations/clôtures,
  limites relues après attente, fraîcheur décision/cotation, capital avec frais,
  exposition paire/cumulée, pertes/cooldown/drawdown et kill-switch. Modification
  du mutex pour rejeter un snapshot concurrent REPEATABLE READ périmé.
- Transaction préparée opération/trade/journal/reçu/compteur; erreur audit/reçu
  doit tout annuler. Observation monotone, conflit de prix à date identique
  refusé, clôture et frais de sortie uniques, rapprochement sans nouvelle quote.
- `pnl_basis` gross/net nullable autorisé T1, aucune conversion legacy aveugle.
  Historique incohérent/ambigu refuse admission et rapprochement concernés.
- Routes legacy trade fermées D2=A. Close et cron utilisent la même RPC;
  inventaires bornés/complets, erreurs explicites. Crash inconnu n'est plus zéro.
  Le cron cinq minutes reste périodique et n'est pas une protection continue.

Les points SQL ci-dessus sont une description des sources et des tests préparés,
**pas des invariants prouvés par exécution transactionnelle**.

## Validation locale acquise

Node `v24.21.0`, installation racine isolée par T1. Les commandes de reproduction
et les listes exactes de fichiers sont dans `reproduce-commands.json`.

| Journal | Résultat actuel | Portée |
|---|---|---|
| unit-current.log | 209/209 PASS, 0 skipped | 27 fichiers trading/agents ciblés |
| manual.log | 7/7 PASS | UUID/intention/rejeu avant cotation, entrées invalides |
| position.log | 7/7 PASS | clôture, réponse perdue, propriétaire/montants/provenance invalides |
| agents-existing-current.log | 23/23 PASS | trois fichiers agents corrigés |
| agents-existing.log | 6/6 validation execution inchangés; lot entier ancien 24/29 | les cinq échecs des autres fichiers ont été corrigés dans le lot 23/23 |
| monitor-current.log | 7/7 PASS | frontières SQL/provider substituées, inventaire/observation/clôture |
| lint.log, lint-position.log, lint-agents-tests.log | EXIT0 | périmètre TS puis deltas concernés |
| niyama.log | PASS | restrictions D2=A statiques |
| typecheck-current.log | EXIT2, 5 TS2305 | exports fetchPaperQuote/PaperQuote non livrés dans ce checkout |

Syntaxe des six fichiers MJS paper : `node --check <fichier>` EXIT0 chacun;
aucune exécution SQL déduite. `git diff --check` EXIT0 après les documents.

**252 scénarios TS distincts PASS par lots**, plus **7 MJS courants PASS**.
Ce n'est pas une gate globale. Les journaux unit-first/unit-adapted/agents-existing
contiennent des échecs intermédiaires conservés; ne pas les convertir en PASS.
Les contrôles de limites/concurrence unitaires utilisent des doubles et ne
prouvent pas le verrouillage PostgreSQL. Aucun appel fournisseur réel.

PGlite : **NON EXÉCUTÉ**, 29 tests préparés dans atomic.test.mjs.
PostgreSQL multi-session : **NON EXÉCUTÉ**, 14 scénarios préparés, incluant deux
cas de fraîcheur après attente réelle du verrou. Build, navigateur et intégration
inter-rôles : **NON EXÉCUTÉS**. Aucune migration appliquée par T3.

## Migrations et dépendances publiées

`published-blobs.json` vérifie les deux migrations contre PR24
`e3ae5f817bcd1a5d543f09b7da9691e862fcd42e` et les trois manifests paper contre T1
`d66d47c231123f427a0b423a10991ce98c87e25e`, tous identiques octet pour octet.
L'application distante des deux migrations reste UNKNOWN; aucune DB distante
consultée. `20261012010000_paper_admission_guards.sql` est additive, autorisée T1,
préparée et non appliquée. Migrations historiques 007/010/011 non modifiées.

## Blocage de validation et prochaine action

1. **Créneau T1** : registre HEAVY_SLOT_T1=OPEN, aucun FINISHED dans T1.md au
   dernier relevé. Installation imbriquée/PG/build non lancés. Après FINISHED :
   npm ci paper, cluster neuf loopback5643/midas_ci (port libre vérifié), suite
   paper puis PG multi-session. Corriger les seuls écarts et publier
   HEAVY_SLOT_T3=FINISHED à la libération réelle. Ne jamais toucher le PG existant.
2. **Contrat T5 incompatible** : le SHA livré
   `158ebe5a836c6e970b181292b8e55ef0f7c49f20` fournit price/observed_at/source,
   mais PAS pair dans PaperQuote ni son retour. Les gardes T3 refusent cette
   absence à l'ouverture et à la clôture. Demande exacte remise dans T3.md :
   paire liée sur type/résultat + test, nouveau SHA. Aucun fichier T5 ni WIP copié.
   Importer les seuls exports actuels ne prouverait pas le fonctionnement.
3. **T2** : revoir additive/grants/RLS avec résultats PG puis SHA T3 exact.
   Avis final permissions non acquis. Gate complète et commit local seulement
   une fois dépendances et contrôles requis satisfaits.

Dépendances externes partagées ../packages : provenance immuable UNKNOWN publiée
par T1; leur résolution locale ne certifie pas un candidat reproductible.

## Interfaces préparées T4/T6/T7

- T4 : executeManualPaperTrade(input,userId), pair/side/quoteAmount,
  stopLossPct/takeProfitPct explicites + operation_id UUID obligatoire. POST T4
  reste son périmètre. Résultat TradeResult; pas d'import avant SHA T3.
- T6 : operationId et décision d'origine conservés, observed_at epoch ms et
  price_source=binance_aggTrades obligatoires pour nouvelle admission; created_at
  <=10s et observation <=120s/+5s relus après verrou. Aucun agent/live activé.
- T7 : seul paper_executed/recorded est succès; reconciliation_required garde
  UUID et requête, fermeture garde trade_id. Afficher prix observé/simulation;
  aucun résultat inconnu transformé en succès. P&L legacy ambigu indisponible.
- Tous : pnl_basis nullable gross/net, frais soustraits une seule fois selon
  provenance; aucun backfill ni seuil financier implicite.

## Impact et limites

GitNexus isolé base9cf : 16739 nœuds/28332 relations/236 parcours. Graphe PARTIEL
(757 entrées,545 branches,7 parcours bornés). Impacts risk-agent CRITICAL annoncés
avant édition. `detect-changes-current.log` (EXIT0, scope all) : 25 fichiers
suivis/141 symboles, HIGH sur 13 parcours; le rendu CLI abrège
les listes et les nouveaux fichiers non suivis ne sont pas couverts. Analyse
courante conservée, à refaire sur index/staged final avant tout commit.
Aucune prétention de couverture exhaustive ni de preuve de release.

Ce dossier est un état de travail sur WIP, pas un package d'intégration scellé.
Aucun push, déploiement, ordre réel, nettoyage, secret ou `.env` consulté.
