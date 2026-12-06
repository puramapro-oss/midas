# T6 — vérification indépendante des corrections C01/C02 déjà écrites par T1

Date UTC : 2026-10-13T23:41:09.267735+00:00. `ACK_OWNER=YES_QA_ONLY`, `PRODUCT_AUTHOR=T1_ONLY`, `STATUS=LOCAL_ROUTE_MOCK_REGRESSIONS_GREEN`, `TRANSFERT_T1=YES_EVIDENCE_ONLY`, `WRITES_STOPPED=YES_AFTER_HANDOFF`.

## Décision propriétaire et intrants

T1.md, section du 13 octobre 2026 à23:36UTC, indique explicitement que C01/C02 sont déjà corrigés et demande les trois probes routes sur snapshots. Directive conservée dans `T1-owner-directive.md`, empreinte du document complet dans `coordination-fingerprints.json`. **Aucun correctif concurrent produit par T6.** Le fichier `observed-T1-C01-C02.patch` est la représentation exacte des deux corrections T1 entre l'ancien snapshot rouge et le snapshot courant ; **ne pas le réappliquer au candidat courant**.

Base HEAD T1 : `998299f5281983dd3bdddce44a983eabb6bbf4c1`. Les corrections sont dans le **WIP T1**, pas dans les blobs de ce SHA. Aucun nouveau SHA intégré n'est inventé. Snapshot courant : 2026-10-13T23:38:49.482845+00:00 à 2026-10-13T23:38:49.588942+00:00, neuf fichiers, zéro dérive pendant la capture et au contrôle final. `source-manifest.json` contient tous les SHA256, tailles et entrées index ; `snapshot/` contient les octets testés. HEAD T6 conservé : `9cf7b1d5c349b2d8b1dc2da6463c01bdb217bded`.

| Cible / SHA256 | Ancien blob rouge (préimage) | Blob T1 courant testé (postimage) |
|---|---|---|
| `src/lib/agents/request-lifetime.ts` | `9b86f3655771f46e9e72fc72ff1f7e1dbddd43ff0b308a7f0caf882d14431ac4` | `1539e905fbf00840a34791b9a470ab73baf0894948949bab7ad812007fe26852` |
| `src/lib/agents/public-observation.ts` | `430bea631460ca3c4a91d775ffe34ec13c6c79a7f75ca3e623fd8efa180169ed` | `11af4b9aa8415001f315724899688e6fce2a3362f7d3a09ac342fb7a39d960f6` |

Patch observé SHA256 : `5bb48f5310d9c6a38b9e863276fd490ed9f8e484b525a6d3a7b3164363bfa484`. `git apply --check` puis application uniquement sur deux copies dans `patch-replay/` : exit0, postimages identiques aux deux hashes courants. Commandes et résultats dans `observed-patch-verification.json`. Aucune application sur produit T1/T6, aucun index modifié.

## Revue du delta et trois régressions

- C01 : `dispose()` appelle désormais `interrupt('AGENTS_CANCELLED')` avant retrait du timer/listener. Les branches en attente sont fermées et aucun nouveau `run` ne démarre après la réponse terminale. La réponse reste503 / `AGENT_BUS_WRITE_UNCONFIRMED` / publication inconnue. La trace montre que le SET DeFi déjà lancé finit encore après réponse : ce correctif ne prétend pas annuler une écriture distante en cours.
- C02 : la projection refuse `availability` incompatible, `error`/`unavailable_reason` non nuls, et une direction contradictoire avec le score. Elle reprend le contrôle de cohérence du scoring (bande neutre existante0,15), sans ajout de poids ni extension/retrait de la whitelist macro/DeFi. `scoring.ts`, `agent-bus.ts` et la route `run` sont strictement identiques aux blobs rouges.

