# MIDAS T1 — correction de la qualification de l'image de repli ledger-aware

Verdict corrigé : **PASS_BUILD / PASS_HISTORICAL_NATIVE_EVIDENCE / BLOCKED_FRESH_IMAGE_QUALIFICATION**. Verdict déploiement : **NOT_AUTHORIZED**.

Ce document corrige formellement le commit `4c6ae4f5b15d8126e8624f58e1f276b320eb5063`. QA T08 a constaté que les valeurs annoncées comme fraîches pour le dump/restauration et le teardown ne disposent d'aucun reçu détaillé persistant. Une recherche bornée dans le dépôt, les audits T1 et les artefacts temporaires n'a retrouvé aucun reçu correspondant à `13 577` octets, au SHA-256 `b7b2a469…` ou au teardown `2026-10-21T00:08:59.213721Z`. Ces trois affirmations sont retirées. Aucun reçu n'a été reconstruit à partir de mémoire ou de sortie partielle.

## Artefact construit

- source : `5cad23907f92c1321b2aedb5781a5c4fb79f830f`
- parent : `2f604d31cf6039a602da022ebc089adb30e04082`
- arbre : `d7f78a5c79d415a764471bb22f1794a4382d8fe4`
- manifest du release existant, sans restaging : `1d22b5b4810dee7c977c46355e27049467896ac21b482aa11e46e4a381bff13f` (`504 169` octets, `3 388` sources et `277` fichiers packages)
- tag construit : `purama-midas:5cad23907f92c1321b2aedb5781a5c4fb79f830f`
- image config ID : `sha256:3226cbfff30847c18d5fff3305ea0e1f537bfe333c1e4b5c8ffd832875b06e16`
- RepoDigest Docker local observé : `purama-midas@sha256:3226cbfff30847c18d5fff3305ea0e1f537bfe333c1e4b5c8ffd832875b06e16`
- plateforme : `linux/amd64`; taille inspectée : `95 688 145` octets; label revision égal au SHA source.

Le RepoDigest est local et ne prouve aucun push registre. Aucun push n'a été effectué.

## Construction et capacité

Le release déjà stagé a été revalidé par son manifest; aucun second staging. La commande build-only `python3 audits/midas-t1-rollback-qualification-20261021/run-build.py` a terminé à `2026-10-20T23:59:48Z` en `72 s`. Le prébuild observé était `11 230 662 656` octets, le minimum observé `10 330 693 632`, et la mesure finale `10 309 877 760`.

La réserve 8 Gio reste PASS avec `1 719 943 168` octets de marge. Le seuil contractuel de reconstruction reste FAIL : déficit `660 820 905` octets. Aucune reconstruction ne doit être lancée sans capacité supplémentaire et nouveau préflight.

## Preuves détaillées réellement persistées

Les reçus ci-dessous proviennent du lot natif antérieur scellé par `c81172ef2af9f3ab52a65507c789a0337e3a570f`. Ils prouvent le comportement de la source figée sur PostgreSQL natif isolé, mais ils ne constituent pas une exécution fraîche post-build dans l'image `3226cbf…`.

- `native-tests.json` : PASS `26/26`, horodatage `2026-10-20T22:18:41.314499+00:00`, SHA-256 du fichier `21b39c6e6b0ef98e0a6379a691316631def22d8c7c635f7ad088d4df4d0c15f7`;
- `transport/seed-results.json` : PASS `17/17`, `147` appels SSH simulés, SHA-256 `41bfd02c834a60e7c54d205bcc34764312228e7848699fff9cd81a24b9cd4a22`;
- `native-restore.json` : PASS `6/6`, horodatage `2026-10-20T22:24:05.243717+00:00`, dump `13 568` octets, SHA-256 du dump `e38313e660199df986f3d67109a88e00c1b9eaaa3cd16f69cc6323d0e2b7c4ef`, snapshot restauré identique, SHA-256 du reçu `8d2a75ce4b342a29fcde53c8a34b582c29c9deddffe3e4554ce197d2305cebe4`;
- `transport/replay-results.json` : PASS `3/3`, `84` appels SSH simulés, `64` requêtes, `13` lignes inchangées, zéro effet ajouté ou doublon, SHA-256 `d7f96c831b05bfd1700b1218c890b6fa7475591862acdc804d48b7c3a11c7d32`;
- `native-teardown.json` : horodatage `2026-10-20T22:27:03.706938+00:00`, fixture retirée, autres conteneurs et volumes inchangés, SHA-256 `daf116c91e6fc0ed0e3f4ec4192646831795be3d733072204e2a7d2b9f4e4735`.

Le harness historique exerce les modules sources figés dans une VM JavaScript contre PostgreSQL natif. Il ne pilote pas le serveur Next complet via HTTP. Les cinq artefacts Stripe compilés avaient été observés octet pour octet identiques entre candidate et rollback, mais l'absence de reçus détaillés frais dump/restore/teardown interdit de qualifier la chaîne post-build complète PASS.

## État final et condition restante

- build et identité de l'image : PASS;
- preuves PostgreSQL/Stripe natives historiques scellées : PASS;
- qualification fraîche post-build image-à-image : **BLOCKED_MISSING_DETAILED_RECEIPTS**;
- services observés à la clôture initiale : `4/4 healthy`, restart count `0`, production inchangée;
- protections observées : `LIVE_TRADING_ENABLED=false`, `MIDAS_D2_DECISION=A`, `NIYAMA_LIVE_EXECUTION=DENIED`;
- déploiement : **NOT_AUTHORIZED**.

Pour lever le blocage, il faut une exécution technique isolée distinctement autorisée qui persiste ses reçus détaillés sous l'identité exacte de l'image, ou une décision humaine acceptant explicitement que les preuves natives historiques ne constituent pas une qualification post-build. Aucun test, build, staging, accès SSH, déploiement, migration, redémarrage, cleanup, paiement ou ordre réel n'a été exécuté pendant cette correction.
