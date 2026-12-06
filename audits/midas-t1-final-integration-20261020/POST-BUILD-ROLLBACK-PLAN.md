# Candidat T1 intégrant le ledger T08 — post-build et retour arrière

État de ce livrable : **PLAN PRÉPARÉ, aucun build, commande Docker, SSH, migration ou déploiement exécuté par ce sous-lot**. Le candidat final et son digest seront fournis par le reçu du build du parent ; aucun SHA de candidat n'est supposé ici.

## Baseline conservée et limite essentielle

La production constatée par les preuves existantes est `f630067fcbf7a4e51aa8a111da992094e26216e5`, image `sha256:a348a758059fd5825c6bc58ca87981372a515cd29b74afb04ceb710f0c1ca91f`. Sauvegarde contrôlée le 20 octobre 2026 à 20:40:53 UTC : `/opt/purama/apps/midas/backups/20261020T204046Z`, cinq fichiers chiffrés, empreintes et inventaire PostgreSQL vérifiés (`backup.json`). Ce reçu est une preuve historique ; sa fraîcheur et la copie hors hôte doivent être recontrôlées dans la fenêtre effective.

**L'image f630 est retenue, pas certifiée comme repli métier après activation du ledger Stripe.** Le test différentiel `owners/differential-results.json`, cas `webhook_ledger_rollback`, montre : nouveau routeur, événement `completed` → zéro handler ; ancien routeur pré-ledger → un handler. Les signatures et effets financiers étaient simulés : cela prouve une redistribution, pas un paiement dupliqué réel. Conserver la table ne rend pas l'ancien binaire conscient du ledger.

Un `docker image inspect`, `compose config --quiet`, `bash -n` ou un smoke sans réseau ne qualifie donc pas ce rollback métier. Le plan historique `deploy/ovh/PROTECTION-DEPLOYMENT-PLAN.md` concerne une génération pré-ledger et ne constitue pas l'ACK du présent candidat.

## Variables et identités nécessaires

- `CANDIDATE` : SHA complet du commit final, immuable, présent dans le reçu `PASS_BUILD_ONLY`.
- `BASELINE` : SHA complet réellement observé sur les quatre services avant intervention ; attendu f630 ci-dessus. Toute divergence exige une nouvelle comparaison, pas un remplacement silencieux.
- `BUILD_RECEIPT_PATH` : reçu privé sous `/opt/purama/apps/midas/runtime/`, contenant `candidate`, `baseline`, `image`, `rollback_image` et `status=PASS_BUILD_ONLY`.
- `FALLBACK` : futur commit distinct contenant le lot ledger-aware qualifié, avec digest propre ; **aucune image ainsi qualifiée n'est prouvée par ce livrable**.
- Autorisation FINAL16 : candidat/digest, fallback/digest, liste des migrations et empreintes, quatre services exacts, fenêtre UTC de début/fin, stratégie de rollback. L'ancien ACK f630 n'autorise pas ce candidat.

Les tags ne suffisent pas : les digests du reçu et les empreintes des sources reçues doivent correspondre aux images et releases conservées.

## Gate 1 — Contrôle hors ligne de l'image construite

Script prêt : `verify-candidate-offline.py`. Il remplace la logique spécifique à f630 du précédent `audits/midas-t1-ovh-space-20261020/verify-image-and-rollback.py`, sans modifier ce fichier scellé.

L'opérateur lui fournit un préambule par `runpy`, une fois les trois variables affectées depuis les preuves réelles. Commande à exécuter **sur OVH seulement après fin du build et coordination du smoke** :

```bash
python3 - "$CANDIDATE" "$BASELINE" "$BUILD_RECEIPT_PATH" "$VERIFIER_PATH" <<'PY'
import runpy, sys
runpy.run_path(sys.argv[4], run_name='__main__', init_globals={
    'CANDIDATE': sys.argv[1],
    'BASELINE': sys.argv[2],
    'BUILD_RECEIPT_PATH': sys.argv[3],
})
PY
```

`VERIFIER_PATH` est le chemin du script vérifié transféré dans le périmètre MIDAS, avec son empreinte de `post-build-plan-evidence.json`. Aucun secret ne figure dans ces arguments. Un préambule absent, tag non immuable, reçu hors `runtime`, digest incorrect, image root/live ou volume implicite provoque un refus.

Contrôles effectués par le script lorsqu'il sera exécuté :

