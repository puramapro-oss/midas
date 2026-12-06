# T1 — approbation propriétaire de deux caches BuildKit MIDAS

**PASS attribution et approbation T1. Aucune suppression exécutée. La capacité reste à confirmer après une opération coordonnée par FINAL16.**

Manifeste repris : `BUILDKIT-DU-20261020T225503Z.jsonl`, SHA256 `697454d7b8756090acf033db7d15be5ae23066b20a824de1f7c9c2f5ba334ec0`, 344 entrées. LOCKS consultés ; mission T08 inventaire terminée, aucun périmètre tiers repris. Dernier relevé retenu : **2026-10-20T23:09:20.591414Z**, soit le 21 octobre en heure de Paris.

## Liste approuvée, strictement exhaustive

| Ordre | ID BuildKit complet | Taille exacte Docker | Approbation propriétaire |
|---|---|---:|---|
| 1 | `mpx8npiizo4su8nn52y2t3g0e` | **391 286 784 octets** | **J'approuve, en tant que T1 MIDAS, la suppression ciblée de ce seul cache de build terminé**, sous les conditions ci-dessous. |
| 2 | `ryht6aldobynew1x4x4yvhfy7` | **141 385 728 octets** | **J'approuve, en tant que T1 MIDAS, la suppression ciblée de ce seul cache de copie des sources**, après retrait du premier ID et vérification qu'il n'a aucun autre enfant. |

Cette approbation concerne deux snapshots de cache régénérables. Elle n'autorise aucune suppression d'image, de release, de source Git, de conteneur, de volume, de sauvegarde ou de secret. Elle est transmise à FINAL16 pour coordination de l'exécution ; cette mission T1 reste en lecture seule sur OVH.

## Preuves d'appartenance et d'inutilité pour les opérations prévues

