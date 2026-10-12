# MIDAS-OSIRIS-01 — raccordement OSIRIS / God’s Eye View

## Exigences complémentaires et recherche actualisée — réception QA512c198

État courant : **BLOQUÉ_SOURCE_ET_DONNÉES**, pas un raccordement livré. La recherche ciblée de cette reprise dans les racines accessibles, les52 worktrees enregistrés MIDAS, les branches et la coordination ne fournit toujours pas le dépôt autonome/globe/contrat/handoff OSIRIS. La mention « Alias OSIRIS non attribué » reste une simple exclusion de mandat. L'ancien chemin `/Users/matissdornier/reprise` et le worktree `/private/tmp/r5_midas_daily_perf_fix` ne sont pas accessibles ici ; aucune conclusion universelle d'absence. La recette T8 de27b9e5a ne fournit ni la source OSIRIS ni une validation de ses couches.

Propriété : T1 garde le suivi et le futur complément consommateur MIDAS, conditionné au contrat livré ; le responsable OSIRIS est UNKNOWN, aucune propriété de son moteur/globe supposée. T7 garde sa revue visuelle en cours ; T5 reste la source des contrats de données existants, T6 celle des agents déjà intégrés. Pas de second propriétaire sur leurs fichiers ni d'architecture parallèle. Demande de localisation source/SHA/handoff et dataset inédit autorisé publiée et adressée à l'utilisateur ; rien reçu à ce jalon.

Compléments convenus, **critères à vérifier après livraison**, pas capacités revendiquées :

- Rendu progressif : réutiliser le globe/rendu2D OSIRIS ; afficher séparément les couches prêtes/en chargement/en erreur avec leur couverture et provenance, conserver les interactions utilisables. Annuler les traitements obsolètes, borner les files et arrêter le travail hors écran. Aucune attente OSIRIS dans le démarrage ou le moteur de risque MIDAS.
- Reconnexion : utiliser les identités/cursors/revisions du contrat existant pour reprendre après coupure, signaler le trou éventuel, rejeter les réponses tardives d'une ancienne sélection. Retries bornés et `Retry-After` documenté, aucune tempête réseau ; absence de contrat de reprise = état inconnu visible, pas reprise inventée.
- Déduplication : définir la clé à partir de l'identité canonique source/événement/version, pas seulement latitude/longitude ou heure arrondie. Préserver les révisions légitimes et les observations de producteurs distincts ; tester doublons, hors ordre et replay après reconnexion. Ne pas fusionner un scénario et une observation.
- Fraîcheur/provenance : temps observé/émis/reçu, horlogeUTC, source et transformation, couverture/licence et incertitude par couche. Montrer le dernier succès et le statut dégradé sans maquiller le cache en direct ; seuils conformes au contrat, jamais arbitraires.
- Performances : même jeu, taille/couches/étendue/version et SHA pour baseline et candidat ; mesurer premier contexte visible, chargements progressifs, interaction, reconnect, frames longues, mémoire/CPU et réseau, desktop et mobile/repli2D. Rapporter distributions et échecs avec n, matériel, cache et charge. Les latences landing T8 ne mesurent pas le globe.

### Prévisions : réemploi et comparaison hors échantillon

Point d'entrée existant : `src/lib/ai/coordinator.ts`, agents techniques/sentiment/onchain/calendrier/pattern/risque ; contrats d'observation dans `src/lib/agents/types.ts`. Aucun contrat OSIRIS ni résultat probabiliste de prévision n'a été reçu. D2=A reste applicable : aucun conseil exécutable, changement de permissions ou activation d'agent interdit sous couvert de benchmark. Aucun nouvel orchestrateur, mémoire ou agent concurrent.

Avant implémentation, réconcilier les entrées/sorties réellement admises par ces agents. Préparer deux traitements hors ligne identiques (mêmes versions, paramètres et données de base), seuls les signaux OSIRIS autorisés variant. Geler les fenêtres d'apprentissage/réglage avant le jeu inédit ; chaque entrée doit avoir été réellement disponible au temps de décision, en distinguant observation et publication/révision. Séparer les événements corrélés et les horizons, conserver les trous et un bras sans signal. Pas de sélection après observation du résultat.

