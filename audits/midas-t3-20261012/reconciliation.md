# T3 — réconciliation M3 / PR24

Base : `9cf7b1d5c349b2d8b1dc2da6463c01bdb217bded`.
Source PR24 : `e3ae5f817bcd1a5d543f09b7da9691e862fcd42e`.
Merge-base : `e2a1578aebd1ebba247dee29cb41c3ab539a43fc`.
Worktree : `midas-t3-paper-20261012`, branche `codex/midas-t3-paper-20261012`.

État : comparaison de sources; aucun invariant transactionnel nouvellement certifié.
Les deltas ChatGPT non publiés restent NON RÉCUPÉRÉS. Les corrections locales
éventuelles ne constituent pas leur récupération.

## Décisions de reprise

| Chemin / contrat | M3 à préserver | Apport PR24 à réconcilier |
|---|---|---|
| `idempotency.ts` | SET NX EX, refus si Redis indisponible, verrou par utilisateur | Ne pas importer la régression bucket INCR/EXPIRE ni supprimer le verrou utilisateur |
| `trade-executor.ts` | Simulation avant nouvelle admission, audit des refus, verrou utilisateur | UUID stable, consultation du reçu avant simulation, aucun nouveau UUID après réponse perdue |
| `paper-trading-engine.ts` | Montant explicite, validations finies, persistance refusée sans RPC, frais simulés existants | RPC opération/trade/audit/reçu en une transaction; reçu validé et rapprochement |
| `pre-trade-simulation.ts` | Kill-switch, horodatage décision, comptes exacts, erreurs DB refusées, L8/L9 | Historique paper isolé, observation BTC continue/récente, unité USDT explicite; provenance P&L préalable |
| `risk-manager.ts`, `risk-levels.ts`, `drawdown.ts` | Neuf niveaux existants, exposition totale et drawdowns, mêmes seuils | Aucun remplacement par la version PR24 qui retire L8/L9 |
| `kelly-sizing.ts`, `position-sizer.ts`, `slippage-estimator.ts` | Refus/retour sûr sur NaN, Infinity et paramètres invalides | Ne pas reprendre les suppressions de validations PR24 |
| `risk-agent.ts` | Rejet du range excessif local | Ne pas réintroduire le plafonnement rendant ce rejet impossible; range et spread restent distincts |
| `trade-monitor.ts` | Refus des données corrompues et de la persistance non confirmée | Observation récente datée, clôture/verrou/audit atomiques, frais sortie, rejeu sans double clôture |
| Routes close et cron | D2=A et authentification, aucune exécution réelle | Même RPC paper, résultat inconnu explicite, gap au prix observé; cron cinq minutes non continu |
| `tests/paper/**` | Ajouter aux tests locaux, ne pas effacer les tests M1/M3 | Reprendre SQL, injection d'audit, perte de réponse et vrai lock wait PostgreSQL |

## Migrations

Les migrations publiées `20261011153000_atomic_paper_execution.sql` et
`20261011194000_atomic_paper_observation.sql` sont absentes de la base locale.
Le README PR24 indique leur usage dans des bases jetables. Aucun catalogue distant
ou existant n'a été interrogé : leur application hors de ces preuves reste UNKNOWN.
Elles seront importées sans réécriture. T1 a autorisé l'additive
`20261012010000_paper_admission_guards.sql` pour les protections démontrées.
Migrations 007/010/011 historiques : lecture seule.

Points obligatoires pour l'additive et sa suite :

1. Conserver l'autorité plan/profil et le compteur glissant 24 h de 010. Le calcul
   PR24 depuis minuit UTC et les limites fournies par l'appelant ne doivent pas
   remplacer silencieusement cette règle.
2. Sérialiser admission et clôture par le même profil. Vérifier READ COMMITTED,
   puis REPEATABLE READ : le seul SELECT FOR UPDATE de PR24 ne modifie pas la
   ligne mutex contrairement à 010. Le risque de snapshot périmé n'est pas encore
   reproduit dans une vraie base.
3. Relire sous verrou : capital, exposition cumulée et par paire, budgets de pertes,
   cooldown, drawdowns et kill-switch. Rester sur les règles existantes, sans
   inventer une réservation de perte maximale ni un nouveau minimum de négociation.
