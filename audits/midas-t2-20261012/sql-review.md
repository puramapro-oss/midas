# MIDAS T2 — revue SQL en lecture seule

Base MIDAS `9cf7b1d5c349b2d8b1dc2da6463c01bdb217bded`. PR24 examinée au SHA `e3ae5f817bcd1a5d543f09b7da9691e862fcd42e`. Aucun fichier migration modifié/importé; T3 seul auteur. Qualification : SOURCE_ONLY, pas preuve PostgreSQL/RLS déployée.

## Complément additive T3 — reprise utilisateur

Lecture de `20261012010000_paper_admission_guards.sql` dans le worktree T3, SHA256 `11b089fe9e26375a6e7a4d53d807f21da5d21c0f1173f33dc81180ea2ee5f5e9`. Les deux SQL PR24 précédents sont vérifiés identiques au commit publié. Empreintes dans `cross-owner-review-inputs.json`; T3 peut encore faire évoluer son WIP et doit remettre le SHA final avant ACK lié au commit.

- `midas_execute_paper_trade` et `midas_apply_paper_observation` : SECURITY DEFINER, search_path vide, tables qualifiées; EXECUTE révoqué PUBLIC/anon/authenticated et accordé uniquement service_role.
- Ancienne `execute_paper_trade_atomic(jsonb)` : EXECUTE révoqué également service_role; pas de seconde entrée serveur permettant de contourner les admissions nouvelles.
- Idempotence : conflit si même UUID pour compte/mode/payload différents, avant restitution du reçu; mode stocké NOT NULL dans PR24. Les nouveaux intents/trades/audits prennent p_user_id serveur et mode paper explicite.
- Observation : verrou profil puis trade filtré id + user; refus du réel avant même le retour d'une clôture existante; UPDATE owner et journal du même compte. Mutations du profil mutex conservées pour provoquer l'échec des snapshots transactionnels périmés.
- Agrégats/history et quota filtrés sur le compte; PNL réalisé réservé paper, provenance inconnue refusée. Les expositions ouvertes comptent aussi les positions réelles du même compte de manière conservatrice; aucun trade réel muté ni compte tiers lu.
- Les tests SQL préparés contiennent contrôle `has_function_privilege`, élévation role/plan/counter, mutations directes et lectures owner, appels interdits, collisions et modes. Leur présence n'est pas leur exécution. T3 a remis 48/48 tests paper (29 PGlite +19 frontières simulées TS) et 14/14 PostgreSQL18, 0 skip, puis HEAVY_SLOT_T3=FINISHED et arrêt de son cluster jetable loopback5643. Résultats du propriétaire, pas exécution T2; SHA SQL final attendu. Aucun PostgreSQL/PGlite lancé par T2.

Conclusion source : confinement cohérent avec les demandes T2, pas de modification SQL supplémentaire demandée sur ces points. Reste requis : résultats effectifs PostgreSQL/PGlite sur les octets finaux, deux identités JWT, anon, service_role, et SHA T3. Aucun ACK permissions effectives ni statut déployé à ce stade.

## Socle historique

- 007 : intents et journal soumis à SELECT owner (`auth.uid()`), trading_settings initialement FOR ALL owner.
- 010 : INSERT/DELETE profiles fermés; rôle/plan/counters protégés contre UPDATE JWT. INSERT trades fermé, propriétaire immuable et réouverture interdite. `execute_paper_trade_atomic(jsonb)` SECURITY INVOKER, EXECUTE service_role-only; mutex profil et admissions canoniques. Ne pas effacer ces protections avec une autre RPC.
- 011 : UPDATE/DELETE trades et écritures settings refermés; rôle service-owned; audit immuable UPDATE. `set_kill_switch` SECURITY DEFINER vérifie auth.uid + rôle super_admin stocké en DB, EXECUTE authenticated explicite. system_settings lisible authenticated, non modifiable directement.

## Deux migrations PR24

- `20261011153000_atomic_paper_execution.sql` : SECURITY DEFINER, search_path vide, objets qualifiés, REVOKE PUBLIC/anon/authenticated, GRANT service_role. Verrou du profil p_user_id, replay par UUID vérifiant identité/mode/payload; lectures métier filtrées user_id + paper; insertion paper=true sans connecteur réel. L'absence auth.uid pour un RPC service-only n'autorise pas le client à choisir p_user_id. Admissions/quota et isolation transactionnelle restent le travail T3.
- `20261011194000_atomic_paper_observation.sql` : même confinement EXECUTE/search_path. Recherche trade par id ET user; refus du réel avant le retour pour une clôture existante. Mutation filtrée id/user. Replay d'observation par timestamp ne compare pas le prix : point transmis à T3, pas transformé en nouveau contrat métier T2.

## Revue finale attendue T3

L'additive annoncée `20261012010000_paper_admission_guards.sql` n'est pas un handoff final livré lors de cette revue. Demander son SHA exact et le résultat des scénarios suivants sur le cluster jetable réservé à T3 :

1. Matrice `has_function_privilege` des anciennes/nouvelles RPC pour PUBLIC, anon, authenticated, service_role; tentatives d'appel effectives avec JWT synthétiques A/B.
2. UUID d'opération identique entre A et B; aucun replay ni retour du trade B vers A. Prix/mode/payload divergents explicitement refusés selon contrat canonique.
3. Observation trade B avec p_user_id A; trade réel avec A; aucune lecture/réécriture acceptée.
4. Mutations directes trades, intents, journal, quotas et trading_settings sous authenticated; élévation profiles.role/plan/counters refusée. Vérifier chaque politique permissive/restrictive en coexistence.
5. SECURITY DEFINER et search_path vide, privilèges de tables/séquences et attributs des rôles; aucune permission implicite héritée de PUBLIC.
6. Publications Realtime et tables privées : A ne reçoit aucun événement de B; application des RLS avec JWT révoqué/expiré selon le mécanisme réel. Le correctif useRealtime local ne prouve pas ces droits serveur.

Aucun modèle organisationnel canonique trouvé par le scan ciblé : contrat T1/T3 requis avant toute assertion d'isolation entre organisations.
