# T3 — livraison SQL locale autonome

Branche `codex/midas-t3-paper-20261012`; parentM3
`9cf7b1d5c349b2d8b1dc2da6463c01bdb217bded`. Le SHA de cette livraison est le
commit contenant ce document et le manifeste; SHA exact également remis à T1
dans `.coord/handoffs/MIDAS-T1-20261012/T3.md`. Aucune qualification production.

## Réconciliation

Les migrations PR24 `20261011153000_atomic_paper_execution.sql` et
`20261011194000_atomic_paper_observation.sql` sont reprises depuis
`e3ae5f817bcd1a5d543f09b7da9691e862fcd42e` sans changer un octet. Leur éventuelle
application extérieure reste UNKNOWN : aucune base distante interrogée.
L'additive `20261012010000_paper_admission_guards.sql`, autorisée par T1, conserve
le quota glissant24h et l'autorité profil/plan de010, les restrictions RLS de011
et les seuils M3 de risque. Aucun remplacement du moteur local par PR24. Les
huit deltas ChatGPT non publiés restent NON RÉCUPÉRÉS.

## Changements et invariants exercés

- Mutex profil commun aux admissions, observations et clôtures; calcul des
  limites après attente. Mise à jour du mutex => snapshot REPEATABLE READ
  concurrent rejeté40001. Limites: quota, positions, allocation, exposition
  paire/cumulée, capital frais inclus, pertes réalisées, cooldown et drawdown.
  Aucune nouvelle réservation de perte potentielle n'est introduite.
- USDT exact, nombres finis, prix/quantité non nuls après arrondi8, stop/target
  directionnels et cohérents après simulation, données fraîches après attente.
  Aucun minimum d'exchange réel n'est revendiqué.
- UUID durable + requête identique; reçu original relu avant les nouveaux
  contrôles. Même UUID/requête différente ou compte différent refusé.
- Trade, audit, reçu, compteur atomiques; injections d'échec audit et reçu
  annulent leurs effets. Déconnexion avant COMMIT => rollback; perte de réponse
  après COMMIT => reçu rapproché avec le même UUID.
- Clôture unique et frais de sortie uniques. Observations réordonnées ou
  contradictoires à date identique refusées; trailing monotone. GapSL/TP
  utilise le dernier prix observé, sans inventer de remplissage au seuil.
- `pnl_basis` nullable gross/net, sans backfill; valeurs invalides, dates
  incohérentes et provenance inconnue refusées. Pertes nettes normalisées une
  seule fois. Ce contrôle ne certifie pas la provenance d'un historique externe.
- RPC SECURITY DEFINER/search_path vide, EXECUTE service_role seulement;
  ancienne RPC010 révoquée y compris service_role. RLS et protections de
  rôle/plan/quota testées avec comptes synthétiques et rôles PostgreSQL.

## Résultats exacts

| Preuve | Résultat | Limite |
|---|---|---|
| `atomic-final.log` | PGlite29/29 PASS,0FAIL,0SKIP | mono-connexion |
| `postgres-current.log` | PostgreSQL18.4 14/14 PASS,0FAIL,0SKIP | cluster local jetable |
| `lint-sql-tests.log` | ESLint des trois MJS EXIT0 | ciblé |
| `published-blobs.json` | deux migrations PR24 + trois manifests T1 identiques | application extérieure UNKNOWN |
| `sql-delivery-manifest.json` | SHA256 des migrations, tests, manifests et commandes | ne lie aucun WIP TS |

PostgreSQL réel a observé les sessions attendre un verrou avant de tester
rejeu, dernier quota, capital, exposition paire, clôture consommatrice du budget
de perte, double clôture, péremption après attente, rollback/déconnexion et
ordre des observations. Les fixtures utilisent le schéma réel pertinent de001
et007/010/011; seul auth est synthétique. Les champs obligatoires strategy et
stop_loss ont été ajoutés aux fixtures, sans assouplir les contraintes.

Le cluster neuf `/private/tmp/midas-t3-pg-20261012-8fr0ke14` est arrêté, identité
et arrêt tracés; port5643/base midas_ci uniquement. Aucun serveur tiers modifié.
HEAVY_SLOT_T3=FINISHED remis à T1; T6 dispose ensuite de son créneau réservé.
Les trois migrations ont été appliquées uniquement à PGlite et midas_ci.

Impacts GitNexus exécutés avant édition: fonctions SQL nouvelles absentes de
l'index, résultat UNKNOWN (`sql-impact.json`); graphe base partiel. Aucun
appelant/parcours exhaustif certifié. Détection staged exécutée EXIT0 (`detect-staged-sql.log`):26 fichiers,4 sections
documentaires,0 parcours,LOW. Les nouveaux SQL sont absents de cet index :
ce résultat ne certifie donc pas leurs effets. Revue permissions indépendante T2 toujours attendue.

## Limite de livraison et interfaces

Ce commit est autonome pour ses tests SQL. Il ne contient PAS le raccordement
applicatif T3 encore en WIP. Typecheck de ce WIP: cinq exports PaperQuote/
fetchPaperQuote absents; T1 détient le complément pair testé mais non livré par
SHA sur HEADdf14d1f. Aucune copie de ce WIP autorisée. Build applicatif et
qualification intégrée ne sont pas déduits du SQL. Lint MJS PASS; typecheck/build applicatifs ne sont pas une qualification SQL.

**Ne pas appliquer ce lot SQL seul**: la révocation de l'ancienne RPC nécessite
l'intégration du raccordement applicatif et la revue T2. Aucune migration
distante, activationD2=A, ordre réel, push ou déploiement.

T4: `pnl_basis` gross/net/NULL, NULL reste inconnu. POST attend le futur SHA TS
`executeManualPaperTrade(input,userId)`, intention+UUID conservés.
T6: UUID stable + même décision pour reprise; état inconnu exige rapprochement.
T7: succès uniquement reçu confirmé paper_executed/recorded; close lié au
trade_id, frais une fois. Ces adaptateurs restent NON LIVRÉS par ce commit.
Le cron cinq minutes reste périodique et ne constitue pas une protection continue.

DISK_PRESSURE au relevé final:12GiB libres/99%; aucun nettoyage automatique.
