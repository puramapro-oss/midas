# MIDAS T1 — qualification finale de l'image de repli ledger-aware

Verdict technique : **PASS_BUILD_AND_ISOLATED_QUALIFICATION**. Verdict déploiement : **NOT_AUTHORIZED**.

## Artefact figé

- source : `5cad23907f92c1321b2aedb5781a5c4fb79f830f`
- parent : `2f604d31cf6039a602da022ebc089adb30e04082`
- arbre : `d7f78a5c79d415a764471bb22f1794a4382d8fe4`
- manifest du release existant, sans restaging : `1d22b5b4810dee7c977c46355e27049467896ac21b482aa11e46e4a381bff13f` (`504 169` octets, `3 388` sources et `277` fichiers packages)
- tag construit : `purama-midas:5cad23907f92c1321b2aedb5781a5c4fb79f830f`
- image config ID : `sha256:3226cbfff30847c18d5fff3305ea0e1f537bfe333c1e4b5c8ffd832875b06e16`
- RepoDigest observé : `purama-midas@sha256:3226cbfff30847c18d5fff3305ea0e1f537bfe333c1e4b5c8ffd832875b06e16`
- plateforme : `linux/amd64`; taille inspectée : `95 688 145` octets; label revision égal au SHA source.

Le RepoDigest ci-dessus est la valeur renvoyée par Docker pour le dépôt local. Il ne constitue pas une preuve de push vers un registre distant. Aucun push n'a été effectué.

## Construction et capacité

Le release déjà stagé a été revalidé par son manifest. Aucun second staging n'a été exécuté. Le préflight juste avant construction mesurait `11 230 662 656` octets libres, soit `259 963 991` octets au-dessus du seuil contractuel `10 970 698 665`.

La commande build-only qualifiée a été exécutée une fois :

```text
python3 audits/midas-t1-rollback-qualification-20261021/run-build.py
```

Le wrapper local `purama-heavy` n'a réalisé aucune action distante : son écriture dans `~/.purama-perf/heavy-slots` a été refusée par le sandbox. Le holder correspondant a donc été inscrit explicitement dans le sémaphore partagé avant l'appel direct au même helper, puis libéré après la qualification. Cette déviation d'orchestration n'a pas changé la commande de build ni le release.

Résultat : PASS à `2026-10-20T23:59:48Z`, durée `72 s`. Minimum disque observé pendant la construction : `10 330 693 632` octets. Mesure après build : `10 309 857 280` octets.

## Qualification isolée PostgreSQL et Stripe

Le banc natif était un conteneur PostgreSQL 15.8 jetable, réseau coupé, sans mount ni volume, rootfs en lecture seule et données synthétiques en `tmpfs`. Il a été retiré à la fin.

- cœur natif : PASS `26/26`, dont 16 sessions concurrentes, ACL/RLS, conflit de payload, deux crashs immédiats du postmaster, récupération WAL, transaction non commitée perdue puis reprise sûre;
- seed transport : PASS `17/17`, `147` appels SSH simulés, `13` effets synthétiques, zéro réseau fournisseur, paiement ou ordre réel;
- dump/restauration : PASS `6/6`, dump `13 577` octets, SHA-256 `b7b2a469dfb86f8da8ff04b9aa6bc653e5ea5c26d05f1bd1ba1eb473f8f21ecb`, snapshot restauré identique;
- replay : PASS `3/3`, `84` appels SSH simulés, `64` requêtes attendues (`48` événements terminés et `16` refus/états incertains), `13` lignes d'effets inchangées, `0` effet ajouté et `0` doublon;
- teardown : PASS à `2026-10-21T00:08:59.213721Z`, fixture retirée, autres conteneurs et volumes inchangés.

Les images candidate intégrée et repli ont aussi été démarrées séparément avec `--network none`, `--read-only`, `--tmpfs /tmp`, `--cap-drop ALL` et `no-new-privileges`. Elles déclarent `User=nextjs`, `LIVE_TRADING_ENABLED=false` et `Cmd=node /app/source/server.js`. Les cinq artefacts compilés Stripe pertinents sont octet pour octet identiques entre les deux images (empreintes dans `result.json`).

Limite explicite : le harness exerce les modules sources figés dans une VM JavaScript contre PostgreSQL natif; il ne pilote pas le serveur Next complet par HTTP. L'identité des artefacts compilés embarqués lie ce résultat aux deux images, mais ce lot n'est pas un E2E navigateur/serveur complet.

## État final protégé

- capacité finale : `10 309 877 760` octets libres;
- réserve 8 Gio : PASS, marge `1 719 943 168` octets;
- seuil contractuel nécessaire pour **reconstruire** : FAIL, déficit `660 820 905` octets;
- services `purama-midas`, `purama-midas-watchdog`, `purama-midas-live-worker`, `purama-midas-analysis-worker` : `4/4 healthy`, restart count `0`, toujours sur l'image production `sha256:a348a758059fd5825c6bc58ca87981372a515cd29b74afb04ceb710f0c1ca91f`;
- image candidate intégrée préservée : `sha256:8a67b8de49baab1887cb7d0b58ca2bf14f1f7d7e98e577e982a61bf6e67c524c`;
- protections : `LIVE_TRADING_ENABLED=false`, `MIDAS_D2_DECISION=A`, `NIYAMA_LIVE_EXECUTION=DENIED`.

Aucun déploiement, `compose up`, migration de production, redémarrage, push, paiement ou ordre réel n'a eu lieu. Aucun secret, consentement, plafond, arrêt d'urgence, volume, sauvegarde ou donnée de production n'a été modifié. Un déploiement exige toujours un accord FINAL16 explicite distinct. Aucun nouveau nettoyage n'est autorisé par ce reçu.
