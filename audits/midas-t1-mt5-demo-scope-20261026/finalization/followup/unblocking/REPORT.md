# MIDAS — levée différentielle des blocages, 27 octobre 2026

Base réellement disponible : `29cc62e0b30fe83b3f7026293e6b46457177d9a7`, branche `codex/midas-t01-integrated-20261025-r2`. `2f9cc62` demandé ne se résout pas ; le rapport canonique followup et HEAD29cc ont été contrôlés. Livraison : commit contenant ce rapport, sans réintégration T02–T09. Réservations racine et .coord vérifiées, six WIP étrangers conservés octet pour octet (`preservation.json`).

## Corrigé et testé localement

`src/lib/live-execution/account-demo-market.ts` fournit le lecteur serveur manquant. Il réutilise le transport JSON, le calcul de marge non exécutant et le validateur SL/TP existants ; aucun nouveau moteur ni SDK. L'identité MT5 DEMO Vantage, login/serveur/devise, compte et credential distincts du MT4, scope propriétaire et symbole sont vérifiés. Le lecteur n'autorise que trois lectures MetaApi et POST calculate-margin, jamais `/trade`. Contrat linéaire, lot/pas, spread/slippage, prix frais avant et après calcul, marge du volume demandé et réserve libre sont obligatoires. Déduplication en vol, cadence et Retry-After communs à tous les symboles du lecteur, aucun retry automatique/cache périmé/abonnement persistant, erreurs privées expurgées. Une instance doit rester liée à un compte et réutilisée côté serveur ; construire un lecteur par requête n'est pas un cache partagé global.

`account-demo-runtime.ts` compose explicitement ce lecteur avec le ledger/adaptateur/noyau de risque déjà présents, transmet une intention détachée et refuse une exposition sous-évaluée avant accès ledger. Le prix de l'intention n'est jamais réécrit lors d'un retry : l'idempotence durable garde son payload. La référence ask est conservatrice pour les deux côtés ; un prix attendu inférieur est refusé, pas ajusté silencieusement. La factory n'installe aucun scheduler et n'active aucun compte. Aucun import applicatif/worker du runtime n'existe à ce jalon.

| Commande réellement exécutée dans le worktree r2, Node24.21.0 existant | Résultat |
|---|---|
| `node node_modules/vitest/vitest.mjs run` | **678/678 PASS,56 fichiers**, y compris modes/Jev, lecteur démo et composition ; `vitest-final.log` |
| `node node_modules/typescript/bin/tsc --noEmit --incremental false` | **exit0**, `typecheck-final.log` |
| `node node_modules/eslint/bin/eslint.js .` | **exit0,0erreur/102avertissements**, `lint-final.log` |
| `python3 -B …/unblocking/test-catalog-search.py` | **8 PASS**, `catalog-tests-final.log` |
| `python3 -B …/catalog-search.py --liquid-sample-v2 --check` | Syntaxe du programme distant et chemins locaux **PASS**, aucun SSH ; `catalog-liquid-v2-syntax.log` |
| `MIDAS_LOCAL_BUILD_IPC=1 node node_modules/next/dist/bin/next build` | **PASS**, `build-ipc-final.log` ; réseau extérieur interdit par le harnais existant |
| `git diff --check` et scan borné des motifs secrets sur le seul delta | **PASS**, `verification.json` ; pas une certification exhaustive |

Environnement des commandes Node : PATH Node24 existant, `NODE_OPTIONS=--require ./tests/midasquota/build-guard.cjs`, environnement explicite sans credential. Aucun lockfile/dépendance modifié. Le premier build a échoué parce que la commande omettait `MIDAS_LOCAL_BUILD_IPC=1` ; log `build-final.log` conservé. Le réglage canonique autorise uniquement le socket parent du worker PostCSS, sans modifier le harnais ni autoriser le réseau extérieur. Capacité Mac mesurée ensuite :29 046 460KiB disponibles ; le blocage disque local précédent est donc levé sans nettoyage T01. Le build du delta est désormais une preuve fraîche, pas le build historique d647846.

GitNexus1.6.12 du cache existant a été utilisé sans réinstallation. Impact `createAccountDemoRuntime`, `main` et `catalog_search` : cibles non indexées, risque **UNKNOWN**. `detect-changes --scope all` exit0 mais aucun symbole indexé recouvrant les hunks, **pas** une preuve de graphe complet. Logs conservés. Revue directe : seules les nouvelles factories se référencent, aucun import applicatif/worker, aucune modification des fonctions réservées réutilisées. Aucun index lourd ni contournement de permissions.

## PostgreSQL — preuves acquises et adoption restante

Le propriétaire PostgreSQL a confirmé le SQL exact `supabase/migrations/20261026210000_demo_account_isolation.sql`, SHA256 `22c99a6689ec839758aeca93b6036f26fc78fd172d3cf35d61d17455551504a4`. SQL et ledger PostgreSQL restent identiques à HEAD/d647846 ; les **8 contrôles natifs PostgreSQL15.8** de `../../postgres-recovery.json` sont réutilisés uniquement pour ces contrats inchangés : six tables, ACL/RLS/append-only, concurrence/idempotence, inconnu durable, crash serveur/WAL et restauration logique isolée, sentinelle MT4 et halt global. Ce n'est ni une restauration fraîche du backup de production, ni un test de perte de l'hôte, ni un PASS d'intégration du nouveau lecteur avec une base réellement provisionnée.

