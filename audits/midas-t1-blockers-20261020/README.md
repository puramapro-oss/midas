# MIDAS T1 — finalisation des bloqueurs, 20 octobre 2026

**Préparation technique PASS ; déploiement, qualification démo et activation
financière BLOCKED. Aucun ordre, aucune approbation réelle.**

Dernier contrôle OVH : **2026-10-20T14:04:34Z**.
Candidat technique commité : `f630067fcbf7a4e51aa8a111da992094e26216e5`.
Release déployée inchangée : `813580358398ad2aea348d655d3ad9e9401e8010`.

## Reprise et périmètre

Reprise exacte `7b6404c3e4c4054bfe9e2d4b77fdb9852ed320fd`, branche
`codex/midas-t1-integration-20261012`, worktree T1 existant.
Les63empreintes du rapport précédent ont été vérifiées sans écart.
Les249tests et le build Webpack déjà réussis sont réutilisés ; aucune nouvelle
rotation, aucun catalogue fournisseur répété et aucun audit complet refait.

POLICY_OK au démarrage ; réservations MIDAS T1 vérifiées et prolongées seulement
sur les outils/docs/tests et la nouvelle migration. Aucun fichier produit d'un
autre agent, service partagé, staging ou volume modifié. Une demande T1 a été
ajoutée dans son message de coordination existant à FINAL16 T08 ; aucun terminal
repris et aucun ACK inventé.

## PASS / FAIL / BLOCKED

| Sujet | Résultat | Preuve et limite |
| --- | --- | --- |
| Santé et protections OVH | PASS | `runtime-current.json`, `runtime-final.json` : quatre services healthy, même image/token, LIVEfalse/D2A/NIYAMADENIED, arrêts actifs, zéro intention/position |
| Consentements existants | PASS de vérification ; approbation BLOCKED | Deux pending, dates exactes conservées, non révoqués, version courante, moins de30jours, approved_atNULL, référence absente ; trois acceptations légales |
| Correctifs SL/TP | PASS local, déploiement BLOCKED | de9b29d et 7fa79e6 déjà testés ; huit contrôles différentiels sans réseau raccordent spécification historique, risque et transport fictif |
| Précontrôle démo | PASS local, compte démo BLOCKED | Douze tests ; accès distinct exigé, aucune requête `/trade`, pas de fallback production |
| RPC d'approbation encore déployé | FAIL confirmé en copie isolée | Définition réelle identique à la migration historique ; l'UPSERT efface une révocation dans les fixtures |
| Correction du RPC | PASS isolé, migration NON APPLIQUÉE | Vingt-deux tests PostgreSQL et deux courses concurrentes ; aucun consentement réel modifié |
| Espace OVH | BLOCKED | Libre8390381568octets au dernier contrôle ; déficit199553024octets avant variations par rapport à8Gio |
| Coordination | Demande déposée, ACK BLOCKED | Canal T1/FINAL16 T08 existant ; pas de maintenance apt/dpkg/build/compose/prune détectée au relevé, absence de processus ≠ accord |
| Déploiement / rollback | Plan préparé, NON EXÉCUTÉ | Candidat et19empreintes sources fixés, quatre services seulement, sauvegarde fraîche et fenêtre requises |
| Ordres et SL/TP effectifs | NON TESTÉS / BLOCKED | Aucun compte démo accessible confirmé ; les configurations prod/staging précédemment examinées ciblent le même compte réel |

## Défaut d'approbation : preuve, correction et limites

Le RPC déployé `approve_live_trading_authorization` utilise un UPSERT, autorisant
l'insertion d'une nouvelle ligne et la remise de `revoked_at` àNULL.
`approval-red.log` confirme le même corps SQL sur OVH et reproduit le défaut
avec une ligne fictive uniquement. La transaction est annulée.

La migration `20261020140000_live_approval_existing_consent.sql` :

