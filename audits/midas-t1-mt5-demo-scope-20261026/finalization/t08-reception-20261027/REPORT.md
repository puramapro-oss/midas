# T01 — réception T08 et qualification différentielle, 27 octobre 2026

Verdict : **BLOCKED** pour E2E navigateur, sauvegarde fraîche restaurée, adoption du runtime démo et cycle broker. Intégration T08 et vérifications locales du delta : **PASS**. Aucun déploiement, SQL production, ordre, arrêt désarmé ou secret modifié.

## Livraison effectivement intégrée

Reprise du HEAD `ce8939ed5e9d3425b142cf6076ff8e34b5c73e2b`, puis `git merge --ff-only 5733c44afd8f3fb46c050a69bf75c910ebe7496f` réussi. Le commit T08 ajoute exclusivement `audits/midas-t08-unblocking-20261027/REPORT.md` et `result.json`, sans changement applicatif. Aucun cherry-pick ni recopie de code T02–T09.

Empreintes des deux blobs contrôlées contre le worktree T08 puis intégrées :

- rapport : `dc97ca450eebe8eb22f7ec40a39067c3a4f4022afb4f24817fd779b2fc8bd1f6` ;
- résultat : `e7597ae42e96570aff96e238f90fe87d597b22dc6bd71bbe0992c9946a39b83b`.

Handoff consommé : `.coord/MIDAS-T08-UNBLOCKING-20261027.claim/RESULT.md` dans le dépôt PURAMA. Le SHA T08 autorise la consommation de ses preuves, pas une adoption SQL ni une intervention sur le Docker partagé.

SSH lecture seule du staging OVH : archive ce8939e `55 629 989` octets, SHA `156c603eb7f7fd07beb414619fff8127468b2313f2859741a442a3ba84d4394f` ; reçu `23867c6cfe1dac34c06eb6a49685853bca79d467bd899a2a9b9352c427a13ef5`. Correspondance exacte, aucun restaging ni reconstruction. Voir `t08-local-verification.json` et `remote-staging-verification.json`.

## Interfaces des trois modes et tests réellement exécutés

Les interfaces et navigations Autonome, Jev + Grok et Multi-IA Comparatif existent déjà ; aucune seconde interface créée. Le delta ajoute quatre cas de régression dans le seul fichier T01 `src/components/ai/MidasModesPanel.test.tsx` : affichage des observations admises/provenance UTC, tri comparatif et effacement au changement de mode, refus des observations étrangères et périmées. Les fixtures sont synthétiques, sans appel fournisseur ni ordre. Les tests ne prouvent ni authentification navigateur ni appels multi-IA réels.

Commandes exécutées avec Node 24.21.0 existant :

| Commande | Résultat frais |
|---|---|
| `node node_modules/vitest/vitest.mjs run src/components/ai/MidasModesPanel.test.tsx src/lib/ai/midas-mode-adapters.test.tsx src/app/api/midas-modes/route.test.tsx` | **22/22 PASS**, trois fichiers ; panneau 7, adaptateurs 11, route 4 |
| `node node_modules/typescript/bin/tsc --noEmit` | **PASS**, exit 0 |
| `node node_modules/eslint/bin/eslint.js src/components/ai/MidasModesPanel.test.tsx` | **PASS**, exit 0 |

Logs et codes : `modes-tests.*`, `delta-checks.json`, `typecheck.log`, `lint.log`. Pas de nouveau build : sources applicatives, dépendances et migrations identiques à ce8939e, build local PASS précédent réutilisé (`finalization/followup/unblocking/verification.json`). Les 678 tests précédents, les 98 + 10 tests rapportés par T08 et les 22 tests ci-dessus ne sont pas additionnés comme cas uniques. Les logs bruts des 98 + 10 tests ne font pas partie des deux fichiers livrés par T08.

La page et l'API utilisent encore un contexte indisponible : les observations complètes attribuées au propriétaire, au modèle et au hash d'entrée ne sont pas raccordées au producteur serveur. L'autorité de modification de ce producteur reste à attribuer ; aucun fichier non réservé modifié. Jev nécessite toujours le guide/version/droits et les six rôles, modèles, contrats, cadence et budgets. Aucun score ou comportement propriétaire inventé.

GitNexus : `impact MidasModesPanel` échoue `Target not found`, couverture **UNKNOWN**, pas PASS. Revue directe : delta limité au test DOM, sans symbole moteur/provider modifié. `detect-changes --scope staged` : exit 0, aucun symbole indexé ne recouvre le delta ; couverture **UNKNOWN**, pas PASS graphe. Log conservé avant commit. Six WIP étrangers et douze fichiers momentum préservés par empreintes, voir `preservation.json`.

## Coordination des prérequis : résultats et décisions indispensables

Les canaux propriétaires existants T08/runtime et PostgreSQL ont été repris, sans lancement des huit autres terminaux. `owner-coordination.json` restitue leurs réponses ; ce fichier est une synthèse T01, aucun ACK ni signature propriétaire n'est créé.

