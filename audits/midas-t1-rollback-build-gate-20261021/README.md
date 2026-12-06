# Gate préparé — image de repli MIDAS ledger-aware

Verdict : **PREPARED / NOT EXECUTED / BUILD NOT AUTHORIZED**.

Ce dossier prépare uniquement la prochaine opération T1 sur le repli `5cad23907f92c1321b2aedb5781a5c4fb79f830f`. Il ne remplace ni les preuves scellées de `audits/midas-t1-rollback-qualification-20261021/`, ni une autorisation d'exécution. Aucun staging distant, build, test, migration, déploiement, redémarrage ou nettoyage n'a été lancé.

## État reçu et pins

- Source : commit `5cad23907f92c1321b2aedb5781a5c4fb79f830f`, parent `2f604d31cf6039a602da022ebc089adb30e04082`, arbre `d7f78a5c79d415a764471bb22f1794a4382d8fe4`, branche `codex/midas-ledger-aware-fallback-20261020`.
- Baseline de packages : `f630067fcbf7a4e51aa8a111da992094e26216e5`.
- Reçu T08 : `11 134 238 720` octets disponibles, seuil `10 970 698 665`, marge `163 540 055`, quatre services MIDAS sains, caches fallback et images protégées présents.
- Empreintes reçues : handoff T08 `603536abab22ad5d0aa20b2736e8ae27caa12c99ff1adc647c3d43264acc5565`, JSON machine `3b1213d01a1b5a7887b0eac75208155096bc0efa3b2d06de647689c03116ddee`.
- Images à protéger et revalider : production `sha256:a348a758059fd5825c6bc58ca87981372a515cd29b74afb04ceb710f0c1ca91f`, candidat intégré `sha256:8a67b8de49baab1887cb7d0b58ca2bf14f1f7d7e98e577e982a61bf6e67c524c`.

La marge est faible. Le PASS de capacité est une photographie, pas une autorisation durable. Le prochain opérateur doit arrêter avant toute écriture distante si la mesure fraîche descend sous `10 970 698 665` octets.

## Préflight obligatoire, non exécuté ici

Sous une nouvelle réservation T1, avant toute acquisition de sémaphore :

1. Relire les deux LOCKS et confirmer qu'aucune maintenance Docker, package ou MIDAS n'est active.
2. Recalculer `candidate-pin.json` à partir du commit Git et vérifier commit, parent, arbre, les douze fichiers ledger et six dépendances communes.
3. Régénérer un `prebuild.json` frais pour le candidat `5cad239…` et la baseline `f630067…` : espace en octets, RAM, charge, releases, hashes des packages de référence et image de production actuelle.
4. Revalider les sept caches fallback, l'ancêtre `mwuexwmbs1tozayp9eu64qja1` et leurs parents ; ne rien supprimer.
5. Revalider les deux images protégées et les quatre services `running/healthy`, restart count zéro.
6. Vérifier l'empreinte du coffre sans afficher de valeur, ainsi que `LIVE_TRADING_ENABLED=false`, D2=A et NIYAMA=DENIED.
7. Refuser l'opération au moindre écart, si l'espace est inférieur au seuil ou si une autre opération lourde apparaît.

Le fichier historique `prebuild.json` n'est pas modifié : il appartient au dossier scellé et contient une ancienne photographie. Le rafraîchissement doit créer la preuve du nouveau lot au moment exact de l'autorisation d'exécution.

## Sémaphore planifié

Le sémaphore FINAL16 est limité à un slot. Il était vide pendant cette préparation, mais n'a pas été acquis. Après un préflight frais PASS et une nouvelle autorisation explicite de build, T1 devra inscrire atomiquement son propre holder `MIDAS-T1-ROLLBACK-IMAGE-BUILD-5cad239`, exécuter le build via `$HOME/.purama-perf/bin/purama-heavy`, puis retirer uniquement sa propre entrée. Un fichier observé vide à l'avance ne réserve aucun créneau.

## Commandes qualifiées, interdites dans ce lot

Depuis la racine du worktree T1, dans cet ordre seulement :

```sh
python3 audits/midas-t1-rollback-qualification-20261021/stage-release.py
$HOME/.purama-perf/bin/purama-heavy python3 audits/midas-t1-rollback-qualification-20261021/run-build.py
```

Les helpers sont inchangés par rapport au build candidat validé :

- `stage-release.py` : `c67a0b85adb880708552b50140a272089ed0f9aa472c4aec3b9f5cd142423863`
- `build-image.py` : `759c48c15e313c9d93e9dc7a496283afa539b6b287fbf7c0cd49c581a04e5c7f`
- `run-build.py` : `6964114e3a453eefd08040457193dd4d60031b2c8344274a0f5310c2c5ad20f1`

Le staging transfère le Git archive figé et réutilise uniquement les packages de la baseline validée. Le build produit uniquement le tag `purama-midas:5cad23907f92c1321b2aedb5781a5c4fb79f830f`, surveille le seuil d'arrêt `8 Gio + 256 Mio`, vérifie que conteneurs, volumes, coffre et baseline sont inchangés, et n'appelle ni migration ni `compose up`. Ces garanties ne valent qu'après exécution et reçus réels ; elles ne sont pas déclarées PASS ici.

## Décisions restantes

1. **FINAL16** : autoriser explicitement le staging distant puis le build-only du SHA exact ; le mandat actuel les interdit.
2. **T1** : publier le préflight frais PASS, acquérir son slot heavy sans écraser un holder et exécuter les deux commandes dans l'ordre.
3. **T1/QA** : qualifier l'ID Docker réellement produit, le changement d'image et le replay ledger avant toute demande de promotion.
4. **FINAL16** : donner ensuite, séparément, un accord explicite de déploiement. Aucun accord de build ne vaut accord de production.

Protections inchangées : `LIVE_TRADING_ENABLED=false`, D2=A, NIYAMA=DENIED, consentements, plafonds et arrêts d'urgence. Zéro ordre réel.
