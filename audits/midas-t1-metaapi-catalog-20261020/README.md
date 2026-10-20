# MIDAS T1 — catalogue Vantage, protections et rotation MetaApi

État final contrôlé le **20 octobre 2026 à 13:26 UTC**.

**Rotation technique PASS. Trading réel BLOCKED. Aucun ordre réel ou démo envoyé.**
Les simulations sont explicitement distinctes des lectures du compte réel.

## État des livraisons

| Élément | État prouvé |
| --- | --- |
| Produit actuellement sur OVH | `813580358398ad2aea348d655d3ad9e9401e8010`, quatre services sains |
| Correction locale SL/TP | `de9b29d756d4f35de4dc6c52f6b4268c3cf0b21e`, testée, **non déployée** |
| Correction locale noms de symboles | `7fa79e6ddbc3f6bac8bd9b33be7142df33bacfed`, testée, **non déployée** |
| Nouveau token | Installé dans le coffre et chargé par les quatre services |
| Ancien token | Sauvegardé ; non révoqué |
| LIVE / D2A / NIYAMA | `false` / `A` / `DENIED`, inchangés |
| Arrêts global et personnel | Actifs |
| Consentements Kraken et MetaApi | Deux demandes existantes `pending`, inchangées |
| Intentions / positions MIDAS | 0 / 0 au contrôle final |

Les instructions récentes autorisent la rotation technique. Cette opération
n'approuve ni les consentements ni l'exécution financière ; elle a été réalisée
avec les gardes actifs et une image inchangée. Aucun nouveau compte, token, clé,
abonnement, service, domaine ou enregistrement DNS n'a été créé.

## Catalogue complet et admissibilité observée

Le catalogue réel renvoie **382 noms**. Les **382 spécifications** ont été obtenues.
**167 instruments** ont reçu une revue de cotation. Tous les instruments actifs
en USD compatibles avec la valorisation actuelle ont été examinés ; aucun ne
reste sans cotation examinée. Les autres sont exclus par un prérequis statique.

La matrice exhaustive est `instrument-matrix.json`, sa synthèse
`catalog-summary.json`. Les observations ne sont pas simultanées : chaque prix
conserve l'heure du contrôle. Elles ne valent pas autorisation pour un prix futur.

| Cause prioritaire, catégories exclusives | Instruments |
| --- | ---: |
| Courtier : mode de trading non complet | 125 |
| Devise de risque non prise en charge par MIDAS | 91 |
| Prix périmé | 111 |
| Spread supérieur au plafond | 14 |
| Notionnel minimal supérieur au plafond | 40 |
| Prix, taille, spread et marges ayant passé le contrôle ponctuel | **1 : ETHUSD** |
| Total | **382** |

Des causes se cumulent : 121 spécifications comportent des volumes invalides
(notamment minimum nul sur des variantes désactivées), 170 instruments ne sont
pas valorisés en USD, 54 cotations examinées dépassent le notionnel et 50 le
spread. Il ne faut pas additionner ces comptes avec les catégories exclusives.
Les variantes désactivées n'ont reçu aucun volume minimum inventé.

### ETHUSD : candidat technique, pas autorisation d'ordre

Dernière lecture **depuis le conteneur MIDAS en production**, à13:22:54UTC :

| Contrôle | Mesure |
| --- | ---: |
| Volume minimal | 0,01 lot |
| Taille du contrat | 1 |
| Notionnel minimal indicatif | **23,9658 USD** |
| Spread | **10,3534 bps** |
| Âge de la cotation à sa réception | **1081 ms** |
| Marge BUY / SELL | **0,05 / 0,05 USD** |
| Marge libre suffisante | Oui, dans les deux sens |
| SL et TP déclarés par la spécification | Oui |

ETHUSD a passé trois observations de marché avant rotation ; la dernière sonde
du processus de production confirme encore authentification et marges HTTP200.
Les lectures précédentes constatent zéro position et zéro ordre ouverts chez
le fournisseur, ainsi qu'une équité supérieure au notionnel minimal.
Les soldes, identifiants et numéros de compte ne sont pas publiés.

