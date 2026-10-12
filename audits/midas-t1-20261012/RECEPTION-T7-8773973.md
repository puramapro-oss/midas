# Réception T7 et complément auth T1 — 12 octobre 2026

## État livré

CODE et INTÉGRATION locale : patch T7 et correctifs T1 ci-dessous. TESTÉ : gates légères uniquement, liées au contenu par `t7-reception/final-inputs.json` (1035 entrées, digest31289b47935653f55efd92c97805e1377d6c36863c4c4be29410e542bc856c5c). Build/navigateurs/performance du nouveau produit NON TESTÉS. DÉPLOYÉ=NON. Le SHA du commit portant ce rapport est transmis après commit dans la boîte canonique T1; aucune auto-référence SHA inventée.

Branche `codex/midas-t1-integration-20261012`, chemin `/Users/matissdornier/purama/midas/.worktrees/midas-t1-integration-20261012`. Base f6da3a2ca4dc43725530d808eca72c1a40ec223f : T8 déjà intégré, pas de seconde importation. Rapport QA reçu : `../midas-t8-20261012/RECETTE-27b9e5a.md`, source512c1988df79436faef1d871c4585434567908e9.

## Réconciliation et ownership

Handoffs T2–T8 relus; HEAD, branche, git-dir, common-dir, status, index et diffs full-index capturés avant/après. T2e4b24a1, T39b22205 (63chemins WIP), T4fee8c02, T521848e5, T69cf7b1d (76chemins indexés), T8512c198 inchangés. T3 diff bdf56986f5dec819980af43222ffb101be72689f67e251bbfbda28147c57a72e et T6 index c610cad106761eb7f2b8eb0cdaf7bd28e052c397dbdb834494a75e77e56557ed conservés. Aucun worktree producteur écrit.

T7 source877397385f5a9d3478cdb72049aa9d3e00f5a7d9 : transfert explicite vérifié,40artefacts importés, patch SHA25639eb926b9bf8f99dbb4adb9be70e528e327b64020a7a53b53ae6c0018078c1b6 appliqué exactement à BottomNav/PaperOpenForm. Contraste avec le token existant; actions empilées petit écran/message break-words, aucune logique paper changée. Aucune reprise des anciens BATON/task_plan producteurs.

Dernier T7 source74e2e4d36c32334e9a1e3a688a58283998947742 :19artefacts de suivi reçus après transfert explicite preuves seules. Pas de nouveau correctif produit ni de nouveau PASS visuel. Créneau4717 TOUJOURS réservé à T7, listener PID43225 vérifié; aucune libération déduite du worktree propre.

Les59artefacts ont d'abord été vérifiés octet pour octet contre leurs commits. Le contrôle TypeScript intégré a ensuite révélé20diagnostics dans six fichiers de banc (auth.ts/link.tsx/view.tsx ×2). T1 a corrigé uniquement ses copies : profil synthétique complet typé, props Link, listes/pages typées et garde nav nulle. Aucun ts-ignore, cast forcé, exclusion ou modification du tsconfig. Le manifeste final distingue53artefacts encore exacts et6adaptations T1. Les originaux et résultats T7 restent liés aux blobs producteurs; les copies adaptées n'ont PAS une nouvelle preuve visuelle/runtime. Les deux fichiers produit correspondent toujours exactement au patch T7.

Auteur unique du complément T1 : useAuth.ts, UserMenu.tsx, ProfilTab.tsx, helper/tests logout adjacents, tests/authenticated, copies de banc transférées et documents/preuves T1. T2 a transféré son lot, T7 conserve son banc actif et sa revue visuelle, T8 sa recette indépendante. Aucune session T7/T8 rouverte.

## Correctifs de déconnexion

- Préserver les cookies nécessaires au SDK jusqu'à la fin de signOut; attendre avant navigation. Ne plus supprimer les cookies de consentement non liés.
- Refus local immédiat partagé entre tous les hooks, même si le stockage est indisponible. Une réponse de profil/session ou TOKEN_REFRESHED tardive ne restaure pas les permissions.
- Coalescer les demandes de logout; invalider une tentative de connexion antérieure à une nouvelle déconnexion; attendre le nettoyage précédent avant connexion.
- Préserver les préférences remember/session préparées par la page login; purger les cookies PKCE/chunkés du SDK installé.
- Rejeter et nettoyer une connexion qui se termine après une demande de logout.

Reproductions rouges conservées : baseline6PASS/2FAIL, revue13PASS/4FAIL, connexion tardive9PASS/1FAIL. Les tests finaux passent. Ces preuves utilisent SDK/DOM contrôlés : aucune révocation réelle ni invalidation immédiate d'un JWT d'accès n'est revendiquée. Les callbacks serveur, CSP, RLS, middleware et contrats financiers ne sont pas assouplis.

## Données authentifiées préparées, pas encore chargées

`tests/authenticated/history-fixture.mjs` réutilise T4;122positions simulées et identités distinctes fournies par un VRAI service Auth local. A120 : brut1200/frais240/net960, pages50/50/20. B2 : brut−20/frais4/net−24. Identifiants invalides/identiques refusés, oracle arithmétique indépendant comparé au code produit, requête SQL paramétrée préparée. Aucun jeton forgé, aucune session injectée, aucune DB écrite. README décrit chargement dans DB neuve, UI/API/SQL/PDF/CSV autorisés, tests A/B/RLS/expiration/refresh/logout/double action et mesures.

