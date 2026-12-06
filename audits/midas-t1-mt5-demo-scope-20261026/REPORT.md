# MIDAS — portée MetaApi et accès MT5 démo séparé

Date : 2026-10-26
Base : `9fddd7604ad277b29f2cefa2ce6c10d62250fe67`
Périmètre : nouveaux outils `deploy/ovh/metaapi-demo-stage*`, sans modification du runtime ni des comptes.

## Verdict

**PASS_LOCAL_CONFIGURATION / EXISTING_DEMO_TOKEN_DEPOSIT_REQUIRED / NO_ORDER**.

Le jeton utilisé par MIDAS est valide, RS512, non expiré, reader+writer, et contient les méthodes `calculateMargin` et `trade`. Ses cinq ressources sont toutefois toutes limitées au même compte configuré : le MT4 réel Vantage. Il ne contient aucune ressource pour un second compte et n'utilise aucun joker. L'API de provisioning renvoie donc exactement le MT4 réel et aucun MT5 démo. Le blocage est la portée du credential, pas la connexion du compte dans MetaApi.

La configuration de production reste intacte. Le fichier démo canonique `/opt/purama/apps/midas/runtime/metaapi-demo.env` est absent. Aucun identifiant, login, token ou secret n'est enregistré dans les preuves.

## Correctif borné

- `metaapi-demo-stage.py` extrait l'unique ressource compte du JWT sans l'afficher ;
- refuse avant tout appel fournisseur le compte ou le token de production, les jokers, les ressources non-compte, le multi-compte, le reader-only et les guards de production divergents ;
- interroge uniquement le provisioning, l'information compte, les positions et les ordres ; aucun endpoint `/trade` ;
- exige Vantage, MT5, `ACCOUNT_TRADE_MODE_DEMO`, `tradeAllowed=true`, `investorMode=false`, ainsi que zéro position et zéro ordre ;
- écrit une seule fois un fichier privé `0600`, sans écraser une configuration différente ;
- `metaapi-demo-stage-macos.sh` recueille le token dans une boîte masquée et l'envoie exclusivement par stdin SSH ;
- le MT4 réel et son token ne sont ni remplacés ni étendus.

## Correctif `PRODUCTION_GUARDS_REQUIRED`

Le refus provenait d'un contrôle appliqué à la mauvaise source : le coffre
`runtime/.env` porte `LIVE_TRADING_ENABLED=false`, tandis que
`MIDAS_D2_DECISION=A` et `NIYAMA_LIVE_EXECUTION=DENIED` sont injectés dans les
quatre conteneurs. Le dépôt et le préflight vérifient désormais la frontière
d'activation dans le coffre, puis les trois protections effectives sur les
quatre conteneurs et l'arrêt d'urgence PostgreSQL via `protected_runtime()`.
Une protection runtime absente ou divergente reste bloquante avant l'analyse
du jeton et avant tout appel fournisseur.

## Preuves

| Contrôle | Résultat |
|---|---|
| Diagnostic live expurgé | PASS — 1 compte visible, 1 MT4 réel, 0 MT5 démo, 0 `/trade` |
| Protections OVH effectives | PASS — 4/4 running, `false` / `A` / `DENIED`, arrêt PostgreSQL actif |
| Tests dépôt séparé | PASS — 7/7 |
| Tests préflight MT4/MT5 | PASS — 14/14 |
| Tests maintenance/rollback token | PASS — 19/19 |
| `bash -n` wrapper macOS | PASS |
| `git diff --check` | PASS |
| Recherche bornée de secrets | PASS — aucune valeur |
| GitNexus impact/detect | UNKNOWN — runner local bloqué par cache npm root-owned `EPERM` |

Empreintes avant commit :

- `metaapi-demo-stage.py` : `313925a4a336b0c8ab6f788d2af7cccfc2379944f5dc2daf300ddb8f4b201d22` ;
- `metaapi-demo-stage-macos.sh` : `558c20e5b48e7ca357d1f2d7e320ce61d154e3b99c7d25c8d32149f25105256b` ;
- `metaapi-demo-stage.test.py` : `e95ddd7a965794c6b3a8ac6bd00bf111e0a56490805c92f12e8fae42e895af78` ;
- `metaapi-demo-preflight.py` : `ab6b0ceef090833ec515ea09d10dfc7c909d6f332331e0ab0c71d6429da25c52` ;
- `metaapi-demo-preflight.test.py` : `df6cfceaacbd92b54631030881722979a127d4277184452ef7e3b00e541772a4`.

## Action restante exacte

Relancer le dépôt masqué avec le jeton MT5 démo existant. Le harnais vérifiera
qu'il est limité exclusivement au compte Vantage MT5 démo déjà présent, avec
REST API, rôles reader+writer et droits `calculateMargin` + `trade`. Il ne
modifie ni le jeton ni la configuration du MT4 réel et refuse tout joker ou
portée multi-compte.

Après dépôt masqué, le préflight doit confirmer l'identité MT5 démo et l'état vide. Les tests fournisseur ouverture, SL/TP, modification, fermeture, reconnexion, idempotence, kill-switch et réconciliation restent **NOT_TESTED** tant que cette gate n'est pas passée. Aucun ordre réel n'est autorisé.