**Propriétaires PostgreSQL + T08/runtime** : préflight du schéma/roles/RLS, refus de six tables partiellement présentes ou divergentes, grants service_role minimaux (USAGE schéma, tables/séquences et SELECT public.system_settings), pool serveur borné/TLS/réseau et compte démo exact. Puis adoption explicite du schéma dans une base isolée et branchement de la factory T01 avec ce pool. Scheduler désactivé par défaut, sérialisation du compte, réconciliation durable des états inconnus et autorisation démo account-bound bornée restent nécessaires. Aucune migration de production appliquée, quatre migrations historiques non rejouées. Le lecteur demandé au jalon précédent est maintenant livré ; le pool et le scheduler ne sont pas prétendus provisionnés.

## Infrastructure — blocage outil de copie levé, E2E non exécutés

T08/runtime a accepté le claim technique existant `MIDAS-T08-E2E-RUNNER-OVH-20261027`, consigné append-only dans les deux registres. Périmètre exclusif : `/srv/purama-data/midas-e2e-runner/29cc62e0b30fe83b3f7026293e6b46457177d9a7/**`. Aucun ACK humain ou de production fabriqué. Son STOP initial a été levé dans ce même mandat par un outil autonome, sans installation système :

- crane officiel v0.22.1, archive SHA256 `0ab7a1d6932a213aed964ce97666c3077fe691c8606413674a8b3e0b9ec4cda0`, checksum officiel vérifié. Provenance SLSA téléchargée mais vérification **NOT_RUN**, aucune attestation revendiquée.
- Auth linux/amd64 `sha256:839f529492d116b4e8b7777c953a27c381d34c15a744b1bcefde5eefaa1f9f9f`.
- Valkey linux/amd64 `sha256:0f62bfecc0b713dc2111af3ee307d5cd53c6877b7a112c6143c4de20f1325e4c`.
- Playwright linux/amd64 `sha256:c091b21d9fae78c76e85cd4356431e9b018402f172a214fc7d7a5e9a7e29d8ac`.
- Blobs OCI vérifiés individuellement. Source **base29cc** archivée SHA256 `6c5a089b7ab42b552c5ae0449080b345f590708d59a59a59a7989c74a4d6013d` ; elle ne contient pas le présent delta. Manifeste runner `d1d3f0097848c2e2c6093a34b582f7f3883acc6dab7d31bfed7bf37c4f1ca7f5`.
- Stockage réservé utilisé **2 216 553 256octets sur /srv**, delta racine mesuré nul dans les phases bornées. Aucun daemon Docker, conteneur, build OVH ou service existant touché.

**BLOCKED propriétaire T08/infrastructure** : runtime OCI daemonless/rootless approuvé absent (`podman`, `rootlesskit`, `nerdctl`, `slirp4netns`). Docker partagé stocke dans `/var/lib/docker` sur `/` et reste exclu. Les artefacts sont disponibles ; provisionner un exécuteur isolé compatible avec les images épinglées, stockage/réseau/ports de test exclusifs sous /srv, puis exécuter le runner et les assertions Chrome/WebKit sur le nouveau SHA après staging source différentiel. Aucun contournement IPC, modification du daemon ou désactivation du sandbox. **E2E NOT_RUN**, pas de PASS visuel.

Racine OVH au contrôle23:08:49UTC :8 719 798 272octets libres, seuil build contractuel8 657 043 456, marge62 754 816octets seulement. L'espace disque additionnel ne déplace pas implicitement Docker. Build d'image nouveau SHA **NOT_TESTED** ; choisir un builder réellement isolé sur /srv et mesurer ses écritures, sans nouveau build racine ni suppression. La réserve8Gio est maintenue.

Dernier backup complet hors OVH/restauration qualifié réutilisable comme historique : `RESTORE-VERIFIED-v3-20261026T140009Z.txt`, SHA256 `209cf1fc17425f25d3d3b81de179ff7e4d9679c45352c1a8d47a999288b5bb35`. Il dépasse la fraîcheur2h pour une nouvelle promotion. **T08/runtime** doit renouveler la chaîne chiffrée hors OVH et la restauration sous le claim de release applicable immédiatement avant promotion ; aucun reçu frais inventé ni réexécution prématurée vouée à expirer.

## Recherche MT5 démo réelle — bornée, aucun ordre

`catalog-search.json`,23:05:19UTC : catalogue1345 symboles, quatre nouveaux littéraux examinés,12 appels,0retry,0trade,0requête au compte réel,0écriture. Identité MT5 DEMO et permissions confirmées, compte/jeton distincts, positions/ordres vides. Limites conservées :100USD notionnel, âge5000ms, spread25bps, slippage estimé20bps ; limites diagnostiques existantes, pas une autorisation d'exécution.

