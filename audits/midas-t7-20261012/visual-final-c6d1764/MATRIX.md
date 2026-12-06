# Recette préparée — paper/register uniquement

Base de lecture : `c6d17641ab3a8680028c93d9e83613cfe9a3ca65`. Tous les résultats ci-dessous : **NON TESTÉ**. L'exécution requiert le SHA corrigé et le créneau explicite T1 ; cette matrice ne réserve rien.

## Protocole commun

Chromium puis WebKit, séquentiellement. Viewports CSS réels **320×740,390×844,1440×1000**, contexte neuf par scénario ; ce ne sont pas des appareils physiques. Route directe du futur banc (à réconcilier, actuellement non lancée) : `http://127.0.0.1:4717/view?page=paper&scenario=long` et `http://127.0.0.1:4717/view?page=register&scenario=invalid`. Titre `MIDAS T7 — recette synthétique`. Aucun transform d'iframe. Contrôler aussi form/confirmed avec la route form si conservée par le banc actualisé.

Pour chaque état : image enregistrée **puis affichée** et observée ; URL/scénario/SHA/moteur/version/viewport/zoom/préférence motion inscrits. Mesurer `documentElement.clientWidth/scrollWidth`, bornes des actions, région de table, élément actif et focus visible. Une capture non ouverte reste NON AFFICHÉE. Une inspection DOM n'est pas un verdict contraste ni une preuve d'annonce vocale.

Attendu responsive : largeur document <= viewport (tolérance sous-pixel explicitée) ; région table défilable, dernière colonne atteignable, pas de contrôle hors champ ou superposé. Ne pas imposer que les 12 colonnes tiennent sans défilement. À320/390 et zoom, garder titre, simulation, unités, états et actions lisibles.

## Jeux paper et parcours

Réutiliser les réponses committées `src/app/dashboard/paper/paper-ui.test.tsx` et le parseur `paper-view.ts` du futur SHA. Les chiffres sont des données synthétiques de présentation, pas une règle financière. Valider l'enveloppe avant recette. Les variantes invalides doivent être explicitement attendues en erreur.

| ID | Cas / entrée préparée | Contrôle attendu |
| --- | --- | --- |
| P01 | Formulaire initial ; BTC/USDT buy,1000USDT, stop vide, objectif vide | Étiquettes/aides lisibles, bouton soumis à validation, aucun succès initial. |
| P02 | Montant vide/0/négatif/trop grand ; stop hors.1–15 ; objectif<=0/>100 ou ratio<1.5 | Refus compréhensible, valeur conservée, pas de POST, focus repérable ; message non rogné. Tester invalidité native puis validation applicative distinctement. |
| P03 | Promesse POST synthétique suspendue, double clic/Entrée, changement de champ tenté | Une intention ; champs/action bloqués conformément au code, chargement lisible et annoncé. Masquer/réouvrir conserve brouillon et opération. |
| P04 | Reçu durable conforme avec operation_id correspondant, puis « Saisir une autre position » | Succès après reçu seulement, état confirmé visible ; boutons empilés/espacés à320/390 ; reset explicite permet une nouvelle intention. |
| P05 | Refus explicite not_executed/not_recorded + même operation_id ; erreur ambiguë503, JSON invalide, délai20s | Distinguer refus et incertain ; pas de faux succès/P&L ; message long et UUID lisibles ; réessai incertain conserve identité/champs. Aucun scheduler artificiel. |
| P06 | Lecture suspendue ; enveloppe vide valide total0/closed0/winRate null | Chargement ≠ vide ; vide réel seulement après enveloppe validée ; réussite indéfinie et total exact. |
| P07 | HTTP400/401/403/429/500/503 ; JSON{} ; scope USD ; date invalide ; netPnl:null sur clôture | Alerte, tirets pour stats indisponibles, aucun faux historique vide ;401 offre reconnexion locale sans sortie de l'origine du banc. |
| P08 | Page50 positions/total121 déjà présente dans le test committé | Total121 ne devient pas50 ; net serveur et frais sans seconde soustraction ; pagination/UTC/portée visibles. |
| P09 | Stratégie française480 caractères avec espaces puis256 sans espaces ; paire synthétique48lettres/USDT uniquement à la frontière du contrat UI ; null stratégie/exit/P&L ouverts | Wrapping/scroll interne, aucune perte de dernière colonne/action ; null reste indisponible. Paire longue = stress du parseur UI, pas paire autorisée à ouvrir. |
| P10 | Quantité/prix strictement positifs très petits dont1e-10 ; P&L petit négatif/positif, zéro et grande valeur finie dans DTO synthétique cohérent | Unité actif de base vs USDT ; « <0,00000001 »/signe non perdu ; pas dollars/euros ; nombres français et UTC. Aucun recalcul client. |
| P11 | Actualiser après saisie1234 ; succès→503→reprise ; masquer/réouvrir | Brouillon préservé, chiffres anciens invalidés pendant erreur ; reprise remet uniquement réponse validée. |
| P12 | Snapshot60s puis visibilité restaurée ; clôture synthétique incertaine | Mention périmée, clôture désactivée ; pas de P&L confirmé ; relecture sans renvoi implicite du POST. |
| P13 | Région table au clavier : Tab, flèches horizontales, Tab jusqu'à « Clôturer » dernière colonne | Focus visible/non coupé, scroll interne fonctionnel, nom pair/date complet ; retest T8-AUTH-02 après correction T1. |

