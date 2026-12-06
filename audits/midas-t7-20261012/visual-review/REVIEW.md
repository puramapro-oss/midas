# T7 — revue visuelle du candidat T1 et delta ciblé

Statut : **PARTIAL_VISUAL_VALIDATION — correctif local testé, intégration T1 et fin des captures bloquées par la sélection de fenêtre native.** Aucun PASS global UI/accessibilité/auth/appareil.

Candidat vérifié : `27b9e5aeaebc501324dcebbbda0fe57ac3f3a6de`. Branche de livraison : `codex/midas-t7-ui-20261012`, parent `4a2b59bc14a658a45f7dec9cae6077ebdae56e4c`. Le SHA de ce nouveau dossier est publié après commit dans la boîte T7, jamais auto-inventé ici.

## Provenance et ownership

T1.md, registre d'affectation, verrous et anciens travaux UI relus. POLICY_OK au démarrage. L'ancien lot T7 est déjà intégré par T1; aucun cherry-pick aveugle de cette branche, aucun remplacement des versions canoniques. Les 1008 entrées du manifeste source/test/config T1 ont été comparées aux blobs Git 27b9e5a et au worktree : zéro écart (`candidate-verification.json`). Digest annoncé contrôlé : `0f137645515f8d129b7e07f7ce717947c9049c6bd6a5fa4e26a56ab56b00d658`.

Pendant la recette, T1 a avancé à `f6da3a2ca4dc43725530d808eca72c1a40ec223f` (import QA/documents). La comparaison Git `27b9e5a..f6da3a2 -- src package.json package-lock.json` est vide. La validation ci-dessous reste attachée explicitement aux sources 27b9e5a + patch et aux dépendances installées T1. Elle ne transfère pas les preuves au produit futur automatiquement. ACK final f6da3a2 : HEAD/worktree propre, identité des deux bases du patch et empreintes des deux preuves post-commit T1 contrôlées dans `final-candidate-ack.json`; les 19 régressions T1 ont été lues, pas réexécutées par T7.

T7 écrit seulement ce dossier d'audit, ses documents de reprise et sa propre boîte de handoff. Aucun produit T1, moteur, API, schéma DB, configuration partagée ni E2E T8 modifié. Aucun ordre, provider, secret, push ou déploiement. Créneau 4717 réservé par T1; aucune opération PG/build Next en parallèle.

## Deux corrections implémentées

`ui-corrections.patch` s'applique exactement au candidat, via `git apply --check` puis `git apply` dans un dossier temporaire jetable. T1 est seul intégrateur.

1. `src/components/layout/BottomNav.tsx` : icônes et libellés inactifs utilisent le token existant `--text-secondary`. Sur fond sombre #0C0F1A, le contraste du texte passe de 3,694 à 6,953 (avant alpha0,4; après0,6), au-dessus de4,5. Le rendu corrigé a été affiché dans Safari390px. Les cibles mesurées font environ50px de hauteur. Aucune nouvelle couleur ni refonte.
2. `src/app/dashboard/paper/PaperOpenForm.tsx` : les boutons après confirmation sont séparés par `gap-2`, empilés sous640px et alignés en ligne au-dessus; message `break-words`. Le défaut initial (boutons collés, retours à la ligne serrés à318px) a été affiché après un reçu synthétique confirmé. **Le rendu du formulaire après patch reste à afficher** : pas de validation visuelle déduite du JSX ni des tests. Aucune logique financière/confirmation/identité modifiée.

Les nouveaux usages CSS sont déjà présents dans les feuilles compilées du candidat; `compiled-utilities.json` le vérifie. Une première variante `sm:justify-end`, absente de ces feuilles, a été remplacée par `justify-end` déjà disponible : aucune approximation CSS ajoutée au banc. La première gate conservée sous `first-patch-*` ne constitue pas la preuve du patch final; la gate finale est `patch-validation.json`.

## Écrans réellement affichés par T7

Safari natif macOS via CUA, composants client exacts du commit; iframe de850px de haut. Largeurs CSS320/390/1440; le cadre1440 est mis à l'échelle0,55 pour tenir dans la capture. Ce ne sont pas des appareils physiques ni un zoom200%. Captures effectivement retournées et regardées dans cette session; aucun fichier PNG prétendu enregistré. Les JSON passifs sont des compléments de mesure, pas des captures visuelles.

