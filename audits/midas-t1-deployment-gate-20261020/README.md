# T1 MIDAS — sauvegarde et accord de déploiement — 20 octobre 2026

**PASS préparation et service actuel ; BLOCKED déploiement coordonné.**
Reprise exacte de `bf45e3fc22ade81f8f3775a020e3fcb6c4ce139e`.
Aucun code produit modifié, aucune reconstruction, migration, recréation de
service ou transaction financière pendant ce lot.

## Coordination et périmètre

Le registre `FINAL16_20261012_INDEX.json`, daté du 12 octobre, désigne
`FINAL16-20261012:T01-chef` comme coordinateur CHEF. Ce registre historique
ne prouve pas que son terminal est encore actif. FINAL16 T08 INFRA a un mandat
en lecture seule ; il ne peut pas être présumé habilité à accorder cette fenêtre.

Une demande explicite a été déposée le 20 octobre à 15:16:20 UTC :

- `.coord/handoffs/MIDAS-T1-20261012/REQUEST-FINAL16-DEPLOYMENT-20261020.md`
- Destinataire : `.coord/handoffs/FINAL16-20261012/T01/FROM-MIDAS-T1-DEPLOYMENT-20261020.md`
- Copie dans le message T1 existant vers FINAL16 T08.

Aucun ACK explicite trouvé lors du contrôle consigné dans `coordination.json`.
Le dépôt d'une demande ne constitue ni réception confirmée ni accord. Le
coordinateur doit confirmer son identité, le périmètre et un créneau UTC
début/fin sans maintenance concurrente. Si ce rôle est vacant, Matiss doit
désigner explicitement son remplaçant.

Les livraisons indépendantes MIDAS T07 UI et T08 clients sont exclues du
candidat. Leurs fichiers et worktrees n'ont pas été modifiés. Les autres
applications, données, volumes, sauvegardes et services partagés sont préservés.

## Versions immuables

| Usage | Commit | Image Docker |
| --- | --- | --- |
| Production actuelle et rollback | `813580358398ad2aea348d655d3ad9e9401e8010` | `sha256:e1a3692d273bf3c9e71f6c27ed872e37ac217c612453d62f3eb39b8d2fa0f5c2` |
| Candidat construit, non déployé | `f630067fcbf7a4e51aa8a111da992094e26216e5` | `sha256:a348a758059fd5825c6bc58ca87981372a515cd29b74afb04ceb710f0c1ca91f` |

Périmètre demandé : projet Compose `purama-midas`, services `app`, `watchdog`,
`live-worker`, `analysis-worker` uniquement, avec `--no-build --no-deps`.
Les correctifs SL/TP et symboles sont déjà dans l'image candidate. La seule
migration proposée est `20261020140000_live_approval_existing_consent.sql`,
dans la base MIDAS dédiée ; elle reste NON APPLIQUÉE. Elle ne vaut pas
approbation financière et ne doit pas modifier les consentements existants.

## Preuves réalisées

| Contrôle | Résultat réel | Preuve |
| --- | --- | --- |
| Sauvegarde fraîche | PASS, `20261020T151812Z`, cinq artefacts chiffrés, empreintes source/chiffrement vérifiées | `backup.json` |
| Permissions | PASS, répertoire root `0700`, fichiers root `0600` | `backup.json` |
| Archive PostgreSQL | PASS inventaire `pg_restore --list`, tables de risques et consentements présentes | `backup.json` |
| Copie hors OVH | PASS cinq fichiers chiffrés, empreintes identiques | `offsite.json` |
| Déchiffrement | PASS cinq contenus vérifiés par empreinte en mémoire ; aucun contenu en clair écrit sur le Mac, clé privée non transférée | `offsite.json` |
| Préparation rollback | PASS images présentes, configurations Compose aller/retour valides, protections effectives et syntaxe du script vérifiées | `rollback-verification.json` |
| Production actuelle | PASS quatre services sains, zéro redémarrage déclaré, toujours sur `8135803` | `rollback-verification.json` |
| HTTPS et API | PASS `/login` et `/api/status` HTTP 200 avec validation TLS | `rollback-verification.json` |
| Invariants | PASS coffre, états des conteneurs, consentements, risques, arrêt global, comptes d'intentions/positions inchangés avant/après sauvegarde | `backup.json` |
| Espace OVH après préparation | 7 246 422 016 octets libres, environ 6,75 Gio, au contrôle 15:22:10 UTC | `rollback-verification.json` |
| Accord de fenêtre | BLOCKED, aucun ACK explicite trouvé | `coordination.json` |

