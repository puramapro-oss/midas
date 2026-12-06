# MIDAS T1 — intégration finale du 20 octobre 2026

**BLOCKED pour la mise en production et le trading réel. Le candidat technique est intégré, construit et vérifié hors ligne sur OVH. Aucun déploiement ni migration distante n’a été effectué.**

## Identités et livraison

- Commit produit figé : `ec8f1526d9c0a4673dc6836bd8135b24aa3348c3` sur `codex/midas-t1-integration-20261012`.
- Image construite sur OVH : `purama-midas:ec8f1526d9c0a4673dc6836bd8135b24aa3348c3`.
- Identifiant immuable vérifié : `sha256:8a67b8de49baab1887cb7d0b58ca2bf14f1f7d7e98e577e982a61bf6e67c524c`. Il s’agit du digest de configuration Docker local, pas d’un manifest publié dans un registre.
- Production conservée : `f630067fcbf7a4e51aa8a111da992094e26216e5`, image `sha256:a348a758059fd5825c6bc58ca87981372a515cd29b74afb04ceb710f0c1ca91f`.
- 39 fichiers produit modifiés ; `product-sources.json` en contient les empreintes. Aucun worktree propriétaire écrasé. Aucun merge global ni push.
- FINAL16 a reçu le SHA, le digest, les tests et le plan dans son fil de coordination à 21:00 UTC ; voir `FINAL16-request.md` et `FINAL16-candidate.json`. Cette transmission n’est pas un ACK de déploiement.

## Travaux terminés et preuves

| Fonction | Résultat | Preuve et limite |
| --- | --- | --- |
| T04, contrat mondial / OSIRIS | PASS local | Huit fichiers reçus de `4b2cede`. Deux défauts reproduits et corrigés dans T1 : modification postérieure à réception/horloge refusée ; copie des métadonnées avant gel pour préserver les objets appelants. Module pur, sans nouvel agent ni chemin d’ordre. `observations/LOCAL-INTEGRATION.md` |
| T05, stratégies et coûts | PASS local | Quatre fichiers exacts de `4adf7c5` : corrélation inconnue refusée, frais déjà imputés refusés, intervalles invalides refusés. Les 31 tests T04/T05 passent ; aucun plafond changé |
| T06, supervision v2 | PASS borné | Cinq fichiers reçus, une ligne Docker ajoutée. 13 tests croisés/consommateur passent. Les seules sondes HTTP ne deviennent pas une qualification financière complète ; ordres/réconciliation manquants restent unknown. `execution/README.md` |
| T07, Alertes / Signaux | PASS réutilisé | Six blobs déjà identiques, aucun nouveau produit à reprendre. `owners/t07-no-product-delta.json` |
| T08, Checkout et clients | PASS local | Neuf fichiers reçus ; intention conservée pour un retry identique, renouvelée lors du changement de compte/plan/période. Session serveur et UUID brut fournisseur conservés. Deux régressions d’abord rouges, huit ensuite vertes |
| T08, ledger et migration | PASS isolé | Douze fichiers atomiques reçus : deux transports, handlers, persistance, journal et migration `20261020170000`. 18 contrôles SQL/intégration PGlite : ACL/RLS, doublons, collisions, états incertains, réapplication et réouverture ordonnée. Douze types d’événements testés sur les deux transports. `owners/ledger-sql-results.json` |
| Régression globale | PASS | TypeScript, lint, 1 091 tests Node PASS / zéro FAIL / un SKIP ; 510 tests Vitest PASS. Le test ignoré nécessite `PG_TEST_DSN` et n’est pas compté PASS. `local-gates.json`, `unit.log`, `vitest.log` |
| Build local | PASS | Node 24, 184 pages ; configuration synthétique sans identifiants fournisseur. Cet artefact local ne sert pas au déploiement. `final-build-result.json` |
| Build OVH du SHA figé | PASS | 3 402 sources et 277 fichiers packages vérifiés, build 73 secondes, secret BuildKit seulement pour la configuration publique attendue ; aucune valeur affichée. `release-manifest.json`, `ovh-build-result.json` |
| Image OVH hors ligne | PASS borné | UID 1001, réseau none, lecture seule ; dix fichiers vérifiés en syntaxe, neuf empreintes comparées, quatre points d’entrée non démarrés, zéro fetch. Compose et syntaxe rollback valides. `image-verification.json` |
| Sauvegarde | PASS | `/opt/purama/apps/midas/backups/20261020T204046Z` : cinq objets chiffrés, permissions 0700/0600, checksums et inventaire PostgreSQL vérifiés ; copie hors OVH et déchiffrement en mémoire. Aucune restauration de production prétendue. `backup.json`, `backup-offsite.json` |
| Production après build | PASS | Quatre MIDAS healthy, restart count zéro, image f630 inchangée ; HTTPS `/login` et `/api/status` 200 avec TLS vérifié. Session Google authentifiée non rejouée. `postbuild-state.json`, `postbuild-https.json` |
| MetaApi existant | PASS lecture seulement | Authentification, spécification, cotation et calculateMargin BUY/SELL HTTP 200. À 20:40 UTC, ETHUSD min notionnel 24,4583 USD, spread 10,186 bps, marge 0,05 USD, cotation âgée de 1 024 ms. Ce relevé ponctuel n’autorise aucun ordre ni ne garantit la fraîcheur ultérieure. `market-current.json` |
| Consentements et protections | PASS conservés | Kraken/MetaApi pending, trois acceptations légales, zéro intention et position ; arrêt global actif, arrêts individuels conservés (Kraken false, MetaApi true), LIVE=false, D2=A, NIYAMA=DENIED. La RPC d’approbation reste service_role uniquement, non invoquée. `runtime-current.json` |