4. Vérifier prix/quantité/montant avant ET après arrondi à la précision de stockage,
   frais entrée/sortie, stop/target par rapport au prix simulé final et non seulement
   au prix de référence. Une quantité positive avant troncature peut devenir zéro.
5. Rejeu du reçu original avant les contrôles devenus différents. Conflit de requête
   pour un même UUID : refus, aucune nouvelle écriture. Un UUID appartient à un
   compte; aucun reçu d'un autre compte n'est révélé.
6. Échec d'insertion audit ou reçu : aucune opération ni consommation de quota.
   Perte de réponse après commit : rapprochement, même identité, pas faux échec sûr.
7. Refuser les historiques ambigus/incohérents, les frais négatifs/non finis,
   les dates impossibles et les montants manquants; pas de valeur zéro fabriquée.
8. Observations : paire/source/date liées à la position, fraîcheur recalculée après
   attente du verrou, ordre strict, conflit de prix au même horodatage explicite,
   clôture déjà confirmée rejouée sans nouveau frais.
9. Grants service-only et RLS revus par T2 après livraison; coexistence avec les
   anciens RPC vérifiée, aucune voie d'admission historique ouverte en contournement.

## Provenance P&L — conflit réel dans les sources

Le helper M3 `computePaperClose` calcule `pnl = grossPnl - fees`; la route
`/api/paper/trades/[id]/close` persiste ce net avec `fees` séparé.
La route `/api/trade/close` persiste au contraire un `pnl` brut avec frais cumulés.
Le monitor historique calcule aussi un brut, avec des conventions de frais à
réconcilier. La présence de 011 dans Git ne prouve pas son application historique.
Le helper PR24 `netRecordedPnl(pnl, fees)` ne peut donc être appliqué aveuglément
à toutes les lignes legacy. T4 et T1 sont avertis; provenance explicite ou refus,
aucune conversion silencieuse et aucun accès à une base de production.

## Validation restante

| Invariant | Preuve à produire |
|---|---|
| USDT/montants/stop-target/precision | Unités pures et SQL aux bornes, invalides, arrondis et frais |
| Exposition/capital/budget | Deux sessions, dernière capacité disponible, exactement une admission |
| Admission après clôture perdante | Attente effective du verrou puis refus sur nouvel état confirmé |
| Identité/reprise | Même UUID/requête après commit et réponse perdue; reçu identique |
| Atomicité | Trigger d'échec audit à ouverture et clôture, compteurs/rows inchangés |
| Quota 010 | Même règle 24 h/plan/administrateur, refus de limites forgées, pas double consommation au rejeu |
| Observation/clôture | Ordre inversé, même date/prix différent, frais sortie, double clôture concurrente |
| Fraîcheur après lock wait | Horodatage encore valide avant attente mais périmé à l'admission |
| Historique | Net/brut legacy ambigu, valeurs invalides, dates/frais incohérents, réponse tronquée |
| Droits | Deux comptes synthétiques, anon/authenticated, RPC internes inaccessibles |

PGlite seul ne prouve pas les verrous entre connexions. PostgreSQL doit utiliser
un cluster jetable distinct et exclusivement `midas_ci`; protections du runner
conservées. Aucun cron de cinq minutes n'est présenté comme une protection continue.

## Interfaces en attente de livraison

- T4 : provenance brut/net, `netRecordedPnl` nullable; adaptation du POST vers la
  même identité/requête figées. Aucun recalcul de prix qui changerait une reprise.
- T5 : observation paire/source/timestamp et historique BTC/USDT continu; aucune
  substitution USD, pas de promesse de prix réellement exécutable.
- T6 : décision validée, timestamp conservé, UUID stable fourni au chemin paper;
  aucun déclenchement live ni activation d'agent interdite par D2=A.
- T7 : succès seulement reçu validé `paper_executed`/`recorded`; résultat inconnu
  conservé et rapproché; même position pour une clôture reprise, aucun P&L inventé.
- T2 : revue des fonctions/grants/RLS à partir du commit exact livré par T3.

Résultats T3 à ce jalon : POLICY_OK; Node24 v24.21.0 vérifié; aucun test SQL,
PostgreSQL, build ou navigateur exécuté. Aucun ordre, migration distante ou secret.

## État courant ultérieur

Les résultats et les blocages actualisés sont dans `REPORT.md`; le paragraphe
précédent décrit le jalon initial. SQL/PG restent non exécutés.
