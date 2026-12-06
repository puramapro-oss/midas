# Suite SQL paper T3 — livraison locale autonome

Base M3 `9cf7b1d5c349b2d8b1dc2da6463c01bdb217bded`, réconciliée avec PR24
`e3ae5f817bcd1a5d543f09b7da9691e862fcd42e`. Les migrations PR24 restent
identiques octet pour octet; la correction est additive. Les composants TS en
cours dans le worktree T3 ne font pas partie de cette livraison SQL.

Preuves et limites : `audits/midas-t3-20261012/SQL-DELIVERY.md`.

## Exécution locale

Node24; manifests exacts T1 `d66d47c231123f427a0b423a10991ce98c87e25e`.
Aucun `.env` ou secret. Pendant le créneau lourd accordé par T1 :

```sh
npm ci --prefix tests/paper --ignore-scripts --no-audit --no-fund
node --test tests/paper/atomic.test.mjs
```

PGlite exécute les tables et RLS réelles pertinentes de001, les migrations
007/010/011, les deux PR24 et l'additive20261012010000. Auth et comptes sont
synthétiques. PGlite ne prouve pas les verrous entre connexions.

## PostgreSQL multi-session

Créer un cluster NEUF dans un répertoire temporaire, loopback127.0.0.1,
port5643 ou port secondaire5743 libre vérifié juste avant lancement, base `midas_ci`. Ne jamais réutiliser
un serveur existant ni arrêter5432. Le compte du cluster local est explicite
dans l'URL : aucune variable existante de production n'est réutilisée.

```sh
env -i PATH=/chemin/node24/bin:/usr/bin:/bin \
MIDAS_TEST_DATABASE_IS_DISPOSABLE=true \
TEST_DATABASE_URL=postgresql://utilisateur_local@127.0.0.1:5743/midas_ci \
node --test tests/paper/postgres.integration.mjs
```

Le runner refuse hôte/port/base différents, paramètres d'URL, fragment et mot
de passe. Il prépare le schéma une seule fois dans une base vide. Arrêter son
seul cluster après la suite et remettre FINISHED à T1. Les14 scénarios vérifient
les attentes de verrous réelles, les budgets concurrents, la double clôture,
les reprises et les permissions; une suite sautée ne vaut pas preuve.

## Contrats

- UUID et requête exacts conservés pour toute reprise; résultat inconnu =>
  rapprochement, jamais nouvelle identité automatique.
- `pnl_basis` nullable gross/net; historique ambigu refusé, aucun backfill.
- Cotation = dernier prix observé; remplissage/frais paper = simulation.
  Aucun prix exécutable ni ordre réel, aucun cron présenté comme protection continue.
- Minimum numérique : quantité/prix/montant restent positifs après arrondi8
  décimales. Aucun minimum d'exchange ni nouvelle règle métier n'est inventé.
- Migrations appliquées uniquement aux bases de test jetables; application
  extérieure UNKNOWN. Revue des permissions T2 et intégration T1 encore requises.
- La révocation de l'ancienne RPC exige le raccordement applicatif T3 : ce lot
  SQL seul n'est PAS déployable et aucune application distante n'est autorisée.
