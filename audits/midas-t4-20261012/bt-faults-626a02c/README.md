# T4-BT-626 — nouveau delta BT03/BT04

ACK propriétaire publié le2026-10-13 à20:08UTC. Travail sur `codex/midas-t4-reports-20261012`, parent `fee8c02f6f265bea819c5b1cd5a96ba02ba47f56`. Base allouée `626a02c065a9d675130a9075d64363fb38e76d90`; candidat T1 lu `998299f5281983dd3bdddce44a983eabb6bbf4c1`. Les trois blobs produit initiaux sont identiques aux deux bases. SHA final exact dans la boîte T4.md après commit; prendre uniquement le diff du nouveau commit.

**Livrable léger : 18 nouveaux tests + 4 tests existants concernés passent. BT03/BT04 navigateur/SQL : PREPARED_NOT_RUN.** Aucun nouvel audit des positifs, aucun moteur financier supplémentaire. L'ancien paquet positif de23 fichiers non suivis est préservé byte pour byte et exclu du commit; ses intrants reçus par T1 sont réutilisés. `source-state.json` vérifie leur identité au candidat998.

## Défauts reproduits et corrections

Première exécution sur les sources inchangées :15tests,8PASS/7FAIL (`red.txt`). Le statut shell de cette première commande incluait un `tail`; il ne sert pas de code de sortie du runner. Les sept échecs sont explicites dans le journal. Premier passage après correction :15/15 (`green-first.txt`). Extension des bords + régression existante :22/22, EXIT0,0skip (`tests-final.json/.txt`). Après ajout d'une précondition fixture au cas navigateur, seuls les18 nouveaux tests affectés ont été rejoués :18/18,EXIT0 (`cases-final.json/.txt`); produit inchangé.

| Cas RED | Avant | Après |
|---|---|---|
| BT03-01 | 429 amont fondu dans HISTORY_INCOMPLETE, délai perdu | HISTORY_RATE_LIMITED,503, Retry-After et retry_after_ms; GET bloqué pendant cooldown, reprise manuelle ensuite |
| BT03-02 | timeout réel du lecteur indistinct | HISTORY_TIMEOUT,503, sans résultat; requête suivante valide |
| BT03-03 | annulation non transmise,200 après abort | signal vers lecteur existant, contrôles avant/après lecture/calcul, BACKTEST_CANCELLED sans résultat |
| BT03-04 | quota local429 sans délai | délai de reset du limiteur canonique, en millisecondes + header arrondi en secondes |
| BT03-05 | client perd code/status/délai | BacktestRequestError conserve les trois, un seul POST |
| BT04-01 | A attend son JSON malgré abort | rejet immédiat, même si le transport finit tard; B conserve ses paramètres |
| BT04-02 | mutation de l'objet appelant change la validation de A | copie des paramètres synchroniquement avant le premier await |

Le lecteur T5 réel, son parser, route, DCA et moteur sont exécutés dans les tests légers, avec fetch brut/Auth/quota synthétiques; la route de l'annulation dispose d'un stub fournisseur dédié. L'ancienne fixture positive sert uniquement à la reprise/non-régression nécessaire, sans refaire oracle/PDF/CSV. Échec HTTP, JSON malformé, bougie manquante/décalée et timeout ne produisent aucun total. Les tests du client tardif utilisent une promesse contrôlée, pas un navigateur.

## Contrat de réponse à T1/T7

Succès200 : contrat existant intégralement conservé (`currency: USDT`, `pnl_basis: net`, couverture/période/config exactes et hypothèses). Aucun changement de frais, capital ou formule de PnL; aucun export/persistance ajouté.

Erreur : `{ code, error, retry_after_ms? }`, jamais `result`.401/403/400 et leurs messages existants conservés.503 HISTORY_TIMEOUT pour deadline du lecteur;503 HISTORY_RATE_LIMITED pour429 ou cooldown amont;503 HISTORY_INCOMPLETE pour refus/autre couverture invalide;503 BACKTEST_CANCELLED si signal du POST annulé;503 BACKTEST_UNAVAILABLE sinon. Le HTTP429 RATE_LIMITED local reste429. Les401/403 fournisseur ne deviennent pas une erreur d'identité utilisateur :503 historique inexploitable.

`retry_after_ms` : entier en ms entre0 et2147483647, lorsque connu. Valeur invalide/négative/trop grande omise, jamais rabattue vers une reprise plus tôt. Header `Retry-After = ceil(ms/1000)` en secondes. Côté client : `BacktestRequestError` avec `code`, `status`, `retryAfterMs?`; statut0/BACKTEST_NETWORK_ERROR pour transport inaccessible. Priorité au délai JSON valide, sinon header numérique/date HTTP canonique traité par le parser existant `retryAfterMs`. Aucun POST automatiquement rejoué; absence de délai ne veut pas dire zéro attente garantie. Abort rejette avec `signal.reason` (AbortError/TimeoutError), sans convertir une annulation en succès ou erreur réseau. La page T1 actuelle conserve son message générique et l'échéance30s; affichage d'un compte à rebours éventuel appartient à T1/T7.

## Raccordement exécutable T1, sans seconde session

Importer `runBT03UpstreamRecovery` et `runBT04LateParameters` de `cases.mjs` dans **le harnais existant**. Appels séquentiels avec `{ page, backend, fixtures, row, call }`, sur la page Pro `/dashboard/backtesting`, avant le retour au compte Free (point actuel dans `tests/authenticated/critical-journeys.mjs` après le positif et avant `accountBacktest`). Aucun login/compte/server/port nouveau dans ces cas. `call` est celui qui retourne `{status,body}` du harnais. La connexion `backend.admin` doit être celle de sa base locale jetable existante. Préconditions absentes => erreur `PRECONDITION_NOT_READY`, jamais SKIP/PASS.

