# MIDAS T1 — finalisation globale du 20 octobre 2026

**Verdict : correctifs locaux vérifiés, production saine ; trading autonome personnel et clients BLOCKED.**
Ce rapport distingue les lectures réelles, les simulations et les fonctions encore
manquantes. Aucun ordre réel ou démo, aucune clé créée, aucun consentement approuvé,
aucun plafond ou arrêt modifié. Aucun nouveau déploiement.

## Reprise et périmètre

Worktree `midas/.worktrees/midas-t1-integration-20261012`, branche
`codex/midas-t1-integration-20261012`. Reprise de
`5a90f12cdb4f2af516866181d1965a2f7b6fd791` : 56 empreintes antérieures vérifiées
dans `recovery.json`, sans rejouer les audits invariants.

Production conservée : **f630067fcbf7a4e51aa8a111da992094e26216e5**,
image `sha256:a348a758059fd5825c6bc58ca87981372a515cd29b74afb04ceb710f0c1ca91f`.
Les correctifs historiques MetaApi/calendrier `fdbb2a3` restent inclus dans
la lignée locale. Le lot principal de cette passe est
**9ec02610c264480c052abce7704cbc5e1138bbc2** ; le candidat final est
**234e77b**, qui ajoute le contrat de découverte en lecture seule.
Les commits et empreintes définitifs du candidat sont consignés dans
`qualification.json` et `SOURCE_SHA256SUMS.json`.

LOCKS et réservations relus ; trois sous-tâches indépendantes explicitement
autorisées par la mission. Aucun worktree T06/T07/T08, IAO, SMARANA ou autre
application modifié. Coordination uniquement par ajouts dans les messages T1
existants ; aucune réception ou fusion présumée.

## Matrice de validation

| Domaine | Résultat | Preuve et limite |
| --- | --- | --- |
| Quatre services OVH | PASS | `runtime-current.json`, `rollback.json` : healthy, restart0, politique unless-stopped ; environ deux heures observées, pas 24 h |
| HTTPS public | PASS réel | `/login` et `/api/status` HTTP200, TLS vérifié à17:43UTC ; aucun contournement de certificat |
| OAuth, REST, RPC et préflight | PASS acquis | Déploiement f630067 : 61PASS/PREFLIGHT_OK et contrôles réels conservés ; aucune nouvelle session utilisateur fabriquée |
| Token MetaApi et calculateMargin | PASS acquis, lecture | Nouveau token actif, identité Vantage et marges BUY/SELL HTTP200 au dernier déploiement ; ancien 403 résolu, aucune nouvelle clé nécessaire |
| Cotations et marché admissible | PASS ponctuel acquis | ETHUSD frais/spread/marge compatibles lors du relevé de déploiement ; cette mesure historique n'est pas un prix actuel ou une autorisation d'ordre |
| Calendrier macro BEA | PASS local et lecture OVH | Adaptateur candidat exécuté transitoirement depuis le conteneur : 362ms, données neutres et provenance conservée ; pas déployé |
| Calendrier crypto CoinMarketCal | BLOCKED fournisseur | 403 de passerelle acquis ; BEA ne remplace pas cette couverture. Aucun nouvel appel répétitif ni copie de clé refusée |
| Six agents | PASS de structure ; BLOCKED qualification complète | Quatre observations admises, calendrier non admis, risque indépendant ; trois décisions réelles HOLD, inférence non vérifiée |
| IAO/SMARANA et IA personnelle | BLOCKED intégration propriétaire | Contrat consommé inchangé, artefacts/endpoints/consentements mémoire/fin d'inférence à recevoir ; aucun second moteur installé |
| Reçus et positions MetaApi | PASS simulé, non déployé | Identité ordre/position, fermeture étrangère, coûts non fiables et fusion MT4 corrigés ; suites ciblées vertes |
| Ouverture/fermeture/annulation/partiels/idempotence | PASS simulé borné | Régressions moteur et preuves précédentes ; transports fictifs, pas d'exécution broker démontrée |
| SL/TP MetaApi effectifs | BLOCKED qualification fournisseur | Gate démo prêt, configuration distincte absente ; aucun stop ou TP déclenché chez le fournisseur |
| Kraken double protection | BLOCKED capacité/politique | SL ou TP séparés validés sans ordre ; double protection atomique non qualifiée. Garde KRAKEN_ATOMIC_PROTECTION_UNAVAILABLE conservée |
| Modification d'ordre/SL/TP | FAIL fonctionnel / qualification BLOCKED | Contrat actuel open/close uniquement ; une extension naïve pourrait fausser l'exposition. Contrat sans remplissage et SQL isolé requis |
| Reprise après SIGKILL | PASS simulé borné | Deux morts réelles de processus fils, transport et journal RPC fictifs ; aucun doublon |
| Soumission sans identifiant reçu | PASS de refus / récupération incomplète | Reste unknown sans resoumission ; pas de liaison automatique au journal prétendue opérationnelle |
| Découverte d'un ticket incertain | PASS isolé, non raccordé | 85tests ; candidat unique strict, canAdopt/canConfirm/canResubmit=false ; normaliseurs fournisseur et adoption SQL non qualifiés |
| Nouvelle épreuve SQL crash/WAL/RLS | BLOCKED ressource locale | shmget ENOSPC, 32/32 identifiants SysV occupés ; zéro test SQL exécuté, PostgreSQL OVH non mis en cause |
| Watchdog actuel et journaux | PASS borné | Événements healthy, aucun marqueur fatal dans les logs bornés ; worker live=false et analyses dégradées explicites |
| Correctifs supervision T06 | PASS sur proposition ; FAIL propriétaire inchangé | Deux tests verts sur copie ; défauts fraîcheur future/classification financière encore présents dans le lot réservé non intégré |
| Sécurité et isolation | PASS ciblé | Reçus étrangers refusés, contrôles financiers conservés, sources externes traitées comme données ; ne vaut pas pentest exhaustif |
| Clients API/Stripe/VAJRA | BLOCKED propriétaire | Lots T07/T08 non reçus et contrats centraux non qualifiés ; aucune clé personnelle exposée ou paiement réel effectué |
| Consentements | PASS conservation / BLOCKED approbation | Deux pending non révoqués, aucun approved_at/approval_ref ; RPC service_role seul, non appelé |
| Sauvegarde et retour arrière | PASS préparation | Cinq archives fraîches chiffrées, copie hors OVH et déchiffrement vérifiés ; image/Compose rollback vérifiés, aucune restauration réelle |
| Déploiement du nouveau candidat | BLOCKED coordination/capacité | Image OVH non construite, espace sous le seuil et nouvel ACK absent ; production f630067 maintenue |
| Endurance autonome 24 h | BLOCKED / NON TESTÉ | Pas de modèle qualifié, calendrier incomplet, démo/approbations manquantes ; deux heures de santé ne prouvent pas 24 h |