Rapporter taille/couverture/abstentions, résultats appariés avec/sans signaux, dispersion/incertitude et coûts/latence. Choisir les métriques selon le contrat de sortie accepté ; si des probabilités sont effectivement livrées, vérifier calibration et score probabiliste approprié, sans transformer un score d'agent en probabilité à l'aveugle. Aucun gain ni rentabilité revendiqué sans données/protocole et sorties auditables. Le seul CSV retrouvé `audits/midas-t4-20261012/synthetic-trades.csv` contient120trades synthétiques : **ce n'est pas un jeu inédit admissible**.

**Polymarket : analyse et simulation uniquement.** Réutiliser uniquement une source de données autorisée et les agents existants après contrat. Aucun wallet, dépôt, signature, position/ordre réel, nouvelle clé ou stratégie exécutante. Aucun connecteur ni accèsPolymarket retrouvé n'est supposé exister. MIDAS ne dépend pas de ces signaux pour autoriser/refuser une exécution paper ; aucune altération de l'autorité de risque.

Déblocage externe exact : fournir (1) chemin/dépôt accessible du véritable OSIRIS + SHA et handoff du responsable identifiant globe/contrat/périmètre transférable ; (2) emplacement/version/licence d'un jeu inédit horodaté autorisé, avec dates de disponibilité et cibles/horizons du protocole existant. Puis T1 complète les seuls manques, T7 reçoit le rendu et T8 le SHA exact pour la matrice ci-dessous. Sans ces sources, **aucun code ni résultat expérimental ne peut être honnêtement livré**.

## Actualisation de clôture — 12 octobre 2026 après libération disque

**OSIRIS reste BLOCKED_SOURCE_OWNER.** La nouvelle reprise ne fournit toujours ni dépôt/source autonome, globe, SHA, contrat ni handoff propriétaire accessible. Les recherches ci-dessous ont été recontrôlées dans la reprise; le résultat négatif reste borné aux périmètres consultables, jamais une absence universelle. Aucun composant de remplacement ni clé/dépendance obligatoire ajouté.

Le disque n'est plus un blocage (24GiB disponibles). Build MIDAS PASS, PostgreSQL paper14/quota14/daily-report1 PASS, E2E Chromium/WebKit498PASS/492SKIP/0FAIL, performances loopback mesurées : [CLOTURE-LOCALE.md](CLOTURE-LOCALE.md). **Aucun de ces PASS ne valide les six couches, leurs licences/provenance, le globe mobile/repli2D ou la non-régression avec OSIRIS raccordé.** Ces cases restent ouvertes faute de source; seul le suivi est livré. L'intervention indispensable reste le chemin/dépôt accessible + SHA/contrat/globe + handoff du responsable.

Les mentions de disque12GiB et de gates lourdes non exécutées ci-dessous sont le cliché historique du jalon documentaire `d2d81db...`; elles ne décrivent plus l'état de validation MIDAS courant.

## État et périmètre

Exigence utilisateur du 12 octobre 2026, ajoutée au suivi T1 existant. **BLOCKED_SOURCE_OWNER**, pas d'intégration terminée.

- Coordinateur/auteur du suivi : T1 canonique, session `01a12d4c-8f63-73f1-b72a-9a102d1aa82f`.
- Worktree : `/Users/matissdornier/purama/midas/.worktrees/midas-t1-integration-20261012`.
- Branche : `codex/midas-t1-integration-20261012`; SHA produit de départ : `8870071c069a57211b8e37abf1721fff715f4822`, worktree propre avant ce jalon.
- Git-dir : `/Users/matissdornier/purama/midas/.git/worktrees/midas-t1-integration-20261012`; git-common-dir : `/Users/matissdornier/purama/midas/.git`.
- Fichiers autorisés pour ce delta : `BATON.md`, `task_plan.md`, le présent dossier; publication dans le registre et la boîte T1 existants. Aucun fichier produit ni worktree/index producteur modifié.
- Source, branche, SHA, responsable, API et globe OSIRIS : **UNKNOWN**. Une mention ou un verrou absent ne transfère pas la propriété. Aucun second chef/agent OSIRIS créé.
- Préserver D1=C, D2=A, D4=A et NIYAMA; observation/éducation uniquement, aucun signal prescriptif, ordre réel, paiement ou activation fournisseur.