## Jeux register et parcours

Fixture utilisateur entièrement synthétique : « Camille Recette », adresse `camille.recette@example.invalid`, mot de passe de test conforme choisi uniquement dans le banc ; aucune inscription réelle ni OAuth externe. Coupler validation/formulaire à un adaptateur Auth synthétique identifié, sans prétendre prouver Supabase ou les gates T8.

| ID | Cas / entrée préparée | Contrôle attendu |
| --- | --- | --- |
| R01 | Formulaire vide puis Tab/Shift+Tab complet | Ordre logique : nom,email,mot de passe,bascule,confirmation,bascule,consentement,liens,submit,Google,connexion ; noms exacts, focus visible. Lien d'évitement vérifié seulement dans layout réel. |
| R02 | Nom1caractère, email invalide, mot de passe court, confirmation différente, consentement absent | État invalide relié à chaque champ, annonce globale/erreur et focus utile ; saisies conservées ; aucun départ Auth. |
| R03 | Bascules visibilité et consentement par Espace/Entrée | Nom explicite pour chaque bascule, focus reste au contrôle ; état coché annoncé, liens CGU/CGV/privacy séparément atteignables. |
| R04 | Noms accentués/longs256caractères, email long synthétique, ref256sans espaces, erreur serveur longue | Pas de clipping ni débordement document, caret et message utilisables à320/390/zoom200 ; ni texte forcé en une ligne ni masquage global. |
| R05 | Rejet Auth synthétique puis correction/reprise ; attente suspendue | Aucun toast succès avant réponse ; saisies et consentement conservés ; erreurs annoncées et possibilité de reprise. |
| R06 | Double clic submit/Entrée, puis Google pendant inscription pendante et inverse | Compter les invocations du stub : une seule intention, exclusion pendant attente selon décision T1 ; aucune navigation externe. Le défaut de garde est un risque statique à reproduire. |
| R07 | Navigation CGU/CGV/privacy/login à partir de register corrigé | RSC/pageerrors : gate intégrée T1/T8, pas validable par faux router du banc. En recette composants, vérifier seulement liens/noms/focus ; garder l'intégration NON TESTÉE par T7. |

## Clavier, zoom et motion

Pour paper : ouvrir avec Entrée ; Tab vers Paire/Sens ; flèches, Home/End, recherche de lettre, Escape/Tab ; saisir, soumettre, lire erreur et reprendre ; fermer par son bouton, vérifier retour à « Nouvelle position ». Vérifier aussi le comportement lorsque le bouton submit devient disabled après confirmation (focus non perdu dans une zone invisible).

Pour register : dérouler R01–R06 dans chaque largeur ; relever élément actif à chaque étape, nom accessible, état et visibilité. Relever la configuration clavier WebKit (Option-Tab si nécessaire), ne pas attribuer un réglage navigateur au produit. Un lecteur d'écran non utilisé reste NON TESTÉ même si les propriétés ARIA sont présentes.

**Zoom200% réel** : partir d'une fenêtre dédiée1440 à100%, régler le zoom natif du navigateur à200%, relever le réglage et les dimensions résultantes, refaire formulaire/erreurs/table/focus. Un viewport720, deviceScaleFactor2, CSS zoom, transform ou capture agrandie ne constitue pas cette preuve. Si le navigateur/outillage dédié ne permet pas ce réglage vérifiable : NON TESTÉ avec raison, sans lire Safari personnel.

**Motion reduce** : contexte neuf avec préférence reduce, puis no-preference comme comparaison ; RAF/timers natifs. Vérifier état final toujours visible et absence de mouvements non essentiels, sans neutraliser Framer dans le banc. Contraste : mesurer texte/focus/erreur sur couleurs effectivement compositées, notamment blancs alpha et états disabled ; ne pas réutiliser le contraste historique BottomNav comme validation register. Coût de rendu/appareil modeste : aucune mesure effectuée dans cette préparation, pas de verdict de performance.
