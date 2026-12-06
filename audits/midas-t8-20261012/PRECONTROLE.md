# MIDAS T8 — précontrôle et matrice de recette

> Instantané historique du précontrôle sur la base 9cf7b1d. L'état courant,
> les reproductions exécutées et les corrections T1 constatées figurent dans
> [RESULTATS.md](RESULTATS.md). Les statuts « aucun test/commit » ci-dessous
> décrivent uniquement cet instantané. Rectification : le SHA du dépôt parent
> ne prouve pas la provenance des quatre packages externes non suivis Git.

Date locale : 2026-10-12. Relevé initial : 2026-10-11T23:38:45Z.
Nature : lecture statique et préparation ; **aucune recette intégrée exécutée**.

## Identité et autorité

| Champ | Valeur vérifiée |
|---|---|
| Affectation | `OWNERSHIP-MIDAS-T1-20261012.md`, auteur T1, lu le 2026-10-12 |
| Worktree T8 | `/Users/matissdornier/purama/midas/.worktrees/midas-t8-qa-20261012` |
| Branche | `codex/midas-t8-qa-20261012` |
| Base inspectée | `9cf7b1d5c349b2d8b1dc2da6463c01bdb217bded` |
| SHA final intégré | **NON FOURNI** ; T1 confirme `SHA_FINAL_INTEGRE=NONE` |
| État initial T8 | Propre avant ce dossier ; `node_modules` et `.next` absents |
| Créneau lourd | Réservé à T1 installation ; aucun accord build/browser/PG pour T8 |
| Installation T8 | NON EXÉCUTÉE ; aucun emprunt de node_modules ou build d'un autre worktree |
| Base réelle exclue | NON ÉTABLI pour le futur serveur ; aucun fichier `.env*` lu |
| Contrôle racine | `bash "$(git rev-parse --show-toplevel)/scripts/policy-check.sh"` → `POLICY_OK` |
| Environnement observé | Darwin 25.6.0, arm64 ; environ 74 GiB disponibles au relevé disque initial |
| État local | Précontrôle statique disponible, exécution non validée |
| État intégré | EN ATTENTE T1 |
| État production | NON ÉVALUÉ ; aucun déploiement, connexion fournisseur ou ordre |

Les fichiers du principal ont été inspectés avant que l'affectation apparaisse. Le principal est sur la même base, avec WIP `AGENTS.md` et répertoire `.codex-worktrees/` ; ils n'ont pas été modifiés. Le nouveau registre T1 n'a pas été modifié. Le dossier présent appartient exclusivement à T8. La mise à jour ultérieure du registre autorise BATON et task_plan dans le seul worktree du rôle : une section de reprise T8 y a été ajoutée, avec conservation de l'historique.

Dernier état de coordination lu : T1 accuse réception de l'ACK T8 et prépare un port loopback réservé ainsi qu'un environnement synthétique sans `.env` ni clé réelle. T1 déclare son installation Node24.21.0/npm11.19.0 terminée ; ce résultat n'est pas une installation ni une recette T8. Aucun SHA final ni créneau d'exécution T8 n'a encore été remis. L'index GitNexus T1 est annoncé terminé avec troncatures ; le créneau d'index appartient à T2.

## Empreintes de la base inspectée

| Fichier | SHA-256 |
|---|---|
| package.json | `6edebf10bb31da8f8e85f81b7fb7cafcbcbb600bc69121f22ae7674d616df2c1` |
| package-lock.json | `0a9a333deb78dd8fe607c00422b6c4f468aab071d31f1e4c22d997af5ed3ea0c` |
| playwright.config.ts | `072f4f2fd2c82c7998b0f4c18f8ada2480dfec512c850fcf5f7dd828a93f8959` |
| tsconfig.json | `db8d0e5727af2f626ba3c4fd899d630402dfcfe8db0334b67f07b923c2470f8c` |
| next.config.ts | `ad82404c30d786b530e691b5ce1ff7033c0568bfcd30fa494ed3c946f372cc1b` |
| test/register-test-loader.mjs | `5dbcadef377a6983967d773fd854173ca9fb2a8d4c44675fd4d2417129b7a78e` |

