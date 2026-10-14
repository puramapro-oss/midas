# Correction après refus955363a — T1, 14 octobre 2026

Base955363a50354d4d27c05aa47931aee14c9d570e7. T8 libéré02:02:13.581645Z, reprise T1 seul02:03. SHA final publié après commit dans la boîte T1, hors candidat. **Pas d'ACK global indépendant à ce jalon.**

## Changements bornés

- RSC01 : les deux liens ForgotPassword→login avaient encore le préchargement Next par défaut. `prefetch={false}` supprime la requête spéculative, conserve la navigation au clic. Login/register déjà corrigés. CSP, middleware et erreurs non filtrés. Le parcours public vérifie absence de requête RSC login avant intention ; le parcours après Auth reste à T8.
- T7 V05 : Agents, conteneurs réductibles, retour intégral des noms/symboles/sources et raison, badge conservé, confiance sur ligne responsive. Ni troncature ni masquage de débordement ajouté.
- T7 V06 : contraste petits textes Agents et disclaimer augmenté localement. Mesure et affichage Next/font finales encore T7 ; les assertions de classes ne sont pas une preuve de contraste rendu.
- T7 V07 : grille KPI backtest adaptative et nombre indivisible ; unité séparée, aucun arrondi/calcul modifié. Visualisation320/390/1440 encore T7.

Quatre composants, quatre fichiers de tests React (trois nouveaux) et une régression E2E. Moteurs financier/risque/permissions/SQL/consommateurs inchangés. D1=C/D2=A/D4=A et NIYAMA maintenus.

## Exécutions affectées

Toutes depuis le worktree T1, Node24.21.0, environnement vidé, aucun `.env`, compte réel ou fournisseur. Répertoire `../integrated-gates/` : commandes complètes, heures, status, intrants et58fichiers des quatre dépendances dans chaque JSON.

| Preuve | Résultat |
|---|---|
| 02-05-17-718Z-react | 91 PASS,4 FAIL conservés ; trois régressions produit et un sélecteur jsdom de test corrigé |
| 02-09-48-899Z-react | 95 PASS,12 fichiers ; aucune nouvelle exécution après ce PASS sans changement React |
| 02-10-01-278Z puis02-12-34-925Z et02-19-07-919Z-typecheck | PASS, dernier après ajout/correction E2E |
| 02-10-02-402Z-lint | 0 erreur,81 avertissements ;79 anciens +2 scripts de preuves antérieurs, pas défaut masqué |
| 02-10-55-672Z-publicBuild | FAIL réseau Google Fonts dans sandbox conservé |
| 02-11-52-361Z-publicBuild | PASS176pages ; réseau polices publiques autorisé, pas API financière |
| 02-12-34-331Z-public-links | précondition TLS sandbox refusée, aucun test produit atteint |
| 02-12-56-136Z-public-links | 2 FAIL : bouton register intercepté par CookieBanner ; parcours de test corrigé par vrai clic Refuser, pas force/CSS |
| 02-17-08-881Z-public-links | 2 PASS : Desktop Chrome et iPhone14/WebKit, aucune pageerror ; public uniquement |

Commandes de reproduction ciblées :

```sh
env -i PATH=/private/tmp/midas-t1-node24-20261012.NRxe8k/node-v24.21.0-darwin-arm64/bin:/usr/bin:/bin node audits/midas-t1-20261012/run-integration-gates.mjs react
env -i PATH=/private/tmp/midas-t1-node24-20261012.NRxe8k/node-v24.21.0-darwin-arm64/bin:/usr/bin:/bin node audits/midas-t1-20261012/qa-rsc-visual-20261014/run.mjs
```

Lint ciblé supplémentaire02:19, exit0/sans warning : même environnement, `node node_modules/eslint/bin/eslint.js e2e/auth-links-rsc.spec.ts audits/midas-t1-20261012/qa-rsc-visual-20261014/run.mjs audits/midas-t1-20261012/qa-rsc-visual-20261014/seal.mjs`.

