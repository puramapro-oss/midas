# MIDAS T01 — qualification technique du 27 octobre 2026

Le candidat corrigé est `760adaf0c8192256fbff002344f119253efcc7ef`, arbre
`d543d08e257ac086a0f4b659665dea23bdf0d80a`, descendant direct de
`f6d3c37e00dd9fc3da1f4f09fbb593782f4299c5`. Le seul delta produit est la
disponibilité du formulaire de connexion pendant son hydratation. Les preuves
f6 restent conservées ; elles ne sont pas présentées comme preuves du correctif.
Il ne constitue pas une autorisation financière ni une certification globale.

## Identités immuables du candidat corrigé

| Objet | Identité exacte |
|---|---|
| Source | `760adaf0c8192256fbff002344f119253efcc7ef` |
| Arbre | `d543d08e257ac086a0f4b659665dea23bdf0d80a` |
| Image linux/amd64 | `sha256:577707603f0d439856251a6a317b51a2b48d3137f89b1d28f4e2d29f7cbfc69c` |
| Configuration OCI | `sha256:00c9eb2306bf63333780a7f4e2ba0645aecc1a118a8abcd768979a9fdffaa3bd` |
| Archive OCI | `candidate-760adaf.oci.tar`, 95 777 280 octets ; SHA-256 `4e15e7ac634b34b080ea80f478f683ab7bbcfec66cda437be5699d344e5e1326` |
| Build ID de cette image | `W3Xj0M4Y056RZ7nDM2bvH` |
| Rollback / production préservée | `sha256:b9c754fb5c5fbe1ca6217967f33a5285f69512d48c9704be60a208a216165ab3` |
| Source du rollback | `6356c2b9478bc730523c72c98f6a9f53a164e825` |
| Build ID rollback | `UwFJ8nzykmT6PmEYkcnCo` |
| Sauvegarde fraîche restaurée | `20261027T205440Z`, cinq objets chiffrés, `renewal-760adaf/` |

L’image f6 `b34e530a…`, ses archives et la sauvegarde initiale `20261027T185607Z`
restent conservées ; identités intégrales dans `release-candidate.json`.

Les matériaux distants restent sous
`/srv/purama-data/midas-technical-closure-f6d3c37-20261027/` sur le disque additionnel.
Les 58 fichiers des packages locaux hors dépôt sont épinglés dans
`packages-snapshot.json`. Leur snapshot fait partie de la provenance de build.
Le build utilise le Dockerfile exact et les deux paramètres publics Supabase
existants par secret BuildKit en mémoire ; aucune clé fournisseur n'est créée.

## Résultats frais et limites