| Écran / données | Affichage réel et observation | Qualification |
| --- | --- | --- |
| Paper chargé /1position courte /1440 | Quatre cartes, tableau et pagination visibles; USDT et dates UTC explicites; P&L réalisé nul, win rate indéfini, pas de latent inventé | Lecture desktop affichée; labels animés du sidebar non rendus dans le contexte masqué |
| Paper invalide /320 | Message données/couverture non vérifiables; tirets aux totaux; aucun faux zéro/historique vide; en-tête et actions tiennent dans la largeur | État invalide mobile affiché; documentWidth320, aucun débordement de page détecté |
| Paper vide valide /390 | Zéro opération/0USDT et taux Indéfini; véritable état vide; cartes deux colonnes | État vide mobile affiché; pas de débordement de page détecté |
| Formulaire /confirmation synthétique /318 | Stop1 et objectif2 saisis; un POST; reçu valide puis champs désactivés et statut « Position simulée enregistrée… »; deux actions collées | Défaut reproduit; fermeture parent non simulée (callback du banc neutre), pas un test de reprise complet |
| Backtesting /initial /390 | Titre et description visibles, champs libellés dans AX mais bloc animé invisible | NON VALIDÉ visuellement pour le formulaire; diagnostic rAF ci-dessous |
| Navigation mobile corrigée /390 | Libellés inactifs plus lisibles effectivement affichés | Correction contraste affichée; pas une certification WCAG exhaustive |
| Sidebar réduit /1440 | Clic accepté/état AX réduit; largeur immobile | Animation/navigation complète NON VALIDÉE |

Les captures initiales de1438/318px venaient de la bordure de l'iframe. Le banc a ensuite été corrigé en `box-sizing:content-box` et les mesures320/390/1440 sont exactes. Ne pas qualifier le formulaire318 comme une mesure320.

**Non affichés par T7** : marchés, chat, paramètres, jeux très longs, chargement transitoire,403/session expirée, reprise réseau du navigateur, après-patch formulaire, navigation clavier complète. Les URL/scénarios du banc préparés pour ces cas ne prouvent pas leur exécution. Connexion/accueil publics ont une preuve T8 séparée, non rebaptisée capture T7. Auth intégrée A/B/révocation/logout demeure dette T1/T2/T8.

## Accessibilité, état réseau et limites

Source existante : libellés de formulaire, rôles alert/status, aria-current de navigation, focus-visible global2px, réduction CSS des transitions/animations, useReducedMotion pour BottomNav et suppression des particules du shell. Les tests paper vérifient rôles/messages et garde-fous. **Clavier/focus visible, lecteur d'écran, préférence système reduce, contraste exhaustif, zoom200% et performances sur appareil modeste NON VALIDÉS dans cette reprise.** Le banc n'inclut pas tous les overlays du DashboardShell (consentement, tutoriel, etc.).

Safari capture la fenêtre en arrière-plan : instrumentation native `visibility=hidden`, `frameCount=0`, zéro erreur runtime sur l'écran backtest (`after-backtesting-error-390.json`). Framer conserve alors les états initiaux opacity0. Ce n'est pas une preuve de défaut du produit en premier plan. `bootstrap.ts` prépare un ordonnanceur **strictement de fixture** basé sur timer pour afficher les états finaux lorsque le document est masqué. Son bundle compile, mais il n'a pas été rechargé/affiché après le blocage de fenêtre. Il ne prouvera jamais les animations réelles ni leurs performances.

Blocage prouvé : Safari a basculé vers une conversation privée hors périmètre; la lecture AX a été refusée par le contrôle automatique. Le ciblage direct URL retourne `No browser is available`; l'inventaire CUA ne fournit aucun navigateur pilotable ni identifiant de fenêtre. Une ouverture native dédiée retourne `The user changed... re-query latest state`, sans action. Aucune lecture de la conversation privée n'a été poursuivie ni contournement exécuté. La question utilisateur demande de sélectionner « MIDAS T7 — recette synthétique » à127.0.0.1:4717. La suite dépend de ce recentrage ou d'un navigateur de recette explicitement ciblable. Ce blocage d'outil ne justifie pas un faux PASS des captures restantes.

