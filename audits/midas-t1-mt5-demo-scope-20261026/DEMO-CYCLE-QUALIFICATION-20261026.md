# Qualification isolée Vantage MT5 démo

Date de preuve : `2026-10-26T20:19:42Z`
Base : `59aa60f32b3a937a44ac5ee491524d2ac6248cfe`

## Verdict

**PASS lecture/authentification/marché/protections/supervision — BLOCKED exécution démo par kill-switch personnel MetaApi armé.**

Aucun appel `/trade` n'a été émis. Le compte MT4 réel n'a reçu aucune requête et
aucun fichier de production n'a été modifié.

## Preuves fraîches expurgées

- configuration démo OVH : fichier régulier `root:root`, mode `0600` ;
- identité : Vantage, MT5, `ACCOUNT_TRADE_MODE_DEMO`, login/serveur conformes au
  dépôt, jeton limité à ce compte, compte et credential distincts du MT4 réel ;
- état initial : zéro position et zéro ordre ;
- marché : `ETHUSD`, cotation fraîche, volume minimal `0.01`, marge suffisante,
  ordre marché et SL/TP natifs déclarés, plafonds notionnel/exposition/perte
  préservés ;
- refus mutatif : `USER_EMERGENCY_STOP_ACTIVE`, `trade_calls=0`, cleanup
  `NOT_NEEDED`, `real_account_requests=0` ;
- runtime : app, watchdog, live-worker et analysis-worker `running/healthy` ;
- heartbeat live-worker : fichier régulier, âge positif inférieur à 180 secondes ;
- tests ciblés moteur/protections/réconciliation : `5 files`, `87/87 PASS` ;
- tests workers/supervision : `19/19 PASS` ;
- tests du harnais fail-closed : `10/10 PASS` ; `bash -n` PASS.

L'analyse GitNexus pré-commit reste `UNKNOWN` : l'index du dépôt utilise le
format de stockage 43 tandis que le runtime disponible utilise le format 42.
Le lot n'édite aucun symbole applicatif : il ajoute seulement un harnais et sa
preuve dans le chemin d'audit réservé.

Les symboles EURUSD, LTCUSD, ADAUSD, XLMUSD et BCHUSD ont été refusés par la
gate de risque/qualité au moment du contrôle. Aucun détail de compte, prix,
ticket, login, serveur ou secret n'est conservé dans cette preuve.

## Sécurité du harnais

Le cycle exige simultanément l'identité MT5 démo exacte, le credential distinct,
les protections des quatre conteneurs, le halt PostgreSQL, les limites effectives,
une cotation fraîche, la marge et le support SL/TP. Chaque mutation revalide
l'identité et les protections. Les erreurs réseau mutatives ne sont jamais
rejouées. L'ouverture exige SL et TP natifs ; la modification et la fermeture
ciblent l'identifiant exact, jamais un symbole global.

Le kill-switch personnel n'est ni modifié ni contourné. Tant qu'il reste armé,
les opérations d'ouverture, vérification SL/TP effective, modification et
fermeture fournisseur sont **NOT_TESTED**. Les mêmes parcours restent PASS sur
les interfaces simulées, mais cela ne constitue pas une preuve broker.

## Empreintes

- `demo-cycle.py` : `d2ccfc632ad951baca626a1ab50b5e81d1902323434306379cc14bcac5690319` ;
- `demo-cycle.test.py` : `a06112d48b674b0d37ffd7b8ae92328bd5392014661e2502b651d5520674a04d` ;
- `run-demo-cycle-macos.sh` : `d8f2b7f07c15803531de9f328f9a626b580a8b318a84c4a7822f9ba787c4a7e1`.

## Blocage restant

Une décision humaine distincte est indispensable : conserver le kill-switch
MetaApi armé (aucun test broker mutatif) ou autoriser une gate de qualification
**spécifiquement démo** qui n'altère pas le halt du MT4 réel. Le présent lot ne
désarme aucune protection et ne demande pas d'activation réelle.
