# MIDAS — qualification autonome Vantage MT5 démo

Date : 2026-10-26
Base locale : `3e70aab1333136abacc7550020e67c7ca0f8a5a0`
Candidate actuellement déployée : source `6356c2b9478bc730523c72c98f6a9f53a164e825`, image `sha256:b9c754fb5c5fbe1ca6217967f33a5285f69512d48c9704be60a208a216165ab3`
Rollback conservé : source `a0cb6abf18f863d7ef9c72e4649973aebff36099`, image `sha256:c187ea3ddb3cfcbd5ff6393bf9d06b94cf207c339ab0a494d0d6f69049f0407f`

## Verdict

**PARTIAL / BLOCKED_EXTERNAL_DEMO_ACCESS / NO_REAL_ORDER**.

Le moteur et les parcours autonomes intégrés restent qualifiés sur interfaces simulées. Le cycle externe Vantage MT5 démo n'a pas été exécuté : l'accès MetaApi présent sur OVH n'expose qu'un compte Vantage MT4 réel. L'absence de compte MT5 démo dans cette portée interdit tout appel d'ordre par conception. Aucun fallback vers le compte réel n'a été utilisé.

## Inventaire fournisseur, lecture seule

Contrôle à `2026-10-26T19:21:55.897Z` depuis le conteneur MIDAS, sans imprimer d'identifiant ni de secret :

- 1 compte visible ;
- 1 compte Vantage, serveur `VantageMarkets-Live 6`, plateforme `mt4`, type exact `ACCOUNT_TRADE_MODE_REAL` ;
- état `DEPLOYED/CONNECTED`, `tradeAllowed=true`, `investorMode=false` ;
- 0 compte Vantage MT5 démo visible ;
- aucune des six variables démo dédiées n'est déposée dans l'environnement de production ;
- 0 appel `/trade`, 0 ordre, 0 mutation fournisseur.

Reçu expurgé : `provider-inventory-20261026T192155Z.json`.

## Défaut corrigé dans le périmètre T01

Le préflight démo exigeait `platform == mt4` en dur. Il ne pouvait donc pas qualifier le compte MT5 demandé même avec une identité démo correcte. La correction :

- exige `METAAPI_DEMO_PLATFORM=mt4|mt5` dans la configuration démo séparée ;
- confronte cette valeur à la plateforme réellement renvoyée par MetaApi ;
- conserve les refus avant requête pour compte/token identiques à la production ;
- exige le type exact `ACCOUNT_TRADE_MODE_DEMO`, Vantage, login/serveur exacts, writer scope, `tradeAllowed=true`, `investorMode=false` et un compte initialement vide ;
- ne contient aucun transport d'ordre et n'effectue aucun fallback vers `METAAPI_TOKEN`.

Empreintes avant commit :

- `metaapi-demo-preflight.py` : `cbf0ce1f2ddcd9922d87e182c60b1940e303a206ebd64f925287088b9d900c29` ;
- `metaapi-demo-preflight.test.py` : `a610747d0cf5ea62e103f4a8060f31980622919d57e616e36fc7fbd91499c5a2` ;
- `METAAPI-DEMO-QUALIFICATION.md` : `77e82703aaa538bb5da023527f5a38d1a8b577123a1f3858fcaa273b900c0d9f`.

## Preuves renouvelées

| Contrôle | Résultat |
|---|---|
| Préflight MT4/MT5 et isolation | PASS — 13/13 |
| Staging de credential synthétique, permissions et refus | PASS — 25/25 |
| Rotation/rollback de token synthétique | PASS — 19/19 |
| Recherche chronologique et validation coûts/OOS/walk-forward | PASS — 12/12 en 263 ms |
| Régimes de marché + smart-entry | PASS — 13/13 en 120 ms |
| Compilation Python des deux fichiers touchés | PASS |
| `git diff --check` | PASS |
| Recherche bornée de secrets dans le diff | PASS |
| GitNexus impact/detect | UNKNOWN — runner bloqué par un cache npm externe root-owned (`EPERM`), aucune reconstruction partagée |

