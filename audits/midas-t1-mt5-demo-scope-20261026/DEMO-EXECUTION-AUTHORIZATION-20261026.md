# Autorisation démo reçue — exécution bloquée par isolation incomplète

Contrôle OVH : `2026-10-26T20:29:20.235427+00:00`.
Base contrôlée : `ae9e3d95b59d3549e10f02aa0828ccde6c1f8290`.

## Portée de l'autorisation utilisateur

Le message utilisateur courant autorise un essai limité au compte Vantage MT5
DEMO distinct, sans argent réel : un cycle au volume minimal admissible avec
ouverture, SL/TP, modification, fermeture et réconciliation. Il impose des
protections, plafonds, arrêt d'urgence et journaux indépendants, et demande
explicitement d'arrêter si l'arrêt d'urgence est global et non séparable.

Cette note consigne la demande reçue. Elle ne crée aucune signature, ne modifie
aucun registre d'autorisation de production et n'autorise aucun ordre MT4 réel.
Statut de l'exécution : **BLOCKED_PROTECTION_SCOPE_NOT_SEPARATED**.

## Preuve fraîche en lecture seule

Commande : SSH `purama-ovh`, inspection limitée des quatre conteneurs et requête
PostgreSQL `BEGIN TRANSACTION READ ONLY` avec `psql -X -v ON_ERROR_STOP=1`.
Aucun fichier de secrets n'a été ouvert par ce contrôle. Aucun endpoint
fournisseur n'a été appelé.

Résultats :

- `public.system_settings[id=1].trading_halted = true` ;
- `midas.user_risk_settings[utilisateur, metaapi].emergency_stop = true` ;
- clé réelle de `midas.user_risk_settings` : `PRIMARY KEY (user_id, provider)` ;
- colonnes réelles : `user_id`, `provider`, `max_order_notional`, `max_exposure`,
  `max_daily_loss`, `max_open_positions`, `max_leverage`, `max_data_age_ms`,
  `max_spread_bps`, `max_slippage_bps`, `emergency_stop`, `version`, `created_at`,
  `updated_at` ; absence de dimension compte ou environnement ;
- aucune table nommée avec `demo` dans le schéma `midas` ; cette observation
  seule ne prouve pas l'absence de mécanisme portant un autre nom ;
- app, watchdog, live-worker, analysis-worker : `running`, `healthy`, gardes
  `LIVE_TRADING_ENABLED=false`, `MIDAS_D2_DECISION=A`,
  `NIYAMA_LIVE_EXECUTION=DENIED` conformes sur les quatre services ;
- `trade_calls=0`, `production_writes=0`.

## Correspondance avec le code

`supabase/migrations/20261015193000_provider_risk_settings.sql` définit les
plafonds, l'arrêt personnel et son audit par `(user_id, provider)`.
`src/lib/live-execution/server-admission.ts:loadServerLiveAdmission` lit cette
même ligne pour MetaApi ainsi que le halt global `id=1`, sans distinguer MT4
réel et MT5 démo. Positions et risque journalier sont également sélectionnés
par utilisateur et fournisseur dans cette admission.

Le harnais `demo-cycle.py:effective_limits` emprunte les plafonds et l'arrêt
personnel de production. `assert_execution_switch` exige cet arrêt désarmé.
Le credential MT5 distinct et son verrou de fichier ne constituent donc pas
un ensemble de protections démo indépendant. La journalisation démo durable
indépendante n'est pas qualifiée ; les sorties du harnais ne remplacent pas
un journal d'intentions, résultats inconnus et réconciliations persistant.

## Correction nécessaire avant un cycle fournisseur

Propriétaire intégration : T01/FINAL16 ; validation infrastructure : T08/runtime.
Préparer un contexte d'exécution démo isolé, lié à l'identité exacte MT5 DEMO
et à son credential limité à ce compte, avec état de risque, plafonds serveur,
arrêt d'urgence démo, journal durable et réconciliation propres. L'isolation
doit aussi couvrir positions, pertes journalières, réservations et idempotence.
Le contrôle du contexte démo doit refuser tout compte réel et tout fallback.

Laisser intacts le halt global de production, l'arrêt personnel MetaApi réel,
les variables financières et les configurations MT4. Tester que l'armement de
l'arrêt démo refuse une ouverture et que son changement ne peut modifier aucun
état réel. Puis qualifier le chemin démo avec ses protections avant le cycle.
Un simple acquittement de processus ou l'ignorance de l'arrêt partagé ne
satisfait pas cette correction.

La demande courante impose l'arrêt à ce constat ; aucune correction de schéma,
configuration ou moteur n'est exécutée dans ce jalon. Les 87 tests moteur,
19 tests supervision et 10 tests harnais du rapport précédent sont conservés
comme preuves locales historiques sur des fichiers inchangés, sans relance.
`git diff --check` : PASS. Contrôle GitNexus pré-commit : `UNKNOWN`, index
stockage 43 incompatible avec runtime 42. Aucun symbole applicatif modifié.

## Résultat

Sécurité MT4 et santé courante : **PASS**. Indépendance des protections démo :
**BLOCKED**. Ouverture, SL/TP effectif, modification, fermeture et
réconciliation broker de ce cycle : **NOT_TESTED**. Identifiants d'ordres démo :
**aucun**, car aucun ordre n'a été envoyé. Aucun nouveau jeton n'est requis
par le défaut constaté.