| Étape | État | Preuve et portée |
|---|---|---|
| Propriété et reprise | PASS | Claim T01 exclusif, politique démarrage PASS, six WIP étrangers inchangés ; aucun nouveau terminal |
| PostgreSQL OVH isolé | PASS | `postgres-stage.json`, `postgres-runtime.json` ; PostgreSQL 15.8 épinglé, six namespaces privés, réseau sans interface hôte, aucun port hôte, fsync/WAL actifs |
| Sauvegarde fraîche chiffrée | PASS | `renewal-760adaf/backup.json` : PostgreSQL, rôles sans mots de passe, wrapper GraphQL, configuration protégée et RDB ; production gardée et quatre services healthy |
| Copie hors OVH | PASS | `renewal-760adaf/offsite.json` : cinq hashes chiffrés et cinq déchiffrements vérifiés sur Mac ; clé privée non transférée |
| Restauration réelle PostgreSQL | PASS | `renewal-760adaf/restore.json` : restauration depuis la copie hors site, 29 tables, huit extensions, GraphQL fonctionnel, consentements/journal/Stripe/risques et halt conservés ; empreinte des risques identique à la production |
| Erreur SQL fatale | PASS | `restore-additional-checks.json` : `SELECT 1/0` renvoie un échec ; aucun succès silencieux |
| Restauration Redis | PASS | `renewal-760adaf/redis-restore.json` : RDB effectivement chargé par Redis 7.4.11 exact, PING/PONG, 0 clé conforme au RDB sauvegardé ; l'échec Valkey 8 initial est conservé |
| Schéma et pool démo isolés | PASS borné | `demo-pool-runtime.json` : migration exacte, six tables RLS, rôle limité, journal append-only, halt non modifiable ; vrai ledger f6 connecté, compte non provisionné refusé, zéro compte/approbation/ordre |
| Isolation entre bases | PASS | `demo-pool-database-isolation.json` : le rôle démo ne peut pas se connecter à la base de production restaurée ; Unix socket privé, aucun endpoint TCP/TLS |
| E2E f6 Chrome/WebKit | PASS scénarios / FAIL fiabilité login | `e2e-qualified-scenarios.json` : 17 parcours critiques, 7 sécurité, 25 fautes paper couverts par navigateur ; perte email reproductible dans le diagnostic passif |
| Correctif login / régression | PASS | `LOGIN-CORRECTION.md`, `login-node24-gates.json`, `e2e-login-hydration.json` : unité, TypeScript, ESLint, build, SSR retardé et 40 saisies par navigateur |
| E2E Chrome du nouveau SHA | PASS | `e2e-final-760adaf.json`, checkout propre : 17 contrôles critiques + 7 sécurité + 25 cas paper consignés, zéro pageerror ; marché synthétique, aucun broker |
| E2E WebKit du nouveau SHA | FAIL strict | Les mêmes 49 scénarios sont consignés ; deux pageerrors `daily-gift ... access control checks` font échouer la gate finale, exit1. Aucun filtre ajouté |
| Cause WebKit | PASS reproduction / BLOCKED moteur | `WEBKIT-NAVIGATION.md`, `webkit-navigation-control.json` : mécanisme reproduit sans MIDAS/auth/SW, même origine, exception catchée et zéro rejet non géré. Ce contrôle ne corrèle pas individuellement les deux occurrences E2E |
| Image exacte | PASS | `candidate-image-760adaf.json` : compilation, TypeScript et build Dockerfile PASS ; `image-rollback-760adaf.json` : 19 couches vérifiées et démarrage effectif |
| Rollback de l'image | PASS isolé | `rollback-stage.json`, `image-rollback-760adaf.json` : export du manifeste de production, 19 couches vérifiées ; démarrage candidat puis rollback, HTTP statut/login 200 et page protégée 307 |
| Production préservée | PASS lecture seule | `final-production-readonly.json`, 19:59:13 UTC : quatre services healthy/restart 0 sur b9c754, gardes false/A/DENIED, halt true et empreinte des risques identique ; HTTPS statut/login 200. Gardes et quatre services revérifiés à la sauvegarde 20:54:40 UTC |
| Bascule de production / rollback complet en production | BLOCKED / NOT_TESTED | Aucun chargement Docker, changement de service, migration ou bascule effectué ; contrôle de promotion et autorisation ciblée encore nécessaires |
| MT5 démo MetaApi/Vantage | BLOCKED | Identité DEMO mt5 distincte et permission déclarée PASS ; devise EUR incompatible avec le contrat USD du candidat, `demo-currency-check.json` |
| Instrument sous plafonds | PASS observation / BLOCKED admission | Relevé borné `demo-liquid-stock-search.json` : plusieurs actions respectaient notionnel/spread/fraîcheur ; aucune ne lève le refus de devise, marge non qualifiée |
| Ouverture, SL/TP, modification, fermeture, réconciliation broker | BLOCKED / NOT_TESTED | Aucun ordre démo ou réel ; aucun fill ni protection attachée réellement observés |
| NIYAMA, D2, réarmement | BLOCKED | Décision nominative/mandat non fournis ; `APPROVAL-AND-REARM.md` préparé, aucune approbation, aucun réarmement |
| Arrêt des runtimes T01 | PASS | `runtime-closure.json`, 21:27:56 UTC : trois conteneurs stopped/pid0, quatre cgroups vides, builder et relais arrêtés ; données/preuves/états conservés, aucun processus tiers arrêté |

Le statut HTTP de marché est dégradé dans le test d'image, attendu avec un réseau
limité à loopback. Les PASS de démarrage ne prétendent pas qualifier une connexion
Kraken ou un ordre broker. La restauration de configuration a été vérifiée par
déchiffrement et empreinte ; ses secrets ne sont pas installés dans les runtimes
de test. Une restauration de base sur production n'est pas autorisée par ce dossier.

L’E2E exact-SHA utilise le build `ASX3V96jZ35YimZWhxZbH`. L’image OCI utilise
`W3Xj0M4Y056RZ7nDM2bvH` : même source, constructions distinctes. L’image exacte
a reçu un smoke test de démarrage, pas l’E2E complet. Le verdict global reste
FAIL/BLOCKED ; les 49 scénarios consignés par navigateur ne sont pas « 98 tests
PASS ». Le `passed:false` original est conservé.

