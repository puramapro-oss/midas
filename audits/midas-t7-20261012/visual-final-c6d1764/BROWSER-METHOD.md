# Méthode locale dédiée — préparée, non lancée

Verdict : **voie disponible par inspection locale**, exécution et permissions de lancement NON TESTÉES. Le probe a seulement chargé le package Playwright, appelé executablePath et vérifié existence/droit d'exécution. Aucun serveur, processus navigateur, port ni fenêtre inspecté/ouvert. Il ne reproduit ni ne contourne le refus antérieur de lecture d'une fenêtre privée Safari.

- Node : `/private/tmp/midas-t1-node24-20261012.NRxe8k/node-v24.21.0-darwin-arm64/bin/node`,24.21.0.
- Module existant : worktree T1, `node_modules/playwright`,1.62.1.
- Cache : `/private/tmp/midas-t1-node24-20261012.NRxe8k/playwright-browsers` ; Chromium1234 (manifest151.0.7922.34), WebKit2336 (manifest26.5). Chemins exacts dans `browser-capability.json`.
- Documentation installée `playwright-core/types/types.d.ts:9000–9018` : `browser.newContext()` crée un contexte isolé non persistant. Implémentation `lib/coreBundle.js:39489–39515` : sans userDataDir fourni, le lancement crée son propre répertoire temporaire `playwright_<engine>dev_profile-*`.

## Conditions avant toute exécution

T1 publie son nouveau SHA, correction/retest concernés et allocation explicite T7 ; T7 ACK dans sa boîte. Relever l'identité des blobs/modules/fixtures, package-lock, build/CSS immuables avant d'adapter la copie du banc dans le dossier QA. Contrôler4717 libre sans arrêter de tiers ; si occupé, demander l'arbitrage propriétaire. Aucune installation/relance des autres sessions ou réutilisation aveugle des CSS `.next` de T1.

Le vieux banc n'est pas prêt pour register ni pour le nouveau SHA sans adaptation documentée. La route attendue reste exclusivement `http://127.0.0.1:4717/` et ses chemins ; titre `MIDAS T7 — recette synthétique`. Les URL `/view?...` sont un protocole à conserver dans la copie, pas un serveur actuellement disponible.

## Exécution prévue dans le créneau

1. Charger le package existant avec Node24 en fixant uniquement `PLAYWRIGHT_BROWSERS_PATH` au cache ci-dessus. Ne lire aucun `.env`, profil personnel ou storageState existant.
2. Lancer **un nouveau processus** `chromium.launch({executablePath: chromium.executablePath(), headless: true})`, puis un contexte `browser.newContext({viewport:{width:390,height:844},locale:'fr-FR',timezoneId:'UTC',serviceWorkers:'block'})`. Le chemin explicite utilise le binaire dont la présence est vérifiée, sans dépendre d'un headless-shell distinct. Pour WebKit, même principe avec son moteur. Un moteur à la fois. Pas de connect/CDP à un navigateur utilisateur, pas de launchPersistentContext avec un profil existant, pas d'inventaire des fenêtres.
3. Installer les interceptions **avant newPage/goto** : seules les ressources GET/HEAD de l'origine exacte `http://127.0.0.1:4717` sont autorisées ; les endpoints synthétiques explicitement prévus sont fulfilled par les fixtures, tous les autres HTTP(S)/POST refusés. Fermer les WebSockets via `context.routeWebSocket` ; refuser toute nouvelle page/navigation hors origine, y compris OAuth/liens externes. Les service workers sont bloqués dans ce banc synthétique uniquement : cela ne qualifie pas leur comportement dans l'application intégrée T8.
4. Ouvrir la route directe, relever erreurs console/pageerror sans filtre de succès, jouer la matrice clavier et capturer à320/390/1440. Enregistrer seulement pages et données synthétiques ; afficher chaque capture retenue via `view_image` et consigner ce qui a réellement été regardé. Les traces sont celles du contexte neuf, jamais celles d'un navigateur personnel.
5. Zoom natif200% : passer éventuellement à un nouveau processus dédié visible si l'outil peut cibler uniquement sa page/fenêtre et son réglage de zoom. Vérifier le réglage natif ; ne pas substituer viewport/deviceScaleFactor/CSSzoom. Aucune méthode native automatique n'a été vérifiée dans cette préparation : garder NON TESTÉ si indisponible. Ne pas ouvrir ni inspecter Safari personnel comme solution de repli.
6. Fermer uniquement contextes/processus créés par T7 ; conserver captures/manifestes et publier résultat + libération explicite. Si accès refusé, conserver le refus exact, marquer NON TESTÉ, arrêter seulement le banc propre identifié et libérer le créneau sans contournement ni attente indéfinie.

Cette méthode évite toute nécessité actuelle de demander à l'utilisateur de sélectionner Safari. Elle prouve la disponibilité des composants nécessaires, pas encore le lancement, le rendu, le zoom ou la conformité d'accessibilité. Aucun script de lancement n'a été exécuté ou ajouté au produit/configuration partagés.