| Instrument | Lot minimum | Notionnel USD | Âge ms | Spread bps | Refus |
|---|---:|---:|---:|---:|---|
| TRXUSD |0,01|330,16|10087|30,64|notionnel, âge, spread|
| XTZUSD |0,01|2,828|1509|352,64|spread/slippage estimé|
| NEOUSD |0,01|2,15|7360|722,89|âge/spread/slippage estimé|
| DOTUSD |0,01|1,045|1210|868,70|spread/slippage estimé|

Aucun admissible parmi ces quatre, marge volontairement non appelée. Ce n'est pas une recherche exhaustive des1345 instruments. Un second échantillon ciblant d'autres contrats a été empêché avant les prix : `catalog-liquid-search.json`23:12:50UTC puis diagnostic borné `catalog-liquid-search-v2.json`23:14:24UTC montrent un **catalogue vide (liste,0entrée)**,4 appels chacun, sans retry automatique. Le premier reçu est conservé ; le second apporte uniquement le type/compte, aucun nom privé ou réponse brute. Total ce jalon :20 appels fournisseur bornés, aucun `/trade`, aucun compte réel ni modification.

**Propriétaire qualification MetaApi/T08** : rétablir/confirmer la synchronisation du catalogue du compte démo puis rechercher un contrat dont prix, spread, taille et marge passent simultanément. Ne pas remplacer par le MT4 réel, des valeurs synthétiques ou un ancien prix. Déclarations natives SL/TP présentes sur l'échantillon ne prouvent pas l'acceptation broker : cycle ouverture/modification/fermeture/réconciliation **NOT_TESTED**. Le halt global true reste prioritaire ; aucune exception ou désactivation pour forcer un cycle. Aucun nouvel abonnement, broker, token ou compte créé.

## Trois modes et Jev + Grok

Le panneau, navigation, route authentifiée/no-store et adaptateur indépendant sont conservés et couverts par les678 tests frais. Momentum Radar inchangé par empreinte. Les trois analyses restent indisponibles tant que le producteur fournit seulement un résumé `ai_memory` : `buildMidasModesView(null)` refuse correctement d'inventer des observations.

**T01 + propriétaire courant du producteur à confirmer** : contrat/source serveur autorisés avec propriétaire, instrument/instantané commun, modèle, horodatage et observations complètes. Aucun transfert de scope T02/T06 supposé. **Propriétaire du guide/utilisateur** : guide exact/version/droits d'utilisation, six rôles/modèles, IO, budgets/cadence/erreurs ; l'adaptateur Jev générique testé est evidence_only, méthode non qualifiée et sans autorité d'ordre. Aucun prompt, résultat IA ou fonctionnalité du guide inventé, aucun appel IA payant.

## Déployé / limites / prochaine action

**Aucun déploiement ce jalon**, aucune nouvelle image candidate, migration production ou activation. Dernière version/image observées au jalon précédent :source6356c2b9, image locale `sha256:b9c754fb5c5fbe1ca6217967f33a5285f69512d48c9704be60a208a216165ab3`, rollback ledger-aware `sha256:c187ea3ddb3cfcbd5ff6393bf9d06b94cf207c339ab0a494d0d6f69049f0407f`. Il s'agit d'IDs locaux, pas de digests de registre ni d'un nouveau contrôle du présent delta. Quatre services healthy réobservés par T08 ce jalon, sans restart ; nouvelle santé après staging à confirmer dans le reçu T08 si disponible. Soak24h et qualification financière MT4 réelle non démontrés.

Verdict : **LOCAL_PASS / RUNTIME_E2E_AND_BROKER_BLOCKED**. Prochaine action infrastructure concrète : fournir un exécuteur OCI isolé dans le périmètre T08 déjà accepté ; puis adopter pool/schéma démo avec PostgreSQL et exécuter les gates manquantes sur le SHA exact. Promotion ultérieure seulement après image/build isolé, E2E, backup frais restauré et autorisation/fenêtre applicables. `LIVE_TRADING_ENABLED=false`, `MIDAS_D2_DECISION=A`, `NIYAMA_LIVE_EXECUTION=DENIED`, halt global true, plafonds et arrêts inchangés. Zéro ordre réel ou démo. Le trading réel n'est pas déclaré fonctionnel.

### Reçu final T08

Chemin OVH : `/srv/purama-data/midas-e2e-runner/29cc62e0b30fe83b3f7026293e6b46457177d9a7/receipts/staging-summary.json`, SHA256 complet `17e5c499103f164d8bf2526546d53c7270feca33d9031cb2e18a33cf5c319af4`. Empreinte vérifiée indépendamment en lecture seule par T01 ; reçu local `t08-staging-receipt-verification.json`.

Capacité finale rapportée dans les reçus T08 : `/`8 719 638 528octets disponibles ; `/srv/purama-data`491 426 410 496octets. Marge racine au-dessus du seuil build8 657 043 456 :62 595 072octets. Santé finale après staging **NOT_TESTED** ; la santé4/4 précédemment observée n'est pas présentée comme un contrôle post-staging. Aucune reconstruction ou suppression réalisée.
