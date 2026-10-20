# MIDAS T1 — déploiement coordonné et qualification bornée du 20 octobre 2026

**Déploiement PASS. Qualification du trading réel BLOCKED. Aucun ordre réel ou démo envoyé.**

Produit déployé : `f630067fcbf7a4e51aa8a111da992094e26216e5`.
Image : `sha256:a348a758059fd5825c6bc58ca87981372a515cd29b74afb04ceb710f0c1ca91f`.
Préparation opérationnelle : commit `d0f619c`.
Les corrections SL/TP et d'approbation étaient déjà testées et construites ; aucune reconstruction ni nouvelle rotation de token.

## Autorisation, périmètre et réalisation

ACK FINAL16 daté, fenêtre du 20 octobre **15:36–17:06 UTC**, empreinte
`d4255d3e701c02551a1f1a5e0a73ad8ce7c0d57b71e77ee81a457e14502aed5a` :
`authorization.json` et copies dans les canaux FINAL16/T1.
Mandat de coordination explicitement donné par l'utilisateur dans cette conversation ;
aucune prise de contrôle du terminal historique FINAL16.

Le coordinateur a émis un HOLD conservatoire à 15:39, puis l'a levé à 15:40
après inspection de `run.py` et du contrôle sans écriture. Les variables du
payload `deploy.py` sont injectées par le lanceur vérifié ; ne pas exécuter le
payload seul. Les trois messages HOLD/levée/clôture restent conservés dans le
handoff partagé T1. Clôture FINAL16 PASS reçue à 15:44:39 UTC.

Déploiement terminé à **15:41:56 UTC**, `deployment.jsonl` :

- Seulement `app`, `watchdog`, `live-worker`, `analysis-worker` du projet Compose
  `purama-midas`, `--no-build --no-deps`.
- Migration restrictive `20261020140000_live_approval_existing_consent.sql`
  appliquée transactionnellement. Aucune invocation du RPC d'approbation.
- Seules métadonnées de coffre `MIDAS_DEPLOY_ROOT` et `MIDAS_IMAGE_TAG` modifiées ;
  toutes les valeurs de secrets et tous les paramètres financiers sont inchangés.
- Lignes financières, staging et autres conteneurs comparés avant/après : identiques.
- Quatre services healthy, zéro redémarrage, `PREFLIGHT_OK` **61 PASS**,
  HTTPS `/login` et `/api/status` HTTP200 avec vérification TLS.

## Matrice de qualification

| Contrôle | Statut | Preuve et limite |
| --- | --- | --- |
| Release, ressources, santé des quatre services | PASS | `deployment.jsonl`, `postdeploy-stability.json` ; 7 246 094 336 octets libres au dernier relevé |
| HTTPS et API publique | PASS | HTTP200, TLS vérifié ; ne constitue pas une nouvelle connexion humaine Google |
| REST Supabase et RPC de lecture | PASS | HTTP200, respectivement 16ms et 11ms ; `runtime-probe.json` |
| Accès non authentifiés | PASS | cron et consentements HTTP401, agents HTTP403 ; aucune session ni permission forgée |
| Kraken existant | PASS lecture / BLOCKED ouvertures | GetApiKeyInfo, compte, ordres ouverts/fermés authentifiés ; trading déclaré, retraits désactivés, restriction réseau présente. Double protection non qualifiée |
| MetaApi existant | PASS lecture/marge | Identité Vantage MT4 réelle, tradeAllowed=true, investorMode=false, compte/spécification/prix et marges BUY/SELL HTTP200 |
| Marché, spread, taille, marge | PASS ponctuel | ETHUSD à 15:45:51 UTC : âge856ms, spread10,4068bps, min0,01lot, notionnel24,3237USD, marge0,05USD BUY/SELL. Aucun résultat n'est une autorisation future |
| SL/TP MetaApi | PASS déclaration et simulation / BLOCKED effectivité | Types SL/TP permis, tick/point/min/step/stop/freeze vérifiés. Aucun ordre ni déclenchement fournisseur testé |
| Idempotence, partiels, annulation, fermeture, reprise | PASS simulation | Six nouveaux scénarios isolés ; transitions et absence de resoumission vérifiées avec transports fictifs |
| Risque, arrêt, données périmées | PASS refus isolés et état production | Limites inchangées ; arrêt global=true ; LIVE=false, D2=A, NIYAMA=DENIED |
| Consentements | PASS intégrité / BLOCKED approbation | Deux pending non révoqués, trois acceptations légales ; mandat financier non établi |
| Six agents | PARTIEL / BLOCKED autonomie | Quatre observations admises ; calendrier source_unavailable ; risque indépendant ; modèle unavailable_fallback et completion_verified=false ; HOLD |
| Surveillance continue | PASS fenêtre observée / BLOCKED certification 24h | Deux cycles d'analyse, trois cycles watchdog healthy, worker de lecture HTTP200, zéro redémarrage sur plus de15min. Pas d'endurance24h ni incident réel provoqué |
| Sauvegarde et rollback | PASS préparation / NON EXÉCUTÉ restauration intégrale | Cinq artefacts chiffrés, copie hors OVH et déchiffrement contrôlés ; ancienne image/configuration disponibles. Aucun rollback ou restore de production nécessaire |
| Clients API/Cloud et intégrations tierces | BLOCKED intégration | Livraisons T06/T07/T08 distinctes exclues de cet ACK ; Stripe central et IAO/SMARANA restent sous leurs propriétaires |