- exige le rôle JWT `service_role`, en plus de l'ACL ;
- verrouille la ligne existante et exige `pending` sans révocation ;
- compare exactement connexion, source, version et horodatage au dossier examiné ;
- conserve les vérifications de connexion propriétaire, fournisseur et read/trade ;
- refuse les champs nuls, un consentement expiré ou futur et une référence mal formée ;
- modifie uniquement statut, date/référence d'approbation et date de mise à jour ;
- n'insère aucune demande et ne remet aucune révocation àNULL.

Les22cas sont exécutés dans `pg_temp` avec `ROLLBACK`. Les deux tests de concurrence
utilisent un nouveau schéma privé de fixtures, supprimé en fin de test :
une session attend réellement un verrou pendant que l'autre approuve ou révoque.
Dans les deux sens, la révocation est conservée. Empreinte des consentements
réels identique avant/après. Aucune fonction de production remplacée.

Cette correction ne fournit pas de mandat humain et ne valide pas la véracité
d'une référence. **Aucun appel d'approbation de production ne doit être effectué
avant déploiement du correctif et décision financière légitime.**

## Validation isolée SL/TP et démo

Les huit nouveaux tests SL/TP utilisent la spécification ETHUSD déjà reçue et
conservée, sans la présenter comme fraîche. Ils vérifient la conservation
des deux protections buy/sell jusqu'au corps HTTP fictif, la grille d'un ordre
limite, deux stops invalides, la péremption du prix historique, le refus du moteur
LIVEfalse, le plafond notionnel et l'arrêt personnel.
Le réseau global est remplacé par un refus ; tous les transports de test sont injectés.

Le précontrôle `deploy/ovh/metaapi-demo-preflight.py` est préparé localement.
Il réutilise le lecteur HTTPS et le validateur de token existants. Il refuse
un compte/token identique à la production, un scope différent, un compte réel/
contest/inconnu, une identité terminale divergente, un accès investisseur ou
inconnu et des positions/ordres préexistants. Il ne supprime ni ne ferme rien.
Il autorise seulement trois GET sur le compte démo, jamais un ordre.

Le fichier privé prévu `runtime/metaapi-demo.env` est absent à14:04UTC
(`demo-config-presence.json`), vérifié par métadonnées sans lecture de valeur.
Cela ne prouve pas l'absence d'un compte démo dans les portails du titulaire.
Les tests du script utilisent uniquement des tokens synthétiques et requêtes
substituées ; le script n'a pas été installé ni exécuté contre un fournisseur.

Le [parcours démo](../../deploy/ovh/METAAPI-DEMO-QUALIFICATION.md) décrit identité,
marché/marge, minimums, SL/TP, ouverture, fermeture, annulation, partiels, reprise
et arrêt. Aucun modèle de marge ne remplace le notionnel, aucun plafond modifié.
Les limites d'une observation et d'une simulation restent explicites.

## Tests et empreintes

| Validation nouvelle | Résultat |
| --- | --- |
| `python3 -B deploy/ovh/metaapi-demo-preflight.test.py` | 12 PASS |
| Vitest isolé avec `audits/midas-t1-blockers-20261020/vitest.config.ts` | 8 PASS |
| PostgreSQL : `approval-green.sql` | 22 PASS |
| PostgreSQL : `run-approval-concurrency.py` | 2 PASS, attentes sur verrou observées |
| Total nouveau distinct | **44 PASS** |
| TypeScript et ESLint ciblé | PASS |
| Syntaxe des nouveaux scripts Python | PASS |
| Réutilisation du lot précédent | 249 tests, build Webpack et63empreintes, sans répétition |

Le test rouge démontre le défaut de la version déployée ; ce n'est pas un échec
résiduel du candidat. Aucun nouveau build applicatif ou OVH : les dix sources
produit SL/TP/symboles restent celles du build précédent, seuls outil opérationnel,
migration et documentation changent dans ce lot.

