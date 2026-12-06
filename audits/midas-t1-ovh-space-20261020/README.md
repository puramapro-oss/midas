# MIDAS T1 — espace OVH et image SL/TP, 20 octobre 2026

**PASS nettoyage ciblé et build OVH. Déploiement coordonné et trading BLOCKED.**
Dernière lecture du runtime : **2026-10-20T15:03:46Z**.

- Reprise exacte des preuves `316a070`, candidat technique **`f630067fcbf7a4e51aa8a111da992094e26216e5`**.
- Image construite : `sha256:a348a758059fd5825c6bc58ca87981372a515cd29b74afb04ceb710f0c1ca91f`.
- Production inchangée : **`813580358398ad2aea348d655d3ad9e9401e8010`**.
- Image de rollback conservée : `sha256:e1a3692d273bf3c9e71f6c27ed872e37ac217c612453d62f3eb39b8d2fa0f5c2`.
- Aucun déploiement, migration, approbation financière, ordre réel ou démo.

## Espace réel et nettoyage

`inventory.json` contient les sorties réelles de `df -h`, `df -B1` et `du -h`.
Avant nettoyage : `/dev/sda1`, 193G, 185G utilisés, 7.9G disponibles, 96 %.
Valeur exacte du relevé initial : **8 389 722 112 octets libres**.
MIDAS total : 11G, dont releases 5.7G, staging 5.0G, sauvegardes 27M.
Ces tailles ne signifient pas que les releases ou sauvegardes sont supprimables.

L'inventaire élargi a identifié des dépendances copiées dans les anciennes
releases staging MIDAS. Le précédent examen des seuls caches BuildKit ne
couvrait pas cette cible. Aucun cache Docker partagé n'a été supprimé.

Suppression exacte, autorisée par la priorité OVH :

- **18 dossiers `node_modules`** : trois paquets par release dans six anciennes
  releases MIDAS staging (`4979d36`, `a7af88b`, `e8b3eff`, `b6b6322`, `a393aac`,
  `65038e2`). Aucun paquet source canonique PURAMA n'a été modifié.
- **Deux archives de transport temporaires** dans `/tmp`, de `3520edb` et
  `430f8c3`. Leurs SHA256 sont identiques aux sorties reproductibles de
  `git archive`, et leurs 5 330 fichiers sont identiques aux sources conservées
  sur OVH. Ni sauvegarde ni exemplaire unique n'a été supprimé.

Vérifications avant suppression :

- LOCKS, propriété T1, commits ancêtres du candidat et certifications historiques ;
- lockfiles présents, cohérents, versions/résolutions/intégrités disponibles ;
- images certifiées présentes, aucun montage de conteneur même arrêté sur les
  cibles, aucune référence de processus ou de fichier ouvert ;
- chemins réels, absence de lien symbolique sur les cibles, propriétaire attendu ;
- test à blanc PASS avant le même script en mode `--apply` ;
- sources/configurations/preuves conservées : **16 487 fichiers comparés** ;
- identifiants/états des conteneurs, images et volumes identiques avant/après.

Le staging était déjà arrêté au relevé ; il n'a été ni démarré, ni reconfiguré.
Ses images, sources, configurations et données restent présentes. Aucune
réinstallation des dépendances nettoyées n'a été effectuée.

| Mesure | Octets |
| --- | ---: |
| Libre juste avant suppression | 8 389 578 752 |
| Libre juste après suppression | 9 548 828 672 |
| **Gain mesuré** | **1 159 249 920** |
| Libre après build et dernières vérifications | **7 248 252 928** |

Le gain est **1,159 Go / 1,080 Gio**. Le build suivant consomme de l'espace :
ne pas présenter le gain de nettoyage comme le solde final du disque.
Dernier `df -h` : 193G, 186G utilisés, **6.8G libres**, 97 %.

Les autres archives temporaires, tous les logs/preuves, sources, sauvegardes,
secrets, bases, volumes et caches non attribués sont conservés.

