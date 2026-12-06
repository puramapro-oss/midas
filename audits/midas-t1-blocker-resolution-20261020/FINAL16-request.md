

## T1 — mise à jour finale de la DEMANDE UNIQUE — 2026-10-20T18:50:45.679162+00:00

Candidat exact **95347ef7ac4adf16f4b6f54d068584077798bd13**, incluant2abbc0e et les corrections précédemment234e77b ; production/rollback restentf630067fcbf7a4e51aa8a111da992094e26216e5, image sha256:a348a758059fd5825c6bc58ca87981372a515cd29b74afb04ceb710f0c1ca91f. Pas de fenêtre parallèle ni de réutilisation de l'ACK expiré17:06UTC.

82 tests du candidat PASS (42SQL,26watchdog/intégration/packaging,4Alertes,10Signaux), TypeScript/lint/build local184pages PASS18:46:54UTC. Build public synthétique non déployable. 362 tests précédents conservés sur48sources inchangées, pas rejoués. T0630abb26 core reçu exactement dans le watchdog existant ; T07Alertes/Signaux reçus après correction temporelle. T08Checkout/ledger exclus (erreurSQL ignorée/completed et double session au rollback), T04world exclu (5FAIL/type), IAO/SMARANA toujours réservés.

**Capacité FINAL16 T08** : relevé18:26UTC7 239 663 616octets libres, déficit1 350 270 976octets au gate8Gio avant marge. Aucune suppression parT1, nouvelleimage nonconstruite. Merci de confirmer capacité récupérée/solution de build autorisée et absence de maintenance concurrente. Gate SQL native avant application : runner Mac SysV32/32, testsPGlite42PASS mais fsync=off/connexionunique ; capacitéIPC ou runnernatifisolé à fournir pour crash/concurrence. Aucun segment tiers supprimé.

**Périmètre demandé après gates** : uniquementapp,watchdog,live-worker,analysis-worker (conteneurs purama-midas,purama-midas-watchdog,purama-midas-live-worker,purama-midas-analysis-worker), Compose --no-build --no-deps. L'accord doit désormais inclure explicitement la nouvelle migration restrictive20261020190000_live_execution_identity_guards.sql, SHA256539361fb69bd22ac81a8d91a59c3fe61661fda5beaf5ccd014c85e17277fadf1 ; DDLtransactionnelle, signatures/ACL conservées, aucune lignefinancière réécrite. TroisRPC renforcés ; aucune approbation/activation.

Aprèscapacité/gates : construireimage exacte et figerdigest, rafraîchirbackup chiffré/horsOVH puis ACKT01CHEF écrit début/finUTC/commit/digest/migration/quatre services. Dernierbackup vérifié20261020T174322Z etcopiehorsOVH conservés ; aucunbackupnouveau/déploiement danscelot. Rollback : quatreimagesf630067, coffre courant et migrationrestrictive conservés, aucunrestore de dumpfinancier. HTTPS/API/health/guards/identités/étatDB àcomparer ; rollback réellementexécuté nonprouvé.

Lecturesprod18:20–18:36UTC :4healthy/restart0,HTTPS200/TLSvalidé,5MetaApiHTTP200 dontBUYSELLmargin ; LIVE=false,D2=A,NIYAMA=DENIED,haltglobaltrue,arrêtsindividuelsbaselineintacts,2pending,0intent/position. Aucunordre. Démo/SLTPeffectifs/approbationfinancière/IAcomplète demeurentbloqués, pasREADY.

Plan exact et preuves : /Users/matissdornier/purama/midas/.worktrees/midas-t1-integration-20261012/audits/midas-t1-blocker-resolution-20261020/deployment-plan.json et README.md. Réponse attendue dans CEfil ; aucun accord présumé. Aucunautreapp/staging/DNS/Vercel/secret/limite/consentement modifié.