## Corrections réellement livrées

1. `metaApiReceipt` ne substitue plus un identifiant de position à un identifiant
   d'ordre. Un remplissage positif sans position explicite reste inconnu.
   Soumission et réconciliation de fermeture vérifient le ticket attendu.
   Un reçu étranger ne conserve pas de quantité, prix ou frais comme référence.
2. `persistObservation` refuse la disparition ou le changement d'une position
   MetaApi déjà connue, tout en conservant le reçu fiable pour une reprise.
3. `assertLiveRisk` refuse une nouvelle ouverture MetaApi sur un symbole déjà
   détenu : le journal agrégé actuel ne doit pas fusionner deux tickets MT4.
   Ce refus ne relève aucun plafond.
4. Adaptateur BEA et contexte économique intégrés au chemin calendrier retiré,
   sans tentative de contourner un refus d'authentification.
5. Fixture sentiment figée à son horloge propre : sept jours admis, sept jours
   plus une milliseconde refusés avant appel modèle. La fraîcheur produit reste
   inchangée.
6. Proposition T06 préparée et testée dans une copie isolée : timestamp futur
   inconnu ; tâche non financière admissible seulement avec `financial === false`.
   Aucun fichier du propriétaire modifié.
7. Plan borné et validation pure de découverte d'un ordre incertain : portée
   propriétaire/compte, identité client exacte, quantité/instrument/sens/type,
   horodatage initial durable, pagination complète, fraîcheur et absence
   d'ambiguïté. Aucun I/O ni import fournisseur. Un candidat n'est pas une
   confirmation ; adoption, confirmation et resoumission restent interdites.
   Voir [preuves supplémentaires](execution/discovery/README.md).

Les fonctions d'exécution encore absentes ne sont pas présentées comme de simples
permissions à activer. Voir [analyse des contrats restants](execution/REMAINING-CONTRACTS.md) :
modification sans remplissage, protection courante, tick/stops/freeze, concurrence,
liaison atomique d'un ticket inconnu et unicité par compte. Les contrôles
`expectedId` ne doivent pas être retirés pour débloquer une reprise.

## Calendrier : alternative vérifiée et limites explicites

