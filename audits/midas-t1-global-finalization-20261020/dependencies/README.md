# T1 — dépendances réservées et contrats consommés

Contrôle du 20 octobre 2026, après la preuve T1 `5a90f12cdb4f2af516866181d1965a2f7b6fd791`.
Écritures limitées à ce dossier et au harnais T1
`src/lib/agents/sentiment-source-boundary.test.ts`, après extension explicite
de la sous-tâche. Aucun fichier produit, worktree propriétaire, service,
compte, secret, consentement ou protection financière modifié.

## Delta réel

| Composant / propriétaire | Dernier état vérifié | Résultat |
| --- | --- | --- |
| MIDAS T06 supervision | `00d6c827f5de94a3dd3cc85afb37fb963296b055`, produit `fea032ca649b403aa8ccc255fbdbfd2c5c143558`, worktree propre | Inchangé ; deux défauts précédents toujours applicables. Proposition T1 isolée prête, aucune adoption présumée |
| MIDAS T07 interface | `c257d3d31cf6a42bca4c5208cb037b3f7517a8d4`, propre | Livraison locale seulement ; build/navigateur affectés non prouvés par son rapport, aucun nouvel ACK d'intégration |
| MIDAS T08 clients | `02db0c108d078a4483a9814e8f9bb3fb21e99c82`, produit `a73dbb056fc66b10fc1f6ee0643aceef913e04d2`, propre | Livraison locale ; migration ledger, Stripe réel et intégration VAJRA/IAO non qualifiés |
| FINAL16 T03 IAO/KARTA | `3941b7ef984d7f016034df68ade46d1e8130c6b2`, propre | Adaptateur livré mais absent du canon consommé |
| FINAL16 T04 SMARANA | `3e495cdc112e1e22b7867add74dba2bd94e41ea0`, propre | Validation/signal/timeout livrés localement ; intégration canonique réservée T16 |
| IAO canonique | `108291708a3d6858d26519704eb793d29b67cee6`, 17 chemins non committés | Inchangé ; travail tiers préservé |
| SMARANA canonique | `ee62f1b67c54aa1e72a1ded618b42c4423ffddec`, 7 chemins non committés | Inchangé ; travail tiers préservé |
| FINAL16 déploiement | Ancien ACK limité à `f630067`, fenêtre 15:36–17:06 UTC | Aucun nouvel ACK trouvé pour les nouveaux correctifs ; ne pas réutiliser l'ancien accord |

Preuves : `owners-current.json`, `coordination-receipts.json`,
`consumed-contracts.json`, `owner-documents.json`.
455 fichiers documentaires dans les boîtes explicitement listées ont été
inventoriés par date et empreinte : aucun nouveau reçu propriétaire depuis le
commit de preuve précédent. Les append T1 ne sont pas des ACK propriétaires.
Cette recherche ne prétend pas inspecter des messages hors de ces boîtes.

Les réservations T06, T07 et T08 conservent leur responsabilité malgré
`DONE_LOCAL`/`LIBÉRÉ` : aucun transfert d'intégration ou droit de modifier leurs
worktrees n'a été inventé. Le claim MIDAS T04 world-intelligence réserve
`src/lib/intelligence/world/**` et exclut explicitement `src/lib/agents/**`.
Les anciens transferts T1/T6 autorisent le correctif du seul harnais T1.

## Six agents et IAO/SMARANA

Les six fichiers d'agents, le coordinateur, le bus et l'adaptateur IA sont
identiques au produit déployé `f630067` ; aucun test validé inchangé n'a été
répété. Le coordinateur compose cinq observations (technical, sentiment,
onchain, calendar, pattern), puis le contrôle risk indépendant. Il restitue
toujours HOLD et des paramètres actionnables nuls sous D2=A.

Le bus opérationnel hérité a une autre liste de rôles ; il ne constitue pas
la preuve de dix agents d'analyse ni un remplacement des six agents demandés.
Les dernières observations OVH sont à lire dans l'audit T1 principal ; cette
sous-tâche n'a effectué aucun SSH ni appel fournisseur.

Le paquet effectivement consommé `vendor/purama-smarana-0.1.0.tgz` conserve
l'empreinte `7753de5ffba994ee028a4a077c8c42950b041774a10dd9726e58d2ec63c1cfec`.
Son contrat `AskOptions` ne transmet pas de signal d'annulation ni de preuve
de consentement mémoire ; `AskResult` ne prouve pas une fin complète/refus
modèle. Le client `ask` de ce paquet utilise le fournisseur Anthropic, pas
un moteur d'inférence open source personnel. D'autres contrats AKASHA existent
dans l'archive ; leur présence ne démontre pas leur raccordement à `ask`.

