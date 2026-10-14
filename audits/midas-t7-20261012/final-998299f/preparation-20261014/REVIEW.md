# T7 — nouvelles preuves affichées, préparation finale du 14 octobre 2026

Statut : `PREPARATION_DELIVERED_FINAL_VISUAL_NON_TESTE`. Revue des preuves existantes, pas exécution d'un nouveau navigateur. Même session T7, aucun produit ni configuration partagé modifié. Le dossier final-998299f est celui attribué par T1 ; son nom ne qualifie pas 998299f de candidat final.

## Sujet, sources et limites

- Référence produit committée : `998299f5281983dd3bdddce44a983eabb6bbf4c1` ; QA T8 : `cd589d82943d6751e27ceaccb862c44416ad6efa`. Lecture du code exclusivement par `git show` sur cette référence.17 blobs source et11 artefacts externes empreintés dans `evidence-manifest.json` ; les9 artefacts T8 correspondent exactement aux blobs QA.
- Coordination relue à23:17:28 UTC le13 octobre (01:17 Paris le14) : T1 `NEW_SHA=NOT_YET_COMMITTED`, créneau `T1_AUTH01_INTEGRATION_SERIAL`, T7 attend nouveau SHA, retest/release T8 et allocation T1. HEAD observé998299f ; git diff nomme parmi les17 sources PaperOpenForm, paper/page et run-local comme modifiés. Aucun contenu WIP source utilisé pour conclure.
- Sept PNG synthétiques réellement affichés par `tools.view_image`, cinq T8 immuables et deux T1 temporaires. Copies exactes conservées dans `screens/` (3 418 675 octets). Aucun écran de session privée, navigateur ou serveur ouvert. Pas de verdict par DOM.
- Deux images T1 proviennent de `/private/tmp/midas-auth-local-Or9xM5/` ; report démarré22:22:15.554 UTC, base998299f, `dirty=true`, `passed=true`. Ce résultat T1 n'est ni un SHA final ni un ACK indépendant et ne couvre pas les changements paper ultérieurs. Métadonnées minimales et hash du rapport conservés, aucun secret ou environnement lu.
- `POLICY_OK` obtenu au démarrage ;32Gi disponibles. Aucun audit/tests/build déjà validés rejoués. Aucun nouveau test produit, clavier ou zoom effectué.

## Ce que les nouvelles preuves ferment de façon bornée

T8 a accepté PAPER02 et RSC01 sur998299f, deux moteurs, mais refusé l'ACK global à cause de AUTH01 WebKit. Ces résultats restent acquis pour leurs blobs/scénarios ; ne pas les additionner ou les convertir en recette finale du WIP. T1 annonce un correctif Auth et10 contrôles WebKit PASS sur son exécution sale, sans ACK T8 final.

Le rapport owner T8 mesure document=viewport à320/390/1440 dans les deux moteurs. C'est une preuve de largeur du document, pas de lisibilité, clavier, zoom natif ou visibilité des éléments fixes. Les pixels1170 d'une capture WebKit correspondent à son échelle de capture ; ils ne prouvent pas un viewport1170 ni un zoom200%.

Les associations label/champ, noms des bascules de mot de passe, état du consentement, erreur globale et cible `contenu-principal` de register sont présents dans les blobs998299f. Les anciens S01–04 statiques ne sont donc pas réémis comme défauts ouverts. Leur comportement visuel et clavier reste à observer.

## Nouveaux constats actionnables pour T1

| ID / priorité | Constat effectivement affiché et source | Action proposée au propriétaire / limite |
| --- | --- | --- |
| V01 / P2 | Dans `t8-extension-diagnostic-webkit-complete-receipt.png`, le net s'affiche sur deux lignes `-0,4998500` puis `6 USDT`. Même coupure dans `t1-dirty-webkit-complete-receipt.png`. Le nombre lui-même est coupé. Source committée `src/app/dashboard/paper/page.tsx:172–173` : `text-xl ... break-words`, nombre et devise dans une chaîne, carte sur deux colonnes dès360px. | T1 : garder le nombre indivisible et adapter largeur/typo de la carte, en autorisant au besoin la devise sur une autre ligne. Vérifier320/390 et zoom200% avec longue valeur valide. Préserver la précision, le format et le contrat net/frais ; aucun changement financier demandé. Défaut observé sur les captures citées ; sa persistance dans le futur SHA reste à retester. Aucun changement PaperTradesTable proposé. |
| V02 / P2 à confirmer dans le viewport | Le texte du bandeau de risque passe derrière la navigation inférieure sur les captures paper WebKit et backtest. Des éléments fixes/header/toast se superposent aussi dans les captures pleine page. Sources998 : `DisclaimerBanner.tsx:13` fixed bottom0 z40 et `BottomNav.tsx:28` fixed bottom0 z50 ; la CSS bottom-nav ajoute la safe-area. | T1 : examiner la place réservée au bandeau et à la navigation. Après allocation, capturer le viewport en haut/milieu/bas, observer la fermeture du bandeau et le focus, avec safe-area. Les captures fullPage et leur position de scroll ne suffisent pas à attribuer toutes les superpositions au runtime actuel ; le toast n'est pas déclaré illisible de façon certaine. |
| V03 / P3 copie | La capture `t8-owner-webkit-positive-backtest.png` affiche en anglais brut les codes `annualization_assumes_uncorrelated_returns`, `stop_before_target_if_intrabar_order_unknown`, `sortino_undefined`, etc. `src/app/dashboard/backtesting/page.tsx:210` rend directement `metric_warnings`. | T1/T4 : associer aux codes contractuels une explication française lisible et garder une stratégie explicite pour code inconnu. Ne pas modifier le contrat ni masquer les limites de simulation. Recette finale avec longues explications et ratios indéfinis nécessaire. |
| V04 / preuve visuelle insuffisante | Sur cette même capture backtest, la zone de résultats est très pâle et largement vide ; elle ne permet pas de qualifier cartes/graphiques. BacktestResults utilise une entrée animée depuis opacity0. | Nouvelle capture après scroll réel et stabilisation, puis reduced-motion. L'animation est une hypothèse, pas une cause démontrée ; aucun FAIL de calcul ni PASS visuel des résultats n'est inféré. |

