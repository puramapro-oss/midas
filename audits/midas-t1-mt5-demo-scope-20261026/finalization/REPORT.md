# T01 — intégration différentielle des modes et qualification MT5 démo

26 octobre 2026, UTC. **NO-GO déploiement / cycle broker BLOCKED.**

Base exacte : `10bf787784eb445e2a251a1f8f04a492d576a4a2` (le SHA fourni dans
la mission omettait un `a`). Livraison : commit contenant ce rapport ; empreintes
des sources, configurations et preuves dans `SHA256SUMS.json`.

## Ce qui a changé

- `src/lib/live-execution/account-demo-runtime.ts` compose le ledger PostgreSQL
  isolé, l’adaptateur MetaApi démo et le noyau de risque existants. Aucun deuxième
  moteur. Identité propriétaire/fournisseur/compte figée avant les awaits,
  configuration détachée, refus réel/compte étranger/temps invalide avant IO,
  modifications SL/TP par journal durable. Ce composant serveur ne provisionne,
  n’autorise, ne planifie et n’installe rien en production.
- `src/lib/ai/midas-mode-adapters.ts` adapte des observations du coordinateur
  existant sans son texte privé, sans SDK ni appel fournisseur. Les modes
  Autonome et Multi-IA acceptent seulement les preuves du contrat existant
  (propriétaire, instantané, modèle, date). Dates non représentables refusées.
- `/dashboard/modes` : panneau intégré au dashboard existant, choix de trois
  vues, navigation clavier/native radio, annonces accessibles, états indisponibles
  et méthode explicites. Sélection locale de présentation seulement, sans modifier
  les réglages d’exécution. `/api/midas-modes` : GET authentifié, private/no-store,
  aucun choix d’utilisateur fourni par le client, aucune mutation ni secret.
- Aucun producteur serveur ne fournit actuellement les observations comparables
  complètes : l’API et la page affichent donc indisponible. Le résumé `ai_memory`
  existant ne fournit pas l’attribution, le modèle et l’empreinte nécessaires.
  Aucun score ou appel multi-IA n’a été inventé.
- Jev + Grok : adaptateurs indépendants préparés, aucun prompt ou code tiers
  copié. Manquent : guide exact/version/droits, rôle et contrat entrée-sortie des
  six bots, modèles et accès autorisés, sources/instantané, cadence/budget/erreurs.
  Aucun nouvel abonnement ni appel payant. Le coordinateur existant est éducatif
  et HOLD ; cette livraison ne transforme pas son analyse en autorité d’ordre.
- Radar momentum, stratégies/backtests déjà livrés et fichiers T02–T09 inchangés.

## Preuves et limites

| Contrôle | Résultat exécuté | Preuve |
|---|---|---|
| Régressions Vitest intégrées | PASS, 620/620, 53 fichiers | `vitest-final.log` |
| TypeScript | PASS | `typecheck-final.log` |
| Lint global | PASS, 0 erreur / 101 avertissements ; scripts finaux ciblés 0 erreur | `lint-final.log`, `verification.json` |
| Build Node 24 / Next 16.4.1 | PASS, inclut page et route nouvelles | `build.log` |
| HTTP réel du build, anonyme | PASS, 401 sans données/cache privé, query propriétaire ignorée, page 307 login, POST 405 | `anonymous-http.json` |
| PostgreSQL natif 15.8, nouveau schéma | PASS, 8 contrôles supplémentaires | `postgres-recovery.json` |
| Chrome et WebKit, parcours authentifié/mobile | BLOCKED avant assertions ; aucun PASS navigateur revendiqué | `browser.log`, `browser-independent.json`, `webkit-readiness.json` |
| Auth/SQL local natif | BLOCKED initdb, shmget/SHMMNI ; aucune ressource SysV étrangère modifiée | `local-postgres-prerequisite.json` |
| GitNexus impact et detect_changes | UNKNOWN, runner EPERM cache externe, aucun graphe vert revendiqué | `gitnexus-detect-changes.json` et réservation centrale |

Les 28 nouveaux tests Vitest comprennent 11 adaptateur, 3 panneau, 4 route,
10 composition ; les doubles base/transport sont explicitement séparés des
preuves PostgreSQL natives et des observations broker. Les 1 187 tests Node,
1 skip historique, 11 Python et 20 PostgreSQL du parent sont réutilisés : leurs
sources n’ont pas changé ; ils n’ont pas été relancés ni comptés comme nouveaux.