L'inventaire du principal montre Next16.3.5, TypeScript5.9.3, ESLint9.39.5, Playwright1.62.1, pg8.23.0 et Vitest4.1.11, concordants avec les entrées correspondantes du lockfile. Cela ne prouve ni une installation propre ni l'environnement T8. Les quatre dépendances `file:../packages/…` résolvent vers les packages PURAMA canoniques, lecture seule ; leur dépôt était à `c77834cd501a7e2425e6cd529b474eeb5ec8afb9`, sans changement signalé sur ces quatre chemins au relevé. Relever à nouveau ces dépendances lors du handoff final, sans copier les artefacts.

## Matrice exigence → parcours → test → résultat → SHA

Chaque ligne porte sur la lecture de la **base `9cf7b1d5c349b2d8b1dc2da6463c01bdb217bded`**, jamais sur un SHA final. `NR` = NON EXÉCUTÉ ; `PRÉPARÉ` = documentation seulement. Les noms `QA-*` désignent des scénarios proposés, pas des tests écrits ni exécutés.

| Exigence | Parcours / preuve attendue | Tests existants à réutiliser et complément | Résultat | SHA final |
|---|---|---|---|---|
| 1. Traçabilité | Relier chaque exigence à l'exécution, commande, environnement, statut, artefact et HEAD stable | Cette matrice ; relever HEAD avant/après et empreintes à chaque gate | PRÉPARÉ | absent |
| 2. Réemploi et lacunes | Conserver les suites utiles, compléter après ACK propriétaire | 45 specs E2E et 80 fichiers Node `src/lib/**/*.test.ts` inventoriés ; QA-AUTH, QA-AMOUNTS, QA-FAULTS, QA-PERF à coordonner | PRÉPARÉ, ajouts non autorisés individuellement | absent |
| 3. Installation et gates | Installer le lockfile dans le worktree final ; TypeScript/lint/build/démarrage sérialisés | Commandes ci-dessous ; local tsc avec le vrai `tsconfig.json` | NR | absent |
| 4. Identité | Deux comptes synthétiques A/B, anonyme, expiration serveur, session révoquée, déconnexion, refus API/export | `e2e/auth-session.spec.ts`, `e2e/auth.spec.ts`, `e2e/security.spec.ts`, `e2e/m4-dashboard-parcours.spec.ts` ; QA-AUTH manque de fixture serveur | NR ; les flags navigateur seuls ne prouvent pas une session | absent |
| 5. Parcours autorisés | Éducation, paper, marchés, analyse, historique paginé, backtest, exports | `e2e/m4-dashboard-parcours.spec.ts`, `e2e/dashboard.spec.ts`, `src/lib/trading/backtest-*.test.ts`, `src/app/api/legal/my-data/route.test.ts` ; compléter parcours authentifié selon contrats T3/T4/T5/T6 | NR | absent |
| 6. Montants | Même jeu synthétique en stockage/API/UI/export ; frais, devise, opérations ouvertes/fermées et pages au-delà de 100 opérations | `src/lib/trading/pnl-consistency.test.ts`, `backtest-stats.test.ts`, `paper-trading*.test.ts` ; QA-AMOUNTS bout en bout à coordonner T3/T4/T7 | NR ; aucun montant de référence inventé | absent |
| 7. Défaillances | Réseau coupé, réponse malformée/périmée/tardive, 401/403/429/5xx, DB en erreur, reprise, double action, résultat inconnu | Tests existants `src/lib/data/binance.test.ts`, brokers retry/rate-limit/idempotency/reconciliation, paper edge cases ; QA-FAULTS intégré à préparer | NR | absent |
| 8. Navigateurs | Desktop Chrome/Chromium et iPhone 14/WebKit réels | Projets existants `playwright.config.ts:20-28` ; binaires correspondants à installer au créneau T1 | NR | absent |
| 9. Serveur attesté | PID/port/cwd/HEAD connus ; démarrage et arrêt du seul serveur de recette | QA-SERVER ; corriger config chez T1 avant usage du `webServer` existant | NR ; config actuelle peut réutiliser un serveur inconnu | absent |
| 10. Utilisabilité | Clavier sans piège, focus visible/restauré, mobile sans débordement, erreurs console/pageerror | Specs dashboard existantes ; compléter assertions sur les parcours authentifiés avec T7 | NR | absent |
| 11. Performance | Parcours identiques à froid/chaud ; latence, erreurs, ressources, baseline identifiée | `e2e/perf.spec.ts` désactivé ; QA-PERF selon protocole ci-dessous | NR ; aucune baseline ni mesure actuelle | absent |
| 12. PostgreSQL | Multi-session, concurrence, idempotence, rollback et isolation sur cluster local exclusif | `tests/midasquota/atomic-quota.test.mjs` existe ; `tests/paper` attendu de T3/T1 absent sur cette base | NR ; PostgreSQL préexistant non utilisé | absent |
| 13. Défauts et retest | Reproduction attribuée, correction propriétaire, intégration, retest même SHA | Registre ci-dessous et handoff T8 ; aucun correctif produit par T8 | PRÉPARÉ ; aucun retest | absent |
| 14. NIYAMA | Refus maintenus D1=C/D2=A/D4=A ; aucun déblocage pour faire passer la recette | `scripts/check-niyama-decisions.mjs`, tests des refus existants ; contrôles runtime sur candidat final | NR ; restrictions inchangées par T8 | absent |