Sauvegarde OVH : `/opt/purama/apps/midas/backups/20261020T151812Z`.
Copie chiffrée hors OVH :
`/Users/matissdornier/.local/share/midas/recovery/20261020T151812Z`.
Les cinq artefacts sont PostgreSQL, Valkey, rôles, bootstrap GraphQL et
configuration. La procédure certifiée existante a été utilisée après
vérification de ses empreintes (`backup-script-hashes.json`).

`LIVE_TRADING_ENABLED=false`, `MIDAS_D2_DECISION=A`,
`NIYAMA_LIVE_EXECUTION=DENIED` et arrêt global actif ont été vérifiés.
Les deux consentements pending et les paramètres financiers sont inchangés.
Aucun secret n'est inclus dans ces preuves.

## Limites et reprise autorisée

Ces contrôles ne prouvent pas une restauration complète ni un rollback exécuté.
Les services n'ont pas été recréés. La santé instantanée et les compteurs de
redémarrage ne certifient pas l'endurance d'une nouvelle release.
Les RPC et SL/TP de la candidate restent qualifiés par les tests isolés
antérieurs, pas par un déploiement de production dans ce lot.

Les 27 empreintes du lot de construction précédent ont été revérifiées.
Ses six contrôles d'image isolés et les 249 + 44 tests antérieurs sont
réutilisés, sans les présenter comme de nouveaux tests ni comme des ordres réels.
Aucun build, installation ou appel de trading supplémentaire n'était nécessaire.

Les quatre scripts de ce lot ont été exécutés pour produire les preuves
opérationnelles puis contrôlés syntaxiquement, sans nouveau lancement distant.
GitNexus `detect_changes(scope=staged)` retourne LOW, zéro symbole existant et
zéro processus affecté. Sa couverture des nouveaux fichiers d'audit est limitée :
la revue manuelle confirme que seules des preuves, de la documentation et des
scripts opérationnels indépendants sont ajoutés, sans import depuis le produit.
Le manifeste `SHA256SUMS` couvre les fichiers de ce lot.

Après ACK explicite seulement :

1. Recontrôler la validité du créneau, LOCKS, absence de maintenance, disque,
   images exactes, santé et invariants. Rafraîchir la sauvegarde si nécessaire.
2. Appliquer uniquement la migration convenue, sous transaction et sans appel
   d'approbation financière ; contrôler que les consentements restent identiques.
3. Basculer uniquement les quatre services sur l'image candidate déjà construite.
4. Vérifier santé, HTTPS/API, RPC, SL/TP sans ordre, journaux expurgés,
   préflight, invariants et stabilité dans la fenêtre.
5. En cas d'échec, remettre ces quatre services sur l'image baseline exacte.
   Préserver le coffre courant, le nouveau token MetaApi, les consentements et
   la migration restrictive. Ne restaurer ni un ancien `.env` complet ni la
   base de production pour un simple rollback applicatif.

Le wrapper historique `operation-deploy.py` du 17 octobre a des références
obsolètes et un retour arrière de coffre inadapté ; ne pas l'exécuter.
Le présent état remplace les anciens chiffres de manque d'espace et le besoin
de construire encore mentionnés dans le plan préparatoire.

**Intervention indispensable : accord daté de FINAL16 T01 CHEF sur ce périmètre,
ou désignation explicite d'un coordinateur de remplacement.**