Le test natif utilise l’image déjà présente
`sha256:af083ef64d0408c8f098ee6f5c364a59b26f36fbc0f3a334a62c5c1d57362e9b`,
réseau none, IPC privé, tmpfs privé, aucun volume. Il vérifie : six tables,
arrêt par défaut et autorisation absente, crash immédiat du serveur et redo WAL
observé, état inconnu/commande/clé durable conservés, restauration logique dans
une autre base, RLS/ACL/journal append-only, sentinelle MT4 et halt global,
refus non nul du rejeu de migration et rollback sur erreur SQL.
Ce test ne démontre ni panne hôte/coupure électrique ni restauration du backup
chiffré de production. Le reçu de sauvegarde fraîche hors OVH reste à T08.

Chrome installé : refus MachPort bootstrap_check_in (1100), SIGTRAP.
WebKit installé : Abort trap 6 / exit 134. Aucun navigateur téléchargé,
aucun contournement de sandbox, aucun nettoyage IPC/disque.

## Production réellement observée, sans modification

À 21:55:13 UTC (`production-readonly.json`) : **4/4 healthy, restart 0**,
HTTPS `https://midas.purama.dev/` et `/api/status` HTTP 200. Les quatre services
exécutent toujours `6356c2b9478bc730523c72c98f6a9f53a164e825`, image locale
`sha256:b9c754fb5c5fbe1ca6217967f33a5285f69512d48c9704be60a208a216165ab3`.
40 cycles de réconciliation en dix minutes : 40 succès / 0 erreur ; heartbeats
watchdog et analysis-worker sous leurs seuils. Ce relevé n’est pas un soak 24 h.

Gardes inchangées : `LIVE_TRADING_ENABLED=false`, `MIDAS_D2_DECISION=A`,
`NIYAMA_LIVE_EXECUTION=DENIED`. À 22:06 UTC : **halt global true**, nouveau
schéma démo absent. Rollback ledger-aware présent :
`sha256:c187ea3ddb3cfcbd5ff6393bf9d06b94cf207c339ab0a494d0d6f69049f0407f`.
Ces SHA sont des IDs d’image Docker locaux inspectés, pas des RepoDigests de
registre nouvellement publiés. Aucune image de cette livraison construite.

Capacité observée avant les tests : `/` 8 720 510 976 octets disponibles,
réserve contractuelle 8 589 934 592, marge seulement **130 576 384 octets** ;
`/srv/purama-data` 493 643 259 904 disponibles. Après le test natif,
`/` 8 720 396 288 disponibles. Pas de construction sur la racine : l’infrastructure
doit configurer/mesurer le builder isolé sur le disque additionnel avant écriture.
Aucune suppression et aucun transfert de volume Docker effectués.

Quatre migrations historiques enregistrées et objets présents ; **zéro rejeu** :

| Fichier | SHA-256 local |
|---|---|
| `20261020170000_stripe_webhook_ledger.sql` | `a069c872885098168f24ea78fd6e582819062393126451eee41f78e2b602d09f` |
| `20261020190000_live_execution_identity_guards.sql` | `539361fb69bd22ac81a8d91a59c3fe61661fda5beaf5ccd014c85e17277fadf1` |
| `20261025093000_client_legal_write_boundary.sql` | `050bc6438640ab9fb97e203b1fc468802f1bb2b01613516b54354639bcde1829` |
| `20261025120000_live_execution_state_machine.sql` | `287f804a5f9b05cabafa0f6f9005fa276aca234f14a00aebda288c018d892789` |

Nouveau SQL isolé qualifié : `20261026210000_demo_account_isolation.sql`,
`22c99a6689ec839758aeca93b6036f26fc78fd172d3cf35d61d17455551504a4`.
Il est **non appliqué en production**, sans autorisation SQL spécifique actuelle.

## MT5 démo : preuve réelle et blocages précis

`demo-readonly.json`, 22:06 UTC : compte Vantage MT5 DEMO authentifié,
identité terminal exacte, tradeAllowed true/investorMode false, credential et
compte distincts du MT4, 0 position / 0 ordre ; 3 lectures, aucun endpoint trade.
Le jeton est disponible : **aucun nouveau token requis**.

