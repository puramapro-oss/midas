# Conditions d’exécution — état de clôture T01

Candidat `760adaf0c8192256fbff002344f119253efcc7ef`, base f6d3c37. Les sources,
dépendances et migrations financières n’ont pas changé entre les deux commits.
Les PASS unitaires/historiques ci-dessous restent distincts des preuves broker.
Une permission fournisseur déclarée ne prouve ni fill, ni SL/TP attachés.

| Condition | Origine et propriétaire | Correction / preuve | État |
|---|---|---|---|
| Connexion utilisable | Bug UI MIDAS / T01 | `src/app/login/page.tsx` : six contrôles attendent l’hydratation. `login-node24-gates.json`, `e2e-login-hydration.json`, 40 saisies Chrome + 40 WebKit, SSR retardé | PASS |
| Compilation, types, lint | Code / T01 | Build OCI exact, TypeScript et ESLint Node24 exit0. L’erreur EPERM est celle du cache npm GitNexus ; après accès autorisé, index43/runtime42 incompatible | PASS code ; graphe BLOCKED |
| E2E Chrome / WebKit | Navigateur et qualification / T05 puis T08 | `e2e-final-760adaf.json` : Chrome PASS, WebKit FAIL strict malgré 49 scénarios consignés chacun. `WEBKIT-NAVIGATION.md` : mécanisme reproduit hors application, aucun filtre. E2E d’un build du même SHA ; image OCI seulement smoke-testée | PASS Chrome / BLOCKED WebKit et E2E image |
| Runtime PostgreSQL isolé | Infrastructure / T04 PostgreSQL + T05 OVH | PG15.8, disque /dev/sdb, namespaces privés, pool limité, HBA refusant les autres bases ; `demo-pool-runtime.json`, `demo-pool-database-isolation.json` | PASS borné |
| Sauvegarde/restauration | Infrastructure / sauvegardes | `renewal-760adaf/` : cinq objets chiffrés hors OVH, nouvelle restauration PG29tables/8extensions et Redis7.4.11, empreinte risques identique, halt=true | PASS |
| Image et rollback | Infrastructure / T01 | `image-rollback-760adaf.json`, 19 couches, démarrage séquentiel du candidat et de b9c754, HTTP200/307 attendu | PASS isolé |
| Identité MT5 démo séparée | MetaApi/Vantage / titulaire + T02 | `demo-currency-check.json` : MT5 DEMO distinct ; aucune requête au compte réel, aucun fallback | PASS identité |
| Devise et plafonds | Protection volontaire MIDAS / titulaire + risque | `account-demo-market.ts:77`, `server-admission.ts:154` : EUR refusé car calcul/caps USD. Aucun contrôle supprimé. Compte USD existant attendu, sinon véritable conversion à qualifier dans un autre candidat | BLOCKED |
| Permission fournisseur | MetaApi/Vantage / titulaire | Jeton démo distinct disponible ; ancien refus de portée403 résolu. Permission déclarée tradeAllowed/investor vérifiée dans la qualification précédente. Permission d’exécution effective non déduite | PASS lecture / BLOCKED exécution |
| Instrument, volume et marge | Marché/provider + contrôles MIDAS / T02 | `demo-liquid-stock-search.json` : AAPL/MSFT/META/TSLA/AMD/ORCL sous plafonds au relevé ; garde devise prioritaire. Tests `metaapi-symbol`, `metaapi-margin`, `account-demo-market` inchangés ; cotation/step/marge doivent être relus à l’ordre | BLOCKED broker |
| Connexion, synchronisation et fraîcheur broker | MetaApi/Vantage / T02 | Observation de compte/quotes acquise ; synchronisation opérationnelle et absence d’écart doivent être prouvées sur le compte compatible juste avant le cycle | BLOCKED cycle |
| Ouverture et reçu effectif | MIDAS + MetaApi/Vantage / T02 + T08 | Tests engine/service/provider-transports/receipt-integrity inchangés et historiques ; aucun ordre démo exécuté, donc fill réel NOT_TESTED | BLOCKED |
| SL/TP et modification | MIDAS + capacités broker / T02 | `metaapi-protection.ts`, tests metaapi-protection/protection-regressions inchangés. Attachement réel, distances, gel et modification non observés | BLOCKED |
| Fermeture, réponse perdue, doublons et réconciliation | MIDAS + broker / T02 + T08 | Tests cancel/reconciliation/read-only-reconciliation/order-discovery inchangés ; cycle démo complet avec état broker final non observé | BLOCKED |
| LIVE_TRADING_ENABLED=false | Protection volontaire / opérateur T01 | `authority.ts:4` → LIVE_TRADING_DISABLED ; activation seulement après qualification et décision ciblée | BLOCKED volontaire |
| MIDAS_D2_DECISION=A | Décision financière canonique / Tissma | `authority.ts:5` attend LIVE_APPROVED ; aucune décision explicite liée à ce candidat/compte fournie | BLOCKED autorité |
| NIYAMA_LIVE_EXECUTION=DENIED, référence et consentement SQL | Autorité financière / approbateur mandaté puis opérateur | `authority.ts:6-10`, consentements persistants et RPC compare-and-set existant. Identité/mandat/référence réels manquants ; `APPROVAL-AND-REARM.md` préparé | BLOCKED autorité |
| trading_halted=true | Arrêt d’urgence volontaire / administrateur habilité | `server-admission.ts:56,69`, `account-scope-postgres.ts`, system_settings. Réconciliation et réarmement distinct exigés ; arrêt conservé | BLOCKED volontaire |
| Déploiement de l’image exacte | Opérateur + revue T08 | SHA/digest fixés, sauvegarde restaurée/rollback qualifiés ; revue indépendante et autorisation ciblée services/fenêtre encore absentes | BLOCKED |
| Trading MT4 réel | Compte réel / titulaire + autorité financière | Jamais utilisé comme substitut. La réussite du paper ou de la démo ne vaut pas qualification du premier ordre réel ; confirmation spécifique puis supervision restent nécessaires | BLOCKED |

Également hors PASS global : double SL/TP atomique Kraken non supporté par le
contrat actuel, observations serveur de tous les modes IA, droits/version/méthode
Jev et supervision prolongée. Aucune erreur fournisseur n’est reclassée en bug
local pour enlever une protection. Aucun prix historique ne sert à autoriser un
ordre ultérieur. Aucun compte, clé, nouveau moteur ou ordre réel créé.

Les deux informations humaines demandées restent : compte MT5 démo USD existant
(non secret), puis approbateur NIYAMA avec mandat et référence de décision. Après
leur réception et les preuves broker, la promotion cible le SHA/digest exact et
les quatre services app/watchdog/live-worker/analysis-worker dans une fenêtre
explicite. Le déploiement conserve les gardes ; le réarmement reste distinct.