Les identités, tokens et secrets n'apparaissent pas dans les reçus. Le nouveau token
MetaApi déjà installé est conservé ; les quatre processus utilisent celui du coffre.
`METAAPI_TRADING_PERMISSION_CONFIRMED` reste **UNSET**. Les claims reader/writer et
calculateMargin/trade ont été vérifiés dans l'audit précédent ; les droits de
mutation n'ont pas été prouvés par une exécution sur ce compte réel.

La latence agrégée de readiness Kraken observée est **11 692ms** ; celle de MetaApi
**2 716ms**, incluant plusieurs lectures. Les appels MetaApi ciblés sont de111–267ms.
Les analyses locales du second cycle durent425–655ms. Ces mesures ponctuelles ne
certifient pas la latence d'exécution d'ordre, un percentile de charge ou une SLA.

## Tests nouveaux et preuves réutilisées

**11 tests nouveaux PASS**, sans appel d'ordre ni réseau dans la simulation :

- `metadata-tests.py` :5 tests d'édition/restauration exacte des deux métadonnées,
  refus des doublons, absences et tags invalides ; reçu `preparation-tests.json`.
- `recorded-cycle.test.ts` :6 scénarios, reçu `recorded-cycle-tests.log`.
  Spécification publique ETHUSD enregistrée, SL/TP admissibles, partiel puis
  perte réseau et état inconnu, nouveau journal relu après redémarrage simulé,
  réconciliation et déduplication, identifiant de fermeture divergent refusé,
  fermeture correcte simulée, course annulation/remplissage, arrêt, péremption,
  spread excessif et politique de production LIVE=false.

La classe de journal PostgreSQL est utilisée avec un serveur RPC fictif adossé à un
fichier synthétique vidé sur disque. Cela ne démontre pas une panne/reprise réelle de
PostgreSQL. Les identités, approbations et flags permissifs du scénario positif sont
des arguments de fonctions isolées ; aucun environnement de production modifié.

TypeScript `tsc --noEmit --incremental false` PASS ; ESLint des trois fichiers JS/TS
d'audit PASS sans erreur ni avertissement ; syntaxe Node/Python PASS.
L'avertissement Vite sur le futur chargeur de configuration reste visible dans le
log et ne constitue pas un échec. Aucun build produit répété.

Réutilisation, sans rejeu ni addition au nombre de nouveaux tests :

- Lot catalogue :249 tests, TypeScript/lint/build et63 empreintes documentés
  par `7b6404c3e4c4054bfe9e2d4b77fdb9852ed320fd`.
- Lot blockers :44 tests (8SL/TP,12démo,22SQL,2concurrence), preuves
  `316a07070bafbc55a72fcd2745862595d73cbbb5`, candidat `f630067`.
- Build/image/smoke et nettoyage sûr : `bf45e3fc22ade81f8f3775a020e3fcb6c4ce139e`.
- Sauvegarde fraîche/offsite : `018760c91ced7f458376c12b8e07d2ada0472e97`.

## Échecs d'audit expliqués et conservés