Les suites exactes de la candidate, inchangées par ce correctif de préflight, restent réutilisées : 310/310 tests live-engine, 49/49 paper, 95/95 intégration TypeScript et 6/6 workers ; TypeScript, lint et build 184 pages PASS. Elles prouvent le simulateur, pas un fill MetaApi.

## Capacités réellement qualifiées

| Capacité | Statut | Limite de preuve |
|---|---|---|
| 7 stratégies (`momentum`, `mean_reversion`, `grid`, `scalping`, `swing`, `dca`, `smart_entry`) | PASS_SIMULATED | Calculs/tests locaux, aucune performance future garantie |
| Analyse marchés, régimes, arbitrage, diversification | PASS_SIMULATED | Historique synthétique ; coordinateur pédagogique production volontairement `HOLD` et non relié à l'exécution live |
| Sizing, plafonds, perte, marge, spread, slippage, fraîcheur | PASS_SIMULATED | Bornes serveur testées ; comportement broker MT5 non mesuré |
| Ouverture, SL/TP, modification, fermeture | PASS_SIMULATED | Adaptateurs/doubles uniquement ; cycle MT5 externe BLOCKED |
| Doublons, résultat inconnu, rejet, reconnexion, réconciliation | PASS_SIMULATED | Ledger durable et états testés ; aucun ticket MetaApi démo réel |
| Kill-switch, halt, droits utilisateur et réglages persistés | PASS_SIMULATED | RLS/versioning/plafond le plus strict testés |
| Journaux et worker | PASS_POINT_IN_TIME | 4/4 services sains ; soak continu 24 h NOT_TESTED |
| Passage au compte MT4 réel | NOT_TESTED / INTERDIT DANS CE LOT | Une preuve MT5 démo ne qualifie pas MT4 réel |

## Mesures et hypothèses

- Modèle de recherche renouvelé : frais `0,1 %`, commission fixe `0,10`, spread `4 bps`, slippage `3 bps`, impact liquidité `2 bps`; stress flash-crash avec coûts ×4, choc P&L 55 % et impact liquidité ×10. Ce sont des hypothèses synthétiques, pas des frais Vantage observés.
- Fixture paper déterministe : notionnel 100 à prix 100, quantité 1, SL 99, TP 102, sortie 101, frais simulés 0,10, P&L net 0,90 (0,9 %).
- Mesures fournisseur démo : 0 ordre, 0 fill, 0 frais, 0 slippage et 0 écart d'exécution observés. Ces valeurs signifient **non exécuté**, pas absence de coûts.
- Erreurs/refus exercés : identité réelle/contest/inconnue, token partagé ou hors scope, reader-only, plateforme discordante, login/serveur divergents, investor mode, état ouvert, données invalides, cotation manquante/périmée, dépassements et historique insuffisant.

## État production en lecture seule

Contrôle `2026-10-26T19:26:47Z` : les quatre conteneurs `app`, `watchdog`, `live-worker`, `analysis-worker` exécutent tous le digest candidat, sont `running/healthy`, restart 0 ; racine et `/api/status` répondent HTTP 200. `LIVE_TRADING_ENABLED=false` et `NIYAMA_LIVE_EXECUTION=DENIED`. Une première sonde sur le chemin inexistant `/api/health` a répondu 404 ; le chemin canonique `/api/status` est PASS.

## Validation restante, strictement nécessaire

Le propriétaire infrastructure doit seulement rendre le compte MT5 démo déjà existant visible via **un credential MetaApi distinct et limité à ce compte**, puis déposer par canal sécurisé le fichier canonique `runtime/metaapi-demo.env` avec les six noms documentés, dont `METAAPI_DEMO_PLATFORM=mt5`. Aucune valeur ne doit être communiquée en chat ou journalisée.

Une fois ce préflight PASS juste avant mutation, une autorisation démo bornée permettra un unique scénario ouverture → SL/TP natifs → modification → fermeture, puis rejet/réseau/reconnexion/idempotence/kill-switch et réconciliation. Toute divergence d'identité ou état non vide arrêtera le scénario avant ordre. La qualification MT4 réelle restera une gate séparée avec autorisation financière distincte.
