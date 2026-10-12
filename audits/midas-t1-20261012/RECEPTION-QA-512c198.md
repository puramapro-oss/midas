# Réception T1 du lot QA T8 — 12 octobre 2026

## Objet, propriété et provenance

T1 canonique, worktree `/Users/matissdornier/purama/midas/.worktrees/midas-t1-integration-20261012`, branche `codex/midas-t1-integration-20261012`. Base intégrée : **27b9e5aeaebc501324dcebbbda0fe57ac3f3a6de**. Lot T8 : **512c1988df79436faef1d871c4585434567908e9**, parent `90ee0beeed1f0cafe039e23ad7dfffb1e5898714`, sujet réellement exécuté :27b9e5a. Rapport reçu : [RECETTE-27b9e5a.md](../midas-t8-20261012/RECETTE-27b9e5a.md).

Le handoff T8 publié à17:04UTC annonce explicitement transfert T1, écritures arrêtées, worktree propre et créneau lourd libéré. Import par `git cherry-pick --no-commit 512c1988df79436faef1d871c4585434567908e9` : **69 chemins d'audit exacts**, conflits limités à `BATON.md` et `task_plan.md`, résolus en conservant le suivi courant T1 et l'historique de livraison T8. Aucun delta produit, configuration, dépendance, CI, migration ou contrat. Auteur des preuves reçues : T8 ; auteur de la réconciliation et du complément documentaire : T1. Aucun travail producteur écrasé.

Le commit de réception est un descendant de27b9e5a, pas une fusion de la branche ancienne T8. Son SHA exact et les résultats après commit sont publiés dans `/Users/matissdornier/purama/.coord/handoffs/MIDAS-T1-20261012/T1.md`. Aucun push/déploiement ni réouverture de session T7/T8.

Rafraîchissement distant en lecture seule : `git ls-remote origin refs/heads/main refs/heads/fix/local-open-source-audit-20261006 refs/pull/24/head` a confirmé `main=e2a1578aebd1ebba247dee29cb41c3ab539a43fc` et branchePR24/refPR24=`e3ae5f817bcd1a5d543f09b7da9691e862fcd42e`. Premier essai sous sandbox : DNS refusé ; relance réseau autorisée : exit0. Aucune référence locale modifiée, aucun fetch/push.

## Contrôles frais de réception

Précontrôle du12octobre18:05UTC : **zéro divergence** entre les1 017 entrées produit/tests/configuration/NIYAMA attendues, les blobs HEAD/index et le worktree. Les76 artefacts du manifeste T8 et le manifeste lui-même correspondent aux blobs512c198/index/worktree. Manifest SHA256 : `15cdb09aba3b7936c53a27007167b72f1bceb7aa970734bc9144f8334a57a49d`. 2 188 comparaisons de blobs Git,58 fichiers de packages locaux et lock installé vérifiés. Reçu : [qa-reception/pre-import-verification.json](qa-reception/pre-import-verification.json).

Commandes légères exécutées avec Node24.21.0 :

- `node --check` sur `browser-acceptance.mjs`, `browser-followup.mjs`, `network-recovery.mjs`, `webkit-keyboard-control.mjs` : quatre PASS.
- `python3`/`ast.parse` sur `integrated-validation.py` et `disposable-postgres.py` : deux PASS, aucun bytecode écrit.
- ESLint local sur les quatre nouveaux MJS : exit0, **0 erreur / 3 avertissements** (deux variables inutilisées, un `console.log`). Ce résultat ciblé ne remplace pas le lint global historique0/23 et ne prétend pas être sans avertissement.
- `git diff --cached --check -- '*.md' '*.mjs' '*.py' '*.json'` : PASS ; aucun conflit Git restant. Les retoursCR/espaces des logs bruts importés sont conservés : diff-check global non déclaré vert.
- GitNexus réindexé avec le runner Node26 exigé par son binding, `--index-only --pdg --force --workers 1`; status : HEAD27b9e5a et1 659 fichiers couverts identiques, identité d'analyseur schema4 concordante. Premier `detect_changes(scope:staged)` :71 fichiers,126 symboles,0 parcours affecté,LOW. **Le graphe global tronque des parcours** (855 entrées non retenues,1 090 branches omises,12 marches coupées) et a des limites de résolution; aucune exhaustivité n'est déduite du zéro parcours. Contrôle final après staging documentaire et sortie complète conservés dans la boîte T1 avant commit.

Le rattachement post-commit et les19 régressions immuables T8 sur `MIDAS_QA_SOURCE_SHA=<SHA réception>` sont consignés dans la boîte T1. Ils ne deviennent pas une nouvelle recette indépendante T8.

## Validation produit réutilisée, pas rejouée

Les changements reçus n'affectent aucun intrant produit des gates récentes. Selon la politique de fraîcheur, **ne pas rejouer un PASS inchangé** ; vérifier l'identité et conserver le SHA exécuté. Les preuves suivantes restent des exécutions T8 sur27b9e5a, réutilisables pour le produit identique du commit de réception, pas des commandes exécutées sur ce nouveau SHA :

