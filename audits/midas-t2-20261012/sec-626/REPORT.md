# T2-SEC-626 — cas exécutables, livraison légère

Base produit : `626a02c065a9d675130a9075d64363fb38e76d90`. Candidat observé en lecture : `998299f5281983dd3bdddce44a983eabb6bbf4c1`, toujours gelé T8. Parent T2 : `e4b24a1cf66a5a759ab6f9bbc361c1b67a8d86e7`, branche `codex/midas-t2-identity-20261012`. ACK_OWNER publié puis reçu par T1 dans son handoff20:10UTC. Aucun changement produit/configuration/migration/harnais commun. Trois anciens WIP c6 intacts : `baseline.json`.

## Résultat exécuté

**47/47 tests légers du contrat et de la sensibilité des assertions, 0 échec, 0 skip.** Node **24.21.0** existant; lint ciblé et contrôle syntaxique des deux modules : exit0. Ces tests emploient des doubles locaux et des fichiers de chunks synthétiques, sans lancer Auth, PostgreSQL, navigateur, serveur, build ni réseau. Ils ne prouvent pas les routes du candidat. Les anciens tests Auth/NIYAMA déjà prouvés n'ont pas été rejoués.

Commande exacte : `/private/tmp/midas-t1-node24-20261012.NRxe8k/node-v24.21.0-darwin-arm64/bin/node --test tests/authenticated/security-cases.test.mjs`.

Lint exact : même Node + `node_modules/eslint/bin/eslint.js tests/authenticated/security-cases.mjs tests/authenticated/security-cases.test.mjs`. Syntaxe : même Node + `--check` sur chacun. Toutes les commandes, codes et empreintes sont dans `validation.json`; sorties dans `unit-final.log`, `lint-final.log`, `syntax-*.log`. `committed-inputs.json` fixe les17 blobs consultés aux deux SHA, sans checkout ni overlay du candidat.

Échecs de développement conservés : `unit-second.log` contient1 refus erroné du chemin macOS temporaire via `/private`; correction du contrôle de symlink, sans réduire le contrôle des symlinks du build. `lint-first.log` contient le dépassement de taille du module; format corrigé sans toucher la configuration. Le compteur47 final remplace les43/45 tests intermédiaires de ce lot, il ne s'additionne pas aux43 tests Auth historiques.

## Modules transférables

Uniquement `tests/authenticated/security-cases.mjs` et `tests/authenticated/security-cases.test.mjs` pour intégration fonctionnelle. Absents des deux côtés avant le lot. BATON/task_plan/preuves sont propres à T2, à réconcilier documentairement, jamais importer l'ancien HEAD entier. Aucun mock de POST métier dans le module de cas intégré; les doubles sont confinés au fichier `.test.mjs`.

| Export / cas | Appels et oracle intégrés préparés | Sensibilité vérifiée légèrement |
|---|---|---|
| `crossAccountUuidCase` / SEC-P1 | A et B ouvrent via HTTP, reçus complets, compteurs séparés, B ne lit pas A par REST ni liste forgée, B ne ferme pas A503, collision UUID409/503, PATCH étranger RLS, rejeu A identique200; snapshot SQL complet inchangé après refus | Rejeu étranger, fuite API/RLS, écriture RLS, close accepté/fuyant, compteur attribué à A au lieu de B, reçu réécrit avec compteurs inchangés : assertions en échec. Ordre des clés JSON sans importance |
| `forgedBodyCase` / SEC-P2 | Champs `user_id/plan/role/operation_mode/limits` testés un par un sur paper strict400. Backtest Free403/PLAN_REQUIRED avant lecture historique malgré champs forgés; Pro200 malgré planFree/userFree forgés et champs inconnus ignorés | Acceptation paper, rôle modifié, Free autorisé, lecture historique malgré403, backtest mutateur, restriction400 inventée pour backtest, cache privé absent : échec |
| `realCloseCase` / SEC-P3 | Insère UNE ligne synthétique sans connexion d'exchange, `is_paper_trade=false` (colonne SQL canonique), A et B close503/reconciliation, SQL inchangé. Route réelle NIYAMA403. Suppression de cette seule fixture en finally et preuve de restitution du snapshot | Mutation malgré503, succès, fuite UUID, NIYAMA ouvert, cleanup sans effet : échec |
| `adminCase` / SEC-A1 | GET admin/users + POST kill-switch refusés403 pour les trois profils ordinaires; PATCH profil role/plan/quota403; RPC paper service-only403; paramètres système et snapshots A/B/Free invariants | Admin200, kill-switch changé malgré403, RLS escaladé, RPC accordée même si métier renvoie400 : échec |
| `interleavedBacktestCase` / SEC-B2 | Barrière existante : réponse A réellement calculée retenue, B200 livré, puis A libéré; config ET equity initiale propres aux capitaux10000/20000; aucun changement paper A/B | Résultat mélangé, equity A avec config B, mutation paper, erreur transport B : échec; A libéré dans finally |
| `profileUnavailableCase` / SEC-B1 | Faute réelle de lecture profil503/PROFILE_UNAVAILABLE sans résultat ni historique; restauration puis Pro200 | Faux résultat vide200, mauvais code503, callback non exécuté : échec; faute restaurée |
| `clientServiceMarkerCase` / SEC-C1 | Lit seulement les JS/MJS/maps existants de `.next/static` du SHA final libéré. Marqueur service explicitement synthétique connu comme injecté, absent brut/base64/base64url; absence de références service | Marqueur/référence présents : échec sans valeur dans le diagnostic. SHA divergent, injection absente, build absent/vide, symlink : PRECONDITION_NOT_READY |