## Corrections du harnais et delta login borné

Le harnais historique était lié à macOS et au transport Binance. Le module
`linux-backend-hook.mjs` vérifie les hashes des fichiers avant toute adaptation
en mémoire. Il fournit PostgreSQL/PostgREST/Auth Linux épinglés, corrige l'entrée
stdin OpenSSL, ajoute la migration Kraken déjà canonique à la base synthétique,
utilise les réponses OHLC Kraken et leur requête exacte, puis fournit l'Origin
HTTPS requis par le contrôle CSRF aux requêtes API Playwright avec cookie.
Les oracles financiers indépendants, les cas de faute, les contrôles de sécurité
et les délais d'expiration réels restent actifs. Les 180 bougies historiques
sont converties sans changer leurs valeurs ; `kraken-fixture.test.mjs` : 5/5 PASS.
Le delta TLS : 11/11 PASS. L'accès externe du build est limité au relais des deux
domaines Google Fonts ; aucun accès broker depuis les namespaces de test.

Échecs intermédiaires conservés : v1 stdin OpenSSL ENXIO ; v2 polices sans accès
réseau ; v3 migration Kraken absente du harnais ; v4 assertions de pagination
Binance obsolètes ; v5 Origin absent sur APIRequestContext. Ils ne prouvent pas
un défaut du moteur f6. Les logs `e2e-run*.log` et rapports associés sont retenus.
Le build natif lent a été arrêté proprement et remplacé par un builder overlayfs
privé ; ses artefacts restent présents. L'export Docker moderne identifie l'image
par son manifeste OCI, pas son digest de configuration : les deux ont été
contrôlés séparément. Le montage `/proc/<pid>/root/tmp` du pool a été refusé ;
un socket nommé sous le volume PG privé résout ce problème, sans réseau partagé.

## Preuves antérieures réutilisées

Les validations déjà vertes des fichiers financiers inchangés ne sont pas
rejouées : Vitest 84/84, Node 50/50, modes 22, helpers navigateur 3, backup statique
4, TypeScript/lint, build 184 pages et navigateur anonyme Chrome/WebKit. Les
310 live-engine, 49 paper, 95 intégration, 6 workers, 98 runtime T08 et huit
contrôles PostgreSQL natifs sont des preuves historiques, pas des exécutions
fraîches de ce dossier. Les nouveaux E2E et le build OCI apportent les preuves
différentielles manquantes ; aucun test à zéro cas n'est compté PASS.

GitNexus reste UNKNOWN : index stockage version 43, runtime lecture version 42.
Les tentatives impact et detect-changes sont conservées comme échecs d'outillage,
sans réindexation globale ni claim de graphe PASS. Impact LoginContent tenté ;
revue manuelle : six contrôles de la seule page login, aucun flux financier.
`gitnexus-detect-final-escalated.log` conserve l’échec précis 43/42 après
résolution du refus sandbox EPERM. ESLint du delta est PASS, exit 0.

Le rapport T08 de 19:08 heure locale (18:07:42 UTC) précède la réconciliation
du registre à 18:13 UTC et la clôture à 18:23:26 UTC. Son indication du verrou
`MIDAS-T01-REPRISE-20261027-1808` actif est historique. La présente mission a
un claim distinct, `MIDAS-T01-TECHNICAL-CLOSURE-F6D3C37-20261027`, sans reprise
du verrou d'un processus étranger. Les anciennes entrées sont conservées.

## Refus restant à lever, propriétaire et action indispensable