1. L'audit initial supposait à tort que les deux arrêts individuels étaient true.
   Le dump **antérieur** et la base actuelle confirment Kraken=false,
   MetaApi=true, **inchangés**, avec arrêt global=true. L'assertion a été corrigée
   pour vérifier l'invariance, sans modifier de protection.
   Voir `halt-baseline-comparison.json`, `postdeploy-state-initial-failure.json`
   et `postdeploy-diagnostic.json`.
2. La concaténation stdout/stderr des logs pouvait présenter un événement ancien
   après un événement récent. Le collecteur d'audit fusionne les flux et trie les
   horodatages Docker ; aucun changement de worker.
3. Le premier scénario de fermeture omettait l'identifiant de position dans le
   risque : rejet légitime `POSITION_ID_MISMATCH`. La fixture exige désormais ce
   refus puis vérifie une fermeture avec identifiant concordant. Le log d'échec
   initial est conservé. Aucun garde fournisseur assoupli.
4. La sortie de `runtime-probe.mjs` est passée de console.log à stdout.write pour
   satisfaire lint après le relevé réel ; aucune logique ni requête modifiée,
   aucun nouvel appel fournisseur nécessaire.

## Blocages et responsables

### Qualification démo MetaApi — titulaire et T1

`/opt/purama/apps/midas/runtime/metaapi-demo.env` est absent. Le compte réel et
le staging ne sont pas des substituts. Dans **Vantage → comptes de trading** et
**MetaApi → MetaTrader accounts**, identifier un compte **MT4 démo distinct**
déjà disponible, vérifier la propriété et l'accès autorisé. Ne pas étendre le
token de production ni recréer une clé sans nécessité démontrée.

Déposer par canal privé les seuls paramètres démo dans ce fichier root0600 :
`METAAPI_DEMO_ACCOUNT_ID`, `METAAPI_DEMO_REGION`, `METAAPI_DEMO_TOKEN`,
`METAAPI_DEMO_LOGIN`, `METAAPI_DEMO_SERVER`. Aucune valeur dans Codex.
Procédure exacte et conditions d'arrêt :
[`METAAPI-DEMO-QUALIFICATION.md`](../../deploy/ovh/METAAPI-DEMO-QUALIFICATION.md).

Après identité/séparation PASS, T1 doit qualifier dans un harnais isolé les ordres
démo bornés, la présence effective et le déclenchement SL/TP, modification,
annulation, fermeture, frais, réseau et reprise. L'ACK de déploiement actuel exclut
les ordres démo : obtenir une fenêtre de qualification spécifique.

### Kraken — T1 et responsable de la politique de risque

Le refus `KRAKEN_ATOMIC_PROTECTION_UNAVAILABLE` est conservé. Les preuves antérieures
portent sur un SL ou TP conditionnel isolé, sans garantir une double protection
atomique. L'alternative stop natif + TP logiciel a des courses annulation/vente
non qualifiées et exige une acceptation de risque distincte. Aucune nouvelle clé
n'est requise par ce constat. Voir
[`OMEGA-QUALIFICATION.md`](../../deploy/ovh/OMEGA-QUALIFICATION.md).

### Calendrier — accès fournisseur et contrat T1

La configuration existante a été recherchée : `COINMARKETCAL_API_KEY` présente,
aucune nouvelle clé. Une unique lecture HTTPS `GET https://api.coinmarketcal.com/v2/usage`
depuis le Mac a reçu **403**,319ms, TLS vérifié (`calendar-v2-existing-key.json`).
Le corps n'a pas été conservé : ce reçu ne distingue pas à lui seul refus de clé,
portée, restriction réseau ou filtrage de bordure. Aucun nouvel essai identique.

