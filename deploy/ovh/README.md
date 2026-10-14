# MIDAS sur OVH — lot de raccordement non déployé

Ce dossier prépare le service Docker `purama-midas` sans modifier le serveur. Le coffre canonique reste
`/opt/purama/apps/midas/runtime/.env` (`root:root`, dossier `0700`, fichier `0600`). Compose l'utilise comme
secret BuildKit pendant la compilation et comme `env_file` à l'exécution. Le fichier n'est jamais copié dans
l'image. `LIVE_TRADING_ENABLED=false` est imposé à la compilation et à l'exécution.

Disposition attendue avant un futur déploiement explicitement autorisé :

```text
/opt/purama/apps/midas/
  source/       # ce dépôt MIDAS au SHA autorisé
  packages/     # purama-antifraud, purama-entraide, purama-retention, eslint-config-purama
  runtime/.env  # coffre existant, jamais dans Git
```

Variables nécessaires au contrôle courtier : `CRON_SECRET`, `METAAPI_TOKEN`, `METAAPI_ACCOUNT_ID`,
`METAAPI_REGION`, `BINANCE_API_KEY`, `BINANCE_API_SECRET`, `BINANCE_TESTNET` et
`LIVE_TRADING_ENABLED=false`. En production Binance (`BINANCE_TESTNET=false`), le contrôle refuse une clé
ayant le trading ou les retraits actifs. Aucun ordre n'est envoyé : MetaApi effectue uniquement les GET compte,
identité de provisioning et positions ; Binance effectue uniquement le GET signé du compte.

## Validation sans déploiement

```bash
cd /opt/purama/apps/midas/source
docker compose -f deploy/ovh/compose.yaml config --quiet
docker buildx build --check \
  --file Dockerfile \
  --secret id=midas_env,src=/opt/purama/apps/midas/runtime/.env \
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