Les tests ciblés déjà inclus dans les suites globales ne sont pas additionnés une seconde fois. Les tests isolés sont des preuves de code/contrats ; ils ne sont pas des preuves d’exécution chez un courtier.

## Sécurité, impact et conflits évités

GitNexus a été appelé avant réception/modification ; plusieurs nouveaux symboles étaient absents de l’ancien index (UNKNOWN, pas LOW). Après reconstruction du seul index privé T1, `detect_changes` du lot retourne **HIGH : 39 fichiers, 511 symboles, 9 processus**. Les chemins détectés restent dans le manifeste autorisé. Les processus concernent notamment les routes Stripe/RPC et les handlers de Checkout ; les adaptateurs d’exécution, les consentements et les limites n’ont pas été édités. Alerte communiquée avant commit.

La comparaison historique à main reste **CRITICAL : 2 764 fichiers, 15 160 symboles, 578 processus**. L’extraction du graphe est tronquée ; aucun certificat global n’en est déduit. Voir `graph/review.json`, `graph/detect-staged.json`, `graph/detect-main.json`.

Revue React réalisée avec le skill `vercel:react-best-practices`, sans appel à Vercel. Scan borné des secrets du delta sans valeur affichée, dépendances/lockfile inchangés, tests de sécurité compris dans les suites globales. `security-review.json`, `react-review.md`.

T04 a bien libéré `4b2cede` dans LOCKS (R2, 20:40:18 UTC). Cette confirmation remplace l’état de réservation antérieur décrit dans les premières preuves différentielles ; aucune preuve ancienne n’a été réécrite. Les sources T02/T09, IAO/SMARANA et tous les autres worktrees sont restées en lecture seule. Aucun service partagé, DNS, Vercel, clé, limite ni consentement modifié.

## FAIL et blocages exacts