Le connecteur MIDAS V1 est volontairement fail-closed (`retired_endpoint`).
Le fournisseur documente un contrat V2 distinct et la fin de V1 :
[migration officielle](https://coinmarketcal.com/developer/docs/migration-v1),
[authentification](https://coinmarketcal.com/developer/docs/authentication).
Le titulaire du compte doit vérifier l'accès **Developer → API keys** existant,
la compatibilité V2 et les restrictions. Ensuite T1 pourra adapter et tester le
contrat réel ; aucune clé neuve ou source inventée n'est demandée automatiquement.

### Inférence et supervision — propriétaires réservés

FINAL16 T03 IAO/KARTA et T04 SMARANA : fournir le contrat/artefact canonique intégré,
endpoint autorisé, consentement/révocation mémoire, annulation et preuve de fin
d'inférence. Aucun second moteur ni poids lourd installé. Le calendrier indisponible
et l'inférence non vérifiée maintiennent HOLD.

MIDAS T06 supervision : lot local `fea032ca649b403aa8ccc255fbdbfd2c5c143558`,
preuves `00d6c827f5de94a3dd3cc85afb37fb963296b055`,21 tests annoncés et claim
DONE_LOCAL relu. Non intégré au candidat autorisé. Coordonner revue et future
qualification endurance/restauration sans rejouer les tests invariants.

MIDAS T07 interface : `c257d3d31cf6a42bca4c5208cb037b3f7517a8d4`, non intégré ;
ses deux échecs Node historiques hors delta et sa recette navigateur/build
restent à traiter par le propriétaire avant qualification commune.
MIDAS T08 clients : `a73dbb056fc66b10fc1f6ee0643aceef913e04d2` et `02db0c1`,
livrés localement, contrat central Stripe et recette clients encore externes.
Aucune fusion ni écriture dans leurs worktrees.

### Approbations financières — décision humaine séparée

Consentements système du propriétaire conservés :
Kraken17octobre07:04:21.042544UTC et MetaApi17octobre07:04:31.702552UTC,
pending, non révoqués, approved_at=NULL, sans référence. Trois acceptations légales.
La définition du RPC déployé correspond exactement à la migration candidate ;
EXECUTE réservé à service_role, refusé à anon/authenticated.

Le code ne désigne pas de responsable financier nominatif. Le propriétaire Google,
le rôle super_admin et la possession de service_role ne constituent pas ce mandat.
Après qualification technique, une décision réelle doit identifier le responsable,
son mandat, compte/fournisseur, périmètre/durée, limites inchangées et référence
vérifiable. Un opérateur habilité utilise alors le RPC restrictif sur la demande
existante, sans fabriquer de référence ni recréer le consentement.
[`FINANCIAL-APPROVAL.md`](../../deploy/ovh/FINANCIAL-APPROVAL.md) décrit les paramètres ;
son état historique « migration préparée » est remplacé par le présent reçu :
**migration maintenant appliquée, aucune approbation effectuée**.

## Reprise, sauvegarde et rollback

Sauvegarde fraîche : `/opt/purama/apps/midas/backups/20261020T151812Z`,
répertoire0700/fichiers0600, cinq artefacts CMS chiffrés, inventaire PostgreSQL
et empreintes contrôlés. Copie chiffrée hors OVH :
`/Users/matissdornier/.local/share/midas/recovery/20261020T151812Z`.
Déchiffrement et comparaison des cinq artefacts effectués en mémoire, sans
écriture de données en clair sur le Mac.

Rollback épinglé :
`813580358398ad2aea348d655d3ad9e9401e8010`,
image `sha256:e1a3692d273bf3c9e71f6c27ed872e37ac217c612453d62f3eb39b8d2fa0f5c2`.
La logique validée de `deploy.py` rétablit uniquement les deux métadonnées et les
quatre services. Elle conserve le token **courant**, toutes les données et la
migration SQL plus restrictive. Ne pas restaurer un ancien coffre entier ni le
token précédent pour un rollback applicatif. Une restauration de base plus
ancienne exige de réappliquer cette migration avant toute approbation future.

Rollback non exécuté car déploiement PASS. Le lanceur actuel est à usage borné :
il attend l'ancienne baseline et un reçu absent ; **ne pas le relancer après ce
déploiement**. Toute nouvelle release ou reprise après la fenêtre nécessite un
ACK actualisé et des contrôles frais. Aucun nouveau service, abonnement ou achat
effectué ; coût facturé des services existants non mesuré dans ce lot.

## État final

Personnel réel, clients et autonomie complète : **BLOCKED**, pas READY.
Les corrections autorisées de ce candidat sont déployées et les contrôles bornés
passent. Prochain travail : dépendances canoniques et qualification démo séparée,
puis décisions financières légitimes. Aucun motif pour répéter les validations
de token, recréer les consentements ou refaire le build inchangé.

GitNexus `detect_changes(scope=staged)` avant scellement : risque LOW, aucun symbole
produit ni flux affecté. Index privé antérieur aux ajouts opérationnels ; contrôle
manuellement complété par absence de delta src/migrations/deploy depuis f630067
et par limitation du staging au seul dossier de preuves. Demandes de coordination :
`integration-dependencies.md`, copie du canal partagé T1.