**La marge n'est pas le montant notionnel.** Une faible marge requise ne relève
aucun plafond. Le demi-spread reste une estimation du slippage, pas une mesure
d'exécution. Les frais effectifs, le slippage, les rejets, l'exécution et le
déclenchement des protections doivent encore être qualifiés sur compte démo,
puis par un premier test réel autorisé. Aucun stop garanti n'est affirmé.

### Plafonds effectifs conservés

Minimum des plafonds serveur et des paramètres du propriétaire :

| Plafond | Valeur |
| --- | ---: |
| Notionnel par ordre | 100 USD |
| Exposition totale | 500 USD |
| Perte quotidienne | 25 USD |
| Positions simultanées | 3 |
| Levier maximal configuré | 1 |
| Âge maximal des données | 5000 ms |
| Spread maximal | 25 bps |
| Slippage maximal | 20 bps |

Le catalogue ne certifie pas à lui seul le contrôle permanent de l'exposition,
du levier, des frais ou des pertes. L'admission serveur reste obligatoire à
chaque intention. Aucun plafond ou paramètre de risque n'a été modifié.

## Défauts reproduits et corrigés localement

1. **Contrôle SL/TP manquant dans l'admission MetaApi.** Trois tests rouges
   démontraient qu'une ouverture pouvait atteindre le calcul de marge malgré
   l'absence de SL, un mode `CLOSEONLY` ou une distance minimale non respectée.
   Le connecteur transmet désormais les contraintes réelles ; l'admission
   vérifie le mode, le type d'ordre, SL/TP, la précision du tick, le sens,
   la distance et les contraintes de prix limite. Une spécification incomplète
   bloque une ouverture. Fermeture et annulation ne sont pas soumises aux
   prérequis réservés aux nouvelles ouvertures.
2. **Noms légitimes refusés.** `AT&T`, `EURUSD+`, `NAS100.r`, `USNote10Y` et `U`
   étaient rejetés par les validateurs. Les noms sont désormais préservés,
   avec validation propre à MetaApi. Fragments d'URL, chemins, contrôles,
   valeurs non textuelles et longueurs excessives restent refusés. La frontière
   Kraken reste inchangée. Cette correction n'active pas les variantes que
   le courtier déclare désactivées.
3. **Contrôleur d'audit initial trop restrictif.** Il refusait `&` et `+` avant
   même de consulter les spécifications. Le diagnostic structurel a identifié
   ces caractères ; le lecteur a été corrigé et testé. Ce défaut de l'audit
   ne concernait ni l'authentification ni les droits du token.

Les deux correctifs produit sont **encore absents de la release OVH8135803**.
Leur déploiement est bloqué par le stockage, pas par un test rouge résiduel.

## Tests et limites

| Vérification de ce lot | Résultat et preuve |
| --- | --- |
| Moteur, risque, SL/TP, reçus, annulations, partiels, reprises, symboles | **204 PASS**, `live-tests-final.log` |
| Connecteurs et transmission des contraintes | **33 PASS**, `connector-tests.log` |
| Contrôleur de catalogue, plafonds, données périmées, refus de `/trade` | **12 PASS**, `catalog-tests.log` |
| Total local distinct | **249 tests PASS** ; les exécutions intermédiaires ne sont pas additionnées |
| TypeScript / lint | PASS, journaux `typecheck*` et `lint*` |
| Build local Webpack | PASS, `build-final-webpack.log` |
| Build local Turbopack | FAIL environnement : `binding to a port / Operation not permitted`, `build.log` |
| Nouveau build OVH | NON EXÉCUTÉ : seuil de stockage non satisfait |
| Authentification et marge avec le token chargé par le processus réel | **5 HTTP200**, `active-token-provider.json` |
| Préflight après rotation | **61 PASS / PREFLIGHT_OK**, `token-reload.jsonl` |
| HTTPS après rotation | HTTP200, vérification TLS active |