1. Reçu exact, images candidat et baseline conservées, utilisateur non-root et `LIVE_TRADING_ENABLED=false` dans leurs configurations.
2. Compose candidat et baseline valides sans affichage de configuration ; présence de `app`, `watchdog`, `live-worker`, `analysis-worker` ; syntaxe du script de rollback, sans l'exécuter.
3. Un conteneur éphémère du digest candidat, sans pull, `--network none --read-only --user 1001:1001 --cap-drop ALL --security-opt no-new-privileges`, 256 Mio, 0,5 CPU, 64 PID, pas de healthcheck, tmpfs 64 Mio et aucun volume monté.
4. Syntaxe des quatre points d'entrée app/watchdog/live-worker/analysis-worker et des dépendances : dix fichiers au total. Aucun point d'entrée n'est lancé. Neuf modules auxiliaires/worker sont comparés par SHA-256 aux sources immuables, dont `supervision-evaluators.mjs`.
5. Imports des seuls modules purs de supervision : quatre observations fictives, portée `endpoint_observations_only`, `fullQualification=false`, aucun ordre/restart autorisé ; données d'ordres/réconciliation absentes maintenues `unknown` et readiness fausse. `fetch` interdit et compté.
6. Conteneurs existants, volumes et empreinte du coffre inchangés. Un timeout ne permet de supprimer que le conteneur smoke créé par cette exécution, après vérification de son label unique et de son image ; jamais un service existant.

Sortie attendue : `PASS_OFFLINE_IMAGE_ONLY`, **`deployment_ready=false`**, `business_rollback.status=BLOCKED`. Le script ne contrôle pas le comportement du serveur démarré, HTTPS, OAuth, Stripe réel, PostgreSQL distant, une restauration ou les protections exécutées chez un courtier.

Validation locale du script : **8/8 tests de fixtures PASS**, compilation Python et syntaxe du JavaScript embarqué PASS. Aucun smoke Docker encore exécuté par cette preuve.

## Gate 2 — Repli compatible avec le ledger, obligatoire avant promotion

Réutiliser `owners/ledger-fallback-manifest.json` : proposition basée sur T1 `2f604d31cf6039a602da022ebc089adb30e04082`, douze chemins atomiques T08. Le manifeste décrit les octets des deux transports webhook, handlers paiement/Connect, helper de persistance, ledger, tests associés et migration. Le parent doit fixer le commit/digest réel du repli après ses propres gates ; le manifeste ne représente pas une image disponible.

Le repli doit conserver :

- `/api/stripe/webhook` **et** `/api/internal/stripe-fulfillment` raccordés au même ledger ;
- l'erreur SQL bloquante avant finalisation et les règles d'identité/propriétaire ;
- les états `processing`, `completed`, `manual_review`, la validation du payload et du token de claim ;
- les protections financières T1, `LIVE_TRADING_ENABLED=false`, D2A/NIYAMA, arrêts, limites et consentements ;
- la table/RPC du ledger et les migrations restrictives déjà appliquées.

Qualification obligatoire sur **candidat et repli exacts** :

| Scénario isolé | Preuve attendue |
| --- | --- |
| Événement `completed` rejoué par chacun des deux transports | Zéro nouvel appel métier |
| `processing` courant puis périmé | Aucune double application ; périmé mis en revue manuelle selon contrat |
| `manual_review` | Aucune reprise financière automatique |
| Même identifiant, type/objet/hash divergents | Conflit refusé, pas de modification d'un autre événement |
| Mauvais claim_token | Refus de completion/quarantaine d'un autre claim |
| Erreur SQL explicite ou résultat absent | Pas de completion mensongère ni grant d'accès indu |
| Deux requêtes concurrentes et arrêt avant/après effet | Une seule acquisition ; reprise inconnue mise en revue, aucun rejeu implicite |
| Permissions SQL/RLS et transactions | anon/authenticated sans lecture/mutation/RPC ; service seul selon contrat ; rollback transactionnel prouvé |
| Retour candidat → repli avec ledger rempli fictivement | Les mêmes événements restent dédupliqués ; aucune réinitialisation du ledger |

Les preuves composants ou PostgreSQL embarqué sont utiles, mais ne remplacent pas une preuve native de concurrence/crash quand elle est requise. Le Mac reste à 32/32 segments SysV ; coordonner le harnais privé ailleurs ou sa disponibilité, sans toucher aux segments tiers. L'image f630 doit rester conservée pour l'analyse et une récupération compatible qualifiée ultérieurement ; elle n'est pas le fallback post-ledger par défaut.

## Gate 3 — Migration et fenêtre des quatre seuls services MIDAS

Avant toute écriture : ACK exact, ressources, LOCKS, sauvegarde chiffrée fraîche/déchiffrable/hors hôte, inventaire des services et volumes, empreinte privée du coffre, comptages/empreintes privés des consentements, limites, arrêts et données financières. Aucune donnée privée ne doit être publiée dans les reçus.

Liste connue à comparer au catalogue réel et au manifeste final :

1. `supabase/migrations/20261020170000_stripe_webhook_ledger.sql` — lot T08 additif, table/RPC service-only, empreinte libérée `a069c872885098168f24ea78fd6e582819062393126451eee41f78e2b602d09f` ;
2. `supabase/migrations/20261020190000_live_execution_identity_guards.sql` — gardes restrictifs T1, empreinte validée `539361fb69bd22ac81a8d91a59c3fe61661fda5beaf5ccd014c85e17277fadf1`.

Ne pas appliquer aveuglément une migration déjà présente ni un autre fichier du répertoire. Si le candidat final ou les empreintes diffèrent, refaire seulement la revue affectée. Les 42 tests SQL T1 ne prouvent pas les fonctions Stripe T08 ; leurs gates restent séparés.

