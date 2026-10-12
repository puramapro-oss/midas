# MIDAS — assemblage local T1 du 12 octobre 2026

## État courant — 13 octobre, Auth réelle et permissions

Le rapport courant est [AUTH-LOCAL.md](AUTH-LOCAL.md); il réconcilie les dettes T2–T6 et les réceptions T7/T8 avec les changements effectivement intégrés. Après libération explicite T7, backend Auth jetable et fixtures A/B exécutés réellement, correctifs SQL/permissions et WebKit/RSC démontrés. Deux builds PASS, PostgreSQL 14/14/1 PASS, Auth 7 PASS, parcours Chrome/WebKit PASS, suite publique 498 PASS/492 SKIP/0 FAIL; détails des gates légères et métriques dans le rapport, sans addition interbranche.

T7 8773973/74e2e4d et T8 512c198 sont déjà reçus; six preuves exactes de clôture T7 66035b4 ajoutées à ce lot. Aucun nouveau PASS visuel ni ACK T8 inventé. T1 seul auteur de l'assemblage, producteurs intacts, D1=C/D2=A/D4=A/NIYAMA maintenus. SHA exact, contrôle de contenu et 19 régressions postcommit dans la boîte canonique T1. OSIRIS demeure séparé/bloqué sur sa source; huit patchs originaux ci-dessous non récupérés et provenance immuable packages non prouvée. Les blocages disque/Auth/T7 réservés des sections historiques ne sont plus actuels. Aucun déploiement.

## Historique — actualisation après libération disque

Le rapport courant est [CLOTURE-LOCALE.md](CLOTURE-LOCALE.md) : build, PostgreSQL, Chromium/WebKit et mesures locales exécutés, erreurs corrigées; 498PASS/492SKIP/0FAIL E2E, pas de certification globale. Les sections suivantes conservent la provenance de l'assemblage `8870071c...` et ses preuves historiques; leurs blocages disque et « non exécuté » ne sont plus l'état courant. Les limites OSIRIS/source absente, deltas ChatGPT invisibles, provenance packages et recette indépendante restent distinctes. SHA final et liaison des preuves publiés après commit dans la boîte T1.

## Statut et autorité

Coordinateur canonique T1, session `01a12d4c-8f63-73f1-b72a-9a102d1aa82f`, branche `codex/midas-t1-integration-20261012`, worktree `/Users/matissdornier/purama/midas/.worktrees/midas-t1-integration-20261012`. Base commune `9cf7b1d5c349b2d8b1dc2da6463c01bdb217bded`; HEAD avant assemblage `df14d1f2f3064f4673a76aaa8fa679bc10dcefb9`, après le commit dépendances `d66d47c231123f427a0b423a10991ce98c87e25e`.

L'instruction utilisateur de reprise complète remplace les anciennes attentes de terminaux. T1 assume les raccordements et conflits dans son seul worktree, sans fabriquer d'ACK propriétaire ni modifier les index/WIP producteurs. Les anciens groupes/branches restent préservés. Le registre canonique est `/Users/matissdornier/purama/midas/OWNERSHIP-MIDAS-T1-20261012.md` : identités, chemins absolus, branches, base, exclusions, dépendances et commandes `codex --cd ... resume UUID` y sont consignés. Aucun second coordinateur.

Le commit contenant ce rapport est un **assemblage local de code**, pas une certification complète. Son SHA exact et la validation post-commit seront publiés dans la boîte T1 `/Users/matissdornier/purama/.coord/handoffs/MIDAS-T1-20261012/T1.md`, à destination de T7 et T8. Un document versionné ne peut contenir son propre SHA sans autoréférence.

CODE : raccordements et corrections présents. INTÉGRÉ : dans cette branche locale seulement après commit. TESTÉ : seulement les gates explicitement listées ci-dessous, jamais une addition des tests producteurs. DÉPLOYÉ : NON. BLOQUÉ : build, démarrage et recette lourde finale sous pression disque; autres limites détaillées en fin de rapport.

## Réception et traçabilité

Références distantes rafraîchies en lecture seule par `git ls-remote` : main `e2a1578aebd1ebba247dee29cb41c3ab539a43fc`; PR24/fix/local-open-source-audit-20261006 `e3ae5f817bcd1a5d543f09b7da9691e862fcd42e`. Aucun push ni changement distant.

