# Handoff final T06 vers T1 et FINAL16

Date : 2026-10-20

## Verdict

- Périmètre T06 local : `DONE_LOCAL`, `INTEGRATION_READY`.
- Version globale MIDAS : `BLOCKED`, donc pas `PRODUCTION_READY`.
- Commit produit T06 à intégrer : `c20377588963bfc31d8891913b07ded30f58e7b3`.
- Commit de preuves antérieur : `4d3f9ba1b939b63dbf772b69d03432a940dcf967`.

Le lot T06 fournit le contrat `midas.supervision.v2`, son agrégateur fail-closed, le runtime GET-only, les
schémas, les alertes bornées, la reprise injectée strictement non financière, la vérification de sauvegarde et
les tests de panne/reprise. Il n'autorise ni ordre, ni redémarrage automatique, ni mutation financière.

## Preuve finale locale

Sur le contenu produit inchangé depuis `c203775` :

- Node `24.21.0` : `37/37 PASS`, `0 FAIL`, `0 SKIP`, `0 TODO`, durée `1070.18 ms` ;
- charge : 5 000 snapshots riches en `254.52 ms`, plafond 8 secondes ;
- syntaxe des quatre modules, parse JSON, ESLint ciblé et TypeScript `--noEmit` : PASS ;
- build Next.js `16.4.1`, 184 pages : preuve conservée, fraîche par identité des sources exécutables et des
  dépendances ; depuis le commit produit `c203775`, seul `deploy/ovh/SUPERVISION-RUNBOOK.md` a changé sous
  `deploy/ovh`, sans effet sur le build ; aucun module, test, schéma, fixture, fichier sous `src`, dépendance ou
  configuration Next n'a changé depuis le build PASS ;
- perte réseau, réponse fournisseur périmée, doublon, file défaillante, circuit ouvert, crash du collecteur et
  nouveau lancement sain : PASS en simulation déterministe ;
- aucun appel fournisseur, ordre, secret, consentement, migration, push, déploiement ou redémarrage.

Commande rejouée :

```text
node --test deploy/ovh/supervision-core.test.mjs deploy/ovh/supervision-runtime.test.mjs deploy/ovh/supervision-load.test.mjs deploy/ovh/backup-verifier.test.mjs deploy/ovh/watchdog-alerts.test.mjs
```

## Intégration attendue de T1

T1 a intégré le correctif T06 antérieur `30abb26`, mais pas le contrat v2 du commit `c203775`. Son candidat
local déclaré au 20 octobre 2026 à 18:53 UTC est `95347ef7ac4adf16f4b6f54d068584077798bd13`, avec preuves
`b7d1a71c0a5369b9622365380ddb73f4912d1204`. Il ne faut créer ni second watchdog ni second superviseur.

L'intégration doit adapter le producteur atomique existant pour ajouter les seuls agrégats `orders` et
`reconciliation` décrits dans `HANDOFF-T1-V2.md`, puis prouver :

1. validation du payload par `deploy/ovh/supervision-state.schema.json` ;
2. `NOT_READY` si objet absent, date future ou donnée périmée ;
3. issue critique si `reconciliation.failedCount > 0`, sans ordre ni redémarrage ;
4. contrat T1 en lecture seule et zéro mutation ;
5. conservation de `financialActions=forbidden`, `automaticRestarts=forbidden`, `LIVE_TRADING_ENABLED=false`,
   D2=A et NIYAMA.

## Blocages externes exacts

| Blocage | Responsable de levée | Preuve actuelle | Critère de levée |
|---|---|---|---|
| Réception du contrat v2 | T1 MIDAS | candidat T1 actuel n'inclut que `30abb26` | intégration exacte de `c203775` et critères T1 ci-dessus PASS |
| Capacité avant nouvelle image | FINAL16 T08 INFRA / T01 CHEF | snapshot T1 à 18:26 UTC : 7 239 663 616 octets libres, gate 8 589 934 592, déficit 1 350 270 976 | capacité prouvée au-dessus du gate, sans suppression non autorisée |
| Fenêtre de déploiement | FINAL16 T01 CHEF | ancien ACK expiré à 17:06 UTC et ne couvre pas le candidat courant | ACK écrit bornant SHA, image/digest, migration et fenêtre UTC |
| Crash, WAL et concurrence PostgreSQL natifs | responsable du runner / FINAL16 | runner Mac SysV 32/32 ; PGlite 42 PASS mais connexion unique et `fsync=off` | runner natif isolé autorisé et gates multi-session/crash/recovery PASS |
| Endurance et reprise partagées | T1 + FINAL16 | aucune campagne réelle de 24 h ; les tests T06 sont des simulations | 24 h réelles sans restart inattendu, alertes réelles reçues, files/circuits observés et reprise documentée |
| Restauration réelle | T1 + FINAL16/DBA | vérificateur et bac fictif PASS, aucun dump réel restauré par T06 | copie autorisée restaurée dans PostgreSQL jetable, intégrité et destruction du bac prouvées |
| Certification GitNexus | propriétaire de l'index/outillage | index `purama-master` format 43, moteur disponible format 42 | moteur compatible ou index privé autorisé, `detect_changes` exploitable |

Le dernier état T1 conserve la production `f630067` saine et en lecture seule, quatre services healthy et zéro
redémarrage au relevé, mais cela ne constitue pas une endurance 24 h. La sauvegarde et le rollback T1 doivent
être rafraîchis et vérifiés dans la future fenêtre. Aucun ancien ACK ou résultat ponctuel ne doit être étendu au
nouveau candidat.

## Frontières

Les fichiers réservés de T1, les workers, Compose, coffres, clés, consentements, protections et services
partagés n'ont pas été modifiés. Ce handoff prépare l'intégration ; il ne vaut ni autorisation de déployer, ni
qualification fournisseur, ni autorisation financière.
