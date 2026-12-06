# T01 — isolation MT5 démo et préparation des modes, 26 octobre 2026

Verdict : **LOCAL_PASS / BROKER_DEMO_BLOCKED / LIVE_NOT_QUALIFIED**.
Base Git : `85dcd0c3380d2a710447774c58a799f899a8dde4`, branche
`codex/midas-t01-integrated-20261025-r2`. Le commit de livraison est celui
contenant ce rapport et `ISOLATION-MODES-SHA256.json` ; le manifeste épingle les
sources exactes sans dépendre d'une auto-empreinte Git impossible.

## Périmètre et reprise

AGENTS, politique canonique, BATON, task_plan, ERRORS, deux LOCKS, worktrees,
handoffs T01–T09 et preuves existantes consultés. Contrôle de politique PASS.
Extensions append-only `MIDAS-T01-ACCOUNT-ISOLATION-20261026` et
`MIDAS-T01-MODES-20261026` : uniquement le noyau d'intégration, les nouveaux
fichiers décrits ici, la migration additive, les états et ce dossier T01.
Aucun fichier/worktree T02–T09 modifié, aucune nouvelle mission propriétaire.
Les WIP étrangers déjà présents dans ce worktree sont exclus du commit.

Réutilisation des livraisons : T02 connecteurs et droits authentifiés ; T03
contrats OSIRIS/historique ; T04 fondation d'exécution et interfaces ; T05
stratégies et validation chronologique ; T06 actifs/portefeuille ; T07
signaux/alertes ; T08 pont historique/supervision ; T09 clients/sécurité.
Les rapports `midas-t1-final-integration-20261020`,
`midas-t1-blocker-resolution-20261020`, T02/T05/T06/T08/T09 du 20–25 octobre,
et `midas-t1-autonomous-engine-ovh-20261026/REPORT.md` servent d'historique.
Ils ne deviennent pas des preuves nouvelles de disponibilité externe.
Le correctif T05 `598822c` non libéré n'est pas réintégré à l'aveugle.

Momentum Radar, ses composants, tests et fournisseurs restent inchangés.
Pas d'extraction MomentumRadar, de nouvel abonnement, de nouveau broker ou
de dépendance ajoutée. Vantage/MetaApi et Kraken restent les connecteurs.

## Comparaison fonctionnelle et licences

Sources primaires consultées le 26 octobre : dépôts/docs et fichiers LICENSE
officiels ci-dessous. Comparaison de concepts ; **aucun code tiers importé**.
Cette lecture des licences du noyau ne qualifie ni plugins, données,
services commerciaux, ni droits de redistribution d'un futur assemblage.