## Commandes et décompte honnête

Les commandes suivantes n'ont pas été exécutées. Leur présence a été vérifiée par lecture du checkout, sans import du produit.

| Commande | Disponibilité / état |
|---|---|
| `npm ci` | Installation T8 NON EXÉCUTÉE ; créneau T1, Node24 et environnement final attendus |
| `npm run test:unit` | Script présent ; NR. Limité à `src/lib/**/*.test.ts` ; loader ne garantit pas l'isolation réseau |
| `npm run test:paper` | Script absent de cette base ; NR |
| `node scripts/check-niyama-decisions.mjs` | Fichier présent ; NR sur candidat intégré absent |
| `npm run test:postgres --prefix tests/paper` | Répertoire/manifeste absent de cette base ; NR |
| `./node_modules/.bin/tsc --noEmit --project tsconfig.json --incremental false` | `tsconfig.json` présent ; compilateur local absent dans T8 ; NR. L'option évite l'écriture d'un tsbuildinfo partagé |
| `npm run lint` | Script présent ; NR |
| `npm run build` | Script présent ; NR |
| `npm run test:e2e` | Script présent ; NR ; serveur synthétique et navigateurs non prêts |
| `npm run test:all` | Ici seulement build + E2E ; ne constitue pas la gate exhaustive |

Suites exécutées : **0**. Tests réussis : **0 exécuté**. Tests échoués : **0 exécuté**, aucune conclusion de réussite. Tests ignorés à l'exécution : **non mesurés**. Lecture statique : **25 fichiers specs** contiennent `test.skip(true, …)` ; ce ne sont pas 25 tests et aucun PASS ne leur est attribué. Toutes les validations runtime, browser, fournisseurs et PostgreSQL sont NON EXÉCUTÉES.

Le vrai tsconfig exclut `e2e` et active strict/noEmit/incremental avec résolution bundler. Le passage de tsc produit ne validera donc pas à lui seul les nouveaux scénarios E2E. `src/app/api/cron/daily-report/route.schema.test.ts` et `src/app/api/legal/my-data/route.test.ts` sont hors du glob du script Node ; la configuration Vitest couvre seulement les tests TSX. T1 doit assurer leur exécution explicite si pertinents pour le delta intégré.

## Défauts et obstacles à remettre aux propriétaires

Gravités : **bloquant recette** empêche une preuve valide ; **élevé** compromet un résultat métier ou une couverture requise ; aucun impact production mesuré dans ce dossier.

