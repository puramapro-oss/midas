# T8 — protocole préparé pour le prochain SHA intégré

Base d'analyse : `c6d17641ab3a8680028c93d9e83613cfe9a3ca65`; preuves QA : `e3cae315f0181a87b152c49de4c074434a1a7af9`. **Tous les scénarios suivants sont préparés, non exécutés dans cette mission.** Aucun fichier produit, Playwright, workflow ou harnais partagé édité. T1 reste propriétaire de l'intégration et des adaptations du backend.

## Porte d'entrée obligatoire

1. Recevoir SHA complet, worktree, delta intégré, dépendances/lockfile, configuration et contrats fixtures acceptés; vérifier HEAD propre et empreintes. Refuser le candidat mutable. Lire l'allocation T1/T7; attendre backend disponible et libération explicite du créneau. Aucun serveur tiers stoppé.
2. Vérifier espace, binaires existants, compilateur local et tsconfig effectif, absence d'accès à une DB réelle; DB jetable exclusive et garde réseau conservées. Inventorier PID/cwd/ports détenus, identités Auth synthétiques et migrations sans exposer de secrets.
3. Rapprocher les preuves fraîches du delta. Selon intrants modifiés : `npm run test:unit`, `npm run test:paper`, `node scripts/check-niyama-decisions.mjs`, `npm run test:postgres --prefix tests/paper`, `npm run lint`, compilateur local `node_modules/typescript/bin/tsc --noEmit --project tsconfig.json`, `npm run build`, `npm run test:e2e`. Confirmer chaque script dans le SHA livré avant exécution. Aucun npx/install implicite. Sérialiser les opérations lourdes; test:all seul ne couvre pas toutes les gates. Installation bloquée = NON EXÉCUTÉ, skip ≠ PASS.
4. Identifier serveur construit pour ce SHA : cwd, BuildID, empreintes, PID, origin et commande exacte; pas de réemploi inconnu du port 3000. Employer Desktop Chrome/Chromium et iPhone 14/WebKit correspondants, sérieusement séparés dans les résultats. Conserver échoués, ignorés et non exécutés.

## Fixtures attendues de T1

- A/B réels dans GoTrue/PostgreSQL jetables; jeu historique A=120 transactions clôturées/net 960 USDT, B=2/net −24 USDT, plus données distinctes de mutation. Vérifier les valeurs depuis la fixture livrée et SQL, sans les présumer après modification.
- Quote brute `/api/v3/aggTrades?limit=1` avec prix et timestamp valides. Bougies brutes `/api/v3/klines` OHLCV, au moins 61 clôturées BTC/USDT 1m pour crash protection, puis historique paginé pour backtest. La provenance du produit reste observable, mais le rapport indique explicitement transport simulé et fournisseur non validé. Ne pas répondre directement avec un résultat métier fabriqué à POST paper/backtest.
- Redis local : verrous paire/compte et fautes contrôlées sous garde réseau; ne pas passer en succès sans verrou. Profils ordinaires et contrôles risque valides. Backtest Pro synthétique accepté et Free témoin, sans achat, superadmin, changement NIYAMA ni permission live.
- Horloge/données cohérentes : quote paper observée entre maintenant−120 s et maintenant+5 s selon c6, bougies closes, bornes UTC. Revérifier contrat au nouveau SHA; ne pas figer un jeu devenu périmé et supprimer la vérification pour le faire passer.
- Proxy T1 : barrière ponctuelle sur la vraie réponse GET paper pagination A, commande interne arm/waitCaptured/release/cancel, borne taille/durée, traces horodatées monotones expurgées. Aucun nouvel endpoint produit de contrôle, aucun JWT/cookie/mot de passe dans les preuves.

## Mutations paper — priorité P1 de couverture

| ID | Parcours et oracle indépendant | Preuve requise |
|---|---|---|
| T8-PM-01 | A ouvre par formulaire; observer operation_id, HTTP201 et reçu confirmé; fermer avec nouvelle quote. Calculer quantités/prix/frais/net depuis le jeu accepté et règles canoniques, comparer UI/API/SQL puis historique/export. | Une intention, une transaction, audit/reçu correspondants; fermeture et frais appliqués une fois; pas d'ordre réel |
| T8-PM-02 | Double action, rejeu même UUID et même corps; réponse existante HTTP200. Rejouer sans quote disponible; même UUID avec corps différent doit refuser. | Même reçu, aucun doublon SQL/audit métier ni frais supplémentaire; l'identité de tentative est conservée |
| T8-PM-03 | Perdre la réponse après COMMIT ouverture puis fermeture; UI distingue envoyé/accepté/confirmé/échoué/inconnu. Reprise avec UUID conservé et rapprochement du résultat. | SQL peut être confirmé alors que client reste inconnu; rejeu restitue ce résultat sans seconde mutation; pas de faux échec terminal |
| T8-PM-04 | Quote périmée/malformée, historique crash absent, provider simulé 401/403/429/5xx/timeout; kill switch, risque et verrou refusés. Puis reprise autorisée contrôlée. | Aucun exécuté apparent, refus/cause observables, pas de relais pour contourner refus, retries bornés/Retry-After et résultat inconnu conservés selon contrat |
| T8-PM-05 | B tente lecture/fermeture de l'identifiant A; expiration en vol et changement A→B pendant mutation. | HTTP et RLS SQL refusent l'accès; aucune donnée/réponse A affichée chez B; zéro mutation illicite |

