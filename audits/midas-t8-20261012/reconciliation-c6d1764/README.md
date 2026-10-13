# T8 — rapprochement statique des 344 instances pertinentes

Produit lu exclusivement par blobs : `c6d17641ab3a8680028c93d9e83613cfe9a3ca65`.
Preuves réutilisées : commit QA `e3cae315f0181a87b152c49de4c074434a1a7af9`.
Mission du 13 octobre 2026, même session T8. Aucun test produit exécuté, aucune lecture du source mutable T1, aucun fichier produit ou configuration partagé modifié. T1 conserve le créneau lourd et prépare son assemblage. Ce dossier prépare la recette du prochain SHA et ne valide pas ses corrections.

## Résultat du rapprochement

Les 344 instances représentent **172 anciens cas × 2 projets** (Desktop Chrome et iPhone 14/WebKit), pas 344 exigences fonctionnelles distinctes. Chaque instance possède un identifiant stable, fichier/ligne/titre/projet, SHA et blob source, preuve exécutée correspondante lorsqu'elle existe, résidu exact et groupe de recette suivant.

| Classe de rapprochement | Instances | Cas distincts | Interprétation |
|---|---:|---:|---|
| EQUIVALENT_LOCAL_BORNE | 90 | 45 | Assertions locales couvertes par les preuves citées; aucune conversion du test ignoré en PASS |
| PARTIEL | 162 | 81 | Preuve liée présente; assertions manquantes explicitement ouvertes |
| ATTENDU_A_REFORMULER | 54 | 27 | Ancien oracle faible, trompeur ou incompatible avec le contrat courant; décision T1 nécessaire |
| SANS_EQUIVALENT_EXECUTE | 38 | 19 | Aucun équivalent exécuté identifié dans le corpus borné |
| Total | 344 | 172 | Zéro nouvelle exécution produit |

Les **492 SKIP historiques restent SKIP** : 344 pertinentes, 82 assertions anciennes à rapprocher, 62 assertions incompatibles NIYAMA, 4 fournisseur/OAuth non exécutées. Ce travail détaille uniquement les 344; il ne change pas les catégories des 148 autres. Les 54 attendus à reformuler restent dans le lot des 344 jusqu'à décision explicite T1. Le skip unitaire daily-report est un résultat distinct, déjà rapproché d'une preuve PostgreSQL dans la recette précédente.

Livrables : [344 instances JSON](crosswalk-344.json), [matrice lisible des 172 cas](MATRICE-172.md), [empreintes des intrants committés](committed-inputs.json), [protocole après SHA](POST-SHA-RECETTE.md). Le contrôle documentaire est consigné dans `validation-static.json`; il ne constitue pas une gate produit.

## Lacunes critiques à remettre à T1

Les priorités P1 ci-dessous sont des **lacunes de couverture**, pas de nouveaux défauts produit reproduits. Elles sont supplémentaires aux 344 : aucun ancien cas de ce lot n'exerce explicitement une mutation paper positive, un backtest positif ou la réponse A tardive sous service worker.

| ID / impact | Preuve c6 disponible | Lacune exacte et prérequis T1 | Recette après SHA |
|---|---|---|---|
| T8-GAP-PAPER / P1 | Routes anonymes refusées; unités avec moteur/Auth/DB simulés; PostgreSQL multi-session paper 14 cas; lecture A/B et export réels locaux | Chaîne formulaire → Auth réelle → HTTP → contrôles risque → transaction SQL → reçu → UI/export jamais exécutée. Fournir quote brute, 61 bougies BTC/USDT 1m clôturées pour protection crash et contrat Redis local pour verrous paire/compte, sous garde réseau. Jeu actuel essentiellement historique fermé. | PM-01 à PM-05 |
| T8-GAP-BACKTEST / P1 | POST anonyme refusé; tests unitaires de contrat avec Auth/entitlement/fetch simulés | Backtest positif UI/API non exécuté. Fournir profil synthétique Pro ordinaire accepté, témoin Free refusé, historique brut paginé local et oracle indépendant. Aucun abonnement ni privilège superadmin. | BT-01 à BT-04 |
| T8-GAP-SW / P1 | Chrome réponse A après B PASS; WebKit diagnostic avec serviceWorkers=block PASS | Réponse A réelle capturée puis délivrée après B sous WebKit et SW contrôleur non vérifiée. Le protocole natif échoue avant capture; ce n'est pas une fuite démontrée. Chrome aussi : autoriser SW n'atteste pas qu'il contrôle la page. | SW-01, Chrome puis WebKit |
| T8-GAP-AUTH / P1 | Auth A/B, lecture/SQL/export, panne SQL, expiration/rotation réussis localement; observations logout présentes | Refus de mauvais identifiants réellement soumis à GoTrue, tous les endpoints/méthodes des 38 instances sans équivalent, logout/cookies/refresh/permissions dans les états spécifiés. Pas de révocation serveur prouvée pendant panne Auth. | Groupes AUTH du protocole |
| T8-GAP-ORACLES / P2 | Plusieurs assertions locales publiques exactes | Tests qui n'assertent rien, acceptent 200 ou 307 sans Location, ou vérifient seulement status<500 : ne valident pas leurs titres. Faire accepter les attentes actuelles; conserver NIYAMA. | 26 groupes et résidus individuels |