| Point | État / cause | Responsable et prochaine étape |
| --- | --- | --- |
| Rollback vers ancien binaire pré-ledger | **FAIL reproduit** : événement completed redistribué par l’ancien handler | T1/T08 : utiliser exclusivement un repli connaissant le ledger ; ne jamais supprimer la table ni restaurer un dump pour effacer les reçus |
| Repli compatible | **BLOCKED** pour exploitation : patch source et dépendances vérifiés, image et recette native manquantes | Patch `owners/ledger-aware-fallback.patch`, arbre `d7f78a5c79d415a764471bb22f1794a4382d8fe4` ; préparer le commit/image de repli dans une capacité réservée, qualifier les deux transports et les cas incertains |
| PostgreSQL natif / crash / concurrence | **BLOCKED** : Mac, 32 segments SysV occupés sur 32 | FINAL16/infrastructure doit réserver un harnais natif isolé ou faire traiter les ressources par leurs propriétaires. Aucun segment tiers supprimé. PGlite n’est pas une preuve WAL/crash/multiprocessus |
| Nouveau build complet supplémentaire | **BLOCKED** au budget conservateur actuel : 10,599,284,736 octets libres, seuil 10,970,698,665, déficit 371,413,929 octets | FINAL16/T08 : réserver cette marge supplémentaire ou un autre constructeur déjà autorisé avant l’image de repli. Aucune suppression non attribuée. L’image candidate demandée est déjà construite |
| Promotion / migrations | **BLOCKED** : pas d’ACK exact pour ce SHA/digest, pas de repli qualifié | FINAL16 : arrêter un protocole des deux transports, confirmer migrations 1700/1900 réellement absentes, puis fixer début/fin UTC, quatre services et digests candidat/repli. Ancien ACK f630 expiré, inutilisable |
| OSIRIS étendu | **BLOCKED** : deux incompatibilités T02→T09 conservées | T09 doit qualifier les profils/projections sans retirer les droits, dates ou statuts. Pas de modification de son runtime par T1 |
| IAO / SMARANA et IA personnelle | **BLOCKED** : artefact gouverné et inférence effective non vérifiés | Propriétaires IAO/SMARANA : livraison versionnée des interfaces identité/tenant, mémoire autorisée, annulation, budget et reçu de fin. Les analyses actuelles restent HOLD, completion_verified=false |
| Supervision complète | **BLOCKED** : état détaillé ordres/réconciliation absent | T06/T1 : fournir les observations qualifiées ; les sondes seules gardent fullQualification=false |
| Kraken et MetaApi réels | **BLOCKED** : protections fournisseur et cycle démo complet non qualifiés | Compte MT4 démo distinct requis ; politique Kraken pour absence de protection double atomique à qualifier. Aucun usage du compte réel comme démo, aucune ouverture insuffisamment protégée |
| Approbations financières | **BLOCKED** : consentements existants pending sans référence d’approbation | Responsable financièrement habilité à désigner/attester ; une identité Google administrateur ou service_role n’est pas une délégation financière. Aucun passage automatique à approved |

## Reprise exacte et décisions indispensables

1. FINAL16/infrastructure : réserver le harnais PostgreSQL natif et le budget du repli ; T1 reprend le patch source déjà vérifié sans recréer le lot.
2. Qualifier le repli et le protocole de migration/transport. Le plan complet est `POST-BUILD-ROLLBACK-PLAN.md`, complété par `owners/LEDGER-ROLLBACK-CONTRACT.md`.
3. FINAL16 peut ensuite donner un ACK écrit avec SHA/digests, migrations précises, fenêtre UTC et les quatre seuls services `app`, `watchdog`, `live-worker`, `analysis-worker`. Ne pas exécuter le plan avant ces gates.
4. Les propriétaires T09 et IAO/SMARANA livrent leurs contrats/artéfacts réservés ; les demandes sont consolidées dans `observations/COORDINATION-REQUEST.md` et `owners/OWNER-REQUESTS.md`.
5. Pour la qualification financière ultérieure : confirmer un compte MT4 démo distinct via le canal sécurisé existant, qualifier les protections, faire enregistrer l’approbation par le responsable habilité, puis obtenir une autorisation distincte du premier ordre ou de la politique d’exécution. Aucune nouvelle clé n’est demandée dans Codex.

Aucun abonnement ni achat supplémentaire engagé. Le coût monétaire marginal du VPS n’est pas accessible dans les preuves ; seuls la durée du build et le stockage sont mesurés. La réserve de 8 Gio a été préservée. L’occupation incrémentale observée entre prévol et fin de build est de 1,101,512,704 octets ; ce chiffre ne mesure pas à lui seul tous les coûts d’exploitation.

**État final : intégration et image candidate PASS ; production/rollback commercial et trading réel BLOCKED.** LIVE_TRADING_ENABLED=false, D2A, NIYAMA, consentements et protections restent inchangés. Aucun ordre réel ou démo, aucun paiement réel.

Preuves scellées : `evidence-manifest.json` ; vérification reproductible sans réseau par `python3 audits/midas-t1-final-integration-20261020/verify-evidence.py`. Le contrôle des sources/docs ne relève pas d’erreur d’espacement ; les sorties brutes TAP/build et les espaces de contexte des patches sont conservés intégralement. La détection GitNexus du commit de preuves seul est LOW, sans processus affecté ; elle ne remplace pas l’alerte HIGH du produit.