| ID | Gravité / type | Constat et reproduction | Propriétaire / retest |
|---|---|---|---|
| T8-01 | Bloquant recette | T1 indique SHA final NONE et aucun créneau T8. `git rev-parse HEAD` vaut la base commune ; aucun assemblage remis | T1 : fournir SHA/worktree/dépendances/configuration synthétique/créneau puis relier toutes les preuves à ce SHA |
| T8-02 | Bloquant recette | T8 sans node_modules ; isolation DB non attestée ; aucun démarrage autorisé sur configuration inconnue | T1/T2/T3 : environnement hermétique, services synthétiques et cluster réservé ; vérifier avant le premier import réseau/serveur |
| T8-03 | Élevé, fiabilité de preuve | `playwright.config.ts:13,30-33` : baseURL modifiable, serveur port3000 réutilisable hors CI, absence d'attestation SHA. Le port était libre au relevé, ce qui ne supprime pas le défaut de configuration | T1 : démontrer que les deux projets ciblent le même serveur/cwd/SHA et échouent devant un serveur étranger |
| T8-04 | Bloquant browser | Workflow ligne18 installe Chromium seulement ; projet iPhone14 demande WebKit. Playwright principal1.62.1 réclame Chromium1234/WebKit2336 ; cache observé Chromium1217/1248 et aucune version WebKit | T1 : installer les binaires du lockfile final au créneau puis exécuter chaque projet explicitement |
| T8-05 | Bloquant commandes | `test:paper` et `tests/paper` absents de la base, suite quota existante ailleurs | T1/T3 : intégrer scripts et PostgreSQL exclusif ; préserver les tests quota utiles |
| T8-06 | Élevé, couverture | `e2e/fixtures/auth.fixture.ts` est une extension vide ; M4 documente les refus anonymes ; tests auth-session manipulent notamment les flags local/sessionStorage. Cela ne prouve ni A/B ni révocation serveur ni logout réel | T2/T3/T4/T7 + T8 : contrats/fixtures avant ajout QA-AUTH/AMOUNTS/FAULTS ; retest après intégration |
| T8-07 | Élevé, défaut statique | `src/lib/brokers/reconciliation.ts:42-74` : même rang3 pour filled/canceled/rejected/expired ; pas d'arbitrage temporel dans cette fonction. Exemple même clientOrderId, même filledQuantity1 : local filled updatedAt200, remote canceled updatedAt100 → branche mark_canceled par lecture du code. Inverse terminal contradictoire → mark_filled. Reproduction proposée, NON EXÉCUTÉE | T1 selon registre : réconcilier les correctifs tiers existants `3e542c9`/`fadf37f`, confirmer le contrat attendu puis retester les réponses terminales contradictoires et tardives |
| T8-08 | Élevé, couverture | Performance et signout entre autres sont désactivés ; deux tests API Node hors scripts courants. Les résultats historiques n'enlèvent pas ces lacunes | T1/T8 avec owners : compléter la sélection de recette sans retirer NIYAMA ni réactiver des specs qui visent la production |

T8-07 est une analyse du code de base, pas un échec observé à l'exécution ni une nouvelle demande de connecteur. La vérification `git merge-base --is-ancestor` a confirmé que Binance `4b604a4104bc47f50e7d22af4172aa146e9e3795` et MetaApi `e6828cc2c9535f08949662979ee838560d227d85` sont ancêtres de cette base ; `3e542c9d4c2abc61c1e34325943d68c406d4d456` et `fadf37f17c893b14a4e8c82570495f306dc6a970` ne le sont pas. Le dernier HEAD M4 inspecté `a4d28db0c6ff6986e0fa44e6ffcab5097286de7b` n'est pas ancêtre ; cela ne signifie pas que tout M4 manque : ses tests et parcours existent déjà dans la base. Ne pas merger aveuglément ces branches historiques.

## Scénarios critiques à coordonner avant ajout