| Provenance | SHA ou empreinte exacte reçue | Traitement T1 |
| --- | --- | --- |
| T2 identité | `e4b24a1cf66a5a759ab6f9bbc361c1b67a8d86e7` | 37 chemins importés; compléments de refus d'erreurs routes ci-dessous |
| T3 SQL | `9b2220591a67b30aebf5dd8df01cef9b1123fed6` | 21 chemins importés, trois manifests déjà identiques |
| T3 TypeScript suivi non committé | `git diff HEAD --binary --full-index`, SHA256 `bdf56986f5dec819980af43222ffb101be72689f67e251bbfbda28147c57a72e` | 23 chemins importés, source WIP assumée par T1 et non présentée comme commit T3 |
| T3 non suivi | Diff des 40 fichiers sélectionnés, SHA256 `b4f982f4980f8493be6548125b0f4186671a8e1d2e024213925afbfa1c574517` | 12 produit/tests et 28 preuves importés |
| T4 rapports/backtest | `fee8c02f6f265bea819c5b1cd5a96ba02ba47f56` | 77 chemins importés; cinq communs identiques; versions T5/T1 plus récentes conservées pour les quatre chevauchements |
| T5 données | `158ebe5a836c6e970b181292b8e55ef0f7c49f20` puis `21848e540e29f273cd2ad61221b2cbb7f3de40cd` | Premier lot puis delta de 74 chemins; ni régression au transport précédent ni doublon |
| T6 agents/IA, index transféré | Base `9cf7b1d5c349b2d8b1dc2da6463c01bdb217bded`; `git diff --cached --binary --full-index`, SHA256 `c610cad106761eb7f2b8eb0cdaf7bd28e052c397dbdb834494a75e77e56557ed` | 71 chemins importés sur 76; deux documents réconciliés ici et trois fichiers runtime communs T1 exclus |
| T7 interface | `4a2b59bc14a658a45f7dec9cae6077ebdae56e4c` | 92 chemins importés; quatre contrats dépendants déjà identiques |
| T8 régressions préparées | `90ee0beeed1f0cafe039e23ad7dfffb1e5898714` | Neuf fichiers QA immuables importés; aucune recette producteur déduite |
| Réconciliation existante | `3e542c9d4c2abc61c1e34325943d68c406d4d456` | Garde terminale reprise depuis le raccordement existant; doublon `fadf37f17c893b14a4e8c82570495f306dc6a970` non réappliqué |

Les imports sont des deltas revus/appliqués séquentiellement, non des merges d'ascendance. Les SHA producteurs ne deviennent donc pas artificiellement ancêtres du commit final. Les fichiers communs et documents conflictuels ont été réconciliés par T1. Chevauchements conservés : `src/lib/data/read-transport.ts`, `src/lib/exchange/binance-public-history.test.ts`, `src/lib/exchange/binance-public.ts`, `test/register-test-loader.mjs`.

Contrôle producteurs après import : T2/T4/T5/T7/T8 propres et HEAD inchangés; T3 garde 63 entrées de statut et son diff suivi exact ci-dessus; T6 garde 76 entrées staged et l'empreinte exacte ci-dessus. Git-common-dir commun `/Users/matissdornier/purama/midas/.git`, git-dir/index distincts sous `.git/worktrees/midas-tN-...`; dépendances/builds isolés. Aucun reset, stash, clean, rebase, ajout global ou écrasement d'un checkout producteur.

## Corrections complémentaires T1

- Les huit erreurs nullable de l'ancienne UI sont traitées par la livraison T7 avec le vrai moteur/contrat T4 intégré. Le typecheck réel de l'assemblage remplace la seule superposition TypeScript producteur; aucun `ignoreBuildErrors`.
- Ouverture paper branchée sur `executeManualPaperTrade` et son reçu atomique durable : UUID stable canonisé, identité, schéma strict, plan/quota, refus avant confirmation, rejeu, absence de reçu, panne d'admission et réponse incertaine distincts. Aucun INSERT direct de substitution. Formulaire T7 raccordé, brouillon gelé pendant résultat incertain, même UUID au réessai, timeout/annulation et identité préservés. Les principes Impeccable ont servi uniquement aux états d'erreur/accessibilité et à la conservation du brouillon, sans refonte.
- Historique mémoire sur transactions enregistrées vérifiées, count/completude/date/devise bornés; aucune statistique financière synthétique en cas d'historique invalide.
- Cache Upstash : réservation et publication Lua atomiques par UUID, invalidation atomique, délai/signal réel, aucune réponse tardive publiée après perte de réservation. Tests de modèle et contrôle de sérialisation avec SDK installé; pas de preuve Redis réel.
- Réconciliation : garde terminale existante et refus des mises à jour périmées/régressions de quantité après cas exact sans changement.
- Runtime de validation : refus des fichiers `.env*` et réseaux hors allowlist Node; port loopback 4611 seulement, redirections refusées. Ce garde JavaScript n'est pas une isolation OS et ne couvre pas toute voie native/fd/symlink.
- Routes missions : auth avant données, client lié au compte/schema correct pour lecture, échecs participants non masqués. Financement et webhooks ne renvoient plus de succès sur exceptions métier. Les règles NIYAMA et la signature webhook restent actives.
- Chargeur commun Node : raccordements `next/server` et `next/headers`. Tests historiques réseau/quota remis sur les vrais contrats T3/T5 au lieu de vieilles assertions structurelles. Aucun contrôle de production désactivé.
- Une ligne de commentaire dans le catch vide de `audits/midas-t4-20261012/reproduce-before.mjs` corrige le lint sans changer son comportement; ce script seul n'est donc plus byte-identique à T4. Les journaux historiques restent intacts.

