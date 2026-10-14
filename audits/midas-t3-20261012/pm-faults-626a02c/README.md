# T3-PM-626 — PM04, PM05 et rollback HTTP

Statut : **lot de cas livré et validé en tests légers ; exécution intégrée NON EFFECTUÉE**.
Allocation : `T1-LOTS-626a02c.md`, base `626a02c065a9d675130a9075d64363fb38e76d90`.
Sources examinées : blobs committés de `998299f5281983dd3bdddce44a983eabb6bbf4c1`, candidat gelé pour T8. Les cinq sources produit attribuées sont identiques entre cette base, ce candidat et les fichiers locaux. Aucun correctif produit ni duplication de PAPER02 ; aucun nouveau RED produit démontré dans ce lot.

Livraison limitée aux trois modules attribués et aux preuves de ce dossier. Ne pas importer l'ancien HEAD/WIP T3. Le SHA de livraison, le patch ciblé et son empreinte seront dans le handoff T3 externe. Les anciens 63 WIP et les six fichiers de préparation `fixtures-c6d1764` sont conservés octet pour octet, hors commit.

## Fichiers et preuves

- `cases.mjs` : catalogue immuable de 25 cas, contrat `fixtures.pm` v1, assertions UI/HTTP/identité et orchestration de reprise. Import sans serveur ni connexion.
- `rollback-fixture.mjs` : snapshot SQL complet par utilisateur, assertions monétaires, injection HTTP transactionnelle ciblée et nettoyage vérifié. Son export `createPaperFixtureModel` est exclusivement un modèle en mémoire pour les tests unitaires : **ne jamais le brancher comme backend d'un parcours intégré**.
- `cases.test.mjs` : 88 tests légers Node, 88 PASS / 0 FAIL / 0 SKIP, dernière exécution 76,296 ms. Vérification d'oracles et de contrôle de flux, sans moteur SQL/HTTP/navigateur.
- `light-final.json` et `.log` : commande exacte, statut 0, empreintes des trois modules testés. `lint.json` et `.log` : ESLint statut 0, aucune erreur ni avertissement sur ces mêmes modules. Node local 24.21.0 ; aucun téléchargement.
- `source-manifest.json` : OID Git et SHA-256 de 20 blobs sources examinés ; `before.json` : 69 WIP préexistants et état initial. `preservation.json` : comparaison avant commit.
- Premiers résultats conservés : `light-red.log` 59 PASS / 11 FAIL (oracle d'ouverture exigeant à tort `price_basis`, terminaison PL/pgSQL) ; `light-current.*` 70 PASS sur une version antérieure ; `lint-first.*` échec de longueur des fichiers et variable inutilisée, corrigé par regroupement des modèles dans la fixture, sans désactivation de règle. `schema-trigger-red.*` : 1 FAIL ciblé de l'oracle, après ajout du véritable changement de `profiles.updated_at` dans le modèle. Le trigger canonique `001_initial_schema.sql:64` justifie ce changement ; quota/reset/autorité restent exacts. Ces résultats ne sont pas additionnés au résultat final.
- GitNexus : impacts demandés, nouveaux symboles absents de l'index historique, risque **UNKNOWN** ; journaux `impact-*.log`. Pas de reconstruction lourde. L'analyse avant commit et la vérification directe du diff sont consignées séparément ; aucun certificat de graphe frais revendiqué. `detect-changes --scope staged` retourne 25 fichiers/3 sections Markdown/0 processus, risque low, statut 0 : ce résultat ne couvre pas les nouveaux symboles absents de l’index. Les logs sont normalisés uniquement en espaces de fin de ligne/fin de fichier ; empreintes brutes et normalisées dans `log-normalization.json`.

Reproduction légère, depuis le worktree attribué, avec le binaire exact indiqué dans les JSON :

```sh
node --test --test-reporter=tap audits/midas-t3-20261012/pm-faults-626a02c/cases.test.mjs
node node_modules/eslint/bin/eslint.js audits/midas-t3-20261012/pm-faults-626a02c/cases.mjs audits/midas-t3-20261012/pm-faults-626a02c/cases.test.mjs audits/midas-t3-20261012/pm-faults-626a02c/rollback-fixture.mjs
```

## 25 cas à raccorder dans le harnais T1 existant

| IDs du catalogue | Nombre | Injection et preuve exigée |
|---|---:|---|
| `PM04_open_{stale_quote,malformed_quote,missing_crash_history}_recovery` | 3 | Refus explicite 409 avant exécution, sans trade/reçu/quota, puis reprise manuelle 201 avec marché valide. Un seul audit `blocked_by_simulation` est permis. |
| `PM04_{open,close}_{401,403,429,500,timeout,malformed}_committed_recovery` | 12 | Réponse altérée/perdue **après COMMIT confirmé** ; incertitude visible ; reprise manuelle, marché indisponible, même POST/identité, reçu d'origine 200 `replayed=true`, aucun second effet SQL. |
| `PM04_open_429_retry_after_{date,overflow,invalid}` | 3 | En-tête réellement livré : IMF-fixdate futur, entier de 30 chiffres minimum, ou `-1`. Délai borné déclaré par T1, aucune réémission automatique, reprise explicite positive. Les deux cas 429 précédents couvrent `2` secondes. |
| `PM05_{open,close}_{switch_to_b,expire_without_refresh}_late_post` | 4 | Retenir le POST réussi, vérifier SQL, changer réellement l'identité/expirer sans refresh, livrer effectivement la réponse tardive au navigateur, puis rapprocher sous A. |
| `SEC_P4_http_{open_audit,open_receipt,close_audit}_rollback` | 3 | Trigger ciblé committé, vrai POST Auth sur une autre connexion, 503 corrélé au P0001 injecté, snapshot intégral inchangé, trigger/fonction retirés en finally. |

Les 25 exécutions intégrées restent **NOT_EXECUTED**. Une capacité absente retourne `PRECONDITION_NOT_READY`, jamais un PASS/skip transformé en succès. Ces cas prolongent les fautes isolées déjà testées par T8 avec une récupération positive ou un vrai POST tardif ; leurs preuves historiques ne sont pas rejouées ici.

## Contrat de raccordement T1

Importer `PAPER_CASES` et `runPaperFaultCase` dans le harnais commun. Appeler chaque cas avec le contexte existant `{page, backend, fixtures, redis, row, call, barrier}`. `row` peut être l'objet existant ; `call` doit emprunter la vraie route Auth. Pas de second harnais, serveur ou session créé par ce dossier.

`fixtures.pm.version = 1`. Toutes les méthodes sont asynchrones, bornées par le harnais ; leurs observations proviennent des vrais DOM, requêtes, réponses et SQL, jamais des résultats attendus recopiés.

| Méthode/propriété | Contrat précis |
|---|---|
| `prepare(spec)` | Prépare A/B locaux synthétiques, une fenêtre de quota encore active et le marché déterministe ; retourne `{userId,otherUserId,mutation,intent,tradeId,beforeTotal,restoreToken}`. Les UUID des comptes diffèrent. Si préparation partielle échoue, elle se nettoie elle-même avant rejet. Ne pas supposer le dataset historique A=120/B=2 vide. |
| `intent` | `{operation_id,pair:'BTC/USDT',side:'buy',quoteAmount:100.05,stopLossPct:2,takeProfitPct:4}`. Ouverture UI : `operation_id:null` jusqu'à capture du premier POST réel ; ne pas remplacer `crypto.randomUUID`. Rollback HTTP : UUID connu libre. Clôture : trade F01 ouvert par le vrai chemin, UUID d'ouverture connu, snapshot pris après sa création. |
| `submit(target)` | Arme les écoutes puis clique réellement sur l'action UI, retourne `{request:{method:'POST',userId,path,body},...}` dès observation de la requête, **sans attendre la réponse retenue**. L'UUID est lié au target à cet instant. `userId` est une preuve du contexte Auth, jamais un champ ajouté au corps public. |
| `installFault(spec,target)` | Arme la faute avant `submit`. Pour `after_commit`, laisse réellement terminer l'application puis altère uniquement la livraison ; conserve le statut originel 201/200. Retourne `undoFault()` idempotent. Restaurer même si observation/assertion échoue ; en cas d'échec d'installation, se nettoyer avant rejet. |
| `observe(first,{spec,phase:'fault'})` | Retourne `{response:{status,body,parseError},applicationStatus,injectedFault,transportOutcome,retryAfterHeader,receivedAtMs,ui}`. `transportOutcome='response_timeout'` pour timeout réellement observé. Corps 200 malformé : erreur de parsing constatée, pas un faux succès rempli par la fixture. |
| `ui` en état inconnu | `{confirmation:false,uncertainId:operation_id ou trade_id,manualRecoveryAvailable:true,automaticMutations:0,portfolioState:'previous_verified'|'unavailable',displayedTotal}`. Total précédent réellement vérifié ou `null` si indisponible, jamais zéro fabriqué. Refus explicite : `uncertainId:null`. |
| `retryAfterCapMs` | Entier sûr positif explicitement fourni par T1 selon le contrat UI. `3000` dans les seuls tests unitaires est une donnée de test, pas un seuil métier ni une décision produit. L'oracle accepte secondes entières et IMF-fixdate valide, borne sans overflow, refuse fraction/négatif/Infinity/date invalide. |
| `ui` pour Retry-After | `retryAfterMs` égal au délai borné observé, ou `null` si invalide ; `manualRetryNotBeforeMs >= receivedAtMs + délai`. T1 mesure le comportement réel du contrôle de reprise ; ne pas seulement recalculer ces champs avec l'oracle. Aucun retry automatique, y compris après expiration du délai. |
| `recover(target,options)` | Action **manuelle réelle**, retourne `{request,response,ui:{confirmation:true,currentUserId:A}}`. Inconnu : `sameIdentity:true`, `quoteMode:'outage'`, même UUID/corps/propriétaire ; 200 avec reçu original. Refus explicite : `sameIdentity:false`, `quoteMode:'available'`, le formulaire actuel peut libérer l'UUID et en créer un autre ; mêmes paramètres métier, première exécution 201. |
| `holdMutation(spec,target)` | Arme la barrière avant le clic ; retourne `{held:Promise<{status}>,release()}`. `held` ne résout qu'après réponse applicative réelle et COMMIT consultable. `release` est idempotent et appelé en finally même si le cas échoue. |
| `transitionIdentity(transition,target,{disableRefresh:true})` | Passage effectif A→B ou expiration effective A ; aucune requête refresh ne doit sauver la fixture d'expiration. Ne pas assimiler une navigation annulant le transport à un POST tardif reçu. |
| `releaseAndObserve(hold,transition,target)` | Libère puis attend la réception navigateur réelle. Retourne les champs contrôlés par `assertLateIdentity` : transport POST au chemin attendu, `outcome:'DELIVERED_AFTER_RELEASE'`, `browserReceived:true`, statuts 201/200, horodatages ordonnés `committedAt <= identityChangedAt < deliveredAt <= browserReceivedAt`, compte A de la requête, une requête, zéro réémission, aucune confirmation/position A sous B, incertitude toujours liée à A et à l'ID d'origine. Expiration : identité courante null, probe authentifié 401, `authExpired:true`, `refreshRequests:0`. |
| `recover` après PM05 | `reauthenticateAs:A`, `quoteMode:'outage'`, `sameIdentity:true`, `manual:true`. Reçu original et snapshots A/B inchangés depuis le COMMIT ; le changement d'identité ne produit aucune opération B. |
| `disposableDatabase` | `true` explicitement. Le `backend.admin` doit être un `pg.Client` exclusif et idle de la seule base autorisée ; garde détaillée ci-dessous. |
| `verifyInjection(fixture,target)` | Corrèle la faute serveur à cette requête HTTP et à ce trigger : `{name,sqlstate:'P0001',message:'T3_PM_INJECTED_ATOMIC_FAILURE',userId,targetId,httpRequestCorrelated:true}`. Le nom unique peut être relevé dans le contexte d'erreur PostgreSQL local. Ne jamais exiger la fuite de ce détail privé dans la réponse produit. Un 503 sans cette corrélation échoue. |
| `restore(restoreToken)` | Restaure les seuls jeux/overrides/identités appartenant au cas, même après échec ; conserve les preuves et le dataset d'autrui. N'exécute pas un nettoyage générique du banc. L'injection SQL a son propre nettoyage préalable vérifié. |

Un transport `CANCELLED_BEFORE_DELIVERY` ou une réponse GET tardive n'est pas PM05. Le cas arrête avec `PRECONDITION_NOT_READY` après nettoyage ; T1 doit adapter la barrière et la transition pour démontrer une réception réelle du POST. Les chemins de récupération réussis doivent lire les reçus même lorsque la quote publique est indisponible.

## Quotes et montants déterministes

Réutiliser le contrat `fixtures-c6d1764` déjà transmis, sans recopier son lot. Les blobs correspondants ont été réconciliés avec 998299f. Le marché existant à prix 100 suffit ; ce lot clôture manuellement à **100**, alors que l'ancien exemple F01 clôturait à 110.

| Entrée / résultat | Valeur attendue |
|---|---|
| Dernier aggTrade BTCUSDT | `{a:1,p:'100',q:'1',T:nowMs,m:false}` dans un tableau de taille 1 ; `/api/v3/aggTrades?symbol=BTCUSDT&limit=1`, HTTP 200 confirmé. |
| `PaperQuote` normalisée | `{pair:'BTC/USDT',price:100,observed_at:nowMs,source:'binance_aggTrades'}`. Timestamp entier sûr, prix fini positif ; actualiser l'horloge au moment du cas. |
| Historique crash | 61 bougies 1m clôturées et continues BTCUSDT ; `E=floor(now/60000)*60000`, ouvertures de `E-61*60000` à `E-60000`. OHLC 100, volume positif comme la fixture existante, aucune bougie future, ni trou ni crash. |
| Quotes refusées | Stale : `T=now-300000`. Malformed : prix vide/non numérique ou tableau invalide. Historique absent : aggTrade valide mais klines vides. Ne pas couper la quote pour prétendre avoir testé l'historique. |
| Ouverture | Quote demandée 100.05 ; prix simulé 100.05, quantité 1, quote stockée 100.05, frais 0.10005, stop 98, target 104, slippage 0.05 %. |
| Réserve à l'ouverture, capital 10000 | Réservé 100.15005, libre 9899.84995, un quota consommé. Les cas avec historique comparent le delta, pas un solde absolu vide. |
| Clôture manuelle à 100 | `pnl_basis='gross'`, brut −0.05, frais cumulés 0.20005 = entrée 0.10005 + sortie 0.1, net −0.25005. Disponible sans autre historique : 9999.74995 ; `paper_capital` reste 10000. |
| Rejeu | Ouverture HTTP 200 avec `replayed:true` et corps identique au `exchange_response` durable, hormis ce marqueur. Aucun `price_basis` imposé à cette route. Clôture HTTP 200 : `trade` égal à SQL, `replayed:true`, `actions:[]`, `is_paper:true`, `price_basis:'public_observation_simulation'`. |

La dernière transaction observée 100, l'hypothèse d'exécution paper 100.05 et un prix bid/ask réellement exécutable sont distincts. La fixture ne prouve aucun prix exécutable réel. La quote autorisée est fraîche dans l'intervalle existant −120 s/+5 s ; utiliser une marge, pas une horloge historique dans PostgreSQL. Le cron cinq minutes n'est pas une protection continue.

## SQL et atomicité

`SNAPSHOT_SQL` sélectionne en une requête JSONB le profil et settings complets, toutes les positions, tous les intents et leurs reçus complets, tous les audits, ordonnés et filtrés par propriétaire. Un compte absent échoue. Les assertions opèrent sur ces vrais snapshots dans le parcours intégré :

- Admission : exactement +1 trade, +1 intent confirmé paper/open, +1 audit `paper_executed` lié au propriétaire/opération/trade, +1 quota ; lignes antérieures inchangées, reset/autorité/settings préservés. UUID, paramètres métier, paire/sens, montants, frais et reçu sont liés entre eux.
- Clôture : même ensemble de positions, une seule position passe open→closed, un audit `paper_closed`, aucun intent/reçu modifié, aucun quota/reset/autorité changé. `profiles.updated_at` peut évoluer avec le mutex de compte ; les autres colonnes profil restent exactes. Frais de sortie appliqués une fois. Après le rejeu, **snapshot entier** égal, y compris timestamps.
- Refus : trades/intents/profil/settings inchangés et ancien journal inchangé ; zéro ou un audit supplémentaire, uniquement `blocked_by_simulation`.
- Faute atomique : égalité **intégrale** avant/après, incluant `updated_at`, frais, prix observés, stops, reçus, quota et reset. La tolérance du timestamp de clôture normale ne s'applique jamais au rollback.

La fixture ne lit aucune variable d'environnement et ne crée aucune connexion. Elle vérifie le client et le serveur : localhost/loopback, port 5643, base **midas_ci**, TLS désactivé, pas de recovery ; `ReadyForQuery='I'` exclut toute transaction déjà possédée par l'appelant. Conserver les protections de son runner, `TEST_DATABASE_URL` local jetable uniquement, aucune variable de production.

Installation : nom aléatoire `t3_pm_<32hex>` absent du catalogue, UUID stricts, `BEGIN`, DDL avec délais locaux de verrou/requête, trigger `BEFORE INSERT` ciblé par utilisateur ET opération/trade/action, `COMMIT`, constat catalogue 1 fonction/1 trigger, puis vrai HTTP sur une autre connexion. Les `SET LOCAL` présents ne concernent que les délais ; aucun flag de faute invisible à la connexion HTTP.

Nettoyage : `finally`, rollback d'une éventuelle transaction échouée, rapprochement du catalogue même si la réponse COMMIT d'installation a été perdue, suppression des seuls noms possédés sans CASCADE, COMMIT, catalogue initial et snapshot métier intégral rétablis. Une panne de nettoyage conserve les causes dans `AggregateError` et signifie **restoration NOT PROVEN**. Une connexion irrécupérable nécessite l'intervention du propriétaire du banc ; aucun succès ni rollback supposé.

## Dépendances et limites explicites

1. T1 doit implémenter `fixtures.pm` dans son harnais commun après libération T8. Au candidat 998299f, cette interface n'existe pas et le helper `call` n'expose pas encore tous les en-têtes nécessaires. Ce dossier ne la simule pas pour qualifier un résultat intégré.
2. Le backend Auth actuel utilise **midas_auth_t1**, alors que la consigne paper impose **midas_ci**. La fixture refuse `midas_auth_t1` avant DDL. T1 doit fournir le raccordement autorisé au banc jetable, sans affaiblir la garde ni réutiliser des variables de production ; ce lot ne change pas son backend partagé.
3. La lecture statique de `PaperOpenForm.tsx` au SHA source ne montre pas de gestion de `Retry-After`. Le délai borné doit être défini/raccordé par T1 dans son périmètre UI et éprouvé par ces cas. Ce constat statique n'est ni un RED navigateur reproduit ni une autorisation T3 de toucher PAPER02.
4. T1 doit fournir la preuve de POST tardif réellement reçu après transition, l'expiration sans refresh et la corrélation de faute HTTP/P0001. Un adapter qui ne peut les mesurer échoue au prérequis, sans faux PASS.
5. Aucun SQL/PGlite/PostgreSQL multi-session, Auth, navigateur, build, provider ou test lourd lancé ici. Les 88 PASS qualifient uniquement ces assertions/modèles ; ils ne prouvent ni les verrous interconnexions ni PM04/PM05 en production. T8 garde le lourd, T7 la revue indépendante sur le futur SHA attribué.
6. Aucune migration préparée/modifiée/appliquée dans ce lot. Les deux migrations PR24 et l'additive existante sont seulement lues en blobs. État d'application d'une base : **non interrogé ici**. Le DDL de faute est une fixture future locale jetable, pas une migration à déployer. Aucun secret, appel payant, achat, trade réel, push ou déploiement.

Interfaces T4/T6/T7 : réutiliser les snapshots et reçus/provenance de ce contrat après raccordement par T1 ; ne pas importer le modèle unitaire comme preuve métier, ni additionner les 88 tests aux parcours intégrés. Les nouveaux cas ne demandent aucune modification aux autres groupes.