`demo-market-readonly.json`, 22:18 UTC : 3 tentatives bornées, aucun retry,
aucune requête au compte réel. EURUSD âge **7 544,442 ms > 5 000 ms** ; spread
1,1634 bps. Volume minimum 0,01, notionnel environ **1 117,51 USD > 100 USD**
du plafond diagnostique conservé. Ces limites existantes ne sont pas une
autorisation démo. SL/TP et marché déclarés supportés ; acceptation effective,
modification/fermeture broker et marge **NOT_TESTED**. Aucun test d’exécution ne
peut franchir ces refus ; aucun relèvement de plafond. La cause de la cotation
vieille (marché, abonnement, transport) n’est pas déduite de sa seule ancienneté.

Le halt global armé interdit prioritairement toute mutation démo. Aucun ordre,
ID d’ordre, remplissage, slippage ou frais broker n’est revendiqué. Les erreurs,
doublons et reconnexions sont qualifiés en simulation et ledger natif seulement.

## Séquence restante, propriétaires et gates

1. **T08/runtime + PostgreSQL** : accepter la livraison ciblée déjà remise,
   installer la composition serveur dans un runtime démo isolé avec pool,
   lecture marché et scheduler fiables ; revue des ACL/RLS et nouveau SQL exact.
   Provisionnement serveur explicite de huit plafonds finis, arrêt propre armé
   par défaut et autorisation distincte propriétaire/compte/fournisseur.
   Aucun accès aux identifiants ou réglages MT4. Aucun ACK reçu ou inventé ici.
2. **T08/runtime** : reçu frais de sauvegarde chiffrée, copie hors OVH et
   restauration isolée de cette sauvegarde ; destination canonique uniquement.
3. **T01 + infrastructure autorisée** : lever le prérequis de QA isolée sans
   toucher aux SysV étrangers, terminer Chrome/WebKit authentifiés ; confirmer
   capacité du builder additionnel et qualifier une image immuable du nouveau
   commit, ses labels et son ID/digest. Ne pas déployer l’ancienne image comme
   si elle contenait cette isolation. L’ACK ancien 18:30–19:15 UTC est expiré.
4. **Propriétaire PostgreSQL/MIDAS** : autorisation applicable au nouveau SQL,
   à l’image exacte et à une nouvelle fenêtre UTC avant migration/déploiement.
   Cible exclusive app, watchdog, live-worker, analysis-worker ; aucun rejeu des
   quatre SQL historiques. Vérifier capacité, sauvegarde, claim, images,
   dépendances et gardes avant la première mutation ; arrêter au premier échec.
5. **Post-déploiement** : IDs réels 4/4 healthy, HTTPS/API/auth/SQL, heartbeats,
   réconciliation, logs, gardes et sentinelle MT4. Au premier échec, restaurer
   l’image rollback exacte des quatre services avec toutes les gardes conservées.
   Garder les nouvelles tables et journaux ; aucun DROP ou rejeu d’événement.
6. **Essai broker démo séparé** : seulement après toutes les gates, cotations
   fraîches et volume minimum admissible, autorisation bornée à une ouverture
   et une heure maximum. Vérifier le halt global avant chaque mutation ; s’il
   reste armé, arrêter. Ne jamais le désarmer pour forcer le test. Puis ouvrir
   avec SL/TP natifs, constater leurs valeurs broker, modifier par commande
   durable, fermer et réconcilier positions/ordres/frais/journal. En état inconnu,
   pas de resoumission aveugle ; réconcilier avant toute action. Enregistrer
   les IDs démo et écarts ; toute qualification MT4 réel demeure distincte.
7. **Contrats modèles** : producteur autorisé d’observations attribuées et
   comparables à raccorder par son propriétaire ; guide Jev et informations
   précises ci-dessus à fournir. Jusqu’alors les trois vues restent indisponibles
   et le comparateur n’a aucune autorité d’ordre.

Les réservations T01 sont conservées pour ce delta seulement. Les six fichiers
WIP étrangers ont leurs empreintes vérifiées avant commit et sont exclus.
Zéro déploiement, migration production, changement de garde, ordre démo/réel,
paiement, nouveau secret ou modification T02–T09 dans cette livraison.