Un défaut du nouvel inventaire a initialement additionné des tailles BuildKit
textuelles : `TypeError`, sans écriture distante. Le rapport conserve cette
sortie dans `inventory-before.json`. La correction préserve les unités textuelles ;
le second inventaire est complet et a précédé toute suppression.

## Build OVH et contrôles de l'image

Le mandat utilisateur autorise explicitement nettoyage puis build. Une
notification a été ajoutée aux registres T1/FINAL16 T08 avant construction.
Absence de processus de maintenance/build concurrent détecté, 8 CPU, mémoire
disponible 21 064 404 992 octets et charge faible. Aucun ACK de déploiement reçu ;
le build seul ne vaut pas cet accord.

Source transférée par flux `git archive` du commit immuable, sans grosse archive
locale sous pression disque. **2 933 fichiers source + 277 fichiers de paquets**
comparés par SHA256. Les paquets sont les snapshots déjà présents dans la
release de production, sans import du travail actuel d'autres agents.

Construction **PASS en 106 secondes**, secret fourni exclusivement par montage
BuildKit existant ; journal privé sur OVH, aucune valeur retransmise. Seuil
8 Gio vérifié avant construction, arrêt programmé sous 5 Gio pendant. Le solde
final est resté supérieur à 5 Gio. Aucun seuil n'a été abaissé.
Le coffre, les conteneurs et les volumes sont identiques avant/après.

Après build :

- contrôle hors réseau dans un seul conteneur de test jetable MIDAS, non-root,
  lecture seule, capacités retirées, CPU/mémoire limités ;
- six scripts de l'image présents et syntaxiquement valides, BUILD_ID présent,
  `LIVE_TRADING_ENABLED=false` ;
- Compose candidat et rollback `config --quiet` PASS, quatre services présents ;
- syntaxe du script rollback PASS, ancienne image exacte disponible ;
- HTTPS `/login` HTTP200 avec vérification TLS ;
- dernière sauvegarde `20261020T031113Z` : cinq fichiers chiffrés,
  empreintes valides. Ce contrôle ne remplace pas une restauration fraîche.

Preuves : `stage-release.jsonl`, `release-manifest.json`,
`build-result.jsonl`, `image-verification.json`.

## Tests réutilisés et limites

Pas de nouveau défaut produit ni modification de symbole applicatif.
Les **249 tests** du catalogue/SLTP et **44 tests** isolés du lot suivant sont
réutilisés, sans les relancer ni les recompter comme tests nouveaux.
**63 + 36 empreintes de preuves et 19 empreintes de sources** revérifiées ;
`proof-reuse.json`. Syntaxe des nouveaux scripts Python et `git diff --check` PASS.

Les nouveaux contrôles sont opérationnels : inventaire, nettoyage à blanc,
nettoyage exact, transfert vérifié, build, image hors réseau, Compose et santé.
Ils ne démontrent ni exécution financière ni endurance 24 h.

`runtime-before.json` et `runtime-after.json` :

- quatre services production healthy, toujours image8135803 ;
- token MetaApi chargé identique au coffre ; rotation précédente conservée ;
- LIVEfalse, D2A=A, NIYAMA=DENIED, arrêts global et personnel actifs ;
- consentements Kraken/MetaApi toujours pending, mêmes dates, version et source,
  non révoqués, sans référence d'approbation ; trois acceptations légales ;
- zéro intention et zéro position MIDAS ; données de contrôle identiques.

La preuve HTTP200 authentification/calculateMargin depuis le processus réel
reste celle de `audits/midas-t1-metaapi-catalog-20261020/active-token-provider.json`.
Elle n'est ni répétée ni présentée comme une preuve de `/trade`.

## Déploiement coordonné et rollback préparés