Le message de clôture non confirmée est lisible dans les deux captures missing-fees et indique qu'aucun P&L de clôture n'est confirmé. Le marquage simulation et la distinction net/frais sont visibles sur les vues paper examinées. Ces constats portent sur ces images seulement et ne prouvent pas une annonce lecteur d'écran, un retour de focus ou les autres états.

## Contrôles visuels encore NON TESTÉS ou à requalifier après delta

| Parcours | Contrôle restant précis | Condition de fermeture |
| --- | --- | --- |
| Register corrigé | Formulaire court/long, vide/invalide, chargement et erreur ;320/390/1440 ; labels/consentement/visibilité mot de passe et lien d'évitement réellement utilisables. | Rendu du SHA final affiché, séquence clavier complète, erreurs associées et annoncées ; aucun screenshot register dans le nouveau dossier T8 examiné. Les clics RSC acceptés sont une preuve séparée. |
| PaperOpenForm | Correctif d'espacement après patch, entrées longues aux limites du contrat, refus/erreur/attente/inconnu/reprise ; choix et brouillons préservés. | Captures après chaque état, focus visible/restitué, soumission clavier unique ; T1 modifie ce fichier donc l'ancien formulaire ne qualifie pas le nouveau. |
| Paper/historique | V01/V02, textes/valeurs longs, table réellement défilable au clavier sans débordement du document, pagination/action accessibles. | Viewports320×740,390×844,1440×1000 et captures de viewport ; mesures DOM en complément seulement. Tableau réservé T1. |
| Reçu incomplet/complet | Le delta PM/Auth/page futur peut invalider une partie de PAPER02 : statut inconnu/Actualiser/reconnexion et retour de focus, absence de toast avant reçu complet, net/frais exacts. | Réutiliser oracles T8/T3/T4, requalifier seulement le delta impacté sur nouveau SHA ; pas de second moteur financier. Auth/SQL restent preuves T1/T8. |
| Backtest | V03/V04, positif synthétique Pro, Free403, panne/timeout, données absentes/invalides, paramètres longs et résultats périmés. | Résultats, erreurs et couverture réellement affichés après stabilisation ; ancien résultat invalidé selon contrat T4. Ne pas assimiler le test API à cette lisibilité. |
| Accessibilité des parcours alloués | Tab/Shift+Tab/Entrée/Espace, select et région défilante ; focus toujours visible/non masqué, noms et annonce des erreurs, contraste, zoom navigateur200% réel, thème/reduced-motion. | Observation dédiée et captures ; zoom CSS/deviceScaleFactor/viewport réduit ne remplacent pas le zoom natif. Annonce lecteur d'écran NON TESTÉE sans observation adaptée. |
| Consommateur dashboard T6 modifié | États indisponible/vide/inconnu/périmé/cycle partiel :86 tests React annoncés ne constituent pas une preuve visuelle. | T1 précise si la future allocation visuelle inclut ce consommateur et fournit scénarios/sources finaux ; pas d'élargissement implicite T7. |

Aucune réouverture des audits historiques inchangés ni conversion des492SKIP/344instances en PASS. Pas de nouvelle validation de parcours interdits, juridique, provider, appareil physique ou production. Le thème clair n'est validé que si le parcours expose cette option existante ; aucune nouvelle fonctionnalité de thème demandée.

## Exécution préparée et blocage externe

Voir `BENCH-PROPOSAL.md`. Les trois ports proposés n'ont aucun listener observé à23:17:29UTC ; disponibilité ponctuelle, pas réservation. Le seul blocage de l'exécution finale est la remise coordonnée par T1 : SHA immuable final + retest/release T8 + allocation du créneau/ports. Ce n'est plus une demande d'accès à une fenêtre Safari personnelle.

T7 ne détient aucun créneau et n'en réserve aucun pendant l'attente. Aucun processus créé ou arrêté. T1/T8 peuvent poursuivre selon le registre T1. La remise documentaire est transférable ; produit, harnais partagé et E2E restent à leurs propriétaires.
