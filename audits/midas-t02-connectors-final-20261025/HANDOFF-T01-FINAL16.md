# Handoff T02 vers T01 / FINAL16 — connecteurs MIDAS

Date : 2026-10-25

Branche : `codex/midas-t02-connectors-20261025`

Base : `e020582db6a4157cef0d1320df4e2401bcd36199`

## Contrat livré

- MetaApi/Vantage mainnet : lecture seule, MT4 exclusivement, compte nommé
  `MIDAS-Vantage-MT4-RO`, serveur `VantageMarkets-Live 6`, état déployé et
  connecté. MT5 et toute identité divergente échouent fermés.
- Historique MetaApi : une page par appel, bornes temporelles inclusives,
  `limit` 1..1000, `offset` 0..1 000 000; une page trop grande ou hors fenêtre
  est rejetée.
- Kraken : adaptateur privé strictement lecteur pour soldes/positions spot,
  ordres ouverts/clos, transactions et précision des symboles. Pagination
  `limit` 1..100 et `offset` 0..1 000 000.
- Résilience Kraken : timeout borné, reconnexion explicite après timeout,
  retry/backoff uniquement pour erreurs transitoires, token bucket et circuit
  breaker existants. Journalisation limitée à opération, résultat, code sûr et
  heure d'observation.
- Aucune méthode d'ordre, dépôt, retrait ou transfert n'est exposée par le
  nouvel adaptateur. Aucun appel fournisseur réel n'a été effectué.

## Configuration référencée — noms uniquement

- `METAAPI_TOKEN`
- `METAAPI_ACCOUNT_ID`
- `METAAPI_REGION`
- `KRAKEN_API_KEY`
- `KRAKEN_API_SECRET`
- `LIVE_TRADING_ENABLED`

T02 n'a lu ni modifié aucun fichier `.env*`; la présence ou l'absence actuelle
de ces variables n'est donc pas affirmée. Aucune valeur n'apparaît dans le lot.

## Preuves locales

- tests connecteurs Node : 59/59 PASS;
- tests connecteurs Vitest ciblés : 27/27 PASS;
- Vitest : 46 fichiers, 515/515 PASS;
- TypeScript `--noEmit --incremental false` : PASS;
- build Next 16.3.5 / Webpack : PASS, 184 pages;
- NIYAMA D1=C D2=A : PASS;
- ESLint ciblé du delta : PASS;
- `git diff --check` : PASS.

Limites globales héritées, sans modification T02 :

- `npm run test:unit` : 1096 PASS, 1 FAIL, 1 SKIP; l'unique échec requiert le
  fichier workspace absent `node_modules/@purama/entraide/src/missions.ts`;
- ESLint global : trois erreurs `max-lines` dans les scripts de preuve scellés
  `audits/midas-t1-blocker-resolution-20261020/execution/sql-qualification*.mjs`.
- `npm audit --omit=dev --audit-level=high --ignore-scripts` : FAIL, 1 avis
  modéré et 5 high hérités. Les chaînes concernées sont `ccxt` vers `undici`
  et `SMARANA`/SDK OpenAI/Anthropic vers `zod`; npm ne propose aucun correctif
  au moment du contrôle. Aucune version n'a été forcée par T02.

## Dépendances et responsables

- T01/FINAL16 : intégrer le SHA T02 après revue et relancer les gates dans le
  candidat exact.
- Administrateur fournisseur / T01 : confirmer côté MetaApi que les permissions
  du compte réel sont effectivement lecture seule. Le code refuse les mutations,
  mais T02 n'invente pas une permission fournisseur non vérifiée.
- Administrateur fournisseur / T01 : rafraîchir, dans une fenêtre autorisée, la
  preuve des permissions Kraken et de la fraîcheur réseau. Aucun test live n'a
  été lancé ici.
- Propriétaire environnement MIDAS : restaurer la dépendance workspace
  `@purama/entraide` si une gate Node globale entièrement verte est exigée.
- Propriétaire dépendances / FINAL16 : qualifier ou remédier les avis npm high
  hérités avant de déclarer le candidat production.

Aucun push, déploiement, consentement, ordre réel, dépôt, retrait, secret ou
protection financière n'a été modifié.