| Référence | Capacités utiles comparées | Équivalent MIDAS réutilisé / décision | Licence du noyau consultée |
| --- | --- | --- | --- |
| [Freqtrade/FreqAI](https://www.freqtrade.io/en/stable/freqai/) | Stratégies, backtests, validation temporelle, apprentissage adaptatif | `strategy-selector`, `market-regime`, validation T05 ; pas de second moteur ni entraînement ML annoncé | [GPL v3](https://github.com/freqtrade/freqtrade/blob/develop/LICENSE) |
| [OctoBot](https://github.com/Drakkar-Software/OctoBot) | Évaluateurs, modes, stratégies et automatisation crypto | Coordinateur et stratégies existants ; ajout du contrat de modes seulement | [GPL v3](https://github.com/Drakkar-Software/OctoBot/blob/master/LICENSE) |
| [Hummingbot](https://github.com/hummingbot/hummingbot) | Connecteurs et cycle d'exécution/gestion des stratégies | Transports MetaApi/Kraken, réconciliation et noyau existants ; pas de market maker ajouté | [Apache 2.0](https://github.com/hummingbot/hummingbot/blob/master/LICENSE) |
| [Jesse](https://github.com/jesse-ai/jesse) | Recherche de stratégies, backtesting et suivi | Frais/spread/slippage et OOS/walk-forward existants ; aucune traduction de stratégie propriétaire | [MIT](https://github.com/jesse-ai/jesse/blob/master/LICENSE) |
| [NautilusTrader](https://github.com/nautechsystems/nautilus_trader) | Architecture événementielle, exécution/reprise déterministes | Intentions durables et résultats inconnus existants ; extension d'isolation démo sans remplacement | [LGPL v3](https://github.com/nautechsystems/nautilus_trader/blob/develop/LICENSE) |
| [LEAN](https://github.com/QuantConnect/Lean) | Recherche/backtest/exécution, portefeuille et risques | Noyau de risque, sizing et validation existants ; aucun second gestionnaire de portefeuille | [Apache 2.0](https://github.com/QuantConnect/Lean/blob/master/LICENSE) |
| [TradingAgents](https://github.com/TauricResearch/TradingAgents) | Analyses LLM spécialisées, débat et contrôle du risque | Six agents MIDAS et reçu d'analyse ; comparaison bornée de résultats, sans nouvelle orchestration | [Apache 2.0](https://github.com/TauricResearch/TradingAgents/blob/main/LICENSE) |
| [Qlib](https://github.com/microsoft/qlib) | Recherche quantitative/ML, comparaison et évaluation | Validation T05 réutilisée ; analyses comparées sur le même snapshot, aucune plateforme ML ajoutée | [MIT](https://github.com/microsoft/qlib/blob/main/LICENSE) |
| Jev + six Grok Bots | Guide exact et contrats attendus inconnus | Recherche locale sans résultat ; mode explicitement indisponible, aucune formule inventée | **NON VÉRIFIÉ** : guide/lien non fourni |

Réutilisation précise : `src/lib/ai/{coordinator,scoring,analysis-receipt}.ts`,
`src/lib/trading/{strategy-selector,market-regime,strategy-research-validation}.ts`,
`src/lib/live-execution/{engine,risk,adapters,provider-transports,metaapi-protection}.ts`,
backtests et moteur paper existants. Le coordinateur éducatif peut produire
HOLD et des prix nuls : son existence ne prouve pas une stratégie autonome
négociable. Aucune sélection financière n'est autorisée par le nouveau comparateur.

## Ajouts codés

### Isolation démo

- `account-scope.ts` : identité propriétaire/fournisseur/compte/environnement,
  clés durables distinctes et identifiants broker dérivés. Risque, adaptateur,
  intention et ledger doivent être liés à la même identité avant toute écriture.
- `engine.ts` : réutilisation du noyau d'exécution existant ; admission démo
  distincte, bornée à un seul ordre d'ouverture et une durée d'une heure maximum.
  Les anciennes règles d'autorité réelle restent appliquées. Le ledger historique
  refuse les intentions avec compte explicite au lieu de les mélanger.
- `account-demo-authorization.ts` : autorisation serveur liée au compte,
  volume maximal et huit plafonds indépendants ; refuse sans `false/A/DENIED`.
- `account-demo.ts` : credential distinct du réel, compte fixe, identité
  Vantage/MT5/DEMO, droits, gardes relues avant/après I/O, prix frais, contrôle
  des contraintes broker SL/TP et confirmation séparée des protections.
  Aucun fallback vers le compte réel ; aucune répétition automatique d'une
  modification dont le résultat est incertain.
- `account-scope-postgres.ts` : ledger, pertes, frais, positions, réservations,
  commandes de modification et événements propres au compte. Verrou par compte,
  relecture des plafonds avant mutation, blocage des résultats inconnus,
  idempotence durable et budget d'ouverture non réinitialisable par une autre clé.
  Le halt global est lu et reste prioritaire, même pour la démo.
- Migration `20261026210000_demo_account_isolation.sql` : six tables additives,
  RLS fermée aux navigateurs, événements append-only pour `service_role`, arrêt
  démo armé par défaut, aucun compte/ACK/activation provisionné automatiquement.
- L'ancien `demo-cycle.py` empruntait l'arrêt personnel du réel : ses méthodes
  de mutation refusent désormais `ACCOUNT_SCOPED_RUNTIME_REQUIRED`, même par
  appel direct avec une option de gate différente. Sa lecture seule est conservée.

La migration a été appliquée **uniquement à une base PostgreSQL temporaire**.
Le journal démo n'est pas raccordé au live-worker de production. L'entrée
`executeAccountDemoIntent` et le ledger sont utilisables par un lanceur serveur
lié au compte ; l'ancien lanceur dangereux ne doit pas être réactivé.

### Modes préparés, pas une nouvelle interface de trading

`src/lib/ai/midas-modes.ts` :

| Mode | État local | Limite explicite |
| --- | --- | --- |
| Autonome | Contrat testé, réutilise le coordinateur | Une observation ; aucune autorisation d'ordre |
| Jev + Grok Crypto | Profil présent, **BLOCKED** | Guide et contrat Grok exacts absents |
| Multi-IA Comparatif | Comparateur testé | 2 à 8 modèles sur données identiques ; appels réels non exécutés |

Le serveur doit fournir ses observations authentifiées : même propriétaire,
paire, empreinte du snapshot et date de marché. Rejet des données périmées,
futures, non finies ou incomparables ; recalcul via le score MIDAS existant.
Score heuristique non calibré, `completionVerified=false`,
`orderAuthority=false`. Aucun vote de modèles ne peut ouvrir une position.
Pas de clé côté client, appel fournisseur, nouvelle collecte ou tâche planifiée.
Ni API publique, ni sélecteur UI, ni appel réel multi-modèle ajoutés dans ce lot.

## Vérifications exécutées

Node utilisé : `24.21.0`, dépendances présentes et lockfile inchangés.

| Commande | Résultat / preuve |
| --- | --- |
| `npm test` | **592 PASS**, 49 fichiers ; `vitest-isolation.log` |
| `npm run test:unit` | **1 187 PASS, 1 SKIP**, 0 échec ; `node-tests-isolation.log` ; le skip PostgreSQL historique n'est pas compté PASS |
| `python3 audits/midas-t1-mt5-demo-scope-20261026/demo-cycle.test.py` | **11 PASS**, dont refus du chemin direct ; `demo-python-isolation.log` |
| `npx --no-install tsc --noEmit --incremental false` | PASS sur les sources finales ; `typecheck-final.log` |
| `npm run lint` | PASS, 0 erreur, 101 avertissements ; `lint-isolation.log` ; correction cosmétique du runner ensuite |
| `npx --no-install eslint` sur les trois fichiers du dernier delta | PASS, aucun avertissement ESLint ; `lint-final-delta.log` |
| `node tests/midasquota/local-runtime.mjs build` | PASS sur les sources finales ; `build-final.log` ; environnement synthétique, sans fichier de secrets ni API broker |
| `node audits/midas-t1-mt5-demo-scope-20261026/run-account-native.mjs` | **20 PASS**, PostgreSQL natif isolé ; `account-native-acl-final-result.json` |
| `git diff --check` et recherche de secrets sur les seuls fichiers livrés | PASS, reçu `integration-final-checks.json` |

Les 19 tests de modes et les régressions de scope sont inclus dans Vitest.
Le dernier changement porte sur le guard PostgreSQL : temps futur ou non fini
refusé pour une modification, couvert par le nouveau vingtième contrôle natif.
Une seconde régression native reproduit les privilèges par défaut Supabase :
le droit hérité UPDATE/DELETE sur les événements rendait le journal modifiable.
La migration révoque maintenant les droits hérités de tous les rôles, y compris
service_role et la séquence, avant les grants minimaux. Le test rouge est
conservé dans `native-default-acl-red.log` ; les 20 contrôles renforcés passent
dans `native-default-acl-final.log`. Aucun SQL exécuté en production.
Les suites déjà vertes sans dépendance vers ces changements ne sont pas relancées.
L'erreur TypeScript initiale et le premier build sont conservés dans leurs logs ;
seules les preuves finales ci-dessus qualifient la livraison.

Fixture native : PostgreSQL 18 préexistant, réseau `none`, données `tmpfs`,
aucun volume, aucune API, mémoire bornée, conteneur de test propre supprimé
dans `finally`. Concurrence 12 admissions → 1 insertion ; reprise par nouvelle
instance du ledger ; frais/pertes une seule fois ; ACL/RLS et refus de mutation
du journal ; sentinelle MT4 et son arrêt personnel inchangés. Ces tests ne
prouvent ni crash machine/WAL/restauration du nouveau schéma en production,
ni connexion broker, ni soak 24 h. Les qualifications historiques restent
distinctes ; aucun nouveau résultat n'est inventé pour ces scénarios.

GitNexus : tentatives d'impact et `detect_changes` effectuées, **UNKNOWN**
(runner npm EPERM/cache et index partagé historiquement v43/runtime v42).
Pas de chown, réinstallation ou reconstruction de l'index d'un autre terminal.
Revue directe des appels, contrats, tests natifs et gates utilisée ; aucun
résultat de graphe LOW/vert prétendu. Voir `gitnexus-detect-changes.log`.

## Production réellement observée, sans écriture

Reçus `runtime-final-readonly.json` et `runtime-status-final.json`,
26 octobre vers 21:06–21:07 UTC :

- Quatre services MIDAS running/healthy, zéro redémarrage, image commune
  `sha256:b9c754fb5c5fbe1ca6217967f33a5285f69512d48c9704be60a208a216165ab3`
  (source déployée `6356c2b9478bc730523c72c98f6a9f53a164e825`).
- Rollback présent :
  `sha256:c187ea3ddb3cfcbd5ff6393bf9d06b94cf207c339ab0a494d0d6f69049f0407f`.
- Gardes conformes sur les quatre services : `LIVE_TRADING_ENABLED=false`,
  `MIDAS_D2_DECISION=A`, `NIYAMA_LIVE_EXECUTION=DENIED` ; halt global true,
  deux lignes de risque MetaApi avec arrêts personnels actifs.
- `https://midas.purama.dev/` et `/api/status` : HTTP 200. L'essai
  `/api/health` a renvoyé 404 : cette route n'existe pas, reçu conservé,
  puis contrôle du chemin canonique `/api/status`. Aucun bug produit déduit.
- Racine : **8 720 945 152 octets disponibles**, soit **131 010 560 octets**
  au-dessus de 8 Gio ; disque additionnel : **493 643 259 904 octets** libres.
  Ces mesures ne constituent pas une enveloppe de build/déploiement autorisée.
- Les nouvelles tables démo ne sont pas présentes en production. Aucun
  déploiement, migration de production, changement de secret, garde ou plafond.

## Gates restantes et responsables

| Gate | État | Responsable / décision nécessaire |
| --- | --- | --- |
| Code d'isolation et modes locaux | PASS | T01 ; sources/test/manifest livrés |
| Adoption du nouveau schéma/runtime démo isolé | BLOCKED | T08/runtime + propriétaire PostgreSQL : revue et autorisation ciblées avant toute écriture ; aucune migration production implicitement autorisée |
| Cycle broker MT5 minimum | BLOCKED | Halt global réellement actif et prioritaire ; ne pas le désarmer pour contourner cette gate. Revalider l'autorisation démo applicable et l'environnement après adoption, sans changer le MT4 réel |
| Ouverture, SL/TP acceptés, modification, clôture et réconciliation broker | NOT_TESTED | Aucun identifiant d'ordre, zéro mutation fournisseur ; simulations uniquement |
| Guide Jev + six Grok Bots | BLOCKED | Utilisateur : chemin/lien exact et droits/contrats ; question déjà transmise, pas de méthode présumée |
| Appels réels multi-IA et parcours UI des nouveaux modes | NOT_TESTED | Aucun appel payant ni nouveau flux UI ; comparaison pure prête pour le propriétaire du raccordement |
| Supervision 24 h, crash/WAL/restauration du nouveau schéma | NOT_TESTED | T08/runtime ; ne pas confondre santé actuelle et qualification de durée |
| Trading réel MT4 / Kraken | NON QUALIFIÉ par ce lot | Validation broker et financière distincte ; protections actuelles conservées |

Régression/simulation locale ne vaut ni intégration runtime ni production
certifiée. Les seuls changements distants de ce lot concernent la fixture
temporaire isolée et ses tests ; zéro ordre démo ou réel envoyé.