Le même `probe.mjs` est copié **octet pour octet**, SHA256 `176ec8dc4f4b6c728e18d11cf85bddc8bd641d15a59d8f7c37695adab2982fa6`. Il exécute route, projection, lifetime, scoring et bus réels du snapshot avec auth, agents et Redis SYNTHÉTIQUES. Seuls les deux fichiers corrigés changent parmi les cinq modules chargés. Les tests unitaires T1 adjacents sont capturés pour provenance, pas rejoués ; aucun chiffre141PASS de T1 n'est revendiqué comme exécution T6.

| Protection attendue | Rouge conservé,23:19:46UTC | Vert courant,23:39:02UTC |
|---|---|---|
| C01 : aucun nouveau LPUSH après503 puis abort/libération d'une branche | 1 publication tardive, FAIL | 0 publication tardive, PASS local mock |
| C02 : `available=true` / `availability=unavailable` ne publie pas | 1 signal relu, FAIL | 0 signal relu, PASS local mock |
| C02 : neutral / score+0,4 ne publie pas | 1 signal relu, FAIL | 0 signal relu, PASS local mock |

Attendu0 dans les trois cas. Ancien rouge : `/Users/matissdornier/purama/midas/.worktrees/midas-t6-agents-20261012/audits/midas-t6-20261012/consumer-followup-20261014/probe-results.json`, hashes de la preuve dans `red-proof-reference.json`. **Rouge non rejoué**, car preuves et intrants conservés ; seuls les deux blobs changés motivent la nouvelle exécution verte. Comparaison automatique des identifiants, oracles, runtime et cinq sources : `red-green-comparison.json`.

Commande exacte (une exécution verte) :

```text
/private/tmp/midas-t1-node24-20261012.NRxe8k/node-v24.21.0-darwin-arm64/bin/node /Users/matissdornier/purama/midas/.worktrees/midas-t6-agents-20261012/audits/midas-t6-20261012/consumer-c01-c02-verification-20261014/probe.mjs
```

Nodev24.21.0, TypeScript5.9.3, exit0, **3 PASS locaux / 0 FAIL / 0 erreur de harnais**. Journal `probe.log`, détails et traces `probe-results.json`, commande/runtime/horodatages `execution.json`. Environnement enfant limité à PATH/TMPDIR/LANG ; aucun `.env` ni secret chargé. Imports non mockés refusés ; fetch interdit. Délai local interne92.33ms ; mur processus236.90ms. Fournisseur non exécuté (`provider_ms=null`, zéro appel). Restitution non instrumentée séparément ; aucun chiffre fournisseur/UI déduit.

## Préservation, transmission et limites

`preservation-before.json` / `preservation-after.json` : **223 fichiers préexistants inchangés**, y compris anciennes preuves,76entrées indexées et anciens produits transférés. Diff indexé SHA256 `c610cad106761eb7f2b8eb0cdaf7bd28e052c397dbdb834494a75e77e56557ed`. Aucun nouveau chemin hors ce dossier QA dans T6. Aucun fichier candidat, produit partagé, configuration, `BATON.md` ou `task_plan.md` modifié ; la continuité est publiée uniquement dans le handoff T6 autorisé. Les neuf intrants T1 sont toujours identiques au dernier contrôle ; cela ne prétend pas figer le reste de son assemblage en cours.

Ces résultats ferment **les trois reproductions locales C01/C02** sur les hashes ci-dessus. Aucun autre bug nouveau observé dans ce delta. Pas de gate globale, Next middleware, navigateur, Auth/RLS, mémoire réelle, Redis réel, fournisseur/modèle, calibration ni annulation distante prouvés. Aucun test lourd, nouvelle session, achat, secret, ordre ou déploiement. D2=A maintenu.

T1 reste seul intégrateur : conserver ces deux corrections, associer les preuves au prochain SHA effectivement committé si leurs hashes sont inchangés ; tout changement ultérieur invalide les cas concernés. La recette indépendante et les gates intégrées suivent l'allocation T1/T8. Aucun blocage externe pour cette vérification locale ; SHA candidat final et validation intégrée restent en attente chez T1. Pas de commit T6 ni d'ACK final T1/T8 inféré de la transmission documentaire.