## Dépendances et validation

Node `v24.21.0`, npm `11.19.0`; runtime `/private/tmp/midas-t1-node24-20261012.NRxe8k/node-v24.21.0-darwin-arm64/bin`. Installation réelle `npm ci` T1–T7 déjà vérifiée, versions/manifests conservés. SMARANA vendoring d493b9f remplace le blocage SSH; aucune clé changée ni stub. Guides Next installés lus.

Les quatre chemins `../packages/{purama-antifraud,purama-entraide,purama-retention,eslint-config-purama}` résolvent depuis T1–T8 vers `/Users/matissdornier/purama/packages/`, versions 0.1.0. Sources réelles hachées dans chaque manifeste de gate. Elles ne sont pas suivies par le Git parent : empreinte locale prouvée, provenance de release immuable NON PROUVÉE. Le checkout CI seul ne fournit pas automatiquement ces sources externes.

CI : Node24 et installation Chromium + WebKit présents; projets Desktop Chrome et iPhone14, un worker, aucun serveur tiers réutilisé. Registre des intégrations couvert par les tests unitaires : indisponibilité optionnelle explicite, sans exiger arbitrairement toutes les clés pour tous les parcours.

Runner `run-integration-gates.mjs` : environnement vide hors PATH/telemetry, séquentiel, commandes et exits complets, SHA256 des sources/config/tests/public et quatre packages externes, empreinte du lock installé. Les JSON portent le HEAD pré-commit et le digest du contenu réellement testé. Une vérification post-commit doit lier ces mêmes empreintes aux blobs du SHA remis. Les logs rouges exploratoires sont conservés, pas présentés comme PASS.

### Gates légères finales de cet assemblage

Empreinte finale des entrées : `53042f9de5564527299b412a7ab3549a9b56850ea30e78b583996a5a27d32553`. Les preuves se trouvent dans `integrated-gates/`, avec commandes exactes, environnement, dépendances, sorties et codes retour.

| Gate | Résultat | Preuve JSON (2026-10-12 UTC) |
| --- | --- | --- |
| ESLint global | PASS, 0 erreur, 23 avertissements no-console de scripts/tests | `2026-10-12T03-22-43-710Z-lint.json` |
| TypeScript global | PASS, sans incremental | `2026-10-12T03-22-52-540Z-typecheck.json` |
| Unitaires src | 844 PASS, 0 FAIL, 1 SKIP PostgreSQL sur 845 | `2026-10-12T03-22-59-019Z-unit.json` |
| React/Vitest | 60 PASS, 5 fichiers | `2026-10-12T03-18-49-842Z-react.json` |
| Paper/PGlite | 48 PASS, 0 SKIP | `2026-10-12T03-18-52-973Z-paper.json` |
| Exécution/quota/runtime | 54 PASS, 0 SKIP | `2026-10-12T03-23-13-460Z-quota.json` |
| NIYAMA | PASS | `2026-10-12T03-18-55-020Z-niyama.json` |
| Régressions historiques marché/cron | 11 PASS | `2026-10-12T03-18-55-169Z-historical.json` |
| Service worker | 5 PASS | `2026-10-12T03-18-55-647Z-serviceWorker.json` |

Aucun total de branches différentes. Les gates de 03:18 avaient l'empreinte `4b12bc5c96d0865c9b3b1afea2217db874e28bd0453c26cf9832e3dc6045f3b2`; seules trois entrées de tests ont changé ensuite : fixture UUID de `src/lib/trading/paper-route-integration.test.ts`, extraction sans changement de couverture depuis `tests/midasquota/execution.test.mjs` vers `execution-fixtures.mjs`. Lint, typecheck, unit et quota concernés ont été rejoués. Les cinq autres gates ne chargent aucun de ces trois fichiers; toutes leurs sources et dépendances restent byte-identiques (manifestes comparés). Les 41 cas d'exécution sont conservés. La fixture UUID erronée et le dépassement max-lines sont résolus, pas ignorés.

