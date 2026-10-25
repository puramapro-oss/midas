# MIDAS T01 — qualification du durcissement Zod

Date UTC : 2026-10-25

Base : `7cdf5ed6a13ffdd44c7962d1598b015ef85257eb`

Commit applicatif : `9ed34672d001ad424bf6f2f8dc76597b778902b2`

## Résultat

**NO-GO déploiement.** Le correctif, les tests applicatifs, l'audit des
dépendances, le build local, l'image distante et les E2E isolés Chrome/WebKit
sont qualifiés. La gate globale reste non verte à cause de quatre erreurs lint
héritées dans des preuves scellées hors réservation. La qualification
MetaApi/Vantage après réouverture effective du Forex est temporellement
`NOT_TESTED` au dernier contrôle (`2026-10-25T18:59:09Z`, dimanche). Aucun
déploiement, appel fournisseur ou ordre n'a été exécuté.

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
| lint global | FAIL hors lot — 4 erreurs, 4 avertissements `no-console` |
| E2E serveur/API sous Node 24 | PASS — 16 scénarios |
| E2E navigateur isolé OVH | PASS — 500/500 exécutés, 492 skips conditionnels, 0 échec, 6,1 min |
| Chrome + WebKit | PASS — projets `Desktop Chrome` et `iPhone 14`/WebKit exécutés réellement |

Les quatre erreurs lint sont dans
`audits/midas-t09-clients-security-20261025/local-browser.mjs` (bloc vide) et
les trois scripts historiques T1 `sql-qualification*.mjs` (`max-lines`). Elles
ne sont pas corrigées sans propriété. Le premier essai macOS restait `NOT_RUN`
à cause de l'IPC. La reprise autorisée a utilisé un BuildKit privé sur
`/srv/purama-data`, sans installer de navigateur sur le disque local et sans
exporter ou remplacer l'image candidate. Les quatre divergences ont été bornées
au harnais/aux attentes : origine canonique HTTPS, libellé CTA actuel et ordre
réel de la barrière d'authentification. Aucun symbole applicatif ou contrôle de
sécurité de production n'a été modifié.

Preuve E2E distante :

- journal : `e2e/closure.log`, 167 715 octets,
  `sha256:7d008a16ddae623ab1555c8d0c936e207f80dce747d40c8c2b40b5b7ba036c51`;
- Dockerfile audit-only : 2 183 octets,
  `sha256:ba52e9b0766139721606c826adaad557b07da5795b40bfe2298c895fa30cbc6e`;
- test unitaire du runtime : 11/11 PASS; lint des quatre fichiers touchés : PASS;
- aucun conteneur `midas-zod-e2e-closure` restant après le run.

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

Après la qualification E2E, `/` conserve 9 409 765 376 octets libres, soit
819 830 784 octets au-dessus de la réserve minimale de 8 Gio. Le volume
`/srv/purama-data` conserve 508 878 438 400 octets libres. Aucun volume, cache,
image, sauvegarde ou donnée n'a été supprimé.

## Production et rollback préservés

Les quatre services actifs restent healthy sur l'image antérieure
`sha256:a348a758059fd5825c6bc58ca87981372a515cd29b74afb04ceb710f0c1ca91f`,
avec `LIVE_TRADING_ENABLED=false`, `MIDAS_D2_DECISION=A` et
`NIYAMA_LIVE_EXECUTION=DENIED`. Les quatre ont `RestartCount=0` au contrôle
final.

Rollback qualifié toujours présent :

- tag `purama-midas:5cad23907f92c1321b2aedb5781a5c4fb79f830f`;
- image `sha256:3226cbfff30847c18d5fff3305ea0e1f537bfe333c1e4b5c8ffd832875b06e16`;
- taille 95 688 145 octets.

## Plan de déploiement préparé — non exécuté

Le déploiement reste limité aux services `app`, `watchdog`, `live-worker` et
`analysis-worker`. Il ne recrée ni Valkey, ni Supabase, ni Traefik, ni une autre
application. Pendant une fenêtre UTC distinctement approuvée :

1. matérialiser la release immuable
   `/opt/purama/apps/midas/releases/9ed34672d001ad424bf6f2f8dc76597b778902b2`
   depuis l'archive source vérifiée, puis recontrôler le hash de contexte
   `2e78dbf274f63745533e9b22815938d041e837d6cf81df52fb84ee257fe9fd54`;
2. exporter `MIDAS_DEPLOY_ROOT` vers cette release et `MIDAS_IMAGE_TAG` vers
   `9ed34672d001ad424bf6f2f8dc76597b778902b2`, imposer
   `LIVE_TRADING_ENABLED=false`, puis exécuter `production-preflight.sh` et
   `docker compose ... config --quiet`;
3. vérifier que le tag résout encore exactement vers
   `sha256:8001ce748b9cd99aaffb1c111402db086168ca788f587bba30d5073a759a6f96`,
   puis recréer uniquement les quatre services avec `up -d --no-build
   --no-deps --force-recreate`;
4. contrôler IDs d'image, santé/restarts, HTTPS et authentification, refus des
   appels non autorisés, journaux, gardes `false/A/DENIED`, consentements
   inchangés et conteneurs tiers inchangés;
5. à la moindre divergence, utiliser `rollback-production.sh` avec la release
   et le tag immuables `5cad23907f92c1321b2aedb5781a5c4fb79f830f`, puis refaire les
   mêmes contrôles. Ce rollback ne restaure aucune base et reste compatible avec
   le journal Stripe qualifié.

La release candidate n'est pas encore matérialisée sur le chemin de production;
cette écriture fait partie de la fenêtre approuvée et n'est pas anticipée ici.

## Gates restantes

1. Réaffecter le lot T09 libéré à un propriétaire actif pour corriger le bloc
   vide de `local-browser.mjs`; étendre explicitement le lot historique T1 pour
   ses trois `sql-qualification*.mjs`. Chaque propriétaire doit produire un
   commit successeur et resceller son `SHA256SUMS.json`, puis T01 rejoue une
   unique gate globale affectée. Aucun de ces fichiers n'a été modifié ici.
2. Après réouverture effective du Forex, exécuter le probe MetaApi/Vantage
   strictement en lecture seule et vérifier synchronisation, timestamp/prix
   frais, distinction marché fermé/connexion/prix périmé et protections SL/TP.
3. Seulement après gates vertes : obtenir un ACK distinct nommant le SHA et le
   digest ci-dessus, les quatre services, le rollback et une fenêtre UTC.

Une activation du trading réel et tout premier ordre restent des décisions
séparées, non autorisées par ce lot.