## Recherche actuelle et limites

Contrôle démarrage racine : `bash scripts/policy-check.sh` → `POLICY_OK`. Espace courant : `df -h /System/Volumes/Data` → 12GiB libres, 99%; index lourd/build/navigateurs/PG suspendus selon politique, aucun nettoyage ni arrêt tiers.

1. Recherche insensible à la casse `osiris|god.?s.?eye` dans `LOCKS.md`, `.coord/LOCKS.md` et les handoffs Markdown de `.coord/handoffs` : aucun résultat avant ajout de cette exigence. Les propriétaires T1–T8 restent ceux du registre canonique; aucun responsable OSIRIS identifié.
2. `git worktree list --porcelain` du dépôt MIDAS : 52 enregistrements, **50 worktrees Git consultables**. Les deux exceptions sont `/private/tmp/r2_midas_e2e_p11` (répertoire présent mais Git inaccessible) et `/private/tmp/r5_midas_daily_perf_fix` (absent); aucune suppression/prune.
3. Dans ces 50 worktrees, `git grep -ilEI 'osiris|god.?s.?eye'` sur les fichiers suivis Markdown/TS/TSX/JS/MJS/JSON (hors package-lock) : aucun résultat. Recherche additionnelle `rg --no-ignore --hidden -il` dans les huit worktrees T1–T8 sur Markdown/TS/TSX/JS/MJS/CJS/JSON, y compris non suivis/ignorés, hors node_modules/.git/.next/.gitnexus/.env*/package-lock : aucun résultat. Cela ne prouve pas une absence sur une autre machine ou dans un dépôt non accessible.
4. Branches locales/distantes connues MIDAS filtrées par `*osiris*`, `*OSIRIS*`, `*globe*`, `*eye*` : aucun résultat. Inventaires des répertoires usuels et dossiers de coordination consultés : aucun chemin canonique trouvé.
5. Recherche dans les sources suivies du dépôt PURAMA : **une mention** dans `/Users/matissdornier/purama/FINAL16_20261012_INDEX.json:31`, « Alias OSIRIS non attribué », au sein de l'exclusion MIDAS du mandat FINAL16. Ni contrat, ni source, ni transfert. Ce suivi étranger n'a pas été modifié.
6. Recherche des dépôts dans les installations GitHub accessibles, requêtes `osiris` et `God Eye` avec inclusion demandée des archives : tableaux de résultats vides; l'outil indique `archive_filter_applied=false`. Aucun clone distant arbitraire, aucune preuve d'absence exhaustive sur GitHub.
7. GitNexus `list_repos` puis `query` sur `midas-t1-20261012`, recherche `OSIRIS God Eye globe aviation satellite maritime weather scenario` : résultats génériques MIDAS, aucun raccordement identifié. Index base `9cf7b1d...`, trois commits de retard et couverture partielle connue; **pas une preuve d'exhaustivité**. Aucun symbole produit édité; `detect_changes` requis avant commit documentaire.
8. Inventaire ciblé des chemins suivis : `public/globe.svg` est une icône statique 16×16, pas le globe OSIRIS. `src/lib/integrations/registry.ts` contient les intégrations MIDAS et distingue configuration/sonde; aucune entrée OSIRIS. Ne pas ajouter un faux statut configuré/healthy sans contrat réel.

SHA actuels revérifiés : T2 `e4b24a1c`, T3 `9b222059`, T4 `fee8c02f`, T5 `21848e54`, T6 `9cf7b1d5`, T7 `4a2b59bc`, T8 `90ee0bee` (SHA complets au registre existant). T2/T4/T5/T7/T8 propres; T3 conserve 23 chemins suivis modifiés et 40 non suivis; T6 conserve 76 chemins suivis modifiés. Checkout MIDAS principal : 1 chemin suivi modifié et 3 non suivis. Aucun WIP repris ou écrasé dans ce delta.

## Contrat d'acceptation — pas une API inventée

Consommer le contrat et le globe **existants** d'OSIRIS autonome après réception du handoff. Déterminer seulement alors le transport, les composants, les endpoints, les versions et les fichiers à compléter. Pas de nouveau moteur géospatial, fournisseur, cache métier parallèle, clé obligatoire ou dépendance ajoutée à l'aveugle.