L'opérateur doit choisir et qualifier la transition des deux transports webhook : absence de chevauchement non maîtrisé entre ancien binaire pré-ledger et nouveau binaire, requêtes en vol drainées et comportement de reprise documenté. Aucun gate de pause webhook MIDAS n'est prouvé dans le produit ; NIYAMA Checkout ne met pas les webhooks en pause. Une courte indisponibilité de **l'app MIDAS seule**, si retenue, exige une fenêtre explicite et une qualification du transport/retry. Ne pas arrêter Traefik partagé ou changer des clés pour simuler ce protocole.

Après ces gates seulement, les migrations autorisées sont appliquées via le conteneur PostgreSQL MIDAS existant, dans une transaction avec `ON_ERROR_STOP=1`, limites de temps et preuve après application. Commande de transport SQL prévue, sans secret ni exécution ici :

```bash
cat "$RELEASE/source/supabase/migrations/20261020170000_stripe_webhook_ledger.sql" \
    "$RELEASE/source/supabase/migrations/20261020190000_live_execution_identity_guards.sql" |
  docker exec -i \
    -e 'PGOPTIONS=-c lock_timeout=5s -c statement_timeout=30s' \
    purama-midas-supabase-db-production \
    psql -X --single-transaction -v ON_ERROR_STOP=1 -U supabase_admin -d postgres
```

Cette commande suppose que la revue a confirmé **ces deux migrations absentes et ces empreintes exactes** ; sinon constituer la liste exacte restante avant tout appel. Elle n'approuve aucun consentement et n'invoque aucune RPC financière. Une erreur SQL entraîne un arrêt, jamais une poursuite avec un état supposé.

Déploiement, après fixation sécurisée de la configuration MIDAS par la procédure existante sans écraser le coffre :

```bash
MIDAS_DEPLOY_ROOT="$RELEASE" MIDAS_IMAGE_TAG="$CANDIDATE" LIVE_TRADING_ENABLED=false \
  docker compose --project-name purama-midas \
    --env-file /opt/purama/apps/midas/runtime/.env \
    -f "$RELEASE/source/deploy/ovh/compose.yaml" \
    up -d --no-build --no-deps --force-recreate app watchdog live-worker analysis-worker
```

Aucun `compose down`, purge, retrait de volume, relance PostgreSQL/Supabase/Traefik/Valkey/staging ou service tiers. Aucun ordre ni qualification par mutation fournisseur.

## Gate 4 — Contrôles après déploiement, puis éventuel repli

Vérifier le digest exact des quatre services, leur santé, HTTPS avec vérification TLS, `/login`, redirection Google et session propriétaire via parcours autorisé, REST/RPC et refus des requêtes non autorisées. Recontrôler les préflights affectés, le journal/observabilité et les données fraîches sans envoyer d'ordre. L'absence d'état complet de supervision reste un blocage explicite : ne pas transformer les quatre sondes en qualification globale.

Comparer l'état précédent/après : secrets et token identiques, consentements pending inchangés, limites/D2A/NIYAMA/arrêts identiques, `LIVE_TRADING_ENABLED=false`, aucun ordre/position nouveau, conteneurs tiers inchangés. Vérifier la présence et les ACL du ledger ; ne jamais fabriquer un événement Stripe signé ou créer un paiement réel pour faire passer ce contrôle.

En cas d'échec :

- **Avant migration et avant exposition du nouveau code** : ne rien promouvoir, conserver la production constatée f630 ; aucun rollback exécuté à prétendre.
- **Après migration ou exposition** : utiliser uniquement le `FALLBACK` ledger-aware préqualifié et son digest, avec la même commande bornée aux quatre services, variables pointant sur sa release. Garder le schéma, les lignes du ledger, les gardes SQL restrictifs et le coffre actuel. Rejouer les contrôles affectés.
- **Repli qualifié indisponible** : promotion BLOCKED. Ne pas improviser un retour pré-ledger, un retrait de webhook/clé, un arrêt partagé ou une restauration de dump. Une réparation en avant ou un protocole MIDAS de maintenance doit être qualifié et coordonné.

Un retour d'image ne restaure pas une sauvegarde de base : restaurer le dump supprimerait les événements Stripe/écritures légitimes postérieurs et ne doit pas servir de rollback ordinaire. Une reprise après sinistre est un exercice distinct avec reconciliation des événements externes.

## Statut final de ce plan

- **PASS préparé/testé localement** : vérificateur hors ligne, huit tests fixtures, syntaxe Python/JavaScript, protections de périmètre, plan et empreintes.
- **PASS historique réutilisé** : image f630 conservée et sauvegarde/inventaire selon `backup.json`.
- **NON TESTÉ ici** : nouvelle image, smoke Docker, migrations OVH, déploiement, routage réel et rollback exécuté.
- **BLOCKED avant promotion** : candidat/digests/ACK exacts, repli ledger-aware construit et testé, qualification de transition webhook/migrations et gates native concurrence/reprise requis. Aucun de ces blocages ne demande une nouvelle clé ou une approbation financière artificielle.
