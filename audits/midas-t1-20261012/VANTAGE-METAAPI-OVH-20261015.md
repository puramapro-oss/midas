# MIDAS Vantage MT4 / MetaApi / OVH — preuve T1 du 15 octobre 2026

## Résultat

- `PASS` coffre OVH : `/opt/purama/apps/midas/runtime` appartient à `root:root` et est en `0700`; `.env` appartient à `root:root` et est en `0600`. Seuls les noms et états de présence ont été contrôlés.
- `PASS` garde d'exécution : `LIVE_TRADING_ENABLED` est présent et vaut `false`; le code et Compose le forcent aussi à `false`.
- `PASS` MetaApi en GET depuis l'OVH : le jeton ouvre le tenant courant (`HTTP 200`) et le nouvel identifiant correspond à `MIDAS-Vantage-MT4-RO`, `VantageMarkets-Live 6`, MT4, région `london`, `DEPLOYED`, `CONNECTED`.
- `PASS` données fournisseur : account-information a une forme numérique valide pour solde/équité/marge; positions `HTTP 200` (0); historique 30 jours `HTTP 200` (0); inventaire symboles `HTTP 200` (263); cotation EURUSD `HTTP 200` avec bid/ask valides. Aucune valeur monétaire, clé ou identité de compte n'est consignée ici.
- `PASS` ancien 404 résolu : l'ancien identifiant ne désignait pas un compte du tenant du jeton. Le nouvel identifiant répond sur l'endpoint client régional London et sur l'endpoint global de provisioning.
- `PASS` produit : route super-admin `/api/admin/vantage`, état inconnu fail-closed, cache privé/no-store, aucune identité/clé renvoyée, séparation solde/équité/marges, UI Vantage manuelle et suppression du snapshot périmé après échec.
- `PASS` Docker préparé : loopback `127.0.0.1:4620`, réseau dédié, non-root, filesystem read-only, toutes capabilities supprimées, 2 CPU/2 Gio, 256 PID, healthcheck, arrêt gracieux et rotation locale 10 Mio x3.
- `BLOCKED` staging démarré : aucun conteneur MIDAS n'est actif et le port 4620 est libre. Le coffre ne contient pas les quatre variables nécessaires au backend isolé : `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_URL`; `CRON_SECRET` manque aussi. Aucun endpoint de production ne doit être réutilisé.
- `BLOCKED` type de mot de passe MT4 : les GET MetaApi confirment l'accès lecture mais n'exposent pas si le compte a été provisionné avec le mot de passe investisseur ou maître. Aucune tentative d'ordre ne sera utilisée pour le déterminer.

## Validations du delta

- Node `v24.21.0` ciblé MetaApi/API : `33 PASS`, `0 FAIL`.
- Unitaires complets : `931 PASS`, `1 SKIP` PostgreSQL réel, `0 FAIL`.
- Vitest UI : `107 PASS`, `0 FAIL`, dont 2 nouveaux contrôles Vantage.
- TypeScript : `PASS`.
- ESLint ciblé : `PASS`.
- Build Next production : `PASS`, 178 pages; la première tentative réseau restreint a échoué uniquement sur les trois polices Google, puis la même gate autorisée a compilé. Aucune erreur produit masquée.
- Paper, quota/runtime, NIYAMA et audit de dépendances sont inchangés depuis `39894b2`: respectivement 48/48, 63/63 hors PG, PASS, et 0 vulnérabilité production. Ils ne sont pas rejoués sans delta pertinent. Cinq alertes hautes dev-only restent la chaîne ESLint/`braces`; la correction automatique proposée est incompatible.
- PostgreSQL lourd non rejoué : le nouveau delta ne modifie ni SQL ni paper; le seul test unitaire sauté reste explicitement `SKIP`, pas `PASS`.
- GitNexus `impact` et `detect-changes` n'ont rendu aucun résultat avant leurs délais de 20/30 secondes. Risque graphe `UNKNOWN`; revue directe et tests bornent les fichiers produit/configuration et leurs preuves.

## Actions humaines indispensables

1. Dans MetaApi, ouvrir le compte `MIDAS-Vantage-MT4-RO` et confirmer que le credential configuré est le mot de passe **investisseur**. Ne jamais le transmettre à Codex et ne pas tester par un ordre.
2. Créer ou sélectionner un projet Supabase **staging isolé**, puis saisir directement dans le coffre OVH les cinq variables manquantes citées ci-dessus. Ne pas utiliser les valeurs de production.
3. Autoriser ensuite le démarrage de ce release en staging seulement. Le transfert et la construction peuvent être préparés, mais aucun service ne peut être qualifié avant ces variables.

Aucun ordre, dépôt, retrait, transfert, migration distante, push ou déploiement de production n'a été effectué.