Blocage paper confirmé sur blobs : `src/lib/trading/pre-trade-simulation.ts:191-208` demande les 61 bougies crash; `tests/midasquota/local-runtime.mjs:21` dirige Redis vers 127.0.0.1:4643, refusé par `build-guard.cjs:39-52,69-75`; le backend Auth ne fournit pas ce contrat Redis. La garde réseau bloque également Binance externe. Il faut une fixture de transport locale fournie par T1, pas supprimer ces gardes ni mocker la réponse métier de POST paper.

Backtest : `src/app/api/backtest/run/route.ts:99-120` vérifie les droits. Le calcul aux lignes 137-176 et `backtest-engine.ts:153-160` retourne un résultat sans persistence des résultats backtest. Comparer UI/API à un oracle; SQL sert à prouver profil/isolement et absence de mutation paper imprévue. Ne pas déclarer la persistence/export backtest testée : T1 doit clarifier si elle fait partie d'un contrat accepté encore incomplet.

WebKit : le diagnostic normal (`independent-webkit-diagnostic-report.json`) n'a pas capturé la réponse A réelle avant son délai de 15 012 ms; `webkit-late-isolated-report.json` réussit explicitement avec SW bloqué. `e2e/local-closure.spec.ts:42` constate registration.active, pas `navigator.serviceWorker.controller`. Ajouter dans le harnais détenu par T1 une barrière ponctuelle dans le proxy TLS (`tests/authenticated/run-local.mjs:51-62`, envoi immédiat actuel ligne 58) pour tamponner une véritable réponse A, avec taille/durée bornées, sans modifier les endpoints produit ni annuler leurs protections.

## Défauts produit déjà ouverts, à retester seulement après intégration

- **T8-AUTH-01 / P2** : quatre pageerrors RSC WebKit sur les navigations cgu/cgv/privacy/login. Recette Auth globale WebKit échouée malgré certaines observations logout positives. T1 a reçu le défaut et travaille le correctif.
- **T8-AUTH-02 / P2** : paper B, viewport 390 px et document 1002 px. Reproduction et capture déjà livrées; T1 seul correcteur. Le retest doit vérifier largeur, clavier, focus et erreurs console, sans masquer le débordement globalement.
- Les dettes lecteurs/sentiment/CCXT transmises par T5 sont en correction T1. Ce rapprochement ne les ferme pas. Les futures assertions de reprise, fraîcheur, erreur et provenance doivent porter sur le nouveau SHA.

## Limites et état de livraison

État local de cette mission : audit statique et préparation terminés. État intégré : candidat c6 historique partiellement validé, défauts et lacunes ouverts; nouvel assemblage T1 **non testé**. Production, fournisseur réel, OAuth distant, appareil physique : **non exécutés**. Aucun achat, ordre réel, déploiement ou nouvelle session.

Les anciens résultats ne deviennent pas des mesures fraîches : build/TypeScript, backend Auth 7 PASS, PostgreSQL 29 PASS, public 498 PASS/492 SKIP, et performances froid/chaud restent attachés à c6 et à leurs manifestes. Les unités/SQL simulés ne valident pas la chaîne HTTP et les fixtures marché ne valideront jamais Binance réel. Aucune mesure de performance supplémentaire dans cette mission; comparer uniquement après livraison du prochain SHA dans un environnement documenté, sans concurrence lourde et sans inventer de baseline CPU/RSS.

Au contrôle de coordination, T1 accuse réception de `e3cae31` et conserve `HEAVY_SLOT=T1_CORRECTIONS_AUTH_READERS_FIXTURES_SERIAL_VALIDATION`. Le blocage d'exécution actuel est explicite : attendre le SHA intégré immuable, les fixtures et droits acceptés, la disponibilité du backend et l'allocation/libération T1/T7. Aucun verrou forcé et aucun serveur tiers arrêté. La commande locale précédemment confirmée figure dans [la recette c6](../RECETTE-c6d1764.md); elle n'a pas été relancée ici et ne certifie pas le prochain assemblage.
