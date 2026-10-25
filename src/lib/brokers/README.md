# Broker connectors — MIDAS M2 (isolated module)

## Pourquoi ce dossier est isolé

`trade-executor.ts` et `scripts/check-niyama-decisions.mjs` verrouillent un
contrat gravé (Tissma, 2026-09-05, **D2=A**) : MIDAS reste en simulation
éducative, aucun ordre vers un exchange (même testnet) n'est envoyé depuis
l'exécuteur de l'app. Un patch antérieur ayant réintroduit ce chemin a déjà
été détecté et reverté (`ERRORS.md`, 2026-09-18, incident "Harden-trading").

L'autorisation locale du 2026-10-14 ouvre une exception étroite :
`/api/broker-connections` peut importer `connection-validation.ts` pour
authentifier un compte et lire son solde, sans exposer de méthode d'ordre.
`src/lib/trading/trade-executor.ts` et les connecteurs d'ordre restent
déconnectés de l'app. D2=A et NIYAMA restent donc inchangés ; les identifiants
stockés ne donnent à MIDAS qu'une capacité de lecture.

## Pourquoi l'exécution d'ordre reste "paper" même dans les connecteurs "réels"

`metaapi/connector.ts` et `fundednext/connector.ts` utilisent REST uniquement
pour les données de marché et de compte. Pour le parcours France, Kraken a
remplacé Binance : les lectures privées passent par `exchange/ccxt-client.ts`
et `server-readiness.ts`. Le connecteur Binance demeure du code historique et
n'est pas un parcours de connexion actif. Ces appels sont en lecture seule. Le
placement d'ordre, lui, délègue systématiquement à `paper-engine.ts`
(`PaperOrderEngine`), qui ne contient aucun appel vers un endpoint d'ordre
broker, réel ou sandbox. C'est le même principe que
`src/lib/trading/paper-trading-engine.ts`, déjà en place et validé.

Quand la phase finale arrivera (credentials réels par utilisateur), la
validation et les données de compte fonctionneront immédiatement sans
changement — seul le remplacement de `PaperOrderEngine` par un vrai
`createOrder` reste à faire, et ce sera une décision isolée, explicite, et
revue séparément (pas un sous-produit de M2).

## Structure

- `types.ts` — contrat `BrokerConnector` commun aux 3 brokers
- `errors.ts` — taxonomie d'erreurs typées
- `credentials.ts` — schémas Zod par broker, aucune clé codée en dur
- `connection-validation.ts` — validation de connexion strictement en lecture
  seule : Kraken mainnet ou MetaApi démo/Vantage mainnet ; Vantage mainnet est
  exclusivement MT4 sur `VantageMarkets-Live 6`
- `idempotency.ts` — clé déterministe + store de déduplication
- `retry.ts` — backoff exponentiel + jitter, retry uniquement sur erreurs transitoires
- `rate-limiter.ts` — token bucket par broker
- `reconciliation.ts` — réconciliation ordre/position local vs broker
- `audit.ts` — sink d'audit pluggable (pas d'écriture DB automatique)
- `stream.ts` — contrat disconnect/reconnect pour les flux de marché
- `paper-engine.ts` — moteur de lifecycle d'ordre partagé (paper uniquement)
- `metaapi/`, `fundednext/` — adaptateurs de lecture REST + moteur paper ;
  `binance/` est conservé pour compatibilité historique, sans nouvelle connexion
- `fundednext/rules.ts` — moteur de règles prop-firm (perte journalière, drawdown total) évalué avant chaque ordre

## Credentials — jamais de secret global

Chaque broker a son schéma Zod (`credentials.ts`). Les credentials sont
passés en paramètre à chaque connecteur, jamais stockés en singleton module,
jamais loggés en clair (`redactCredentials`). Aucune variable d'environnement
globale n'est lue par ce module.

La configuration serveur Vantage lit seulement `METAAPI_TOKEN`,
`METAAPI_ACCOUNT_ID`, `METAAPI_REGION` et le verrou
`LIVE_TRADING_ENABLED`. La configuration serveur Kraken lit seulement
`KRAKEN_API_KEY` et `KRAKEN_API_SECRET`. Aucun adaptateur de lecture ne réalise
de dépôt, retrait ou ordre réel.

## Contrat historique MetaApi

`getHistory(start, end, limit, offset)` lit une seule page fournisseur. Les
bornes sont inclusives, `limit` vaut 1 à 1000 et `offset` vaut 0 à 1 000 000.
Le consommateur avance l'offset du nombre d'éléments reçus et s'arrête quand la
page est plus courte que la limite. Une réponse dépassant la taille demandée ou
contenant un horodatage hors fenêtre est refusée afin de ne pas mélanger les
périodes.

## Contrat privé Kraken

`kraken/readonly-connector.ts` expose uniquement la connexion, la reconnexion,
la déconnexion et les lectures de soldes, ordres ouverts/clos, transactions et
précision de marché. Il n'expose aucune méthode d'ordre, dépôt, retrait ou
transfert. Chaque page est bornée à 100 lignes avec un offset maximal de
1 000 000. Les lectures utilisent le token bucket et le circuit breaker
partagés, un backoff borné sur erreurs transitoires et un timeout qui invalide
la connexion avant toute reprise explicite. Les erreurs et événements d'audit
ne recopient jamais le message brut du fournisseur ni les credentials.
