# T1 — refus du dépôt MetaApi : diagnostic et correction bornée

Reprise du commit opérationnel `38690b2ac54a4fcd2c10544d42e349951683680c`.
Produit OVH inchangé : `813580358398ad2aea348d655d3ad9e9401e8010`.

## Résultat et limites

- **PASS** : défauts du validateur reproduits et corrigés ; 25 tests de dépôt/permissions,
  19 tests de régression de rotation, un test du code effectivement encodé pour SSH.
  Total **45 tests locaux distincts**, avec tokens fictifs et sans appel fournisseur.
- **PASS OVH**, contrôle `2026-10-20T11:56:41.839070+00:00` : coffre root/0600,
  quatre services sains sur la release inchangée, token chargé identique au coffre,
  LIVE=false, D2A/NIYAMA conservés, arrêt global actif, deux consentements pending,
  zéro intention/position MIDAS. Aucun fichier candidat présent.
- **FAIL corrigé** : diagnostic générique indistinguable et refus des méthodes avec
  jokers complets. Ces défauts sont prouvés sur fixtures ; **leur présence dans le
  token réel refusé n'est pas établie**, car l'ancien dépôt ne conservait ni candidat
  rejeté ni diagnostic détaillé.
- **BLOCKED** : resaisie privée du même nouveau token pour identifier ses critères
  réels ; authentification et calcul de marge fournisseur non exécutés dans ce lot.
  Ne pas inventer un HTTP403 actuel ou conclure à une permission manquante à partir
  de l'ancien message agrégé.

## Pourquoi ce message apparaissait

Le message `ACCOUNT_SCOPED_READER_WRITER_AND_MARGIN_TRADE_REQUIRED` était émis par
Python sur OVH **avant toute requête à MetaApi** et avant l'écriture du candidat.
Le script réunissait toutes les exceptions de portée, rôles et méthodes dans ce
message. Il exigeait :

1. Des règles d'accès avec ressources `account:<propriétaire>:<compte configuré>`,
   sans compte étranger ni joker dans l'identifiant de compte.
2. Une règle REST `metaapi-rest-api` ou application `metaapi-api`, service `rest`.
3. Les rôles `reader` et `writer`.
4. Les chaînes exactes `metaapi-api:rest:public:trade:calculateMargin` et
   `metaapi-api:rest:public:trade:trade`.