| Condition | Origine | Correction / décision attendue | État |
|---|---|---|---|
| WebKit pageerror de navigation | Moteur navigateur / T05 infrastructure | Reproduction isolée acquise ; correctif moteur/version à démontrer, puis contrôle différentiel. Ne pas ignorer l’erreur ni supprimer l’assertion | BLOCKED |
| E2E de l’artefact OCI exact | Qualification / T05 puis revue T08 | Le smoke image PASS ne remplace pas le cycle complet sur cet artefact ; poursuivre après correction WebKit avec configuration de test isolée | BLOCKED |
| Démo EUR vs risque USD | Protection volontaire MIDAS, `account-demo-market.ts` et `server-admission.ts` | Titulaire : désigner un MT5 démo USD existant. Sinon nouveau candidat avec conversion de devise qualifiée ; ne pas supprimer le contrôle | BLOCKED |
| Marge et protections broker effectives | MetaApi/Vantage, non prouvées par `tradeAllowed=true` | Compte compatible, cotation fraîche, marge, autorisation démo bornée puis cycle complet observé | BLOCKED |
| Adoption runtime démo | T08/runtime + PostgreSQL | Examiner le pool/schema privés qualifiés et adopter une configuration liée au vrai compte démo, avec scheduler désactivé tant que non autorisé | BLOCKED |
| `LIVE_TRADING_ENABLED=false` | Garde MIDAS / compose | Opérateur après décision ciblée et qualification ; aucune modification dans cette mission | BLOCKED |
| `MIDAS_D2_DECISION=A` | Décision canonique de Tissma | Décision financière applicable, pas une valeur déduite d'une demande de correction | BLOCKED |
| `NIYAMA_LIVE_EXECUTION=DENIED` / consentement non approuvé | Autorité MIDAS + consentement persistant distinct | Approbateur mandaté, référence réelle, RPC compare-and-set déjà déployé ; ne pas recréer le consentement | BLOCKED |
| `trading_halted=true` | Arrêt d'urgence volontaire | Réconciliation et réarmement contrôlé distinct après les preuves et décisions applicables | BLOCKED |
| Promotion et fenêtre | T01/opérateur | Revue indépendante du candidat/image/preuves, sauvegarde encore fraîche, autorisation visant SHA/digest/services/fenêtre | BLOCKED |

Les permissions MetaApi auparavant refusées ne sont plus déclarées manquantes :
le jeton démo distinct est disponible. Aucune nouvelle clé ni aucun nouveau
compte n'a été créé. Le libellé historique « aucun instrument admissible » du
relevé boursier inclut le filtrage de devise : ce n'est pas la preuve que tous les
instruments dépassent le plafond. AAPL à 0,1 lot valait 34,734 USD avec 2,30 bps
et 895 ms au relevé ; ce prix historique ne peut autoriser un ordre ultérieur.

Pour le périmètre plus large « MIDAS 100 % », restent aussi distincts : validation
MT4 réel et supervision prolongée, limites Kraken de double protection native,
observations serveur des modes multi-IA et qualification version/droits/méthode
Jev. Ces points ne sont pas masqués par la réussite de l'infrastructure.

## Reprise précise

1. Lire `release-candidate.json`, ce rapport et le manifeste de preuves.
2. Vérifier les réservations et réacquérir seulement le périmètre nécessaire.
3. Réutiliser les images, restaurations et résultats inchangés. Ne pas relancer
   les anciens audits ; contrôler seulement dérive, fraîcheur et nouveaux deltas.
4. Recevoir le compte démo existant compatible et le mandat nominatif demandé.
5. Suivre `APPROVAL-AND-REARM.md` ; aucun ACK historique n'est étendu à ce candidat.

Le SHA produit corrigé est 760adaf ; le commit de clôture ajoute uniquement
des preuves et états. Aucun push,
déploiement, activation réelle ou ordre n'est réalisé par ce dossier.

Les attributions T02–T08 sont explicites dans les deux registres et les sept
claims FOLLOWUP-760ADAF; acceptation par chaque propriétaire encore attendue
au moment de ce commit. Voir `HANDOFF-ASSIGNMENTS.json` et
`OWNERSHIP-RECONCILIATION.md` : 67 worktrees, 56 anciens claims au total,
huit historiques sans clôture concordante conservés. T05 sera le seul opérateur
de la suite isolée après libération T01; aucune réserve tierce supprimée.

## Réponses indispensables, demandées et encore absentes

Les deux questions ont été réaffichées à la demande de l’utilisateur : référence
non secrète d’un compte MT5 démo USD existant ; identité, mandat et référence de
décision de l’approbateur NIYAMA. L’instruction générale « active tout » ne fournit
pas ces données et ne remplace pas la qualification broker préalable exigée.
Aucune réponse, aucun consentement, aucun ACK ou numéro de décision n’est inventé.

Renouvellement : les cinq objets du 20:54:40 UTC sont chiffrés et copiés hors
OVH, leurs déchiffrements vérifiés. La nouvelle base `midas_restored_760adaf`
a été restaurée effectivement depuis cette copie à 20:57:40 UTC ; l’ancienne
base n’est pas écrasée. Rôles/GraphQL/config identiques par hash, dump PG et RDB
renouvelés. Redis 7.4.11 a chargé le nouveau RDB à 20:58:05 UTC, PING/PONG,
0 clé et intégrité PASS ; ce runtime de restauration a été arrêté.
Fraîcheur de promotion à revérifier, échéance actuelle 22:54:40 UTC.
