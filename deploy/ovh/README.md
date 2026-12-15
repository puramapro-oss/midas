# MIDAS sur OVH

Ce dossier prépare le service Docker `purama-midas` sans modifier le serveur. Le coffre du staging est
`/opt/purama/apps/midas/staging/runtime/.env` (`root:root`, dossier `0700`, fichier `0600`), distinct du coffre
historique `/opt/purama/apps/midas/runtime/.env`. Compose utilise uniquement le coffre staging comme
secret BuildKit pendant la compilation et comme `env_file` à l'exécution. Le fichier n'est jamais copié dans
l'image. La compilation n'exporte depuis ce secret que `NEXT_PUBLIC_SUPABASE_URL` et
`NEXT_PUBLIC_SUPABASE_ANON_KEY`; les secrets Supabase serveur et courtier ne sont pas transmis à `next build`.
`LIVE_TRADING_ENABLED=false` est imposé à la compilation et à l'exécution.

Disposition attendue avant un futur déploiement explicitement autorisé :

```text
/opt/purama/apps/midas/
  source/       # ce dépôt MIDAS au SHA autorisé
  packages/     # purama-antifraud, purama-entraide, purama-retention, eslint-config-purama
  staging/runtime/.env  # coffre staging isolé, jamais dans Git
```

Variables nécessaires au contrôle courtier opérationnel : `CRON_SECRET`, `KRAKEN_API_KEY`,
`KRAKEN_API_SECRET` et `LIVE_TRADING_ENABLED=false`. MetaApi/Vantage est retiré des parcours opérationnels :
ses identifiants et plafonds historiques ne sont pas requis par le préflight ni par le Compose de production.
Les fichiers et configurations historiques sont conservés. Capital.com conserve son périmètre de lecture
seule ; ce préflight ne demande aucun nouvel identifiant Capital.com et n'accorde aucune autorité financière.
Binance est désactivé dans les routes, contrôles et flux de données actifs ; son code historique reste isolé.
Aucun ordre n'est envoyé : Kraken effectue uniquement des lectures authentifiées de compte,
ordres ouverts et historique.

Le staging exige un projet Supabase distinct du projet PURAMA existant. `supabase.staging.yaml` réutilise les
images locales PostgreSQL/Auth/REST/Realtime/Kong mais crée ses propres conteneurs, réseau et volumes. Il
n'expose que Kong sur `127.0.0.1:4621`; PostgreSQL n'est jamais publié sur l'hôte. Les valeurs
`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` et
`SUPABASE_SERVICE_ROLE_KEY` doivent toutes appartenir à ce même projet isolé. Ne jamais réutiliser le mot de
passe, la base, les volumes Docker ou la clé service-role du stack `/opt/supabase/docker`. L'URL publique et la
clé anon sont figées dans l'image ; les deux valeurs serveur restent disponibles uniquement à l'exécution.
Le futur conteneur applicatif rejoint explicitement ce réseau externe dédié afin que
`SUPABASE_URL=http://kong:8000` reste interne à Docker ; son réseau applicatif et son port loopback restent
séparés.

### Google OAuth du staging

Le provider Google de GoTrue lit ses identifiants dans le fichier serveur hors Git
`/opt/purama/apps/midas/staging/supabase/google-oauth.secret` (propriétaire
`root:root`, mode `0600`). Le fichier contient uniquement les variables GoTrue
`GOTRUE_EXTERNAL_GOOGLE_ENABLED`, `GOTRUE_EXTERNAL_GOOGLE_CLIENT_ID` et
`GOTRUE_EXTERNAL_GOOGLE_SECRET`. Son absence conserve le provider désactivé.

Pour le parcours par tunnels locaux, les URL par défaut sont :

- application MIDAS : `http://127.0.0.1:4623` ;
- API Supabase : `http://127.0.0.1:4621` ;
- callback autorisé dans Google Cloud :
  `http://127.0.0.1:4621/auth/v1/callback` ;
- retour applicatif autorisé par GoTrue :
  `http://127.0.0.1:4623/api/auth/callback`.

Le conteneur Auth reçoit le callback non secret via
`GOTRUE_EXTERNAL_GOOGLE_REDIRECT_URI`. Ne surcharger
`MIDAS_GOOGLE_OAUTH_REDIRECT_URI` que si l'origine du callback staging change.

Les tunnels `4623 -> 127.0.0.1:4620` et `4621 -> 127.0.0.1:4621` doivent être
actifs dans le navigateur qui réalise le consentement. Les variables
`MIDAS_SUPABASE_EXTERNAL_URL`, `MIDAS_STAGING_SITE_URL` et
`MIDAS_STAGING_AUTH_REDIRECT_ALLOW_LIST` permettent de remplacer ces URL pour
un domaine HTTPS de staging sans modifier les identifiants OAuth.