Le manque de 200 Mo **n'est plus le blocage de ce build**, désormais terminé.
Ne pas demander un nouveau nettoyage ou reconstruire la même image pour déployer.
Un futur nouveau build devra de nouveau satisfaire 8 Gio.

Le plan canonique reste [PROTECTION-DEPLOYMENT-PLAN.md](../../deploy/ovh/PROTECTION-DEPLOYMENT-PLAN.md).
Le candidat et ses deux images sont désormais épinglés ci-dessus.
Après ACK du responsable infrastructure FINAL16 T08/coordinateur :

1. Relire LOCKS, fenêtre, disque, santé et protections. Produire une sauvegarde
   chiffrée fraîche et vérifier copie hors hôte/déchiffrement avec la procédure
   existante. Ne pas restaurer les données en production pour ce contrôle.
2. Appliquer uniquement la migration préparée
   `20261020140000_live_approval_existing_consent.sql`, après revue et dans une
   transaction. Aucun appel d'approbation, aucune modification de consentement.
3. Faire pointer la configuration de déploiement vers le candidat vérifié avec
   les scripts T1 existants ; ne remplacer ni token ni coffre complet.
   Recréer seulement `app watchdog live-worker analysis-worker`, projet
   `purama-midas`, `up -d --no-build --no-deps --force-recreate`.
4. Revalider santé, version, préflight, HTTPS, refus d'exécution non autorisée,
   consentements/arrêts/plafonds et absence de changement des conteneurs tiers.
5. Si un contrôle échoue, revenir seulement à l'image8135803 avec les quatre
   services, sans restauration de dump. Conserver le nouveau token et la
   fonction SQL durcie ; ne pas réintroduire l'ancien UPSERT permissif.

Le rollback est **préparé et vérifié statiquement**, pas exécuté. Aucun
déploiement partagé ni redémarrage de dépendance n'a eu lieu.

## Blocages restant hors du nettoyage/build

| Sujet | État exact | Prochaine action |
| --- | --- | --- |
| Fenêtre OVH | BLOCKED : aucun ACK dans le canal consulté | Responsable FINAL16 T08/coordinateur confirme le créneau des quatre services |
| SL/TP et approbation corrigée en production | BLOCKED : image construite, pas déployée | Exécuter le plan coordonné puis les contrôles affectés |
| Ancien RPC d'approbation | FAIL connu dans la release active ; correction isolée PASS | Déployer la migration avant toute future approbation |
| Démo Vantage distincte | BLOCKED : `runtime/metaapi-demo.env` absent au contrôle final | Titulaire rend accessible un compte MT4 démo existant distinct via le canal privé ; aucune nouvelle clé créée |
| Qualification d'ordres démo | NON EXÉCUTÉE / BLOCKED | Après identité démo prouvée, suivre le parcours préparé, sans réutiliser le réel |
| Consentements | Vérification PASS ; approbation BLOCKED | Mandat et décision financière réels, puis opérateur `service_role` après qualification |
| Six agents / autonomie globale | BLOCKED selon les preuves existantes | Runtime IAO/SMARANA autorisé et couverture des sources à qualifier ; aucun nouveau PASS d'inférence revendiqué |
| Trading Kraken | BLOCKED, protection atomique non qualifiée | Garder le refus d'ouverture existant |
| Trading réel | BLOCKED | Qualification complète puis autorisation financière distincte et paramètres explicites |

Les contrats `DECISIONS-TISSMA.md` de MIDAS conservent D2=A. Le rôle propriétaire
Google ou super-admin ne prouve pas un mandat financier nominatif. Aucun tel
mandat par compte n'a été trouvé dans les sources examinées. Ne pas inventer un
responsable désigné, une référence ou une approbation.

Procédures existantes, sans doublon :
[démo MT4](../../deploy/ovh/METAAPI-DEMO-QUALIFICATION.md),
[approbation financière](../../deploy/ovh/FINANCIAL-APPROVAL.md).
Aucun secret, consentement ou plafond à recréer.