MIDAS doit rester utilisable sans OSIRIS : aucun import/initialisation OSIRIS bloquant le démarrage, l'authentification, les données MIDAS ou le trading simulé. Chargement à la demande; indisponibilité confinée à la vue optionnelle et affichée honnêtement. Ne pas modifier le registre global pour transformer une configuration absente en faux succès. Configuration, disponibilité, fraîcheur et capacité réellement testée sont des états distincts.

Frontière strictement informative : ni une panne ni une donnée OSIRIS ni un scénario ne doit ouvrir/clore une position, modifier prix/risque/solde/quotas/reçus paper ou déclencher un ordre. Éviter que l'état/fetch OSIRIS partage un verrou, une annulation ou un quota d'exécution MIDAS. Tout besoin contraire requiert une décision canonique explicite, pas une déduction de ce mandat.

### Six couches à vérifier

Toutes les lignes sont **NON VÉRIFIÉES**, y compris leurs sources/licences, faute de livraison OSIRIS. Les exigences ci-dessous ne décrivent pas des capacités déjà présentes.

| Couche | Vérification exigée sur la source canonique |
|---|---|
| Avions | Distinguer observation et trajectoire extrapolée; temps d'observation, couverture/réception, trous, doublons et incertitude de position. |
| Bateaux | Même contrôle de provenance/position; retard et couverture maritime explicités, silence d'une zone différent de zéro bateau. |
| Satellites | Distinguer position observée/calculée; époque et version des éléments utilisés, horizon de validité, incertitude et limites du modèle. |
| Météo | Distinguer observation/prévision; émise à, valide pour, zone, résolution, unités et incertitude; donnée hors fenêtre explicitement périmée. |
| Historique | Intervalle, fuseau UTC, pagination, lacunes, révision et rétention; curseur historique séparé du présent, aucune extrapolation maquillant un trou. |
| Scénarios | Marquage permanent SIMULÉ, hypothèses/version/paramètres et reproductibilité; séparation des observations et interdiction de présenter une simulation comme prévision certaine ou conseil. |

Pour **chaque couche**, afficher dans la vue et ses détails : nom/source originale et lien, producteur et éventuelle transformation, observation/émission et réception, âge/statut de fraîcheur, étendue spatiale/temporelle et trous, précision/incertitudes, licence/version/lien/attribution et restrictions vérifiées. Aucun TTL arbitraire commun aux six couches : utiliser le contrat documenté du fournisseur. Information inconnue = INCONNUE, jamais fraîche/complète/libre par défaut. Les droits de réaffichage, cache et historique doivent être vérifiés avant activation; aucune licence supposée.

### Mobile et repli 2D

Réutiliser les capacités 3D/2D de l'OSIRIS livré et ses contrats, pas une seconde carte. Vérifier absence/perte de contexte WebGL, appareil contraint et retour arrière. Le repli 2D doit garder sélection, emprise, couche, temps, légendes, provenance et distinction scénario/observations; l'absence de données reste visible. Si OSIRIS n'offre pas le repli requis, remonter l'écart au responsable avant transfert d'un périmètre borné.

Prévoir contrôles tactiles/clavier accessibles, texte lisible, réduction des mouvements, chargement progressif et travail arrêté quand la vue est cachée/démontée. Mesurer sur Desktop Chrome et iPhone 14/WebKit, avec jeu de données représentatif et taille consignée : temps d'ouverture, rafraîchissement, frames longues, mémoire et bascule 2D. Aucun « mobile fluide » déclaré à partir d'un test jsdom ou d'une moyenne non mesurée; objectifs à lier au budget/performance canonique reçu.

## Matrice de validation à exécuter après raccordement

Toutes les lignes sont actuellement **BLOQUÉES_SOURCE_OWNER / NON EXÉCUTÉES**, et non PASS/SKIP assimilé à un succès. Employer horloge et transport contrôlés pour les erreurs déterministes, puis recette intégrée liée à un SHA unique; aucun provider réel ni DB distante requis/autorisé implicitement.