## Production préparée, non activée

`compose.yaml` est une définition hors ligne réservée à une autorisation de production ultérieure. Elle exige
une release immuable via `MIDAS_DEPLOY_ROOT`, garde `LIVE_TRADING_ENABLED=false`, ne publie aucun port hôte et
laisse Traefik joindre uniquement le port interne 3000. Son Valkey dédié n'est rattaché qu'au réseau privé
`purama-midas-valkey`, conserve ses verrous en AOF et refuse les évictions. Les fichiers
`/opt/purama/apps/midas/runtime/valkey.password` et `/opt/purama/apps/midas/runtime/valkey.acl` doivent être
créés directement par l'opérateur avec modes `0600`, sans réutiliser les secrets du staging. La définition ne
doit pas être démarrée tant que D2=A/NIYAMA n'a pas été remplacée par une décision explicite et que les
permissions fournisseur n'ont pas été prouvées.

Les origines navigateur et OAuth de production sont figées à `https://midas.purama.dev`; aucune redirection
vers `0.0.0.0`, `localhost` ou le tunnel staging n'est admise. Compose refuse aussi de rendre une configuration
si l'un des huit plafonds serveur Kraken n'est pas fourni explicitement. D2 reste `A`, NIYAMA reste
refusé et le live reste faux : déployer l'interface en production ne constitue jamais une autorisation d'ordre.

### Supabase production isolé

`supabase.production.yaml` crée des conteneurs, volumes et un réseau exclusivement nommés
`purama-midas-*-production`. Il ne réutilise ni la base partagée `supabase-db`, ni le volume staging, ni ses
identifiants. PostgreSQL n'a aucun port hôte ; Kong écoute uniquement sur `127.0.0.1:4622`. L'application
rejoint le réseau privé sous le nom `midas-supabase-kong-production`. Le routage Traefik des chemins
`/auth/v1`, `/rest/v1` et `/realtime/v1` demeure désactivé tant que
`MIDAS_PRODUCTION_PUBLIC_ROUTING_ENABLED` n'est pas explicitement fixé à `true` après la bascule DNS.

Les secrets d'infrastructure appartiennent au fichier root-only
`/opt/purama/apps/midas/production/supabase/runtime.conf` (dossier `0700`, fichier `0600`). Il doit contenir
`POSTGRES_PASSWORD`, `JWT_SECRET`, `ANON_KEY`, `SERVICE_ROLE_KEY`, `REALTIME_DB_ENC_KEY`, `SECRET_KEY_BASE` et
`DASHBOARD_PASSWORD`, tous nouveaux et cohérents. Les quatre valeurs Supabase utilisées par l'application et
`CRON_SECRET` restent dans `/opt/purama/apps/midas/runtime/.env`. Le préflight compare les valeurs sensibles
avec le staging sans les imprimer et refuse toute égalité. Ce contrôle inclut les identifiants Kraken :
un même compte Kraken peut rester ciblé, mais ses identifiants production ne doivent pas être ceux du staging.

Une fois ces fichiers préparés par l'opérateur, la séquence non destructive est : rendre les deux Compose,
démarrer le stack Supabase, exécuter une seule fois le profil `setup` depuis la release immuable, puis lancer
le préflight applicatif. Les migrations s'arrêtent sur la première erreur SQL. Aucun Compose ne bascule le DNS,
n'active le routage public ni ne modifie `LIVE_TRADING_ENABLED=false`.

Avant toute activation autorisée, sauvegarder séparément la base applicative et le volume
`purama-midas-valkey-data`, conserver l'image du SHA précédent, valider `docker compose config --quiet`, puis
déployer le SHA immuable avec `LIVE_TRADING_ENABLED=false`. Le retour arrière consiste à restaurer l'ancien
`MIDAS_DEPLOY_ROOT`/tag puis, uniquement si nécessaire, les sauvegardes correspondantes. Aucun basculement du
flag live ne fait partie de ce dépôt ni de cette procédure préparatoire.

## Validation sans déploiement

```bash
cd /opt/purama/apps/midas/source
docker compose --env-file /opt/purama/apps/midas/staging/supabase/.env \
  -f deploy/ovh/supabase.staging.yaml config --quiet
docker buildx build --check \
  --file Dockerfile \
  --secret id=midas_env,src=/opt/purama/apps/midas/staging/runtime/.env \
  /opt/purama/apps/midas
```

Après un futur démarrage autorisé, le contrôle local ne doit pas écrire de valeur sensible dans l'historique :