`git diff --check` sur code/config/tests : PASS. Le contrôle global des imports signale des espaces dans des journaux rouges historiques T3/T5 et le CSV CRLF T4; ces preuves brutes sont conservées, aucun PASS global de whitespace revendiqué. Aucun conflit Git ni suppression de fichier; aucun fichier secret staged. Les tests T8 immuables restent à lier au commit exact après sa création.

## Blocages et reste exact

1. **DISK_PRESSURE** : `df -h /System/Volumes/Data` donne 12GiB disponibles, 99 % utilisés. `POLITIQUE-GLOBALE.md` §1.8 interdit les opérations lourdes génératrices de fichiers dans cet état. Build/démarrage de l'assemblage, Playwright Chrome/WebKit, PostgreSQL multi-session et réindexation complète NON EXÉCUTÉS. Aucun artefact non certifié ni processus tiers supprimé/arrêté. Il faut rétablir une marge disque sûre par une intervention sur des données/artefacts autorisés; pas un faux PASS ni une suppression aveugle.
2. T8 final intégral reste NON VALIDÉ tant que ces gates ne sont pas exécutées sur le SHA exact. Les 19 régressions immuables T8 peuvent être lancées sans build après commit, mais ne remplacent pas matrice auth A/B/révocation/logout, browser, SQL concurrence, visuel/mobile/accessibilité/performance. Ancien défaut WebKit `sw.js` de df14 non requalifié dans l'assemblage.
3. Tests PostgreSQL exclusifs restant : `tests/paper/postgres.integration.mjs`, `tests/midasquota/atomic-quota.test.mjs`, `src/app/api/cron/daily-report/route.schema.test.ts` (SKIP sans DSN synthétique). Base paper réservée loopback5643/midas_ci dans un nouveau cluster; quota exige son socket `/private/tmp/midasquota-*`, port55439/base liée au PID. Vérifier ports/libérations à la reprise; ne jamais réutiliser un cluster tiers. Application réservée4611.
4. **Huit deltas ChatGPT non publiés NON RÉCUPÉRÉS** : `.github/workflows/playwright.yml`, `src/lib/trading/paper-validation.ts`, `src/lib/trading/pre-trade-simulation.ts`, `src/lib/trading/recorded-performance.ts`, `supabase/migrations/20261011153000_atomic_paper_execution.sql`, `tests/paper/atomic.test.mjs`, `tests/paper/postgres.integration.mjs`, `tests/paper/simulation.test.mjs`. La présence de ces chemins via PR24/producteurs ne prouve pas la récupération des modifications invisibles. Source indispensable : patch/archive original avec base exacte; ne pas les reconstituer au nom d'une récupération.
5. Redis réel, fournisseurs Binance/MetaApi/FundedNext, SMARANA personnalisé et autres services externes ne sont pas qualifiés par des mocks. Aucun ordre, paiement, migration distante, secret, push ou déploiement autorisé/effectué.
6. Limites connues hors delta corrigé : missions/[id]/actions conserve un ancien parcours service-client/schema et gestion d'erreurs; les deux insertions de création mission ne sont pas atomiques. Politique du catalogue public financer inchangée faute de décision nouvelle. Sous-écrans settings/parcours annexes listés T7 non qualifiés; parcours NIYAMA interdits non réactivés. Ces limites interdisent de déclarer l'application entière prête en production.
7. Graphe GitNexus de base partiel/périmé, troncatures connues. Impacts requis exécutés avant les corrections T1; UNKNOWN n'est pas risque nul. Détection staged du 12 octobre 03:24 UTC : 619 fichiers (dont preuves), 792 symboles, 139 parcours, risque CRITICAL signalé avant commit; chemins/parcours enregistrés dans `detect-changes-final-summary.json`. Périmètres identité/UI/data/paper/agents/contrats attendus, aucune exhaustivité certifiée. Deux fichiers documentaires de clôture sont ajoutés après cette photographie, sans nouveau symbole. Aucun index lourd relancé sous pression disque.

D1=C, D2=A, D4=A et restrictions NIYAMA conservés. Aucun changement juridique, de prix ou de split. Aucune certification finale de release/déploiement.
