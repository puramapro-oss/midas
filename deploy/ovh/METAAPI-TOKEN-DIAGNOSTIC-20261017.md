# MetaApi — diagnostic ciblé du token existant

Preuves expurgées : `.coord/handoffs/MIDAS-T1-20261012/metaapi-token-diagnostic-20261017/`
dans le dépôt de coordination PURAMA. Aucun secret dans ce document.

## Cause fournisseur établie le 17 octobre 2026

- Un seul token distinct retrouvé dans le coffre actif et 18 configurations
  conservées sur OVH. Les quatre conteneurs MIDAS utilisent ce même token,
  le même compte et la même région. Aucun autre token MetaApi trouvé dans le
  master local, le `.env.local` canonique ou les connexions du propriétaire en base.
- Format JWT RS512, ressource limitée au compte existant, rôle `reader` dans
  quatre règles. Les claims sont décodés sans prétendre vérifier leur signature
  localement ; l'acceptation de l'authentification est attestée par HTTP200.
- Les méthodes REST autorisées sont historical-market-data, terminal-state,
  trade-history et real-time-market-data. Le JWT utilise le champ `methods`
  sous forme de chaînes, pas le champ `methodGroups` de l'API de génération.
- Depuis OVH, `GET /account-information` retourne HTTP200 : MT4, serveur
  VantageMarkets-Live 6, compte réel, `tradeAllowed=true`, `investorMode=false`.
  Le compte n'est donc pas signalé comme connecté avec un mot de passe investisseur.
- `POST https://mt-client-api-v1.london.agiliumtrade.ai/users/current/accounts/{compte}/calculate-margin`
  avec `auth-token`, JSON documenté et TLS vérifié retourne HTTP403 :
  `You do not have access to metaapi-api:rest:public:trade:calculateMargin method`.
  Aucun appel `/trade`. Ce calcul n'est pas une ouverture de position.
- Aucun indice d'erreur de sélection du token, d'identifiant de compte, d'en-tête,
  de région ou de refus IP sur ces appels. Le message identifie explicitement la
  méthode interdite. Les restrictions non exposées par le fournisseur ne sont
  pas certifiées absentes.

L'accès à l'API de provisioning est une permission indépendante. Son refus
n'explique pas à lui seul les droits d'exécution. L'absence de
`METAAPI_TRADING_PERMISSION_CONFIRMED` n'est pas la cause du HTTP403 fournisseur ;
ce garde-fou ne doit pas être activé pour masquer ce refus.

## Correctifs clients indépendants

Le schéma du formulaire plafonnait le token à 2048 caractères, tandis que le
connecteur accepte les JWT jusqu'à 4096 caractères. Le token existant est compris
entre ces deux bornes. Le formulaire réutilise maintenant le schéma du connecteur.

Un HTTP403 de l'API de gestion empêchait aussi la validation d'une connexion en
lecture seule. Ce seul refus peut maintenant être distingué d'un refus terminal :
lectures authentifiées valides et plateforme/type réel ou démo exacts restent
obligatoires. Les autres erreurs, identités absentes ou incohérentes restent
bloquantes. Les permissions résultantes restent exclusivement `read`, avec
`ordersEnabled=false`. La demande d'accès live MetaApi reste refusée par la route.

## Intervention externe unique pour ce refus

L'administrateur MetaApi doit faire autoriser la méthode
`metaapi-api:rest:public:trade:calculateMargin` sur le compte existant. Pour la
qualification ultérieure du trading, il faudra aussi la permission `trade` et le
rôle `writer`, limités à ce compte, en conservant les lectures.

Ouvrir l'espace API access de MetaApi et examiner les permissions de l'accès
existant. Aucun token administrateur alternatif n'est disponible dans les sources
MIDAS inspectées. Un JWT signé ne peut pas être élargi localement. La documentation
ne prouve pas que ses droits puissent être modifiés sur place : si l'interface
ne propose pas cette opération, transmettre au support MetaApi le refus expurgé
ci-dessus et demander la procédure sur cet accès existant. Ne pas créer, remplacer
ou transmettre un token dans Codex au titre de ce diagnostic.

## Limites et reprise

Le diagnostic ne prouve aucune exécution réelle. Les consentements personnels
restent `pending`, l'arrêt global reste actif, LIVE reste false, D2A reste A et
NIYAMA DENIED. Aucun plafond n'est modifié.

Après correction effective des permissions par le fournisseur : comparer de
nouveau la source réellement chargée puis un seul calcul de marge, sans `/trade`.
L'acceptation du calcul ne vaut pas qualification complète des ordres, stops,
fermetures ou approbation financière.

Sources :
- https://metaapi.cloud/docs/client/restApi/api/calculateMargin/
- https://metaapi.cloud/docs/client/restApi/auth/
- https://metaapi.cloud/docs/client/models/metatraderAccountInformation/
- https://github.com/metaapi/metaapi-javascript-sdk/blob/main/docs/tokenManagementApi.md