- **QA-AUTH (T2)** : créer deux identités synthétiques isolées, authentifier côté serveur, révoquer/expirer une session, appeler les APIs et exports de A depuis B et depuis anonyme. Vérifier refus sans fuite de données. Un changement de flag navigateur ne remplace pas cette preuve.
- **QA-AMOUNTS (T3/T4/T7)** : charger une seule fixture versionnée acceptée par les propriétaires, lire ses identifiants via stockage/API/UI/export ; comparer PnL brut/net, frais, capital, devise, arrondis et pagination avec la même règle canonique. Aucune conversion indicative silencieuse. Les données et l'oracle attendus doivent être distincts du code évalué.
- **QA-FAULTS (T2/T3/T4/T5/T6/T7)** : contrôler les réponses au niveau autorisé, vérifier que DB/timeout/429/erreur fournisseur ne deviennent pas succès/solde zéro ; une réponse ancienne ne remplace pas la plus récente ; double clic et reprise réconcilient l'état inconnu. Les mocks portent une étiquette SIMULÉ, jamais fournisseur LIVE.
- **QA-SERVER (T1)** : vérifier HEAD et état source propres, dépendances et environnement synthétique avant lancement ; réserver le port ; consigner PID/cwd/commit et URL ; tester un port occupé par un serveur étranger avec refus explicite. Aucun processus préexistant n'est arrêté par défaut.
- **QA-PG (T3)** : utiliser le cluster jetable local exclusif et la base `midas_ci` prévus par T1, confirmer port/socket/identité du cluster et variables non héritées, puis exécuter concurrence multi-session, rollback, quotas, isolation et reprise. La suite existante `tests/midasquota/atomic-quota.test.mjs` vérifie un socket `/private/tmp/midasquota-*` et crée sa propre base ; réconcilier son runner avec T3, sans la brancher au PostgreSQL18 préexistant.

## Protocole de performance préparé — aucune mesure

Fixer avec T1 une baseline SHA et un candidat SHA, le même matériel, Node24, installation, build mode, navigateurs, viewport, services synthétiques, dataset et budget de ressources. Sérialiser les mesures ; relever toute charge concurrente non contrôlée. Mesurer séparément démarrage, premier parcours après démarrage neuf/cache neuf, puis parcours répété avec caches chauds. Documenter le nombre réellement exécuté d'essais et les erreurs, sans exclure les échecs des comptes.

Parcours proposés : accès paper authentifié, chargement de marché, calcul/backtest autorisé et export d'historique. Pour chaque série : latences brutes et p50/p95/p99 avec méthode de calcul et effectif, taux et codes d'erreur, CPU/RSS du serveur et du navigateur, volume de requêtes ; comparer baseline et candidat avec ces mêmes paramètres. Si l'effectif ne permet pas d'interpréter un percentile ou si la baseline n'est pas fournie, le signaler explicitement. Une durée d'un mock local ne certifie pas un fournisseur externe.

## Conditions de reprise et livraison

T1 remet le candidat intégré immuable et un créneau, avec environnement synthétique isolé et dépendances/install prouvées ; T3 prépare le PostgreSQL exclusif. T8 refait seulement le précontrôle affecté par ce delta, complète les scénarios après coordination et exécute les gates une fois sur ce candidat. Toute correction est renvoyée au propriétaire, intégrée par T1 puis retestée sur le nouveau SHA ; les résultats antérieurs conservent leur SHA et ne deviennent pas ceux du nouveau candidat automatiquement.

Commande de démarrage local **confirmée : aucune**. Scripts déclarés uniquement : `npm run dev` (`next dev`) et, après build, `npm run start` (`next start`). Ils ne sont pas une recommandation d'exécution avec l'environnement actuel. T1 doit fournir la commande isolée exacte, ensuite T8 la confirme à l'exécution.

Commit de recette : **aucun**. Dossier de préparation local non committé, pas de paquet certifié ; GitNexus/installation du worktree sont annoncés non READY par le registre T1. Aucun symbole produit édité, aucune analyse d'impact prétendue, aucun commit sans `detect_changes`. Remise de coordination : `/Users/matissdornier/purama/.coord/handoffs/MIDAS-T1-20261012/T8.md`.