BT03 exige **une extension T1** au point GET brut existant `tests/authenticated/run-local.mjs:64`, sous `/market-fixture/api/v3/klines` :

1. Ajouter `fixtures.btFaults = {version:1, mode:null, reads:[]}`. Hors mode activé, garder l'aiguillage existant. Ce mode doit être limité aux klines; aucun élargissement réseau.
2. Lorsque mode non null, appeler `backtestFaultResponse(url, {method:request.method, signal:connectionSignal}, fixtures.btFaults.mode)`. URL originale Binance reconstruite comme aujourd'hui. Requête divergente refusée par la fixture; null reste refus404. Ne pas retomber sur un fournisseur réel.
3. Tracer **avant l'attente** `{path:url.pathname,query:url.search,mode:fixtures.btFaults.mode,status:'pending'}` dans btFaults.reads, puis son statut réel/aborted. Transmettre au client les bytes `await raw.text()`, `raw.status` et ses headers (dont Retry-After). Ne pas faire `raw.json()`/`JSON.stringify` : le cas malformed doit rester réellement malformé.
4. Brancher l'AbortController de connectionSignal sur fermeture effective de la réponse/connexion entrante. Pour timeout, le helper ne répond pas et attend cet abort; le lecteur produit conserve sa deadline4s. En catch d'une connexion fermée, ne pas écrire une réponse fictive. Retirer les listeners en finally. Ne pas utiliser le simple événement `request.close` d'un GET entièrement lu comme preuve de déconnexion du client; préférer `response.close` avec `!response.writableEnded`.
5. Exécuter `await runBT03UpstreamRecovery(ctx)` puis `await runBT04LateParameters(ctx)`. BT03 couvre8fautes et8reprises par vrais clics/POST; observe erreur sans indicateurs, provenance/couverture, paramètres, délai429 réel et SQL paper inchangé. Huit retours200 ne sont revendiqués qu'après exécution intégrée. Reprise429 attend1100ms au lieu de sauter l'horloge du lecteur. Restaurer/consigner la fixture via les finally fournis.

BT04 utilise le mode positif **déjà existant** et une barrière locale de livraison au consommateur : A est un vrai POST authentifié à10000USDT; sa réponse réelle est capturée, puis uniquement son `response.json()` attend. Son AbortSignal est détaché pour modéliser explicitement un transport qui finit malgré l'annulation. Après l'échéance UI30s, B est envoyé à20000USDT; afficher B, puis libérer A. Assertions : ordre A_CAPTURED → B_DISPLAYED → A_JSON_DELIVERED, config10000/20000, écran B identique après deux rendus, aucun indicateur d'erreur, SQL inchangé. Aucune réponse200 ou valeur financière fabriquée. Le wrapper fetch n'affecte que A et est retiré en finally. C'est une livraison JSON tardive malgré annulation simulée, **pas une preuve de socket HTTP natif survivant à abort**. `CANCELLED_BEFORE_DELIVERY` ne satisfait pas cette assertion.

Conserver dans le rapport final les lignes `row.bt03`, `row.bt04`, réponses réelles, lectures amont et preuves écran T8; faire lire/afficher les captures avant un PASS visuel. Le cas changement d'identité reste T2. Le cas absence de contexte est testé hors navigateur; il ne prouve pas le raccordement.

## Commandes et limites

Node existant : `/private/tmp/midas-t1-node24-20261012.NRxe8k/node-v24.21.0-darwin-arm64/bin/node` (24.21.0). Depuis le worktree T4, environnement de test réduit à PATH, sans lecture de .env :

```sh
node --experimental-strip-types --test audits/midas-t4-20261012/bt-faults-626a02c/cases.test.mjs src/lib/trading/backtest-api.test.ts
node audits/midas-t4-20261012/bt-faults-626a02c/check-types.mjs
node node_modules/eslint/bin/eslint.js src/lib/trading/backtest-client.ts src/lib/trading/backtest-contract.ts src/app/api/backtest/run/route.ts
```

Lint EXIT0; diagnostics TypeScript ciblés3fichiers EXIT0,0diagnostic (`checks.json`). Ce n'est pas le typecheck global ni un build. Node signale le module typeless dans le test historique; aucun changement de package/configuration pour supprimer ce warning. `git diff --cached --check` sur les3sources sans anomalie; sur tout le paquet,12 lignes vides indentées du journal RED brut sont signalées et conservées comme sortie originale. Graphe GitNexus partiel/ancien, impact initial UNKNOWN déclaré; détection précommit HIGH/8processus, avertissement transmis avant commit. Voir GITNEXUS.md et journal exact.

Import T1 après release T8 : appliquer seulement le nouveau delta des3sources et ce dossier; ne pas cherry-pick l'ancien HEAD parent ni importer BATON/task_plan T4 dans ceux de T1. Sources initiales identiques626/998 mais tests ici sur dépendances de la branche T4 : nouveau SHA intégré et retest T1/T8 encore requis. Les tests légers utilisent la fixture déjà reçue, exclue du nouveau commit; chemins/hashs des dépendances dans source-state.json.

Aucun blocage externe fournisseur/secret/compte pour ce banc synthétique. Reste local attribué : raccordement harnais/React si nécessaire T1, build/browser/PG/visuel dans le créneau exclusif T8 après nouveau SHA. Pas de nouvelle certification générale, pas de rendement futur garanti ni de validation scientifique déduite des tests unitaires. WIP étranger, candidat gelé998 et autres groupes intacts.