## Preuves conservées, non rejouées

`closure.json`, généré par `seal.mjs`, vérifie1105intrants finaux,58fichiers dépendances, lock installé, exactement5fichiers préexistants modifiés et4ajouts. Digest26c51846c2458ea472b164f35ba40d07fae972c62f10052f96be37ea326c84ef. Chaque preuve conserve commande/hash et fermeture d'intrants. La liaison postcommit est une identité de blobs, pas une prétendue exécution du futur SHA.

Réutilisés : Node911PASS/1SKIP, paper48, quota63, historique11,SW5,fixtures5, backend réel7, PG14paper/14quota/1daily, NIYAMA. Les derniers runs restent ceux du rapport `../finalization-20261014/REPORT.md`. SQL/backend ne chargent pas TSX/E2E ; tous leurs autres intrants ont été rapprochés. Aucun test ignoré converti en PASS, aucun total interbranche. L'ancien E2E498PASS/492SKIP reste historique et ne ferme pas le nouveau parcours Auth ; le nouveau test public a seulement2PASS.

T8 a exécuté25cas PM par moteur sur955363a dans le même run, mais son rapport global reste REFUSÉ pour RSC01. Ses contrôles R1/expiration n'avaient pas atteint leurs préconditions ; aucune clôture inférée. ACK02:18:50 reçu : préparation suivante login monté anonyme, import targeted-r2 explicite, horloge/listeners restaurés en finally et vraie interaction de modale pour performance. Les40échecs backtest chaud antérieurs restent FAIL, pas un défaut Auth nouveau établi.

## Réception et responsabilités

T2–T6 ont remis/ACK leurs rapprochements, reçus dans T1.md sans nouvelle exécution ni WIP importé. T7 QA244ea7c32a1743fb486a6ff6897378036059305c :161contenus vérifiés au chemin propriétaire, EVIDENCE_ONLY, aucun import TSX dans le candidat. T8 rapport/commit955 encore finalisé hors ligne. T1 seul auteur de ce correctif. Impacts GitNexus exécutés avant les quatre composants, index ancien626 incomplet : risque UNKNOWN, imports directs examinés ; contrôle staged avant commit requis, sans certification exhaustive.

Contrôle staged02:21 : `detect_changes({repo:'midas-t1-20261012',scope:'staged',worktree:<T1>})` terminé exit0,39fichiers,7symboles résolus dont les quatre composants,1processus BacktestResults→Cn, risque medium. Index626 ancien et FTS indisponible : diff direct borné vérifié, aucune exhaustivité du graphe prétendue. `git diff --check` exit0 ; scan des nouvelles preuves sans JWT imprimable détecté.

## Restant, pas terminé

T8 : retest natif après Auth RSC01, AUTH01/expiration, R1 publication tardive, SEC-C1 sur SHA propre ; conserver25PM et autres gates inchangées. T7 : afficher V05/V06/V07, contrôles alertes/focus/clavier encore non conclus, zoom natif200% et lecteur écran NON_TESTÉS si outil indisponible. Allocations/ports après scellement dans T1.md. Démo NOT_RUNNING jusqu'aux validations suffisantes et release QA ; pas d'URL déclarée disponible par ce rapport.

Limites inchangées :492SKIP publics/1unitaire ; crosswalk344 (52équivalences bornées,40partielles,252sans couverture complète) ; performance encore partielle ; APIs présentes/non validées et WhaleAlert contrat non qualifié ; source/owner/contrats/données/licences OSIRIS manquants, pas de moteur recréé ; huit patches originaux ChatGPT non récupérés ; provenance immuable amont des quatre packages absente. OSIRIS, SpiderFoot, observation et bâtiments3D ne sont pas déclarés intégrés. Aucun déploiement, achat, appel payant ni ordre réel.