L'adaptateur MIDAS refuse donc le `userId` personnel tant que le consentement
mémoire n'est pas gouverné par le port consommé, conserve
`completionVerified=false` et ne revendique qu'un timeout d'attente locale.
Aucun retrait d'identité, SDK direct, nouveau moteur, abonnement, modèle lourd
ou contournement de budget n'a été ajouté. **Intégration réelle IA personnelle :
BLOCKED**, dépendance canonique/runtime à livrer par les propriétaires.

## Défaut de test T1 corrigé

Le test `sentiment-source-boundary.test.ts` fixait la publication fictive au
10 octobre, tout en utilisant l'horloge réelle. Le 20 octobre, le filtre
produit de sept jours rejetait légitimement l'article. La lecture
`observations[0].url` échouait ; ce n'était pas une erreur du filtre produit.

- Reproduction Node 24 : 1 FAIL, `sentiment-boundary-red.log`.
- Correction : horloge `Date` entièrement simulée et restaurée par le
  `TestContext`, sans changer la durée de fraîcheur.
- Même cas après correction : 1 PASS, `sentiment-boundary-green.log`.
- Assertions ajoutées : à sept jours la source est admise ; à sept jours
  plus une milliseconde elle est indisponible et n'appelle pas le modèle.
- ESLint du test et des deux fichiers de proposition : PASS, `lint.log`.

Le test est hermétique : sources et modèle fictifs, fetch interdit.
Il ferme la cause de l'échec cité par T07/T08 sur ce fichier ; leurs suites
entières et leurs autres échecs ne sont pas déclarés revalidés.

## Proposition T06 non intégrée

Le blob propriétaire a été comparé au commit exact avant lecture ; il est
identique à celui des deux échecs T1 déjà documentés. Ces échecs n'ont pas
été rejoués.

`T06-proposal.patch` propose seulement deux changements :

1. Une date postérieure à l'horodatage d'observation du snapshot retourne un
   âge inconnu, au lieu d'un âge artificiel de zéro. Cela protège les
   agents, cotations et preuves de sauvegarde/restauration.
2. Un plan de reprise non financière exige `financial === false`.
   Un champ absent, null, numérique, textuel ou true est exclu.

La copie `supervision-core.proposed.mjs` est un artefact d'audit uniquement,
sans import par le produit MIDAS. `T06-proposal.test.mjs` teste les deux
frontières modifiées : **2 PASS**, `T06-proposal-green.log`. Aucune reprise,
notification, commande, restauration ou transaction n'a été exécutée.
Le résultat n'est pas un PASS du module propriétaire encore inchangé.

GitNexus a été appelé avant édition du test et des fonctions copiées :
`UNKNOWN` sur la fonction anonyme et sur les fonctions T06 absentes de l'index.
La requête fichier ne trouve aucun appelant mais ne prouve pas leur absence.
La revue directe identifie `ageMs` appelé par `evaluateAgents`,
`evaluateProviders`, `evaluateBackups` ; `retryPlan` par
`buildSupervisionSnapshot`. Impact réel borné à un test et à une proposition
non consommée ; risque exhaustif toujours UNKNOWN. Aucun index partagé
réécrit. Voir `impact-before-edits.json` et `impact-sentiment-resolved.json`.

## Suite autorisée

Les demandes exactes sont dans `OWNER-REQUESTS.md`. T1 peut transmettre le
patch au propriétaire et préparer la fenêtre unique autour d'un candidat
figé. Une réponse propriétaire, un commit adopté et la qualification de
ses consommateurs sont nécessaires avant intégration T06.

**Bilan de cette sous-tâche :**

- PASS : reprise des références, comparaison des contrats, correction du
  harnais T1, deux tests isolés de la proposition T06.
- FAIL propriétaire inchangé : deux invariants T06 déjà reproduits.
- BLOCKED : adoption T06, ports IAO/SMARANA intégrés, raccordements T07/T08,
  nouvel ACK de déploiement. Aucune activation financière déduite.
- Tests nouvellement exécutés : 1 FAIL de reproduction, puis **3 PASS sur
  trois cas distincts** ; pas de répétition ni addition des suites antérieures.