```bash
read -rsp 'CRON_SECRET: ' MIDAS_CRON_SECRET; printf '\n'
curl --fail-with-body --silent --show-error \
  -H "Authorization: Bearer ${MIDAS_CRON_SECRET}" \
  http://127.0.0.1:4620/api/cron/broker-readiness
unset MIDAS_CRON_SECRET
```

La réponse contient uniquement les états, les noms de variables manquantes, les latences, le type de cible et
l'état des permissions. Elle ne contient ni clé, ni identifiant de compte, ni solde, ni position.

## Staging isolé

`compose.staging.yaml` crée uniquement `purama-midas-staging`, sur son propre réseau Docker et sur
`127.0.0.1:4620`. Il ne rejoint pas Traefik, ne publie aucun domaine et impose
`LIVE_TRADING_ENABLED=false`. Le service Redis/Valkey isolé utilise le réseau Docker interne
`purama-midas-staging-valkey`, une ACL dédiée et un volume persistant ; aucune panne du verrou ne permet
une exécution. Le chemin `MIDAS_DEPLOY_ROOT` doit désigner une release immuable contenant
`source/` et `packages/`; cela empêche un lancement accidentel depuis le dossier de production mutable.

Le service `watchdog` réutilise exactement la même image immuable, sans port publié et sans accès au réseau
Valkey. Toutes les cinq minutes, il sonde l'état applicatif, la disponibilité des courtiers en lecture seule et
la réconciliation. Ses journaux sont limités au chemin, statut HTTP et temps de réponse ; après trois cycles
dégradés il échoue afin que Docker le redémarre et expose l'incident. Une transition vers `degraded` et le
retour vers `healthy` peuvent être envoyés en POST JSON vers `MIDAS_ALERT_WEBHOOK_URL`, avec authentification
Bearer par `MIDAS_ALERT_WEBHOOK_TOKEN` et timeout borné par `MIDAS_ALERT_WEBHOOK_TIMEOUT_MS` (5 s par défaut).
Le corps ne contient que l'état, les chemins sondés, statuts HTTP et latences ; l'URL, le token et la réponse
du destinataire ne sont jamais journalisés. Hors loopback, HTTPS est obligatoire. Sans destination choisie,
la détection et le redémarrage restent actifs mais la notification externe est explicitement `not_configured`.

Le coffre `/opt/purama/apps/midas/staging/runtime/.env` est lu par Docker comme secret BuildKit et comme
`env_file`; il n'est ni copié dans l'image, ni monté dans le conteneur, ni modifiable par MIDAS.

```bash
export MIDAS_DEPLOY_ROOT=/opt/purama/apps/midas/staging/releases/<sha>
export MIDAS_IMAGE_TAG=<sha>
docker compose -f "$MIDAS_DEPLOY_ROOT/source/deploy/ovh/compose.staging.yaml" config --quiet
docker compose -f "$MIDAS_DEPLOY_ROOT/source/deploy/ovh/compose.staging.yaml" up -d --build app
```

Accès opérateur sans exposition publique :

```bash
ssh -N -L 4620:127.0.0.1:4620 root@<hote-ovh>
```

Puis ouvrir `http://127.0.0.1:4620`. Le fichier `compose.yaml` reste réservé à une éventuelle activation
de production explicitement autorisée ; le staging ne doit jamais l'utiliser.

## Préflight production et retour arrière

La production reste interdite tant que D2=A et NIYAMA n'ont pas été remplacés par une décision canonique
explicite. Avant même un déploiement avec le live désactivé, l'opérateur doit figer et faire approuver, sans
valeur implicite : `maxOrderNotional`, `maxExposure`, `maxDailyLoss`, `maxOpenPositions`, `maxDataAgeMs`, les
symboles autorisés, les plages horaires, le spread/slippage maximal, le délai de réconciliation et le seuil
d'états inconnus qui arme l'arrêt d'urgence. Les limites doivent être distinctes par propriétaire et par
fournisseur ; aucune valeur du staging ne devient une limite de production par défaut.

Checklist minimale : sauvegarde Supabase et volume Valkey horodatée, image courante et image précédente
conservées, `docker compose config --quiet`, `LIVE_TRADING_ENABLED=false`, clés sans retrait/transfert,
restriction IP, alerte `degraded` puis `healthy` reçue, kill switch
frais, ledger/idempotence/réconciliation disponibles et parcours client A/B isolé. Le premier ordre reste une
autorisation séparée, après recette de mutation sur environnement non financier autorisé.

Retour arrière : remettre le tag et `MIDAS_DEPLOY_ROOT` de la release précédente, conserver le live à
`false`, recréer uniquement `app` et `watchdog`, puis vérifier `/api/status`, readiness GET-only et
réconciliation. Restaurer Supabase/Valkey uniquement si une migration ou une corruption est démontrée ;
ne jamais restaurer aveuglément un ledger plus ancien qui pourrait permettre une double exécution.

