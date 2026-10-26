# MIDAS — portée MetaApi et accès MT5 démo séparé

Date : 2026-10-26
Base : `ea769d21462134ee8da3b42142364d59eab84cd7`
Périmètre : nouveaux outils `deploy/ovh/metaapi-demo-stage*`, sans modification du runtime ni des comptes.

## Verdict

**PASS_LOCAL_CONFIGURATION / BLOCKED_EXTERNAL_DEMO_TOKEN / NO_ORDER**.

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

## Preuves

| Contrôle | Résultat |
|---|---|
| Diagnostic live expurgé | PASS — 1 compte visible, 1 MT4 réel, 0 MT5 démo, 0 `/trade` |
| Tests dépôt séparé | PASS — 5/5 |
| Tests préflight MT4/MT5 | PASS — 13/13 |
| Tests maintenance/rollback token | PASS — 19/19 |
| `bash -n` wrapper macOS | PASS |
| `git diff --check` | PASS |
| Recherche bornée de secrets | PASS — aucune valeur |
| GitNexus impact/detect | UNKNOWN — runner local bloqué par cache npm root-owned `EPERM` |

Empreintes avant commit :

- `metaapi-demo-stage.py` : `9681f9eca0816100e3402dbbd3cb754ed557946dd9de402c869ced4f41094845` ;
- `metaapi-demo-stage-macos.sh` : `558c20e5b48e7ca357d1f2d7e320ce61d154e3b99c7d25c8d32149f25105256b` ;
- `metaapi-demo-stage.test.py` : `111b5222adada691001c10379e3c16d49e6dfecfd00fbeeeaa145631170d9722` ;
- `metaapi-demo-preflight.py` réutilisé : `cbf0ce1f2ddcd9922d87e182c60b1940e303a206ebd64f925287088b9d900c29`.

## Gate externe exacte

Créer dans l'application MetaApi un nouveau jeton limité exclusivement au compte Vantage MT5 démo déjà présent, avec REST API, rôles reader+writer et droits `calculateMargin` + `trade`. Ne pas modifier le jeton MT4 réel, ne pas utiliser de joker et ne pas transmettre le token en chat.

Après dépôt masqué, le préflight doit confirmer l'identité MT5 démo et l'état vide. Les tests fournisseur ouverture, SL/TP, modification, fermeture, reconnexion, idempotence, kill-switch et réconciliation restent **NOT_TESTED** tant que cette gate n'est pas passée. Aucun ordre réel n'est autorisé.