| Validation | Résultat réellement livré | Limite |
|---|---|---|
| Build / TypeScript / démarrage | PASS,176 pages, serveur/build identifiés | Installation existante réutilisée ; première tentative fonts réseau échouée conservée |
| PostgreSQL18 jetable | paper14PASS, quota14PASS, daily1PASS,0skip | Pas de DB distante ni de parcours utilisateur authentifié complet |
| Chromium et iPhone14/WebKit | 498PASS,492SKIP,0FAIL,0flaky | Pas498 parcours complets ; les skips mixtes restent ouverts |
| Coupure/reconnexion loopback | Trois cas PASS dont un contrôle synthétique | Échec de l'émulation offline WebKit conservé/diagnostiqué, pas provider réel |
| Permissions | Refus anonymes/NIYAMA, régressions et RLS SQL dans leur périmètre | Deux identités authentifiées et révocation/expiration/logout bout en bout NON TESTÉS |
| Performances loopback | Chrome froid108ms, chaud n10 p5024/p9536 ; WebKit131/32/45ms | CachesOS chauds, pasSLO ;4pageerrors WebKit dans la première sonde ; pasOSIRIS ni parcours métier authentifié |

Ne pas additionner ces nombres aux tests producteurs ni aux anciennes répétitions T1. Le détail des19 régressions initiales comporte un exit1 de collecteur après les19PASS : conservé, pas masqué. Aucun nouveau build/PG/navigateur T1 pendant le créneau visuel T7.

Inspection visuelle T1 des captures T8 `webkit-mobile-focus.png` et `webkit-mobile-legal.png` : textes/contrôles visibles dans les captures, focus du bouton Refuser visible, avertissement légal lisible. Revue de deux images statiques uniquement : pas nouvelle exécution mobile, mesure de contraste exhaustive, validation des écrans privés ou validation T7.

## Scripts reçus : limites de réexécution

Conserver les sources et empreintes historiques T8 intactes. Le rapport source affirme globalement des sorties exclusives `x`/`wx`, mais `disposable-postgres.py` écrit notamment ses logs et `postgres-lifecycle.json` avec remplacement ; **ne pas le relancer sur le dossier de preuve existant**. `integrated-validation.py` fige le worktree,27b9e5a et le dossier de sortie ; il n'accepte pas simplement un nouveau répertoire en argument. `network-recovery.mjs` déclare27b9e5a en constante sans assertion autonome du SHA, son exécution historique ayant été encadrée par le collecteur. Ces scripts ne constituent pas une gate générique prête pour un nouveau SHA. Toute reprise doit préparer un run exclusif, vérifier le SHA réel et préserver les échecs antérieurs.

## Réception T7 et reste exact

T7 canonique a ACK27b9e5a à16:39UTC. Son HEAD reste **4a2b59bc14a658a45f7dec9cae6077ebdae56e4c** ; la nouvelle revue `audits/midas-t7-20261012/visual-review/` est WIP actif, **non transféré**. Créneau Safari/fixtures4717 réservé T7, pas un créneau build/PG. Le commit UI4a2b59b est déjà intégré dans8870071c : aucun second import. Le nouvel audit/correctif visuel ne peut pas être déclaré livré à partir de ce commit ancien. T1 a publié dans sa boîte la demande de nouveau SHA, résultats/captures, limites et libération explicite. Aucune session rouverte, aucun ACK inventé.

- **T8-06/08 — dette LOCALE, T1** : fixture authentifiée synthétique A/B et même dataset UI/API/SQL/export, expiration/révocation/logout et double action bout en bout manquent. Ce n'est ni une demande de secrets réels ni une impossibilité externe. Aucun bypass d'auth ne doit les remplacer.
- **T8-11 — diagnostic LOCAL ouvert, T1 runtime ; observation T7** : erreurs WebKit de préchargement RSC intermittentes, non reproduites au second probe. Ne pas désactiver CSP/service worker/préchargement sans cause produit démontrée. Reproduction/retest à sérialiser après libération T7.
- **OSIRIS / prévisions — BLOQUÉ_SOURCE_ET_DONNÉES** : source autonome/globe/contrat/SHA/handoff et jeu inédit autorisé non retrouvés. Exigences détaillées dans [OSIRIS-INTEGRATION.md](OSIRIS-INTEGRATION.md). Pas de clone substitut, nouvel agent ni couplage au moteur de risque.
- **Huit deltas ChatGPT originaux — NON RÉCUPÉRÉS** : demander export/archive et SHA de base pour `.github/workflows/playwright.yml`, les trois modules paper-validation/pre-trade-simulation/recorded-performance, migration20261011153000 et les trois tests paper atomic/postgres.integration/simulation. Leur présence actuelle ou des corrections équivalentes ne prouvent pas la récupération des huit diffs d'origine.
- **Quatre packages locaux — provenance immuable UNKNOWN** : versions0.1.0 et58 fichiers vérifiés, chemins réels PURAMA/packages ; demander commits/tags ou archives signées/empreintées correspondant aux sources autorisées. Aucun stub, remplacement ni réinstallation requis pour les gates déjà passées.

## Statuts de ce jalon

QA T8 : livré, contrôlé et importé dans l'index T1 ; commit/rattachement final à lire dans la boîte T1. Produit27b9e5a : CODE/INTÉGRÉ et TESTÉ dans les limites ci-dessus. Nouvelle revue T7 : EN COURS, pas intégrée. OSIRIS, nouvelles prévisions et Polymarket : suivi accepté, CODE non livré / TESTÉ non / INTÉGRÉ non. Certification complète : NON. DÉPLOYÉ : NON. D1=C,D2=A,D4=A et NIYAMA inchangés.