Les scripts associés sont volontairement séparés :

- `production-preflight.sh` ne modifie rien et ne révèle aucune valeur ; il vérifie modes, présence des noms,
  release immuable, Traefik, réseau et conflit de port ;
- le profil `setup` applique les migrations puis arme et relit obligatoirement le kill switch global avant
  que l'application de production puisse être démarrée ; tout échec SQL arrête la procédure ;
- `backup-production.sh` refuse tout conteneur autre que `purama-midas-supabase-db-production`, produit un
  dump PostgreSQL cohérent et un snapshot RDB Valkey authentifié dans un
  dossier root-only horodaté avec sommes SHA-256 ; il doit être exécuté avant toute migration autorisée ;
- `rollback-production.sh` exige un SHA et une release précédente explicites, conserve le live désactivé et
  ne restaure jamais la base automatiquement.

### Bascule DNS sans suppression de Vercel

Le projet Vercel `midas` et son alias doivent rester intacts jusqu'à validation post-bascule. Tant que le DNS
public pointe vers Vercel, tester l'origine OVH avec une entrée DNS temporaire dédiée ou une résolution locale.
Le résolveur Traefik actuel utilise le challenge TLS-ALPN : un certificat public OVH ne peut donc être obtenu
pour `midas.purama.dev` avant que ce nom atteigne effectivement l'OVH. La procédure sûre est :

1. conserver le TTL court et Vercel ; sauvegarder PostgreSQL/Valkey, figer le SHA et démarrer seulement après
   autorisation la release avec live faux ;
2. valider l'application par routage d'origine, puis autoriser le changement DNS vers l'IP OVH ;
3. vérifier le certificat, `/api/status`, OAuth, session, réglages, paper trading et backtest ;
4. conserver Vercel et la release précédente pendant la fenêtre d'observation ;
5. en cas d'échec, remettre l'ancien enregistrement DNS puis exécuter le rollback applicatif seulement si le
   défaut vient du SHA. Ne restaurer une base que sur preuve de migration incompatible.

La modification DNS, l'autorisation de démarrer la production et toute migration de base restent des décisions
humaines séparées. Aucun script de ce dépôt ne supprime un projet Vercel ni ne modifie une zone DNS.

### Supervision PURAMA existante

Le VPS héberge déjà GlitchTip, compatible avec le protocole d'ingestion Sentry. Le watchdog MIDAS peut donc
l'utiliser sans abonnement ni nouveau service : créer un projet MIDAS dans GlitchTip puis déposer uniquement
son DSN dans le coffre concerné sous `MIDAS_ALERT_SENTRY_DSN`. Cette variable est une alternative au couple
`MIDAS_ALERT_WEBHOOK_URL` / `MIDAS_ALERT_WEBHOOK_TOKEN`; configurer les deux transports à la fois est refusé.
Le watchdog transmet seulement l'état, les codes HTTP, les latences, le nombre d'échecs et l'horodatage. Il ne
transmet ni secret, ni corps de réponse, ni donnée de compte. Une recette `degraded` puis `healthy` reçue dans
le projet MIDAS reste obligatoire avant production.

### Limites Kraken obligatoires

Le noyau live n'a aucune limite implicite. Les huit valeurs suivantes doivent exister, être strictement
positives et être approuvées pour le préfixe `MIDAS_KRAKEN_RISK_` :
`MAX_ORDER_NOTIONAL`, `MAX_EXPOSURE`, `MAX_DAILY_LOSS`, `MAX_OPEN_POSITIONS`, `MAX_LEVERAGE`, `MAX_DATA_AGE_MS`,
`MAX_SPREAD_BPS` et `MAX_SLIPPAGE_BPS`. `MAX_OPEN_POSITIONS` doit être un entier. Une valeur absente,
invalide ou remplacée par une valeur implicite rend le profil indisponible. Ces variables
préparent les plafonds seulement : elles ne remplacent ni D2/NIYAMA, ni le kill switch, ni
`LIVE_TRADING_ENABLED=false`, et ne constituent pas une autorisation d'ordre.

Le Compose de staging conserve ses plafonds dédiés aux recettes sans argent réel, dont les valeurs Vantage
historiques. Ces valeurs ne réactivent aucun parcours MetaApi et ne sont pas des prérequis de production.
Chaque propriétaire conserve ses préférences dans les limites du fournisseur opérationnel. Les nombres du
staging ne doivent jamais être recopiés comme décision de risque de production : le coffre et le déploiement
de production conservent leur approbation séparée obligatoire.
