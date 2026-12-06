# Repli Stripe : artefact exact, construction et qualification restantes

Le commit produit existe déjà : `5cad23907f92c1321b2aedb5781a5c4fb79f830f`, branche `codex/midas-ledger-aware-fallback-20261020`, parent `2f604d31cf6039a602da022ebc089adb30e04082`, arbre `d7f78a5c79d415a764471bb22f1794a4382d8fe4`. `candidate-pin.json` vérifie les douze chemins T08 et six dépendances communes. Aucun correctif produit n'a été recodé.

## Construction bloquée par la capacité

Seuil conservateur inchangé : **10 970 698 665 octets libres**, dont réserve d'exploitation de **8 589 934 592 octets**. La construction ne doit pas démarrer sous ce seuil. `prebuild.json` et le reçu final donnent la mesure courante ; un gain apparent de cache Docker ne constitue pas une autorisation de suppression. FINAL16/T08 doit fournir la capacité, par une extension ou une libération précisément attribuée et autorisée.

`stage-release.py`, `build-image.py` et `run-build.py` sont repris octet pour octet du build candidat déjà validé. `build-helper-reuse.json` scelle leurs empreintes. Ils lisent le nouveau `candidate-pin.json`, jamais le SHA de l'ancien candidat. Aucun staging de release ni build n'a été lancé lorsque le seuil était insuffisant.

Après libération vérifiée, et uniquement pour construire une image sans déploiement :

1. Relire LOCKS, vérifier l'absence de maintenance et rafraîchir `prebuild.json` au moyen du prévol déjà validé, avec `CANDIDATE=5cad23907f92c1321b2aedb5781a5c4fb79f830f` et `BASELINE=f630067fcbf7a4e51aa8a111da992094e26216e5`. Revalider aussi l'image de production actuelle si elle a changé entre-temps.
2. Vérifier le budget, la RAM disponible, les packages de la release de référence, les deux images protégées et le coffre sans afficher ses valeurs. Inscrire l'opération au sémaphore FINAL16 et utiliser `purama-heavy` ; ne pas reprendre un créneau occupé.
3. Depuis ce worktree, exécuter `python3 audits/midas-t1-rollback-qualification-20261021/stage-release.py`, puis `purama-heavy python3 audits/midas-t1-rollback-qualification-20261021/run-build.py`. Le premier transfère seulement les sources Git figées et packages validés ; le second construit seulement `purama-midas:5cad23907f92c1321b2aedb5781a5c4fb79f830f` avec une surveillance du disque. Ces commandes n'exécutent aucune migration ni `compose up`.
4. Enregistrer l'ID Docker immuable `sha256:…`, son type **image config digest**, les labels, la plateforme et les empreintes des fichiers embarqués. Ne pas le présenter comme un digest de manifest de registre si aucun manifest n'existe. Aucune valeur de digest n'est anticipée dans ce dossier.
5. Qualifier cette image dans un environnement isolé : démarrage sans réseau fournisseur, deux routes webhook, même ledger persistant que le candidat, rejeu après changement d'image, aucune duplication, erreurs et restauration. Les tests source-à-source de ce dossier n'attestent pas ce changement d'image.
6. Comparer conteneurs, volumes, protections et coffre avant/après ; libérer seulement sa propre entrée de sémaphore. Transmettre ces reçus à FINAL16. Aucun déploiement n'est autorisé par la présente mission.

## Retour arrière après une future promotion autorisée

Conserver la base courante, les reçus Stripe et toutes les migrations restrictives. Une ancienne sauvegarde ne sert pas à annuler un déploiement d'image : elle pourrait perdre des reçus d'événements déjà traités. Le repli utilise exclusivement l'image ledger-aware qualifiée et figée ; les anciens binaires `f630`/`2f604` sans ledger sont interdits après réception d'événements par le nouveau système.

Les états `processing` ambigus ou `manual_review` ne sont jamais réinitialisés ni approuvés automatiquement. Une restauration après sinistre exige une réconciliation avec les effets externes postérieurs à la sauvegarde avant toute reprise. Les handlers métier du banc sont fictifs ; aucun paiement Stripe, ordre, consentement financier ou fournisseur réel n'est exercé.

La migration initiale nécessite aussi un protocole coordonné empêchant le chevauchement des transports pré-ledger et ledger-aware. Aucun mécanisme de pause webhook n'est inventé. La fenêtre, les migrations exactes et les quatre services MIDAS nécessitent un accord FINAL16 distinct ; aucune action sur Traefik ou une application tierce.

`LIVE_TRADING_ENABLED=false`, D2A/NIYAMA, plafonds, consentements et arrêts d'urgence restent inchangés. Ce dossier ne certifie ni l'exécution réelle ni la disponibilité globale de MIDAS.
