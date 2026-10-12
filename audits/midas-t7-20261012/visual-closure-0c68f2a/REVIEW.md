# T7 — clôture du créneau visuel, 13 octobre 2026 (Paris)

**Statut : accès visuel bloqué, contrôles restants NON TESTÉS, créneau T7 LIBÉRÉ.** Aucun nouveau correctif produit ni PASS visuel. Le serveur T7 est arrêté ; l’URL locale est hors ligne. Cette clôture remplace la réservation encore affichée dans les anciens rapports.

## Identité revérifiée

Candidat T1 `0c68f2aa66b38b20d79078591ae371e168d5affe`, référence produit `7cd76ee00b0c8bac36b9ac4848794d048717affd`. HEAD exact et worktree T1 propre. Les objets Git de `src`, `package.json` et `package-lock.json` sont identiques entre ces deux SHA. Les49 fichiers de composants/consommateurs du manifeste historique sont identiques entre le candidat et son disque. Contrôle borné d’identité, pas exécution du candidat ni vérification des dépendances externes.

Les deux fichiers du patch T7 livré dans8773973 sont bien intégrés, empreintes exactes :

- `src/components/layout/BottomNav.tsx` : `e40f64927a448e7a64022e6b1c5735728a9a7abd89cc6c6c427955dfc1f20ae5`.
- `src/app/dashboard/paper/PaperOpenForm.tsx` : `dcf46630387fea441e9006d45f847ceaf9cab4029dda285b4c24fedb66895cba`.
- Patch conservé : SHA256 `39eb926b9bf8f99dbb4adb9be70e528e327b64020a7a53b53ae6c0018078c1b6`.

**Le banc historique n’est pas le candidat actuel complet.** Il utilise27b9e5a avec ces deux overlays.47modules/49 correspondent au candidat ; `ProfilTab.tsx` et `UserMenu.tsx` ont changé depuis sa construction. Aucune preuve ancienne n’est étendue à ces deux consommateurs ni au logout intégré. Le banc doit être actualisé et ses intrants/CSS/fixtures vérifiés avant toute future recette sur0c68f2a. Il n’a pas été reconstruit pendant cette clôture sans accès visuel.

Preuve reproductible : `candidate-identity.json`, comparaison SHA256 de `git show <candidat>:<path>` avec les fichiers sur disque et le manifeste `../visual-followup/render-inputs-patched.json` ; `git rev-parse <SHA>:src`/package/lock ; `git status --porcelain` vide. Résultat :49/49 disque,2/2 patch,47/49 banc ancien. Aucune lecture de secret ou `.env*`.

## Accès autorisé et blocage observé

Périmètre unique : `http://127.0.0.1:4717/`, fenêtre « MIDAS T7 — recette synthétique ». Appel direct `cua.getBrowser({url: "http://127.0.0.1:4717/?page=form&scenario=confirmed&w=390"})` : **No browser is available**. Inventaire `cua.getState()` : Safari en cours, `browsers: []`, aucun identifiant de fenêtre exposé. Résultats transcrits dans `visual-access.json` ; aucune capture n’est prétendue archivée.

Le contrôle automatique avait précédemment refusé une lecture AX visant une conversation privée Safari hors périmètre. Cette reprise n’a effectué aucune lecture AX, aucun `getApp`, aucune capture et aucun accès à une autre page. Aucune tentative de contournement. Le ciblage local indisponible constitue le blocage externe précis de cette recette, pas un défaut produit prouvé.

## Matrice de fin de recette

| Contrôle restant | Scénario prévu | Résultat actuel |
| --- | --- | --- |
| Formulaire après patch | `page=form&scenario=confirmed&w=320`,390,1440 ; actions espacées/empilées, message long | NON TESTÉ — aucun nouvel affichage |
| Jeux longs | `page=paper&scenario=long&w=320`,390,1440 ; libellés avec/sans espaces, petites quantités, tableau/navigation | NON TESTÉ |
| Reprise du formulaire | `page=form&scenario=uncertain` ; brouillon, intention et identifiant conservés | NON TESTÉ visuellement |
| Responsive complet | Petits écrans320/390 et desktop1440, débordements/retours de ligne | NON TESTÉ sur le candidat actuel |
| Clavier | Tab/Shift-Tab, flèches, Entrée/Escape, soumission et préparation suivante | NON TESTÉ |
| Accessibilité | Focus visible, annonces d’erreur, libellés, zoom200%, réduction animations | NON TESTÉ au navigateur |
| Performances appareil modeste | Mesures réelles | NON TESTÉ |

Les écrans réellement affichés antérieurement restent décrits dans `../visual-review/REVIEW.md` et attachés à leurs intrants : paper chargé1440, invalide320, vide390 ; formulaire confirmé318 **avant patch** ; BottomNav corrigée390. Aucun nouveau PASS desktop/mobile, contraste, accessibilité, auth ou réseau n’en est inféré. Les26 tests React, TypeScript0, ESLint0/0 et compilation des composants sont les preuves historiques du patch8773973, pas de nouvelles exécutions sur0c68f2a. Aucun E2E T8 modifié ni rejoué.

## Mise en sécurité et transfert

Le PID43225 a été revérifié par sa commande exacte Node24 `audits/midas-t7-20261012/visual-followup/run.mjs --patch`, son cwd T7 et son écoute exclusive127.0.0.1:4717. Un seul SIGTERM a été envoyé à ce PID. Contrôle après arrêt : processus absent, aucun listener4717. Preuve avec commandes/résultats : `server-stop.json`. Aucun processus tiers signalé, aucun artefact supprimé.

La libération explicite a été publiée immédiatement dans la boîte propriétaire `.coord/handoffs/MIDAS-T1-20261012/T7.md`, adressée **T1/T8** : `HEAVY_SLOT_T7=RELEASED`, `PORT_4717=RELEASED_NO_LISTENER`. T1 reprend la coordination du créneau ; T8 intervient selon son allocation. T7 ne détient plus de réservation. Aucun ACK de réception de T1/T8 n’est présumé. T1 reste seul auteur du registre/verrous et de ses documents transversaux.

Pour une future reprise après allocation T1 et banc actualisé/relancé, l’action utilisateur exacte est d’ouvrir dans Safari `http://127.0.0.1:4717/?page=form&scenario=confirmed&w=390`, sélectionner seulement « MIDAS T7 — recette synthétique », laisser cette page locale au premier plan et confirmer sa sélection. L’URL est actuellement hors ligne : aucune attente sur serveur actif ni réservation n’est maintenue.

## Validation de ce lot documentaire

Aucun produit, contrat API T4/T6, schéma, dépendance, configuration ou test E2E n’a changé. La gate de clôture vérifie les JSON, l’identité du candidat/patch, l’arrêt du serveur et le périmètre Git, puis `git diff --check` et `detect-changes --scope staged`. Résultats dans `validation.json` et `detect-staged.log`. Aucun test produit inchangé n’est rejoué. GitNexus utilise l’index T7 historique partiel : résultat de périmètre, aucune certification exhaustive du graphe. Aucun symbole produit édité ne nécessite une nouvelle analyse d’impact.

Commit local `[CODEX]` et vérification de ses blobs publiés dans la boîte T7 après création ; pas de SHA auto-référent inventé dans ce document. Aucun push ou déploiement.