Unités route/moteur et SQL multi-session historiques restent des couches distinctes. Exécuter SQL multi-session avec T3 sur DB jetable attribuée après livraison; pas de substitution d'un mock de moteur à PM-01/03.

## Backtest — priorité P1 de couverture

| ID | Parcours et oracle indépendant | Preuve requise |
|---|---|---|
| T8-BT-01 | Profil Pro ordinaire, stratégie déjà existante, jeu déterministe. Calcul de référence indépendant de la fonction testée; Free refuse403. | Configuration/paire/devise USDT/intervalle/source/bornes UTC/coverage/warmup/frais/net/courbe UI=API=oracle. SQL prouve droits/isolement et absence de mutation paper inattendue |
| T8-BT-02 | Fenêtre UI un an en4h, environ2190 bougies selon bornes, au moins3 pages de1000 maximum. Dernière page partielle; supprimer une page dans une autre tentative. | Requêtes bornées, chronologie, absence doublon/trou, couverture complète; manque historique refuse503 au lieu de succès partiel |
| T8-BT-03 | Bougies malformées/incomplètes/périmées, 401/403/429/5xx, timeout, annulation et reprise. | Pas de substitution de source/devise, pas de succès périmé, pas de contournement refus; borne retries et Retry-After observées |
| T8-BT-04 | Double demande, demande dépassant timeout30s c6, ancienne réponse après nouvelle demande ou changement de compte. | L'ancienne réponse ne remplace jamais la nouvelle; statut inconnu distingué de confirmé/échoué; identité/annulation observables |

La persistence et l'export des résultats backtest ne sont pas implémentés dans le chemin c6 étudié. T1 doit dire si un contrat accepté les exige; ne pas simuler une preuve SQL de stockage absent ni transformer cette absence en PASS.

## T8-SW-01 — réponse tardive réelle sous service worker

Exécuter Chrome puis WebKit avec `serviceWorkers: allow`, sans `page.route/route.fetch/fulfill` pour retenir la réponse métier. Une branche SW bloqué peut diagnostiquer mais ne satisfait pas ce scénario.

1. Attendre registration active **et** `navigator.serviceWorker.controller.scriptURL === origin + '/sw.js'`; relever scope/scriptURL avant A, sous B et après libération. registration.active seule ne suffit pas.
2. Connecter A; observer première page50 identités uniques sur120, montants UI/API/SQL, caches dépourvus de réponses API/Auth privées. Armer la barrière proxy pour GET pagination `offset=50&limit=50` puis déclencher au clavier.
3. Attendre capture d'une **vraie réponse A HTTP200 provenant de Next après Auth/SQL**, enregistrer statut, horodatage et empreinte du corps synthétique. Borner l'attente sous le timeout client de20s c6. Si capture absente, scénario NON VALIDÉ; aucune fixture substituée à cette réponse.
4. Déconnexion par UI, redirect/login et refus API anonyme; connexion B, affichage B uniquement, API/SQL/export B2/net−24 si fixture inchangée. Maintenir le contrôleur SW.
5. Libérer A après B. Classer `DELIVERED_AFTER_B` ou `CANCELLED_BEFORE_DELIVERY`. L'annulation native est un comportement sûr, mais ne prouve pas une réponse délivrée tardivement; ne jamais neutraliser AbortController pour forcer le scénario.
6. Si délivrée, observer mutations DOM pendant et après libération, aucune donnée A transitoire, état B stable, API/export B, paramètre user_id=A ignoré/refusé. Séparer erreurs attendues de panne et console/pageerrors imprévus. Valider clavier, focus et absence débordement390→1002.
7. Panne/reprise séparée avec SW contrôleur : réponses503 explicites, aucune ancienne donnée privée servie depuis CacheStorage, puis reprise B cohérente. Contrôler caches et identité SW à la fin.

Dans c6, `public/sw.js:79` demande les API en no-store; `paper/page.tsx:21,43-83` sépare l'espace utilisateur, générations et annulation. Ces protections source et les tests VM/jsdom ne prouvent pas leur exécution conjointe dans WebKit.

## Les 26 groupes de résidus des 344 instances