Les19tests existants de rotation/rollback et25tests du dépôt sont réutilisés
depuis les lots précédents, sans les recompter. Les simulations incluent
ouvertures, fermetures, annulations, partiels, idempotence et reprises ; **aucune
simulation n'est présentée comme une transaction démo ou réelle exécutée**.

Des délais de15s ont été observés pendant l'inventaire. Les lectures concernées
ont été retentées une seule fois, sans élévation de droits ni changement de
token. Les spécifications sont finalement couvertes382/382. Aucun refus403 ou
429 n'a été observé dans les traces réussies de ce lot ; aucune limite fournisseur
n'a été contournée. Les prix périmés restent refusés.

GitNexus : impacts admission/connecteur/transport **HIGH** annoncés avant édition.
Le graphe du schéma de validation était **UNKNOWN**, complété par recherche des
appelants (`symbol-callers.txt`). Revue avant commits : six fichiers produit,
cinq processus attendus pour SL/TP ; quatre fichiers pour les symboles.
Les index privés ont été reconstruits intégralement ; aucun index partagé modifié.

## Rotation effective et retour arrière

Installation : `token-install.json`. Rechargement : `token-reload.jsonl`.

Sauvegarde réelle :
`/opt/purama/apps/midas/runtime/metaapi-rotation-5tcju79c`.

- Répertoire root0700 ; ancien token et reçu privés0600.
- Ancien et nouveau tokens authentifiés sur le même compte avant remplacement.
- Reçu vérifié contre le candidat, le compte et la région en mémoire seulement.
- Seul `METAAPI_TOKEN` remplacé atomiquement.
- Quatre services MIDAS recréés avec l'image8135803, `--no-build --no-deps`.
- Token chargé vérifié, quatre services sains, HTTPS200 et préflight61PASS.
- Risques et consentements PostgreSQL, staging et conteneurs tiers inchangés.
- `METAAPI_TRADING_PERMISSION_CONFIRMED` reste **UNSET**, sans promotion implicite.
- Aucun `/trade`, aucune révocation de clé et aucun consentement recréé.

Le rollback technique est préparé et ses contrôles ont été vérifiés.
**Le rollback réel n'a pas été exécuté**, puisque la rotation a passé les contrôles.
L'ancien token reste conservé. Avant toute restauration future, vérifier qu'il
s'agit toujours de cette rotation et qu'aucune maintenance concurrente n'est active.

Depuis le worktree T1, la restauration ciblée du coffre utilise :

```sh
ssh -o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=10 purama-ovh \
  'python3 -B - --rollback /opt/purama/apps/midas/runtime/metaapi-rotation-5tcju79c' \
  < deploy/ovh/metaapi-token-maintenance.py
```

Puis recréer uniquement `app watchdog live-worker analysis-worker` avec
`docker compose --project-name purama-midas --env-file /opt/purama/apps/midas/runtime/.env`,
le Compose de la release8135803, `up -d --no-build --no-deps --force-recreate`.
Utiliser les chemins et l'image toujours vérifiés au moment de l'action.
Recontrôler token chargé, santé, préflight et HTTPS. Ne restaurer ni dump de base
ni ancienne configuration complète ; ne relancer ni staging ni service tiers.
Le script `run-reload.py` de ce lot valide le **nouveau** candidat : il ne doit
pas être réutilisé tel quel pour une restauration de l'ancien token.

## Blocages et interventions indispensables

### Stockage / déploiement — BLOCKED

Trois caches du build MIDAS8135803 certifié ont été supprimés par identifiants
exacts, après contrôles : **695001088 octets récupérés**. Images et conteneurs
inchangés ; aucun volume, backup, secret, source ou fichier d'autre application
supprimé. Voir `storage-before.json`, `cache-clean.json`, `midas-disk-usage.tsv`.