| Gate | État | Preuve et prochaine action du propriétaire |
|---|---|---|
| Exécuteur E2E | **BLOCKED** | T08 : sous `ubuntu`, `unshare --user --map-root-user id` échoue `Operation not permitted`. Restriction AppArmor observée ; helpers/runtime rootless manquants, dossier runner root:root non inscriptible. Infrastructure doit fournir un runner isolé autorisé, ou qualifier un provisionnement système borné. Déposer un binaire dans `/srv` ne suffit pas. Aucun contournement sysctl/AppArmor ou Docker partagé. |
| Sauvegarde fraîche hors site + restauration | **BLOCKED** | Destination canonique Mac `~/.local/share/midas/recovery`, mode 0700, non inscriptible dans ce runtime. T08 doit disposer d'un exécuteur autorisé pour la chaîne complète. Le harnais V3 existe, SHA `ea1a4be7b41cfdc6ea8dc0f76522430d0c3bf422b1c8de6bc9610653d6993f5e`. Son usage du Docker partagé dépasse le claim actuel. Ne pas le lancer sans admission de son périmètre. |
| Capacité du harnais V3 existant | **BLOCKED** | Relevé T08 vers 10:34 UTC : `/` libre `8 712 212 480` octets, `/srv` libre `491 370 758 144`. Le départ V3 exige `8 858 370 048`, déficit **146 157 568 octets** ; réserve finale 8 Gio. Pas de suppression. Choisir une restauration réellement isolée utilisant le disque additionnel, ou capacité autorisée, puis mesurer de nouveau. |
| Schéma/runtime démo | **BLOCKED** | PostgreSQL : aucun ACK d'adoption courant, pool/scheduler non installés. Désigner cible non-production, opérateur, durée et permissions ; synthétiser les prérequis et valider RLS/grants/service_role, pool borné/TLS, sans fallback production. |
| Tests SQL natifs | **PASS réutilisé** | SQL `20261026210000_demo_account_isolation.sql`, SHA `22c99a6689ec839758aeca93b6036f26fc78fd172d3cf35d61d17455551504a4` inchangé ; huit contrôles PG15.8 crash serveur/WAL/restauration logique/RLS/idempotence déjà qualifiés. Ils ne prouvent pas la restauration du nouveau backup production ni une panne hôte. Aucun rejeu historique. |
| Chrome/WebKit | **NOT_TESTED** | Harnais existant préparé ; aucun navigateur ne tourne sur le staging sans exécuteur admis. Pas de nouveau téléchargement. |
| Cycle broker MT5 démo | **NOT_TESTED / BLOCKED** | Aucun nouvel appel fournisseur ni ordre dans cette reprise. Instrument admissible, marge et SL/TP effectifs restent à qualifier après adoption. Aucun arrêt global désarmé pour obtenir PASS ; ne pas réutiliser des cotations historiques comme fraîches. |
| Modes avec analyses réelles/Jev | **BLOCKED** | T01 + propriétaire du producteur à attribuer ; propriétaire du guide Jev. Contrats manquants ci-dessus, UI indisponible sans source. |

Le reçu de restauration `20261026T140009Z` reste une preuve historique, pas une sauvegarde fraîche pour cette livraison. Aucune sauvegarde partielle créée pour contourner la destination protégée. Aucun nouvel abonnement, compte ou token demandé.

## Production réellement observée, sans intervention

Lecture SSH du `2026-10-27T10:36:10Z`, reçu `production-readonly.json` :

- app, watchdog, live-worker, analysis-worker : **4/4 healthy**, running, restart 0 ;
- même image active : `sha256:b9c754fb5c5fbe1ca6217967f33a5285f69512d48c9704be60a208a216165ab3` ; aucune étiquette source confirmée par ce contrôle, ne pas l'attribuer à ce8939e/5733 ;
- sur les quatre : `LIVE_TRADING_ENABLED=false`, `MIDAS_D2_DECISION=A`, `NIYAMA_LIVE_EXECUTION=DENIED` ;
- rollback exact présent : `sha256:c187ea3ddb3cfcbd5ff6393bf9d06b94cf207c339ab0a494d0d6f69049f0407f` ; rollback non exécuté ;
- aucun changement de limites, consentements, arrêts, volumes ou service. Le contrôle de cette reprise ne relit pas l'état SQL du halt global ni HTTPS/API ; aucune certification fraîche de ces parcours.

**Aucun déploiement de cette livraison.** Après remise des ressources/autorisations ciblées : chaîne backup/copie/restauration admissible, adoption isolée et E2E, instrument et protections démo, puis seulement cycle broker sous autorisation applicable et arrêt global respecté. L'activation réelle MT4 demeure distincte et non qualifiée. Ne pas convertir la disponibilité locale en preuve de trading réel ou de supervision 24 h.
