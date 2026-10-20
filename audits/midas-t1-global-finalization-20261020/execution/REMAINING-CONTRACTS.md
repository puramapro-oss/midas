# Deux contrats d'exécution restant à qualifier — T1, 20 octobre 2026

Analyse complémentaire en lecture seule. Aucun accès fournisseur, aucun ordre,
aucune mutation SQL/OVH et aucun nouveau chemin de mutation ajoutés. Les références
ci-dessous décrivent les octets locaux relevés dans `remaining-contracts-evidence.json`.
Les manifests antérieurs restent intacts.

## 1. Modification d'ordre ou de protections : absence fonctionnelle

**État : MANQUANT techniquement ; ce n'est pas un HTTP403 ni une permission
MetaApi démontrée manquante.** Le transport générique peut transmettre un objet
`trade`, mais cela ne constitue pas un moteur de modification autorisé et journalisé.

Preuves du contrat actuel :

- `src/lib/live-execution/service.ts:8` et `:16` : le schéma strict ne permet
  que `operation=open|close` ; aucune modification n'est admise par l'API.
- `src/lib/live-execution/types.ts:4`, `:46` et `:70` : intention et reçu
  décrivent une quantité exécutée ; l'adaptateur n'expose que soumission,
  réconciliation et annulation. Aucun reçu de changement de protections distinct
  d'un remplissage n'est défini.
- `src/lib/live-execution/engine.ts:11` : un succès final est associé à un
  remplissage complet ou une annulation/rejet avec quantité connue.
- `supabase/migrations/20261016050000_live_provider_position_ids.sql:32` et `:39` :
  `apply_live_execution_fill` traite `open` comme une augmentation et toute autre
  opération comme une fermeture. Ajouter simplement `modify` au schéma pourrait
  donc appliquer un faux delta de position si un reçu rempli était réutilisé.
- `src/lib/live-execution/server-admission.ts:42` : admission fondée sur des
  positions locales contenant quantité/entrée/identifiant ; aucun état courant
  SL/TP du fournisseur n'est chargé pour comparer avant/après.
- `src/lib/data/mt-read-contract.ts:89` : `parseMtPositions` conserve symbole,
  sens, quantité, entrée et PnL, mais pas l'identifiant ni les protections brutes.
  Ce lecteur existant ne peut pas prouver seul que l'on modifie le bon ticket.
- `src/lib/live-execution/metaapi-protection.ts:12` vérifie les protections à
  l'ouverture. Il valide la présence de `freezeLevel`, mais ne définit pas une
  règle de modification sous freeze. Un stop remonté au-delà du prix d'entrée
  ne doit pas être évalué comme une nouvelle ouverture ordinaire.

**Correction possible, mais non bornée à un simple adaptateur.** Avant toute
activation, il faut un contrat distinct de modification conservant les mêmes
contrôles de propriétaire, consentement, D2A/NIYAMA, arrêt et plafonds :

1. Lecture fraîche du ticket et de ses protections depuis le compte propriétaire ;
   preuve du symbole, sens, quantité et état, sans utiliser une position homonyme.
2. Politique explicite pour ce qui peut changer. Un premier périmètre conservateur
   pourrait autoriser uniquement un resserrement de SL, TP conservé, sans changement
   de volume, sens ou prix d'entrée. Cette proposition n'est pas une politique
   financière déjà approuvée et n'est pas activée. Retrait/élargissement d'un stop,
   modification d'ordre limite et trailing doivent être traités explicitement.
3. Contrôles tick/stops/freeze, quote fraîche, absence de course avec fill/close,
   protections obligatoires toujours présentes. Ne jamais annuler un stop existant
   avant d'avoir une garantie de remplacement compatible avec le fournisseur.
4. Intention et reçu de modification sans remplissage ; journal avant mutation,
   écriture conditionnelle de version et réconciliation après timeout. Aucun
   changement de quantité/exposition/frais issu d'un simple accusé de modification.
5. Lecture après mutation prouvant l'état SL/TP demandé ; un HTTP200 ou
   `TRADE_RETCODE_NO_CHANGES` ne prouve pas seul que les protections sont correctes.

Symboles à analyser par GitNexus avant édition : `liveIntentSchema`,
`LiveExecutionIntent`, `ProviderReceipt`, `LiveExecutionAdapter`,
`loadServerLiveAdmission`, `assertLiveRisk`, `assertMetaApiOpeningProtection`,
`executeAuthorizedLiveIntent`, `executeLiveIntent`, `persistObservation`,
`MetaApiExecutionAdapter.submit/reconcile`, `createMetaApiTradeTransport`,
`PostgresLiveExecutionLedger` et les fonctions SQL de journal/remplissage.
L'impact attendu touche admission, risque, annulation, worker et comptabilité ;
une extension non testée ne doit pas rejoindre le candidat déjà construit.
Les lecteurs de données partagés exigent aussi une vérification d'ownership.