Le diagnostic CoinMarketCal antérieur reste valable : GET V2 `/usage`, 403 JSON
Forbidden avec `x-amzn-ErrorType: ForbiddenException`, en-tête correctement formé ;
la passerelle ne permet pas de distinguer avec certitude ancienne version,
restriction IP ou habilitation. La variable est absente du coffre MIDAS OVH ;
ce 403 provenait du diagnostic Mac, pas du worker OVH. Aucun secret nouveau demandé.
Voir [preuve précédente](../midas-t1-postdeploy-blockers-20261020/README.md).

Source choisie : [calendrier officiel BEA](https://www.bea.gov/news/schedule/icalendar),
[flux JSON](https://apps.bea.gov/API/signup/release_dates.json) et
[droits de réutilisation](https://www.bea.gov/help/faq/147).
Pas de clé ni d'abonnement ; attribution conservée. Les sources BLS refusées et
les pages non qualifiées n'ont pas été contournées.

Le lecteur limite origine, méthode GET, redirections, durée totale4s, une
tentative, taille64Kio,64séries et512dates. Dates avec fuseau explicite, absence
de rollover, doublons éliminés et observation périmée refusée. La métadonnée
`file_last_updated` sans fuseau reste opaque, jamais une preuve de fraîcheur UTC.
Contenu externe classé `untrusted_data_only`, sans instruction exécutable.

Lecture publique réelle : 194 événements uniques,73 futurs au relevé initial ;
aucun dans les sept jours suivants, prochaine publication au29octobre.
Probe candidat : 539ms Mac,362ms OVH. Les données brutes sont publiques et les
sources exactes transpilées sont empreintées dans `public-calendar-probe-sources.json`.
La sonde en mémoire n'a pas changé la release en production.

**Couverture partielle : publications économiques américaines BEA seulement.**
Pas de calendrier crypto, FOMC, CPI/emploi BLS ou ECB prétendu complet, aucun
consensus ni direction de prix déduit. `macro_available=true`,
`available=false`, `coverage_complete=false`, score/confiance0. Le contrôle
de couverture des six agents reste fermé ; une réponse HTTP200 ne crée pas
de signal financier qualifié.

## Tests et qualité

Les compteurs définitifs, sans addition des relances ni des suites historiques,
sont dans `qualification.json`. **362 tests T1 distincts PASS** :
277 pour le lot principal et85 pour la découverte en lecture seule,
plus **deux tests PASS sur proposition T06**, soit364PASS au total :

| Suite | Résultat |
| --- | --- |
| Moteur/adaptateurs/risque et nouvel agent macro,18fichiers Vitest | 228PASS |
| Lecteur BEA, schéma, réseau fictif et bornes | 29PASS |
| Régressions calendrier node:test | 5PASS |
| Sentiment/fraîcheur/instruction externe node:test | 1PASS |
| Nouvelles frontières position/ordre/fermeture/risque | 12PASS |
| Reprise après SIGKILL de processus fils | 2PASS |
| Découverte pure d'ordre incertain, sans I/O | 85PASS |
| Proposition isolée T06 | 2PASS, distincts de la branche propriétaire |

Les15tests de reçus MetaApi sont déjà dans les228 ; ne pas les additionner.
Les250replays d'un scénario de reprise ne sont pas250tests. Les échecs initiaux
reproduisant les défauts restent conservés ; ils ne sont pas des échecs
persistants du candidat corrigé.

TypeScript et lint ciblé PASS. Build Next.js Webpack Node24 PASS avec sémaphore
partagé ; configuration publique synthétique, **artefact local non déployable**.
Aucune installation ou suppression de dépendances. Le build final du candidat
complet passe à17:57UTC, après ajout du contrat de découverte ; le journal du
premier build est conservé séparément.

Les tests de processus exécutent le vrai moteur/adaptateur/risque/client de
journal, mais un transport fournisseur et un RPC sur fichier privé fictifs.
Ils ne prouvent ni une transaction PostgreSQL, ni une panne électrique, ni
le déclenchement d'un stop. La latence p95 du replay local ne mesure pas le broker.
La nouvelle épreuve PostgreSQL n'a pas démarré ; aucun segment SysV d'un autre
agent n'a été supprimé.

GitNexus : impacts calendrier CRITICAL et persistance HIGH signalés avant
édition, contextes et appels dynamiques revus ; risque du staged principal
MEDIUM,12fichiers attendus, un flux risque détecté. Comparaison historique
avec `main` :2451fichiers,12873symboles,423processus, CRITICAL et résultat
tronqué. Elle ne certifie pas toute la divergence historique de la branche.
`detect_changes` exécuté avant chaque commit ; aucune fusion avec main.

Le contrôle staged de la découverte signale CRITICAL/166processus. La revue
`discovery-scope-review.json` constate que toutes les étapes concernent un
`getter` local à un test, non exporté ; les appels inter-fichiers ne peuvent
accéder à cette liaison lexicale. Aucun import de production du nouveau module
ou de son test trouvé. Alerte signalée et résultat brut conservé, sans le
remplacer par une certification globale de l'index.

Contrôle staged des preuves : LOW, zéro processus produit affecté ; seuls
le répertoire de cet audit et le suivi T1 sont inclus. Les60vérifications
d'empreintes des sous-lots passent. `verify-evidence.py` contrôle le manifeste
final et48sources contre les blobs du commit candidat. Le scan ciblé de
motifs de secrets ne trouve aucun résultat ; il ne prétend pas détecter tous
les formats de secrets possibles.

Le diff-check des sources et textes rédigés passe. Le diff-check brut signale
des espaces/CRLF dans onze fichiers de preuve : logs, réponse publique BEA et
contexte du patch unifié. Leurs octets originaux sont conservés pour respecter
les empreintes ; aucune alerte de code produit n'est exclue. Détail dans
`whitespace-review.json`.

## Production, sécurité et consentements

Lecture à17:34UTC, complétée par HTTPS/état des services à17:43UTC :
quatre services healthy, zéro restart, restart policy unless-stopped.
Analyses17:26UTC : BTC/ETH/SOL HOLD ; quatre observations admises, calendrier
indisponible, risque séparé ; `completion_verified=false`.
Durées de cycle environ969–2317ms, pas une mesure de latence d'ordre.
Worker live toutes15s et watchdog sain sur les événements lus.

Invariants conservés : `LIVE_TRADING_ENABLED=false`, D2=A, NIYAMA=DENIED,
arrêt global=true. Arrêts personnels baseline : Kraken=false, MetaApi=true,
inchangés ; ne pas affirmer que tous les arrêts individuels sont actifs.
Trois acceptations légales, zéro intention et zéro position en base.

| Consentement personnel | État réel | Horodatage enregistré |
| --- | --- | --- |
| Kraken | pending, non révoqué, sans approbation | 2026-10-17T07:04:21.042544Z |
| MetaApi | pending, non révoqué, sans approbation | 2026-10-17T07:04:31.702552Z |

Le RPC restrictif déjà déployé correspond au code, impose `service_role`,
verrouille/compare la demande existante et ne fabrique pas de consentement.
Il n'a pas été invoqué. Le rôle Google propriétaire/super-admin ne constitue
pas un mandat financier. Le registre attribue D2 à Tissma ; aucun mandat
nominatif d'approbateur financier par compte n'a été trouvé.

La [procédure financière existante](../../deploy/ovh/FINANCIAL-APPROVAL.md)
exige, après qualification, identité et mandat du décideur, compte/fournisseur,
périmètre/durée, plafonds inchangés, preuves examinées et référence réelle.
Un opérateur habilité pourra alors utiliser le RPC service_role, avec les champs
exactement enregistrés et relecture immédiate. Cela n'autorise ni l'activation
du moteur ni le premier ordre. Aucun écran ou document d'approbation inventé.

## Sauvegarde et rollback

Sauvegarde fraîche **20261020T174322Z** sous `/opt/purama/apps/midas/backups/`.
Cinq archives PostgreSQL, Valkey, rôles, GraphQL et configuration chiffrées CMS ;
répertoire root0700/fichiers root0600, empreintes en clair/chiffrées et inventaire
pg_restore PASS. Coffre, conteneurs et état financier comparés avant/après,
strictement inchangés. `backup.json`.

Copie chiffrée hors hôte dans
`/Users/matissdornier/.local/share/midas/recovery/20261020T174322Z`,
décryptage vérifié en mémoire contre empreintes ; aucune écriture de clair sur
le Mac ni transfert de clé privée. `backup-offsite.json`.
Cela prouve l'intégrité et le déchiffrement, pas une nouvelle restauration SQL.

Rollback prévu pour le nouveau lot : **f630067**, image et Compose vérifiés,
quatre services seulement. Conserver token actuel, RPC restrictif, base,
consentements, plafonds et arrêts. Pas de migration nouvelle ni restauration
de dump pour ce rollback code. Vérifier health, HTTPS/API, état financier et
autres conteneurs avant/après. Rollback préparé, pas exécuté.

Libre relevé à17:53UTC : **7240208384octets**, inférieur au gate pré-build8Gio
(8589934592octets), déficit **1349726208octets** avant marge. Aucune donnée,
sauvegarde, cache tiers, volume ou secret supprimé. L'image de ce candidat
n'est pas construite sur OVH.

Contrôle différentiel `capacity-candidates.json` : aucun node_modules/.next/.turbo
sur l'hôte dans la release active. Une entrée BuildKit390,7Mo porte explicitement
la commande de build MIDAS ; les autres entrées ne sont pas attribuées uniquement
sur une coïncidence d'heure. Cela ne constitue pas une liste de suppression
autorisée ni la preuve d'un gain suffisant. Aucun cache partagé pruné, aucune
commande BuildKit history utilisée. La capacité reste à coordonner.

## Coordination, dépendances et reprise autorisée

`coordination-sent.json` prouve les ajouts dans sept canaux existants.
La demande unique FINAL16 remplace le candidat précédent ; copies de suivi
T01/T08, pas plusieurs fenêtres. L'ancien ACK f630067 expiré17:06UTC n'est
pas réutilisé. Aucun nouvel ACK reçu à ce relevé.

| Responsable | Action indispensable |
| --- | --- |
| FINAL16 T01 CHEF + T08 INFRA | Capacité de build conforme au gate, image/digest candidat, fraîcheur backup et absence de maintenance ; puis ACK écrit UTC début/fin et périmètre app/watchdog/live-worker/analysis-worker uniquement |
| Coordinateur des tests locaux | Fournir capacité PostgreSQL privée ou faire libérer leurs propres segments par les détenteurs ; ne pas arrêter d'autres agents |
| MIDAS T06 | Recevoir/corriger la proposition deux lignes, transmettre commit/tests/ACK ; ses fichiers restent réservés |
| FINAL16 T03/T04/T16 | Artefact canonique IAO/SMARANA intégré, endpoint autorisé, identité/budget, consentement mémoire/révocation, annulation et preuve de fin ; moteur personnel et clients séparés |
| MIDAS T07/T08 | ACK des deltas UI/clients, migration/ledger Stripe/ACL/manual_review/VAJRA et recette sur environnement autorisé sans paiement réel |
| Titulaire Vantage/MetaApi | Désigner un compte MT4 démo existant distinct et accessible ; dépôt privé selon procédure existante, aucun secret dans Codex |
| Titulaire calendrier/support, si couverture crypto requise | Vérifier l'habilitation V2 existante et expliquer le 403 ; aucun nouvel abonnement ou clé automatique |
| Responsable financier mandaté | Décision réelle et traçable par compte après qualification, puis autorisation distincte du premier ordre ou de la politique d'exécution |

Écrans utiles pour le titulaire : Vantage → comptes de trading ; MetaApi →
MetaTrader accounts. Identifier le compte **démo** et son serveur/login,
vérifier qu'il est distinct du compte réel et réutiliser son accès existant.
La [procédure démo](../../deploy/ovh/METAAPI-DEMO-QUALIFICATION.md) et son
préflight sans endpoint trade sont prêts ; le staging actuel vise le réel.
Aucune nouvelle clé de production ni nouvelle saisie des consentements demandée.

Ordre de reprise : réponses propriétaires et capacité SQL ; compléter/qualifier
les contrats techniques manquants ; tester seulement les deltas ; figer candidat
et image ; recevoir la fenêtre unique ; déployer seulement les quatre services ;
préflight/HTTPS/REST/RPC/guards ; qualification démo distincte, endurance et
reprise ; décision financière. Une dépendance non reçue reste exclue du candidat.
Le manque fonctionnel de modification n'est pas transféré artificiellement au
titulaire comme une permission MetaApi à changer.

## Coûts et état final

Aucun achat, abonnement supplémentaire, modèle lourd sur le Mac ou service
dupliqué. BEA est accessible publiquement sans clé. OVH/MetaApi existants restent
utilisés ; leurs coûts contractuels n'ont pas été consultés et ne sont pas
inventés. Deux lectures publiques du candidat ne constituent pas une mesure
de consommation ou de coût24h.

**Personnel BLOCKED ; clients BLOCKED ; Kraken réel BLOCKED ; Vantage réel
BLOCKED ; IA open source BLOCKED ; autonomie24/7 BLOCKED. HTTPS PASS.**
Le refus de trader en l'absence de preuves est actif. Les corrections vérifiées
ne transforment pas ces parcours incomplets en READY.
