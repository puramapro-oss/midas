# Reprise du banc T7 — 2026-10-12

Statut : banc disponible; inspection visuelle en attente de sélection de sa fenêtre Safari. Aucun nouveau PASS visuel ou clavier.

## Identité et vérifications effectuées

- Branche T7 `codex/midas-t7-ui-20261012`, livraison précédente `877397385f5a9d3478cdb72049aa9d3e00f5a7d9` vérifiée, worktree initial propre.
- SHA T1 `f6da3a2ca4dc43725530d808eca72c1a40ec223f` relu, worktree propre; diff produit src/package/lock vide depuis la base exécutée `27b9e5aeaebc501324dcebbbda0fe57ac3f3a6de`.
- Les neuf fichiers du banc sont extraits des blobs8773973, empreintes dans `fixture-provenance.json`. Les49 modules, les deux overlays produit et les CSS compilées sont identiques à la preuve précédente (`resume-verification.json`).
- Patch inchangé, SHA256 `39eb926b9bf8f99dbb4adb9be70e528e327b64020a7a53b53ae6c0018078c1b6`. Aucun nouveau correctif produit. Les26 tests React/tsc/lint déjà prouvés restent attachés à8773973, pas réexécutés ni additionnés.
- Commande : `/private/tmp/midas-t1-node24-20261012.NRxe8k/node-v24.21.0-darwin-arm64/bin/node audits/midas-t7-20261012/visual-followup/run.mjs --patch`.
- Premier listen refusé par sandbox (`EPERM`), relance autorisée réussie. Logs `render-build.log` et `render-restart.log`. Serveur propre PID43225 sur127.0.0.1:4717, session exec46823.
- GET des cinq routes et du bundle pertinents : cinq réponses200 au total, `http-readiness-authorized.json`. Premier contrôle réseau sandbox refusé conservé dans `http-readiness.json`. Disponibilité HTTP uniquement, aucune inspection visuelle inférée.

## Page exacte et vérifications restant à afficher

Ouvrir dans Safari et sélectionner la fenêtre « MIDAS T7 — recette synthétique » :

http://127.0.0.1:4717/?page=form&scenario=confirmed&w=390

| Contrôle | URL ou action | État |
| --- | --- | --- |
| Formulaire corrigé mobile | page=form, scenario=confirmed, w=320 puis390; stop1, objectif2, confirmer; vérifier deux actions séparées | NON AFFICHÉ |
| Formulaire corrigé desktop | page=form, scenario=confirmed, w=1440 | NON AFFICHÉ |
| Libellés longs | page=paper, scenario=long, w=320/390/1440; lire colonnes, débordement, navigation | NON AFFICHÉ |
| Clavier formulaire | Tab/Option-Tab, Shift-Tab; paire et sens avec flèches/Entrée/Escape; montant/stop/objectif; soumission; préparation suivante | NON TESTÉ |
| Focus visible | Inspecter contours et position après chaque transition, y compris erreurs et navigation mobile | NON TESTÉ |
| Reprise incertaine | page=form, scenario=uncertain; conserver intention/brouillon et lire identifiant sans débordement | NON AFFICHÉ |

Les captures déjà réellement affichées sont décrites dans `../visual-review/REVIEW.md`; cette reprise ne les rejoue pas. L’iframe1440 est réduite visuellement à0,55; ce n’est ni un écran physique mobile ni une preuve de zoom200%. Le scheduler synthétique permet le rendu final des composants quand Safari est masqué; il ne valide pas l’animation ni les performances. Auth, routage, Supabase et API restent synthétiques. Le banc ne produit aucun ordre réel.

## Blocage et coordination

CUA actuel : Safari disponible, `browsers: []`, inventaire sans identifiant de fenêtre. La précédente inspection avait reçu un refus du contrôle automatique lors de la lecture AX d’une conversation privée Safari hors périmètre. Aucun nouvel accès à cette conversation ni contournement n’a été tenté. La sélection de la page locale a été demandée avec son URL; aucune confirmation reçue à ce jalon. Aucun écran nouveau n’a été lu ou déclaré validé.

Le serveur est intentionnellement laissé actif pour permettre cette sélection; le port4717 et le créneau VISUAL_ONLY restent RÉSERVÉS T7, pas faussement libérés. T1 doit attendre la clôture explicite de ce créneau avant une autre recette lourde. Aucune installation, aucun build Next/PG, aucun fichier source T1 ou E2E T8 modifié. Les preuves anciennes restent intactes.

Reprise : sélectionner la page locale, capturer le formulaire corrigé, les jeux longs puis le clavier; enregistrer les nouvelles preuves sans réécrire les anciennes. En fin de contrôle, arrêter uniquement le PID propre vérifié, publier les résultats/limites et libérer4717. Le SHA8773973 porte toujours le seul patch produit à intégrer; ce lot ajoute la reprise reproductible et son état exact.