Tests requis : propriété croisée, consentement pending/révoqué, arrêt actif,
quote périmée, tick et freeze, stop absent/élargi, conflit de version, fill ou
fermeture concurrente, timeout avant/après application, relecture contradictoire,
idempotence et crash. **SQL réel isolé obligatoire** : modification sans delta
sur positions/PnL/frais, événements immuables, CAS et concurrence par compte,
rollback de migration compatible. La simulation actuelle ne couvre pas ce contrat.

## 2. Soumission inconnue sans orderId : récupération partielle manquante

**État : refus sûr vérifié, récupération autonome non implémentée.** Le test
`process-recovery.test.mjs` tue réellement le processus après acceptation fictive
et avant journalisation du reçu. Les deux reprises restent `unknown`, sans
resoumission. C'est une protection réussie, pas une preuve de récupération complète.

Cause exacte :

- `src/lib/live-execution/engine.ts:91` journalise l'intention avant soumission,
  mais un crash avant le reçu ne permet pas d'enregistrer le ticket fournisseur.
- `src/lib/live-execution/adapters.ts:54` et `:132` refusent la réconciliation
  sans identifiant d'ordre ; aucune recherche par identifiant client n'est exposée.
- `src/lib/live-execution/reconciliation.ts:54` exige un identifiant déjà connu.
- `src/lib/live-execution/engine.ts:33` refuse également de remplacer l'identité
  inconnue d'un enregistrement existant par un reçu sans procédure de liaison.
  Retirer ces gardes serait un contournement d'intégrité, pas un correctif.

### Kraken : identifiant disponible, résolution non qualifiée

`krakenClientOrderId` (`adapters.ts:14`) calcule un identifiant stable de 32
caractères hexadécimaux à partir du propriétaire, fournisseur et idempotencyKey.
L'identifiant est envoyé à la création et vérifié lorsqu'il figure dans le reçu.
Le CCXT installé implémente `fetchOpenOrders` (`node_modules/ccxt/js/src/kraken.js:2799`)
et `fetchClosedOrders` (`:2884`) avec filtre `params.clientOrderId` transmis comme
`cl_ord_id`, et parse ce champ dans les ordres retournés (`:2100`).

Cela prouve **un contrat disponible dans le SDK installé**, pas que le compte
renvoie effectivement ce champ dans tous les historiques, ni que tous les cas
sont paginés/couverts, ni une unicité durable garantie par le fournisseur.
Aucune requête fournisseur n'a été effectuée pour cette analyse.

Un correctif de lecture borné est envisageable : rechercher par l'identifiant
exact dans les ouverts et fermés, sur le compte originel, puis valider un unique
ticket avec symbole, sens, type, quantité et période d'émission cohérents.
Une réponse vide, paginée incomplète, ambiguë ou contradictoire doit rester
`unknown` ; elle n'autorise jamais la resoumission. Les données d'un autre compte
ou d'un autre propriétaire ne doivent pas servir de candidat.

### MetaApi : ce n'est pas un simple commentaire récupérable

`shortClientId` (`provider-transports.ts:29`) transforme l'idempotencyKey en
`MD_` + 16 caractères hexadécimaux. `trade` (`:79`) supprime le champ `comment`
et transmet `clientId`. Il ne faut donc pas rechercher aveuglément le commentaire
original dans MT4. L'algorithme n'est pas modifié pour les intentions historiques.

Le transport `readOrder` (`:86`) exige déjà le ticket, puis utilise historique et
position. `MetaApiConnector.getHistory` (`src/lib/brokers/metaapi/connector.ts:217`)
permet une lecture temporelle des deals ; toutefois `MtDealRead` et
`parseMtDeals` (`src/lib/data/mt-read-contract.ts:26` et `:105`) ne conservent ni
`clientId` ni `comment`. Il n'existe donc pas de correspondance aller-retour
vérifiée permettant une attribution sûre au seul clientId.

Avant résolution automatique : qualifier le contrat de retour réel clientId /
ordre / deal, ses éventuelles transformations MT4 et ses limites de recherche.
Retenir symbole/heure/quantité seuls serait insuffisant pour identifier un ordre.
Un compte et des droits `trade` corrects ne remplacent pas cette preuve.

### Liaison durable requise pour les deux fournisseurs

