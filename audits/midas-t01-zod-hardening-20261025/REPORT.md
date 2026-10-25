# MIDAS T01 — qualification du durcissement Zod

Date UTC : 2026-10-25

Base : `7cdf5ed6a13ffdd44c7962d1598b015ef85257eb`

Commit applicatif : `9ed34672d001ad424bf6f2f8dc76597b778902b2`

## Résultat

**NO-GO déploiement.** Le correctif, les tests applicatifs, l'audit des
dépendances, le build local et l'image distante sont qualifiés. La gate globale
reste non verte à cause de quatre erreurs lint héritées dans des preuves hors
réservation et d'un E2E navigateur non exécutable dans le sandbox macOS. La
qualification MetaApi/Vantage après réouverture du Forex est temporellement
`NOT_TESTED` au moment du contrôle (`2026-10-25T18:23:24Z`). Aucun déploiement,
appel fournisseur ou ordre n'a été exécuté.

## Changement borné

- `zod` est épinglé à `4.6.6`, version corrigée de l'avis
  `GHSA-mrhx-c7xc-m3w5`; l'arbre npm ne contient qu'une version dédupliquée.
- `undici` est épinglé à `7.30.1` pour éliminer le dernier avis de production
  transitif de `ccxt` révélé par la gate demandée.
- Vitest/Vite et leurs entrées de lock ont été actualisés au minimum nécessaire
  pour obtenir aussi un audit complet sans vulnérabilité.
- `PUT /api/entraide/profil` authentifie avant de lire le corps, refuse un
  `Content-Length` ou un flux supérieur à 65 536 octets avant décodage/JSON/Zod,
  retourne 413 pour la taille et 400 pour JSON/Zod invalide.
- La régression couvre un tableau invalide de 4 096 éléments sans persistance,
  les deux chemins de dépassement, le JSON valide et le refus anonyme avant
  consommation du corps.

GitNexus a été interrogé avant édition sur `PUT` et
`updateProfileSchema` : risque `UNKNOWN`, aucun appelant résolu et aucun signal
HIGH/CRITICAL. `detect-changes` a été exécuté avant commit, mais le registre
partagé n'a pas relié ce worktree et a répondu `No changes detected`; la portée
a donc été vérifiée directement par le diff indexé (quatre fichiers). Aucun
réindexage transversal n'a été lancé.

## Preuves locales fraîches

| Contrôle | Résultat |
|---|---|
| `npm ls zod undici --all` | PASS — Zod `4.6.6` unique; Undici `7.30.1` |
| `npm audit --omit=dev --json` | PASS — 0 vulnérabilité |
| `npm audit --json` | PASS — 0 vulnérabilité |
| test ciblé `route.test.ts` | PASS — 5/5 |
| `npm run typecheck` | PASS |
| `npm run test:unit` | PASS — 1 185/1 186, 1 skip PostgreSQL conditionnel |
| `npm test` | PASS — 47 fichiers, 523/523 |
| `eslint src e2e` | PASS |
| `npm run build` sous Node 24.22.1 | PASS — Next 16.4.1, 184/184 pages |
| `git diff --check` et recherche de secrets du delta | PASS |
| lint global | FAIL hors lot — 4 erreurs, 96 warnings |
| E2E serveur/API sous Node 24 | PASS — 16 scénarios |
| E2E navigateur | NOT_RUN — 16 scénarios arrêtés au lancement Chrome |
| WebKit | NOT_TESTED — navigateur compatible absent |

Les quatre erreurs lint sont dans
`audits/midas-t09-clients-security-20261025/local-browser.mjs` (bloc vide) et
les trois scripts historiques T1 `sql-qualification*.mjs` (`max-lines`). Elles
ne sont pas corrigées sans propriété. Le Chrome système est arrêté par le
sandbox avec `SIGABRT`/permission IPC avant création d'une page; ce résultat
n'est ni un PASS ni un défaut applicatif. Aucun navigateur supplémentaire n'a
été téléchargé sur le disque local à 99 %.

## Image candidate OVH

Construction isolée exclusivement dans
`/srv/purama-data/midas-candidate-builds/9ed34672d001ad424bf6f2f8dc76597b778902b2`
avec BuildKit épinglé
`moby/buildkit@sha256:98cc6a3fc46220d00f8224ae483f3274fc874e9be8d7dd1e2e2c5481209228b5`.
Le contexte archive local/distant est identique :
`2e78dbf274f63745533e9b22815938d041e837d6cf81df52fb84ee257fe9fd54`.

- build `npm ci` : 782 paquets audités, 0 vulnérabilité;
- build Next/TypeScript : PASS, 184 pages;
- tar : 95 788 544 octets,
  `sha256:15de443168583b646d8b0621edcdd8bb6d148279bb36df6f319d2dc790613dd3`;
- image : `purama-midas:9ed34672d001ad424bf6f2f8dc76597b778902b2`;
- ID/digest local Docker :
  `sha256:8001ce748b9cd99aaffb1c111402db086168ca788f587bba30d5073a759a6f96`;
- taille image : 95 766 148 octets;
- smoke isolé sans réseau, lecture seule, capabilities supprimées : healthy,
  `/api/status` 200, `LIVE_TRADING_ENABLED=false`, décision `A`, NIYAMA
  `DENIED`; conteneur jetable supprimé après contrôle;
- Compose candidate et rollback : `config --quiet` et `--dry-run` PASS pour
  `app`, `watchdog`, `live-worker`, `analysis-worker`.

Après chargement et smoke, `/` conserve 9 410 457 600 octets libres, soit
820 523 008 octets au-dessus de la réserve minimale de 8 Gio. Le volume
`/srv/purama-data` conserve 514 214 535 168 octets libres. Aucun volume, cache,
image, sauvegarde ou donnée n'a été supprimé.

## Production et rollback préservés

Les quatre services actifs restent healthy sur l'image antérieure
`sha256:a348a758059fd5825c6bc58ca87981372a515cd29b74afb04ceb710f0c1ca91f`,
avec `LIVE_TRADING_ENABLED=false`, `MIDAS_D2_DECISION=A` et
`NIYAMA_LIVE_EXECUTION=DENIED`.

Rollback qualifié toujours présent :

- tag `purama-midas:5cad23907f92c1321b2aedb5781a5c4fb79f830f`;
- image `sha256:3226cbfff30847c18d5fff3305ea0e1f537bfe333c1e4b5c8ffd832875b06e16`;
- taille 95 688 145 octets.

## Gates restantes

1. Le propriétaire des preuves d'audit doit corriger ou libérer les quatre
   erreurs lint hors lot, puis T01 rejoue une unique gate globale affectée.
2. Exécuter les E2E navigateur dans un hôte autorisant Chrome/Playwright et
   disposant des navigateurs compatibles; ne pas assimiler le sandbox actuel à
   une preuve produit.
3. Après réouverture effective du Forex, exécuter le probe MetaApi/Vantage
   strictement en lecture seule et vérifier synchronisation, timestamp/prix
   frais, distinction marché fermé/connexion/prix périmé et protections SL/TP.
4. Seulement après gates vertes : obtenir un ACK distinct nommant le SHA et le
   digest ci-dessus, les quatre services, le rollback et une fenêtre UTC.

Une activation du trading réel et tout premier ordre restent des décisions
séparées, non autorisées par ce lot.