Les snapshots PostgreSQL comprennent profils (plan/rôle/quota), settings, trades, intents/reçus et audits d'exécution/fermeture, triés. Aucun dump de leurs valeurs dans une assertion. Les audits de refus peuvent être ajoutés conformément au produit et ne sont pas artificiellement interdits. Les preuves de compteurs sont séparées par UUID. Les fixtures paper positives restent dans la base jetable pour inspection; pas de remise à zéro des quotas, pas de suppression des reçus/audits. Seule la ligne réelle synthétique est nettoyée dans finally.

## Raccordement exact demandé à T1 après release T8

Conserver le contexte commun `{page,backend,fixtures,redis,row,call,barrier}`. Ajouter `security` au contexte passé à ces exports, **sans modifier le contrat commun chez T2** :

```js
security: {
  disposable: true,
  actors: {
    A: { id: proA.id, call: callCookieA, rest: restAuthA },
    B: { id: proB.id, call: callCookieB, rest: restAuthB },
    Free: { id: free.id, call: callCookieFree, rest: restAuthFree },
  },
  backtestBody, // paramètres de la fixture complète T1/T4 déjà utilisée
  withProfileUnavailable, // faute stockage réelle ciblée, callback puis finally
  clientBuild: {
    released: true, sha: finalSha, expectedSha: finalSha,
    staticDirectory: absoluteExistingNextStatic,
    marker: syntheticBuildMarker, markerInjected: true,
  },
}
```

1. Réutiliser Auth réel jetable et provisionnement serveur des profils ordinaires. Il faut deux identités Pro indépendantes et une Free : le Pro/Free existant ne suffit pas pour SEC-B2. Aucun plan réel ni compte tiers. `backend.admin.connectionParameters` doit désigner exactement127.0.0.1:5643/midas_auth_t1. La garde précède toute SQL. Ne pas exposer backend.serviceKey au navigateur.
2. `callCookieX` = même implémentation `page.evaluate(fetch)` que le `call` existant, liée au contexte Auth réel X; A et B doivent rester simultanément authentifiés séparément pour la barrière. Pas de bascule concurrente d'une seule page. `restAuthX(resource,options)` = `backend.request(resource,{...options,token:tokenAuthX})` lié côté Node au jeton Auth X, jamais serviceKey. Ni jeton ni mot de passe dans les preuves.
3. Mode marché complet déjà livré; `fixtures.reads` du transport synthétique et `barrier.arm` existants. Le cas entrelace la **livraison de réponses**, pas une preuve de calcul CPU parallèle. L'UI, SW, logout et rendu de résultat ne sont pas certifiés par ce cas HTTP; leurs preuves T8 restent distinctes.
4. `withProfileUnavailable(userId,callback)` reste à T1 : faute réelle visible par la connexion PostgREST du serveur, bornée au profil A, restauration dans finally. Le module exige503 exact puis200 de récupération. Aucune substitution de réponse HTTP métier, aucune suppression de profil en cascade. Capacité absente => exception `PRECONDITION_NOT_READY`, aucun PASS/skip silencieux.
5. SEC-C1 exige une preuve d'injection du marqueur de build synthétique au SHA final existant; forme acceptée `midas-synthetic-service-` +32 caractères hex. Ne pas passer de secret réel ni lire `.env`. Sans injection connue dans le build existant, **précondition non satisfaite**, aucune absence de secret prétendue. Aucun build T2. Le contrôle vise ce marqueur et les références explicites, pas une certification exhaustive de toute dépendance.
6. Appeler les exports individuellement pour recueillir les preuves par cas; `securityCases(context)` les enchaîne et s'arrête au premier échec/prérequis manquant. `row.security.checks` ne reçoit PASS qu'après toutes les assertions du cas. Ne pas convertir un échec ou manque de capacité en recette acceptée.

## Dépendance T3 et limites

SEC-P4/rollback HTTP reste exclusivement la fixture du lot T3; T2 ne crée aucun trigger ni autre injecteur SQL. T1 réutilise les états/quotas/reçus observés par T3 et raccorde sa fixture visible entre connexions, avec restauration. Aucun changement de migration demandé par ce lot; toute divergence de grants constatée à l'exécution future doit revenir à T3.

**UI/API/SQL/chunks du candidat : NON EXÉCUTÉS par T2 pour ce lot.** Prochaine action externe à ce lot : release du créneau T8, raccordement T1, puis exécution locale intégrée et rapport sur le SHA final exact. Ce sont des dépendances d'intégration établies, pas un obstacle aux47 tests légers livrés. Aucun défaut produit nouveau n'est revendiqué depuis les doubles.

GitNexus impact tenté avant écriture (`securityCases`, upstream, repo T2) : cible nouvelle introuvable, risqueUNKNOWN; aucun appelant existant n'est modifié. Index ancien, pas de réindexation lourde autorisée. `detect-changes --scope staged --repo midas-t2-identity-20261012` exécuté avant commit : exit0,16 fichiers,3 symboles documentaires task_plan,0 processus, risque annoncé low. Commande/environnement/sortie dans `gitnexus-staged.json` et `.log`. L'index ne reconnaît pas les nouveaux exports : ce résultat ne certifie pas leur impact ni le candidat626/998. Aucun symbole produit édité.

D1=C, D2=A, D4=A et NIYAMA inchangés. Zéro push, déploiement, achat, ordre réel, compte tiers, secret réel, nouvelle session/listener ou opération sur un autre groupe. Transfert final et SHA réels dans la boîte canonique T2; après transfert les écritures T2 s'arrêtent.