La recherche en lecture seule peut être préparée et testée sans politique de
risque nouvelle ; **l'adoption automatique du ticket doit rester bloquée** tant
que l'attribution et la transaction de liaison ne sont pas qualifiées. Le journal
existant accepte des transitions mais n'a pas de RPC spécifique qui lie un ticket
uniquement si l'intention reste inconnue, sans ticket et sans conflit.

Il faut une liaison atomique avec comparaison d'état/version/compte/propriétaire,
refus de remplacement d'un ticket déjà connu, événement de provenance et garantie
qu'un ticket ne soit pas adopté par deux intentions. Après liaison seulement,
réutiliser la réconciliation et la validation des quantités/coûts existantes.
Ne pas écrire `confirmed` sur la seule correspondance clientId.

La borne temporelle doit provenir de l'intention durable initiale : la table
possède `created_at`, mais le worker ne sélectionne que `updated_at`, lequel
change à chaque essai. Un scan fondé sur ce seul dernier timestamp pourrait
perdre l'ordre initial et ne doit pas être présenté comme exhaustif.

Symboles concernés : interfaces des transports et adaptateurs,
`krakenClientOrderId` / `shortClientId` (réutilisation sans changement du format),
`createKrakenTradeTransport`, `createMetaApiTradeTransport`,
`loadReadOnlyReconciliation`, `observePendingLiveIntents`,
`persistObservation`, `LiveExecutionRecord`, `PostgresLiveExecutionLedger`,
plus migration de liaison durable. Analyses d'impact à réaliser avant édition ;
aucune interrogation GitNexus concurrente avec la reconstruction du parent.

Tests requis : zéro/un/plusieurs candidats, doublon entre historique et ouverts,
champ clientId absent/modifié, compte étranger, payload incompatible, pagination,
limite de temps, panne réseau, frontière temporelle, réponse malformée, concurrence
entre worker et reprise utilisateur, CAS échoué, ticket déjà lié ailleurs,
rejeu après liaison et crash avant/après commit. Aucun de ces cas ne doit envoyer
un ordre. SQL réel isolé doit prouver atomicité, RLS/permissions et unicité de liaison.

## 3. Existant à réutiliser, sans doublon

- `deploy/ovh/metaapi-demo-preflight.py:43` : contrôle démo en lecture seule,
  compte/token distincts, identité MT4 Vantage et compte vide. Trois GET seulement ;
  aucun endpoint trade. Son résultat indique explicitement identité seulement.
- `deploy/ovh/metaapi-demo-preflight.test.py` et
  `deploy/ovh/METAAPI-DEMO-QUALIFICATION.md` : tests du gate et procédure séparée.
- `audits/midas-t1-blockers-20261020/protection-isolated.test.ts` et les deux
  harnais de cycle/reprise précédents : bases de simulation à étendre seulement
  pour les nouveaux contrats ; pas de doublon de moteur ou journal.
- `src/lib/brokers/metaapi/connector.ts:232` conserve un **PaperOrderEngine**
  pour `placeOrder`, `getOrder`, `cancelOrder` et `closePosition`. Ce n'est pas un
  harnais de modification fournisseur en démo et il ne doit pas être présenté
  comme une exécution réelle.
- Recherche des symboles `POSITION_MODIFY`, `ORDER_MODIFY`, `modifyPosition` et
  `modifyOrder` dans les répertoires `src`/`deploy` des worktrees MIDAS présents :
  aucune implémentation trouvée. Pas de lecture de secrets ni de fichiers env.

Dernières preuves réutilisées : configuration démo absente à 14:04:34 UTC dans
`demo-config-presence.json`, encore absente au relevé OVH de 16:19:38 UTC dans
`runtime-current.json`. Aucun nouvel accès OVH ni contrôle de compte fournisseur
n'a été exécuté ici ; une configuration apparue après ces relevés ne peut pas
être exclue. Le dernier audit des noms du coffre maître ne montrait pas de
configuration MetaApi/Vantage démo. Ne pas demander une nouvelle clé sur cette base.

## 4. Conclusion de portée

Les deux lacunes sont des **contrats techniques à compléter et à qualifier**,
pas des preuves d'autorisation fournisseur refusée. Une découverte en lecture
seule est le sous-lot immédiatement bornable ; elle ne résout pas à elle seule
l'attribution durable. La modification demande un contrat de mutation sans fill
et des tests SQL, donc aucune activation rapide par simple mappage d'action.

La disponibilité de PostgreSQL isolé est actuellement bloquée par la ressource
SysV locale ; cela ne démontre aucun défaut du PostgreSQL OVH. Un compte démo
séparé permettra ensuite de qualifier le comportement effectif du fournisseur.
Les consentements pending et l'autorisation financière restent indépendants.
Aucun droit, plafond, garde ou arrêt n'a été modifié dans cette analyse.
