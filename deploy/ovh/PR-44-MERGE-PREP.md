# PR #44 — préparation de fusion, non fusionnée

PR : https://github.com/puramapro-oss/midas/pull/44
Branche : `grok/midas-suite-20261206` vers `main`.
Règles : `midas-main-review` exige unit, paper-transactions, postgres-concurrency, withdrawal-transactions, shared-account-risk et cost-safety. Playwright n'est pas exigé par le ruleset. Il est quand même lu avant toute fusion.

## Dernier SHA entièrement observé

`de2133a9f23b0de32a6784c8b57d34b93cf797d9` :

| Run | Résultat |
|---|---|
| Core `47612550975` | success |
| OCI `47612550992` | success du workflow. Candidat `APPLIED_ISOLATED:56`, mode 1755, `derivedMatched` false. Parent mode 1775. Ce n'est pas le digest `3fafd370`. |
| cost-safety `47612550972` | success |
| Playwright `47612551037` | success, 1564 passed, 984 skipped, 15,4 min, axe 64/64 |

Le commit qui modifie cette fiche est postérieur. Il n'est pas validé par ces runs. Ne pas le fusionner tant que ses checks exigés et son journal Playwright ne sont pas terminaux. La fusion, si elle était autorisée, lancerait seulement les workflows de vérification sur `main`. Elle ne déploie pas OVH et n'active aucune autorité financière. Elle n'est pas autorisée par cette fiche.

Cette fiche n'exécute pas `gh pr merge`. Elle ne modifie pas le ruleset. `financialAuthority` reste false. La fusion n'est pas le déploiement OVH et n'est pas l'activation financière.

## Complément du 6 décembre 2026, 18:52 UTC

`a1dbbba6a79d25bb39185df7be85f2dc0817029e` : core `47686367507` succès, cost-safety `47686368084` succès, OCI `47686367651` échec `CANDIDATE_RESTORE_FAILED`. Playwright `47686367556` n'était pas conclu quand cette phrase a été écrite. Une fusion attend le SHA poussé, ses six checks exigés, son Playwright lu, et un reçu exact dont `isolatedRollback` vaut `SCHEMA_RESTORED:N`. Cette fiche n'exécute pas `gh pr merge`.

## Complément après lecture du journal Playwright, 6 décembre 2026

Playwright `47686367556` sur `a1dbbba6a79d25bb39185df7be85f2dc0817029e` est au succès. Pied lu : `984 skipped`, `1728 passed (17.6m)`, horodaté `2026-12-06T18:56:30Z`. Les deux routes isolées `GET /api/cron/contest-weekly` et `GET /api/cron/contest-monthly` sans bearer sont 401 sur Desktop Chrome, iPhone 14, iPad (gen 7) et Pixel 5. Les titres gelés de `e2e/bloc2.spec.ts` restent skippés sur les quatre projets. OCI de cette tête reste l'échec `47686367651`. Le correctif local `f951b11` n'a pas de reçu runner `SCHEMA_RESTORED`. Cette fiche n'exécute pas `gh pr merge`.