L'interface officielle MetaApi émet aussi des sélections « toutes méthodes » par
groupes/méthodes `*` : preuve publique datée dans `public-ui-evidence.json`, URL et
SHA256 du bundle inclus. Le [SDK officiel](https://github.com/metaapi/metaapi-javascript-sdk/blob/main/docs/tokenManagementApi.md)
documente également ces jokers dans les règles détaillées. Les objets d'émission
`resources`/`methodGroups` ne sont pas assimilés aux claims JWT signés.

`red-validator.json` et `reproduce-validator.py` prouvent que l'ancien validateur
refuse aussi bien `metaapi-api:rest:public:trade:*` et `metaapi-api:rest:public:*:*`
qu'un rôle réellement absent ou un compte étranger, avec le même message.

## Correctif appliqué

Le dépôt et la qualification/rotation utilisent désormais le même validateur dans
`deploy/ovh/metaapi-token-maintenance.py`.

- Jokers **de segments complets** acceptés pour scope/groupe/méthode, avec application
  `metaapi-api` et service `rest` explicites. Les globs partiels, autre application,
  autre service et permissions WebSocket ne valent pas une permission REST.
- Restriction de **toutes** les ressources au seul compte configuré maintenue.
  Aucune permission ajoutée au token ; sa signature n'est pas vérifiée localement.
- Rôles reader/writer toujours requis. Une méthode doit porter le rôle writer dans
  la même règle : un rôle d'une règle différente ne promeut pas une permission reader.
- Contrôles du JWT, RS512, exp/nbf, champs JSON uniques, format et taille appliqués
  au dépôt comme à la qualification.
- Diagnostic séparant présence d'une méthode et présence de son droit writer.
  Seuls des noms fixes, booléens, codes fixes et date sont écrits ; jamais token,
  claims bruts, identifiant de compte, login ni empreinte de token.
- Diagnostic privé `/opt/purama/apps/midas/runtime/metaapi-token.validation.json`
  conservé même sur refus ; le token rejeté reste uniquement en mémoire puis disparaît.
- Dépôt 0600, refus des liens symboliques/durs et fichiers à droits trop larges,
  refus d'écraser un autre candidat, même verrou que la rotation.
- `.env`, ancien token, staging, services, plafonds et consentements intacts.

Le script historique demandé par l'utilisateur délègue seulement
`--stage-metaapi`/`--self-test-metaapi` au nouveau lanceur versionné. Le reste de
l'ancien installateur reste inchangé et bloqué ; preuves dans `entrypoint-change.json`.

## Procédure exacte de nouveau test

Dans un Terminal Mac :

```sh
bash /Users/matissdornier/purama/.coord/handoffs/MIDAS-T1-20261012/configure-production-secrets-macos.sh --stage-metaapi
```

Coller **le même nouveau token** exclusivement dans la fenêtre masquée. Aucun
secret dans l'historique shell, arguments SSH, environnement exporté ou sortie.
Transmission par stdin chiffré SSH vers OVH, vérification de clé d'hôte obligatoire.
Répondre seulement « Saisie effectuée » à Codex.

- Si PASS_CLAIMS : candidat déposé, coffre actif inchangé ; ce n'est pas une
  authentification ni une autorisation financière.
- Si BLOCKED_CLAIMS : lire le diagnostic expurgé, ne pas recréer de clé arbitrairement.

| Code ou contrôle | Correction nécessaire avant installation |
| --- | --- |
| ACCOUNT_SCOPE_MISMATCH | Vérifier le compte MetaTrader sélectionné dans MetaApi ; ne pas remplacer METAAPI_ACCOUNT_ID pour contourner le contrôle. |
| ACCOUNT_SCOPE_WILDCARD_FORBIDDEN / ACCOUNT_ENTITY_NOT_EXCLUSIVE | Restreindre l'accès au seul compte existant ; ne pas déposer un token administrateur global. |
| REST_RULE_MISSING | Vérifier la sélection MetaApi REST API, et non seulement WebSocket ou provisioning. |
| REST_READER_ROLE_MISSING / REST_WRITER_ROLE_MISSING | Vérifier les rôles dans les réglages du token ; aucune promotion locale du JWT. |
| CALCULATE_MARGIN_WRITER_GRANT_MISSING | Vérifier séparément `calculate_margin_method` et `writer_role` ; accorder la méthode au rôle approprié dans MetaApi. |
| TRADE_WRITER_GRANT_MISSING | Vérifier séparément `trade_method` et `writer_role` ; aucun appel `/trade` ne sera utilisé pour tester ce droit. |
| TOKEN_FORMAT / TOKEN_JSON_INVALID / TOKEN_ALGORITHM / TOKEN_TIME_INVALID | Vérifier le type de jeton, sa copie complète et sa validité, sans partager sa valeur. |
| REST_RULE_IDENTITY_CONFLICT / *_SCHEMA_INVALID | Format non interprétable ou contradictoire : diagnostic fournisseur requis, pas d'assouplissement par supposition. |

Écran fournisseur existant : [MetaApi → API Access → Generate token](https://app.metaapi.cloud/api-access/generate-token).
Ne modifier/régénérer un token qu'après diagnostic réel établissant ce qui manque.
Un token signé ne peut pas être corrigé en éditant ses claims.

Après dépôt, lecture du diagnostic uniquement :

```sh
ssh -o BatchMode=yes -o ConnectTimeout=10 purama-ovh 'python3 -' \
  < audits/midas-t1-metaapi-validator-20261020/inspect-diagnostic.py
```

Puis qualification **sans installation** :

```sh
ssh -o BatchMode=yes -o ConnectTimeout=10 purama-ovh 'python3 -' \
  < deploy/ovh/metaapi-token-maintenance.py
```

Cette qualification compare l'identité du compte avec l'ancien token, vérifie
lectures, cotations, spécifications, minima, limites, SL/TP déclarés et effectue
un calcul de marge. Elle ne peut pas appeler `/trade` et ne prouve pas une exécution
réelle. Authentification via [auth-token](https://metaapi.cloud/docs/client/restApi/auth/),
calcul via [calculateMargin](https://metaapi.cloud/docs/client/restApi/api/calculateMargin/).

Seulement après qualification fournisseur : sauvegarde privée de l'ancien token,
rotation atomique autorisée, rechargement des seuls quatre services MIDAS,
préflight et contrôle des protections. Aucun démarrage du trading réel.
Les consentements pending ne seront jamais approuvés artificiellement ; activation
financière, premier ordre et politique d'exécution nécessitent leur validation distincte.

## Portée, tests et reprise

GitNexus avant modification : `token_claims` LOW, un appelant direct `qualify`,
aucun processus applicatif ; `main` LOW. `validate_candidate` du script hors
worktree absent de l'index : limite documentée, appel top-level examiné directement.
Le shell de transport et son code Python embarqué ont fait l'objet d'un test dédié.
L'index est privé T1, aucun index partagé ni fichier propriétaire tiers modifié.

Les 161 tests du moteur live validés au lot précédent ne sont pas recomptés/réexécutés :
aucun code moteur, broker produit, route, image ou configuration de production n'a changé.

Tests reproductibles :

```sh
python3 -B deploy/ovh/metaapi-stage.test.py
python3 -B deploy/ovh/metaapi-token-maintenance.test.py
python3 -B audits/midas-t1-metaapi-validator-20261020/bootstrap-test.py
python3 -B audits/midas-t1-metaapi-validator-20261020/reproduce-validator.py
```

La reproduction rouge charge explicitement le code de `38690b2` et la copie
historique du validateur, sans effectuer de dépôt réel.

## Contrôle final du lot

- Essai fictif sur le Python réel d'OVH PASS : dépôt0600, idempotence, refus d'écrasement ; répertoire temporaire isolé, zéro fichier de production ouvert et zéro appel fournisseur (`ovh-fixture.json`).
- Dernière lecture du diagnostic candidat : `NOT_YET_SUBMITTED`. La demande de resaisie privée reste en attente ; aucun diagnostic réel du nouveau token n'est inventé.
- Commit code : `1601f8744f2c69ed3d62b76a76a39b11008f5735`. Première analyse incrémentale LOW, puis actualisation HIGH/6processus annoncée à l'utilisateur. L'examen a démontré une incohérence d'index : le symbole Python `token_claims` portait l'UID d'une route TypeScript GET, avec des callees qui n'existent pas dans son corps (preuve `context-incremental-inconsistent.json`). Reconstruction complète privée `--force --index-only` : UID Python exact, seuls appels `candidate_diagnostic` et `require`, appelant `qualify`, zéro processus (`context-rebuilt.json`). Revue finale de tout le lot comparé à38690b2 :29fichiers/70symboles/0processus, LOW (`detect-rebuilt-code.log`). Le risque HIGH n'a pas été ignoré ni justifié par les tests seuls ; son graphe a été réparé et recontrôlé.
- Comparaison historique `main` : CRITICAL annoncé ; résultat incrémental et liste plafonnée conservés comme limites, pas comme certification de l'historique. Aucun historique tiers intégré et aucun déploiement réalisé.
- La commande d'inspection distante ne lit que la liste blanche du diagnostic. Aucun token, empreinte de token, compte ou réponse fournisseur brute ne peut être retourné.
