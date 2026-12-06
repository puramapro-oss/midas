# Coordination T8 — scénarios navigateur préparés, non exécutés

Le commit T7 contenant ce fichier est un candidat UI dépendant de T4 et T3, pas le SHA final intégré. T8 reste auteur de ses E2E. Aucun E2E ajouté ou modifié par T7. Cette matrice propose les cas; elle ne vaut pas ACK T8 ni PASS navigateur.

Fixtures React consultables : `src/app/dashboard/paper/paper-ui.test.tsx`, `src/app/dashboard/dashboard-ux.test.tsx`, `src/app/dashboard/DashboardShell.test.tsx`, `src/components/ui/Select.test.tsx`. Leurs mocks useAuth/Supabase/fetch ne constituent pas un contrat d'authentification intégré. Pour ce dernier utiliser les identités A/B, cookies, révocation et permissions fournis et revus par T2; aucun contournement de middleware/SW/CSP pour afficher les écrans. T4 livre sa fixture financière commune au SHA fee8c02f6f265bea819c5b1cd5a96ba02ba47f56 dans audits/midas-t4-20261012.

| Parcours/scénario | Assertions attendues |
| --- | --- |
| Auth A→B, expiration,403 et logout | Aucun contenu/brouillon du compte A sous B; pas de faux chargement infini; reconnexion disponible sur401; choix conservés lors d'un simple refetch du même compte |
| Paper vide valide, 1 ligne,121 lignes/50 par page | Vide uniquement après succès conforme; total121 séparé de50 visibles; P&L net960 USDT et frais240 déjà inclus selon fixture; dates UTC; pas de P&L latent |
| Paper erreurs400/401/403/429/500/503, HTML/tronqué, deviseUSD, dates/quantités invalides, page incomplète | Pas de total0 ni faux historique vide; erreur annoncée; brouillon/pagination conservés; retryGET possible |
| Paper requête lente20s, ancienne réponse après nouvelle, retour de visibilité | Pas d'écrasement par réponse obsolète; état périmé annoncé; clôture interdite avant lecture fraîche |
| Paper clôture : double clic,200vide,503après commit, reçu mauvais ID, GETclosed | UnPOST en cours, pagination suspendue; succès seulement reçu correct; incertitude retire les données; GETclosed rapproche sans nouveauPOST |
| Paper ouverture avant livraison T3 | Formulaire préparatoire, bouton désactivé et message d'indisponibilité; aucunPOST même sur Entrée/submit; choix conservés quand masqué |
| Backtest :0trades, ratiosnull, historique partiel,200corrompu,503après succès | Ratios « Indéfini », devises/dates/hypothèses/couverture visibles; pas de résultat périmé présenté comme courant, pas de capital/ratio par défaut |
| Marchés :8/8 puis7/8, prix0/NaN, >5min, USD≠USDT, erreur réseau | Source/dateUSD exactes, indisponibilité explicite de la courbe; pas de prix0 artificiel; recherche/filtre conservés |
| Chat : message court puis2000caractères,401/403/429/503,200invalide, nouvelle conversation pendant requête, IME | Brouillon conservé et confirmation serveur seulement; quota inconnu explicite; ancienne réponse ignorée, une soumission; texte long sans débordement |
| Paramètres : nom court puis très long, erreur réseau/DB, zéro ligne modifiée, double sauvegarde, stockage local refusé | Pas de faux succès; saisie et onglet conservés; nom du compte attendu confirmé; trading inactif; préférence locale distincte d'une capacité appliquée |
| Select/menu/onglets/table au clavier | Tab/ShiftTab,flèches,Home/End,Entrée,Espace,Escape/typeahead; pas de sélection désactivée; focus visible/restauré, nom/état/erreur accessibles; table seule horizontalement défilante |
| Desktop1440, mobile390 puis320, zoom200%, texte long | Absence de débordement global, navigation et actions lisibles, unités/frais/erreurs sans coupe; screenshot réellement affiché avant verdict visuel |
| prefers-reduced-motion et CPU limité | Pas d'effets ambiants du shell, animations dispensables réduites, scroll non animé du chat; pas de boucle réseau ni travail après démontage |
| Parcours NIYAMA interdits, exports/rapports | Maintien des refus; aucune réactivation pour contourner la recette. Les preuves PDF/API de T4 restent séparées du rendu UI |

Noter séparément : source/React simulé, navigateur synthétique, assemblage intégré, provider/DB. Conserver les erreurs WebKit sw.js déjà signalées par T1 et leur cause tant qu'elles ne sont pas résolues par T2; aucun filtrage des pageerror pour obtenir du vert. Captures desktop/mobile, focus/contraste et lecteurs d'écran sont à produire, pas présents dans ce dossier.