Au contrôle final : **8391114752 octets libres**, soit7,815Gio. Il manque
**198819840 octets** pour le seuil pré-build8Gio, avant toute nouvelle variation.
Aucun autre artefact MIDAS de taille suffisante et démontré régénérable n'a été
identifié dans ce périmètre. Les releases sources et le staging sont conservés.

Intervention du responsable infrastructure : dégager une marge suffisante
sur son périmètre autorisé. T1 pourra ensuite sauvegarder, construire et déployer
les deux correctifs, vérifier le rollback et relancer les seuls contrôles affectés.
Ne pas abaisser le seuil de stockage pour masquer le blocage.

### Qualification démo / SL/TP effectifs — BLOCKED

Le compte contrôlé est réel. Le staging référence le même compte MetaTrader.
Aucun identifiant de compte démo distinct n'a été trouvé dans les configurations
MIDAS prod/staging ni dans les variables MetaApi/Vantage du coffre maître local
examiné. Cela ne prouve pas qu'aucun compte démo n'existe dans le portail du titulaire.

Intervention du titulaire : dans **Vantage → comptes de trading** et
**MetaApi → MetaTrader accounts**, désigner/rendre accessible un compte MT4
explicitement démo, distinct du réel. Réutiliser un compte existant s'il est
disponible ; garder les identifiants dans le canal sécurisé. Ne pas élargir
la portée du token de production vers le démo. Aucun secret n'est demandé dans Codex.

Ensuite seulement : ouverture protégée, SL/TP, fermeture, annulation, partiels,
rejets et reprise sur ce compte démo. Les documents fournisseur décrivent les
contraintes de [spécification](https://metaapi.cloud/docs/client/models/metatraderSymbolSpecification/)
et le [calcul de marge](https://metaapi.cloud/docs/client/restApi/api/calculateMargin/) ;
ces réponses ne prouvent pas qu'un ordre ou un stop a été exécuté.

### Approbations et activation — BLOCKED

Les deux consentements du propriétaire datent du17octobre à07:04UTC, sont à la
version courante, non révoqués et dans la fenêtre de30jours. Trois acceptations
légales existent. `approved_at=null` et aucune référence d'approbation :
**pending est ici l'état prévu, pas une erreur de synchronisation.**

Lecture PostgreSQL : `service_role` possède la permission sur le RPC
`midas.approve_live_trading_authorization` ; `authenticated` et `anon` ne l'ont pas.
Le rôle super-administrateur ne remplace pas une décision financière mandatée.

Intervention indispensable : décision financière explicite et traçable par le
responsable habilité, puis application par l'opérateur serveur via la procédure
existante `deploy/ovh/FINANCIAL-APPROVAL.md`. Ne pas fabriquer de référence.
Ne pas recréer/recocher les consentements déjà présents.

Après déploiement et qualification, l'activation et le premier ordre exigent
encore une autorisation distincte du compte, marché, sens, type et montant,
ou d'une politique d'exécution précise. D2A, NIYAMA, LIVE=false et les arrêts
restent actifs tant que ces conditions ne sont pas satisfaites.

**Aucune nouvelle clé ni nouvelle permission calculateMargin n'est demandée.**

## Preuves et reprise

Les traces `catalog-*.jsonl` conservent les seuls champs publics nécessaires,
les statuts, latences et échecs expurgés. `runtime-after.json` prouve l'état final,
les deux consentements pending, les gardes et zéro intention/position MIDAS.
Le manifesteSHA256 est constitué exclusivement de code et de preuves expurgées.

Ne pas refaire la rotation : le candidat est désormais actif. Ne pas remplacer
les382lectures déjà validées par un nouvel audit complet ; actualiser uniquement
les prix nécessaires à une future décision, les dépendances débloquées et les
tests affectés par le déploiement.

Les journaux texte ont uniquement été normalisés pour Git (fins de ligne et espaces terminaux). Les erreurs initiales et sorties utiles sont conservées.