1. Le build historique `5vu7x1npl7vj0xavrp72unrnj` est **completed, 30/30 étapes**, contexte exclusivement `/opt/purama/apps/midas/releases/ec8f1526d9c0a4673dc6836bd8135b24aa3348c3`, du 20:57:33.952087626Z au 20:58:45.333079077Z. La description du premier cache porte le marqueur MIDAS `/run/secrets/midas_env` ; aucune valeur de secret n'est collectée.
2. Les dates de création des deux caches tombent dans les intervalles exacts des étapes correspondantes de ce build. Le second cache a la même empreinte de description que l'étape `COPY source/`. Il est le parent direct du premier, qui est son **unique enfant** dans les 344 entrées. Le premier n'a aucun enfant. Chacun a un seul usage. Preuves : `candidate-provenance.json`, `fresh-metadata.json`, `final-metadata.json`.
3. Tous deux sont `regular`, **Shared=false, InUse=false, Reclaimable=true**, inchangés entre les deux inventaires. Les tailles proviennent des entiers de l'API Docker `/system/df`, pas des arrondis MB de l'interface. Le premier est mutable : toute nouvelle utilisation ou mutation invalide l'approbation.
4. Le candidat déjà construit est conservé sous l'ID immuable **`sha256:8a67b8de49baab1887cb7d0b58ca2bf14f1f7d7e98e577e982a61bf6e67c524c`**, avec le label et tag `ec8f152…`. Les images de production `a348a758…` et de repli historique `e1a3692d…` sont également conservées. Les tests/build/smoke du candidat sont déjà certifiés : **130 preuves et 39 fichiers produit reverifiés par empreinte**, sans rejouer les tests. Ces caches ne sont pas nécessaires au démarrage des images conservées.
5. Les **3 402 fichiers sources et 277 fichiers de packages** de la release `ec8f152…` existent toujours sur OVH et leurs empreintes correspondent au manifeste certifié. Git, lockfiles, sources, paquets et image restent intacts. Le cache de copie des sources ne contient donc pas la seule copie des sources. Une future reconstruction volontaire d'`ec8f152…` régénérerait ces deux caches ; cette reconstruction n'est requise par aucune validation ou livraison actuellement prévue.
6. Le build restant est celui du repli **`5cad23907f92c1321b2aedb5781a5c4fb79f830f`**. Deux fichiers inclus dans `COPY source/`, `src/app/api/stripe/checkout/route.ts` et `src/lib/trading/strategy-validation.ts`, ont des empreintes différentes ; ils ne sont pas exclus par `Dockerfile.dockerignore`. Ce COPY, puis son RUN, ne peuvent réutiliser ces deux résultats du candidat `ec8f152…`. C'est une déduction du diff exact et des [règles d'invalidation Docker](https://docs.docker.com/build/cache/invalidation/), conservée dans `source-comparison.json`. Les caches communs nécessaires avant cette étape sont préservés.

`Shared=false` seul ne prouve pas la propriété d'une application. L'approbation repose sur l'ensemble historique/contexte/étapes/empreintes/relations/usage ci-dessus. Docker distingue également un cache mutable et un stockage partagé avec une autre ressource : [documentation `buildx du`](https://docs.docker.com/reference/cli/docker/buildx/du/). Aucun cache générique n'est attribué à MIDAS sur sa seule description.

## Caches explicitement protégés

**342 entrées exclues** : 190 partagées, 5 privées déjà réservées au repli, 3 ancêtres privés communs et 144 d'appartenance ou d'inutilité non prouvée. Les décisions de chaque ID, avec taille exacte, sont dans `approval.json`.

Les **sept IDs réservés** restent protégés, dont deux déjà comptés parmi les partagés : `slvnm7zj8gapet5t7l5khf43j`, `gi4cif7gztsjbs6oleskpk6ym`, `zl44g2y2eeg5a54s77e2o0mfu`, `kjzw2k7ubk9p47whai06xzllh`, `vrzwo4ye782hngy4gy58y8de4`, `o3wzxa0g7jki38ernqafwypct`, `1snir942k7acg5b9dc4m16dtk`.

L'ancêtre commun **`mwuexwmbs1tozayp9eu64qja1`**, ses ancêtres, les caches npm/node_modules, les images de base et les entrées des autres applications ne sont pas libérés. Supprimer le second ID ne doit pas entraîner de demande récursive de suppression de ses parents.

## Capacité et extension éventuelle

| Mesure | Octets |
|---|---:|
| Disponibles au relevé | 10 601 918 464 |
| Seuil requis inchangé | 10 970 698 665 |
| **Manque actuel exact** | **368 780 201** |
| Somme des deux tailles Docker approuvées | **532 672 512** |
| Disponible projeté si cette somme est récupérée | 11 134 590 976 |
| Marge projetée au-dessus du seuil | **163 892 311** |

La capacité approuvée est **suffisante sur projection** ; aucune extension n'est nécessaire si le gain est confirmé. Le gain physique réel n'a pas été mesuré : zéro octet supprimé par T1. Après suppression coordonnée, FINAL16 doit vérifier `df -B1 / >= 10 970 698 665`. Si le gain réel est insuffisant, l'extension utile minimale sera exactement `10 970 698 665 - disponible_après`, sans diminuer la réserve de 8 Gio. Sans aucune suppression, elle serait d'au moins **368 780 201 octets utilisables** au présent relevé ; aucun achat ni changement d'offre n'est lancé.

## Conditions d'exécution pour FINAL16

- Obtenir sa fenêtre d'exécution, vérifier les LOCKS et l'absence de build/maintenance concurrente.
- Revalider pour les deux IDs : identité complète, parent/enfants, taille, empreinte de description, dates d'usage, compteur, `Shared=false`, `InUse=false`, `Reclaimable=true`, images protégées et services inchangés. Arrêter si une condition a évolué.
- Cibler uniquement le premier ID, puis le second après contrôle de ses enfants. Aucun filtre global, par âge, par description, ni suppression des ancêtres. Les sélections **en lecture seule** `docker buildx du --filter id=<ID> --format '{{json .}}'` ont retourné exactement un ID chacune. Leurs flags sont vérifiés dans le JSON, pas déduits d'un filtre booléen.
- Particularité constatée sur Buildx 0.30.1 : les essais `shared=false` et `inuse=false` ne sélectionnent pas ces entrées ; `private` sans valeur est rejeté. Ne pas réutiliser ces combinaisons comme preuve de sécurité. `filter-matrix.json` conserve les résultats ; aucune commande de suppression n'a été essayée.
- Après une suppression autorisée : mesurer le gain réel, conserver les autres caches/images/volumes, comparer les quatre services et protections, puis réévaluer le budget. Cette approbation ne lance ni build ni déploiement.

Validations locales nouvelles : **11 contrôles PASS** du validateur d'approbation, dont dix refus de dérive (partagé, en usage, taille/usage/description modifiés, nouvel enfant, image/service modifié, record absent, build concurrent). Aucun test MIDAS déjà validé n'a été rejoué. Les autres services, volumes, sauvegardes et secrets restent inchangés ; les quatre services MIDAS sont healthy avec LIVE=false, D2=A et NIYAMA=DENIED.