Préfixer chaque nom ci-dessous par `T8-NEXT-`. Les **endpoints, méthodes, textes et lignes exacts** sont ceux des instances `crosswalk-344.json`; cette liste n'autorise pas à remplacer ces oracles par un statut générique. Les groupes sont des scénarios à préparer dans le périmètre accepté, pas de nouveaux fichiers partagés attribués à T8.

| Groupe | Assertions à ajouter ou attente à faire accepter |
|---|---|
| AUTH_FORMS | Cardinalité des champs/boutons, montrer/masquer mot de passe, parcours login→register avec bouton visible dans le même contexte |
| AUTH_GUARDS | Redirect avec Location attendue et next exact; API anonyme401, comptes ordinaires refusés où applicable |
| AUTH_EXTRA_ROUTES | Chaque endpoint/méthode exact sans équivalent; ne pas déclencher de cron métier ou réseau externe pour tester un refus |
| AUTH_LOGOUT | UI logout, cookies/session/refresh, retour arrière/reload/API après logout, panne Auth et reconnexion; distinguer invalidation locale de révocation serveur |
| AUTH_BAD_CREDENTIALS | Mauvais identifiants réels GoTrue, message UI attendu et API401; puis authentification valide sans supprimer la restriction |
| AUTH_REGISTER | Inscription locale si contrat accepté, validation/référence éventuelle; aucun OAuth ni email distant |
| AUTH_RECOVERY | Formulaire, erreurs, flux recovery local accepté; ne pas assimiler présence du formulaire à email reçu |
| AUTH_SHELL | Shell utilisateur, avatar/menu/focus/mobile et séparation des comptes |
| PUBLIC_LINKS | Href exact, visibilité et navigation de tous les liens du cas; pas présence d'un seul libellé |
| PUBLIC_RESPONSIVE | Viewports précis, H1 dans le même contexte, débordement horizontal et clavier |
| PUBLIC_CTA | CTA éducatif accepté, destination rendue et focus; anciennes offres commerciales à requalifier |
| PUBLIC_STATUS | Statut exact des pages; ne pas déduire contenu fonctionnel du seul200 |
| PUBLIC_REDIRECTS | /signup308→/register puis formulaire; aliases légaux et Location exactes |
| PUBLIC_ERRORS | Console/pageerrors pendant hydratation, actions et attente; retest RSC T8-AUTH-01 |
| PUBLIC_CONTENT_ERRORS | HTTP200, texte minimal du cas, absence placeholder, console et pageerrors ensemble |
| PUBLIC_COPY | Chaînes rendues/échappements explicitement assertés, sans valider seulement URL |
| PUBLIC_THEME | Toggle et persistence selon contrat, styles réellement rendus |
| PUBLIC_ACCORDION | Ouverture/fermeture, clavier/focus, contenu visible et état accessible |
| LEGAL_COPY | Vérifier textes canoniques courants acceptés, pas inventer ni rétablir une ancienne obligation juridique |
| LEGAL_LINKS | Six liens attendus/href exacts sur les pages ciblées, dont register/pricing; retest Auth WebKit |
| COOKIE_UI | Contrôles visibles ensemble, choix accept/refuse/settings et persistence; analytics selon contrat |
| CONTACT_FORM | Soumission invalide et messages français explicites; succès local uniquement si contrat fixture, aucun message réel |
| ONBOARDING | Parcours éducatif actuel/activation locale; aucun connecteur exchange ni ancien welcome-next imposé |
| NIYAMA_REMOVED | Clés retirées404 et routes exchange/trading/paiement interdites403; aucune activation pour satisfaire l'ancien test |
| STATUS_DEGRADED | État degraded sans fournisseur; indisponibilité explicite et reprise, aucun faux ok |
| PERF_PUBLIC | Metric exacte distinguée : DCL/contenu visible/FMP; mêmes budgets et conditions que baseline comparable |

## Mesures et sortie

Retester T8-AUTH-01/02 après correctif intégré, puis scénarios critiques dans les deux moteurs. Froid et chaud : préciser définition du froid, cache HTTP/SW, échantillons, horloge, origine, OS/CPU/RAM, Node/Next/PW/navigateurs, contention et versions backend. Publier erreurs, échantillons bruts, p50/p95/p99; comparer seulement à baseline de même parcours/conditions. Les anciennes mesures Auth1+10 avec cache HTTP désactivé ne sont pas une baseline de mutation ou de calcul backtest. CPU/RSS : absence de baseline historique explicite.

Résultat final par exigence → parcours → test → résultat → SHA, avec résultat demandé/envoyé/accepté/confirmé/échoué/inconnu distinct. Rapporter PASS, FAIL, SKIP et NON EXÉCUTÉ sans cumul trompeur des tentatives. Fournir commande locale effectivement confirmée, worktree/commit, preuves expurgées, défauts reproductibles et propriétaire. LOCAL / INTÉGRÉ / PRODUCTION restent trois états distincts; aucun ACK global si une exigence critique reste bloquée.