## Validation de ce lot

Node24.21.0/npm11.19.0, dépendances installées réelles inchangées; lock installé ef6f03ce37d94d3735a2f01fc25219684ca27b9ab24276f653193db408ad2c93. Les quatre packages file: résolvent depuis ce worktree; versions/sources empreintées, origine immuable toujours inconnue. Pas de nouvelle installation ni stub.

| Gate exécutée T1 | Résultat |
| --- | --- |
| npm run lint | PASS,0erreur/33avertissements audit/outillage |
| npm run typecheck | PASS après20erreurs de banc corrigées, contrôle global conservé |
| npm run test:unit | 857cas,856PASS/1SKIP PostgreSQL/0FAIL |
| npm test (Vitest) | 6fichiers,62PASS/0FAIL |
| fixture authentifiée Node24 | 4PASS/0FAIL, données seulement |
| check-niyama-decisions.mjs | PASS D1=C/D2=A; D4=A inchangé |

Commandes, dates et sorties complètes : `t7-reception/validation-light.json`. Les modifications ultérieures aux gates unit/React ne concernent que six sources du banc d'audit, métadonnée de provenance fixture et documents; tsc/lint/fixture ont été rejoués après ces modifications. Aucun total additionné entre branches. Les20tests auth ciblés sont inclus dans unit/React, ne pas les additionner.

Build176pages/PG29/E2E498PASS492SKIP/perfs publiés par T8 restent HISTORIQUES sur27b9e5a. Produit changé : build/E2E et auth doivent être revalidés; aucun transfert global de ces PASS au nouveau SHA. Le moteur/SQL n'a pas changé dans ce lot, mais aucune nouvelle exécution PostgreSQL n'est annoncée.

GitNexus : impacts avant édition; alertes HIGH/CRITICAL sur auth annoncées, appels directs vérifiés manuellement. Index forcé courant mais graphe global tronqué et résolution initiale ambiguë/erronée; aucune exhaustivité inférée. Impacts de banc désambiguïsés après refresh UNKNOWN/0arête, complétés par lecture des alias Vite et imports. Détection staged avant commit et preuves post-commit publiées dans la boîte T1.

## Reste exact et responsable

| Reste | Responsable et action |
| --- | --- |
| Formulaire après patch, jeux longs, clavier/visuel | T7 existant. Utilisateur : sélectionner la fenêtre Safari « MIDAS T7 — recette synthétique », http://127.0.0.1:4717/?page=form&scenario=confirmed&w=390 . T7 termine puis publie résultat et libération explicite4717. Ne pas fermer son serveur ni forcer l'accès à une conversation privée. |
| Build, navigateur Chrome+iPhone14/WebKit, démarrage, perf actualisés | T1/T8 après libération T7. Recontrôler disque (15GiB/99% au dernier contrôle), réserver un seul créneau et ports/base jetables; aucune opération lourde concurrente. |
| T8-06/08 parcours authentifiés réels, A/B, révocation/expiration, UI/API/SQL/export | Dette LOCALE T1, recette T8 : raccorder Auth réel + PostgREST/PG jetables et charger la fixture après libération. PostgreSQL/PostgREST/Supabase CLI présents, moteur Auth non raccordé; pas besoin de clé fournisseur réelle. Ce n'est pas un blocage externe impossible. |
| T8-11 WebKit/RSC intermittent | T1 runtime puis T8 : reproduire avec build courant, garder erreurs/mesures; aucun contournement CSP/SW. |
| Validation indépendante du SHA remis | T8 existant : réception/ACK puis contrôles concernés; publication de passation ≠ exécution/acceptation. |
| Véritable OSIRIS/globe et contexte | Propriétaire OSIRIS/utilisateur : fournir chemin ou dépôt accessible, SHA, contrat API/données/licences et handoff nominatif. Source non retrouvée dans le périmètre local inspecté. Six couches, progressif/repli2D/mobile, provenance/fraîcheur/reconnexion/déduplication et performances restent NON IMPLÉMENTÉS/NON TESTÉS, pas de remplacement. MIDAS et risque restent autonomes. |
| Comparaison agents avec/sans signaux | Propriétaire données/utilisateur : fournir dataset inédit autorisé horodaté/licencié et horizons convenus. Agents existants seulement; Polymarket analyse/simulation. Jeu synthétique A/B n'est pas une preuve prévisionnelle. |
| Huit deltas ChatGPT originaux | Utilisateur/ancien environnement : export original + SHA de base. Absents, ni reconstitués ni déclarés récupérés. |
| Origine immuable packages locaux | Propriétaire PURAMA/packages : commits/tags/archives correspondant aux sources empreintées; résolution actuelle fonctionne. |

Les huit chemins à réconcilier restent : .github/workflows/playwright.yml; src/lib/trading/paper-validation.ts; src/lib/trading/pre-trade-simulation.ts; src/lib/trading/recorded-performance.ts; supabase/migrations/20261011153000_atomic_paper_execution.sql; tests/paper/atomic.test.mjs; tests/paper/postgres.integration.mjs; tests/paper/simulation.test.mjs. La présence de chemins équivalents actuels ne prouve pas la récupération de ces deltas.

D1=C/D2=A/D4=A/NIYAMA conservés. Aucun push, déploiement, migration distante, ordre réel, paiement, secret/.env lu ou changé, nettoyage, reset/stash/clean, arrêt de processus tiers ni nouvel auteur concurrent.