| Cas | Assertions requises |
|---|---|
| OSIRIS absent/désactivé | MIDAS démarre, parcours existants utilisables, aucune clé OSIRIS exigée, vue optionnelle indisponible sans erreur globale. |
| Coupure, DNS/5xx, timeout, reconnexion | Attente bornée, annulation au démontage, erreurs explicites, cache autorisé clairement daté, aucune boucle de relance ni promesse bloquante. |
| Quota/429, Retry-After | Respect du délai du contrat, retries bornés/dédupliqués, absence de tempête; quota OSIRIS sans effet sur les admissions paper. |
| Données périmées/futures/incomplètes | Horloge injectée, seuil propre à la source, statut périmé/invalide, couverture inconnue explicite; pas de position ni zéro inventé. |
| Réponses tardives/changement de couche ou temps | Une réponse ancienne ne remplace pas la sélection courante; isolation des scénarios et de l'historique, cache correctement cloisonné. |
| Source/licence/unité absente ou invalide | Attribution/limite visible et activation refusée lorsque droits non démontrés; pas de transformation silencieuse ni label « temps réel » injustifié. |
| WebGL absent/perdu, mobile, mouvement réduit | Repli 2D utilisable avec les mêmes données/temps/provenance, pas de crash global; accessibilité et performance mesurées. |
| Paper sans/avec OSIRIS sain/dégradé | Sur fixtures identiques, mêmes prix admissibles, droits, plafonds, solde fictif, atomicité/idempotence/reçu; aucune écriture ou action réelle OSIRIS. |

Sérialiser build, Chrome/WebKit et PostgreSQL local dédié après marge disque sûre et contrôle des ports. T7 examine le parcours rendu; T8 reçoit le SHA intégré exact et vérifie les assertions indépendamment. Ces validations ne sont pas déclarées lancées par la seule publication d'un handoff.

## Résultats livrés et reprise

Ce delta livre **le suivi et les critères**, pas du code OSIRIS : EXIGENCE=SUIVIE, CODE=NON_IMPLÉMENTÉ, TESTÉ=NON, INTÉGRÉ=NON, DÉPLOYÉ=NON. Le contrôle de diff et l'identité des entrées produit/dépendances sont vérifiés séparément avant commit puis liés au SHA publié dans la boîte T1. Ils ne valent pas tests de coupure/quotas/mobile OSIRIS.

Contrôles de ce delta, le 12 octobre 2026 à 10:28 UTC : `git diff --check` PASS; trois liens documentaires locaux résolus; seuls les trois fichiers documentaires annoncés changent. Vérification SHA256 des **1002 entrées** du manifeste unitaire `integrated-gates/2026-10-12T03-22-59-019Z-unit.json` : zéro différence, empreinte produit `53042f9de5564527299b412a7ab3549a9b56850ea30e78b583996a5a27d32553`. Les quatre arbres de dépendances (17/28/11/2 fichiers) et `node_modules/.package-lock.json` correspondent à leurs empreintes. `detect_changes({repo:'midas-t1-20261012',scope:'staged'})` : trois fichiers, six sections documentaires, zéro parcours affecté, risque LOW; index ancien/partiel, les noms de sections reflètent sa base et ne certifient pas le produit exhaustivement. Contrôle Git direct : aucun delta source/test/configuration.

Preuve paper déjà disponible sur le produit `8870071c...` : 48 tests paper/PGlite PASS, et suites de l'assemblage détaillées dans [INTEGRATION-FINALE.md](INTEGRATION-FINALE.md). Ne pas rejouer des PASS inchangés pour un delta uniquement documentaire; contrôler que les sources/tests/configs/dépendances restent identiques. **La non-régression avec OSIRIS raccordé reste non testée.** Build/démarrage/browser/PG final et recette indépendante T8 étaient déjà non qualifiés, ils le restent. Les huit deltas ChatGPT non récupérés et la provenance immuable des quatre packages locaux restent ouverts dans le suivi général.

Déblocage indispensable : **chemin ou dépôt accessible de l'OSIRIS autonome, avec SHA/contrat/globe et handoff du responsable précisant les fichiers transférables**. T1 réconciliera cette livraison avant tout complément. Le second prérequis des validations lourdes est la marge disque sûre; aucune suppression de WIP/source/worktree n'est autorisée par cette exigence. Ne pas annoncer l'intégration terminée tant que la matrice ci-dessus n'a pas de preuves sur le SHA final.