GitNexus : graphe privé reconstruit, contexte de la protection examiné.
Le symbole SQL n'est pas cartographié : impact UNKNOWN documenté et revue
manuelle des références/ACL/migration complétée par tests SQL réels isolés.
La revue structurée avant commit technique compte9fichiers,45symboles,0processus,
risque LOW du graphe. Elle ne remplace pas l'analyse sensible de l'approbation.
La sortie complète est `technical-detect-full.json` ; le rendu CLI abrégé est
conservé séparément. Aucun index partagé modifié.

`candidate-sources.json` fixe19empreintes des fichiers techniques/documents
nouveaux et sources SL/TP/symboles depuis la baseline. Le manifeste de ce dossier
fixe les preuves, scripts et journaux expurgés. Aucune valeur de token ou de clé.

## Coordination, déploiement et reprise

Le relevé de stockage ne trouve aucun nouveau cache MIDAS suffisamment volumineux
et démontré sûr. Les objets restants sélectionnés sont partagés ou petits ;
aucune suppression supplémentaire, aucun prune global. Les695001088octets
récupérés appartiennent au lot précédent, pas à celui-ci.

Demande existante actualisée :
`/Users/matissdornier/purama/.coord/handoffs/MIDAS-T1-20261012/REQUEST-OVH-SPACE-20261020.md`.
Notification ajoutée au message T1 existant dans le canal FINAL16 T08.
Attendu : responsable habilité, espace mesuré après intervention, périmètre sûr
et fenêtre sans maintenance concurrente. Les réservations des autres agents
restent intactes.

Le [plan de déploiement](../../deploy/ovh/PROTECTION-DEPLOYMENT-PLAN.md) fixe :
seuil8Gio avant/5Gio pendant build, sauvegarde chiffrée fraîche et copie hors hôte,
image du commit immuable, seule migration préparée, seulement quatre services
MIDAS sans dépendances, contrôles après opération et retour à l'image8135803.
La migration stricte est conservée en cas de retour d'image ; le coffre et le
token actif ne sont pas restaurés depuis un ancien `.env`.

Le token est déjà actif et son backup privé existe selon les preuves du lot
précédent. Ne pas refaire cette rotation. Aucun rollback réel exécuté ce tour.

## Actions humaines indispensables

1. **Infrastructure / FINAL16 T08** : libérer assez d'espace dans son périmètre
   certifié puis confirmer la fenêtre. Au dernier relevé, manque199,55Mo plus
   une marge pour les variations et la sauvegarde préalable.
2. **Titulaire** : dans Vantage → comptes de trading et MetaApi → MetaTrader
   accounts, désigner/rendre accessible un MT4 démo existant distinct. Si un
   accès démo est déjà disponible, réutiliser son coffre/canal sécurisé ; ne
   jamais fournir les secrets dans Codex ni élargir le token production.
3. **Responsable financièrement mandaté** : après qualification, fournir une
   décision réelle et traçable pour chaque fournisseur. L'opérateur service_role
   appliquera la [procédure corrigée](../../deploy/ovh/FINANCIAL-APPROVAL.md) après
   vérification du déploiement. Aucun écran d'approbation n'existe actuellement ;
   le rôle super-admin ne remplace pas le mandat.
4. **Activation éventuelle** : qualification complète et autorisation distincte
   du compte, marché, sens, type et montant du premier ordre, ou d'une politique
   d'exécution précise. Le présent mandat technique n'est pas cette autorisation.

Aucun consentement à recréer, aucune nouvelle clé de production à demander.
Kraken reste bloqué à l'ouverture par `KRAKEN_ATOMIC_PROTECTION_UNAVAILABLE`.
Ce lot ne certifie ni trading réel, ni parcours clients, ni autonomie globale.

Les journaux texte sont normalisés uniquement pour les espaces terminaux et fins de ligne ; erreurs et sorties utiles conservées.