## Gate finale du delta

Commande : Node24.21.0 `node audits/midas-t7-20261012/visual-review/validate.mjs` (chemin absolu de l'exécutable enregistré dans le JSON). Compilateur TypeScript avec superposition des deux fichiers patchés, sans emit/incremental ni écriture dans T1; ESLint lintText; Vitest paper existant, cache et config jetables; comparaison post-gate de tous les blobs src T1. Résultat : **0 diagnostic TS, lint0erreur/0avertissement,26 tests React PASS/0FAIL/0SKIP,0 dérive source**. `patch-validation.json`, `react-patch.json`, `validation.log`.

Couverture26 : HTTP400/401/403/429/500/503, enveloppes incomplètes/invalides, vide validé, total global serveur hors page, P&L net sans double frais, conservation brouillon après erreur, réponse tardive autre compte, déconnexion, timeout20s/relecture, déduplication, clôture incertaine/relecture sans second POST, pagination pendant clôture, perte de fraîcheur, reçu mauvais UUID, annulation après changement de compte, petites quantités/non-finis/dateUTC. Preuves React/jsdom synthétiques, pas API/SQL live.

Commande de compilation client : `node audits/midas-t7-20261012/visual-review/run.mjs --patch --build-only` : PASS,49 modules de sources Git empreintés, patch et fichiers patchés empreintés dans `render-inputs-patched.json`. Avertissements Vite de directives `use client` attendus pour une bibliothèque de fixture; ce n'est pas `next build`. La tentative initiale de gate avait une erreur de résolution du binaire Vitest; corrigée, trace `validation-attempt1.log` conservée. Pas d'échec produit masqué. Seuls les espaces terminaux des trois logs Vite ont été normalisés pour diff-check; diagnostics et codes conservés.

Les gates intégrées inchangées27b9e5a restent celles T1/T8 : build176pages, PG29, E2E498PASS/492SKIP/0FAIL. Elles n'ont pas été rejouées par T7 et ne sont pas une validation du patch final intégré. Après application, T1 doit produire son SHA, revalider le delta et afficher le formulaire sur320/390/1440 avec clavier.

GitNexus : impacts préalables PaperOpenForm et BottomNav exécutés, UNKNOWN,0appelant résolu/index1commit en retard. Les appelants directs sont confirmés en source (PaperPage/DashboardShell). Le changement est de présentation uniquement; absence d'arête n'est pas absence d'impact. Détection du lot documentaire/artefact avant commit : LOW, zéro parcours résolu (`detect-staged.log`); ce dossier transporte le patch en artefact et ne prétend pas que le graphe voit une mutation des deux sources T1.

## Inventaire et transmission T1/T8

Les parcours autorisés restent ceux de l'inventaire T7 existant (`../PREPARATION.md`, `../routes-source.json`) et NIYAMA du candidat : connexion publique/dashboard authentifié, accueil éducatif, marchés indicatifs, paper/historique, backtest, chat et paramètres selon droits. Analyses personnalisées/agents/trading réel/export trades interdits restent interdits. Pas de nouveau rapport UI inventé ni bouton d'export sans contrat. Aucun périmètre financier/API T4/T6 changé.

T8 livré `512c1988df79436faef1d871c4585434567908e9`, reçu par T1. T8-11 WebKit/RSC intermittent ne peut pas être reproduit par ce banc (Link/router synthétiques, pas Next RSC). Aucune attribution arbitraire à CSP/TLS. Reste diagnostic T1/T8. T8-06/08 sont la couverture auth locale manquante; aucun secret fournisseur requis pour ces scénarios. Aucun fichier E2E T8 touché.

Intégration : T1 récupère seulement `ui-corrections.patch` et ce dossier de preuve depuis le nouveau SHA T7. Appliquer avec `git apply --check`, puis `git apply` dans son périmètre, pas un cherry-pick de l'ancienne branche UI complète. Revalider sur le SHA intégré et terminer les vues/clavier listés NON VALIDÉS. Les documents BATON/task_plan T7 ne remplacent pas les documents transversaux de T1.
