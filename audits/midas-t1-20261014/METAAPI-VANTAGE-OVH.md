# MIDAS — MetaApi / Vantage / hébergement

Date de preuve : 2026-10-14. Périmètre : lecture seule et code local, sans secret fournisseur, ordre réel, migration distante ni déploiement.

## État observé

- Le dépôt de travail est `puramapro-oss/midas`, branche locale `codex/midas-t1-integration-20261012`. Le lot MetaApi historique `e6828cc` est déjà ancêtre de cette branche : aucun doublon ni cherry-pick n'a été créé.
- Le DNS de `midas.purama.dev` pointe vers Vercel. La requête HTTPS retourne actuellement `402 DEPLOYMENT_DISABLED` ; cette URL n'est donc pas une instance MIDAS utilisable.
- Vercel connaît le projet `midas` et le déploiement `dpl_Gxqe1nHVB5jUrDn7CgiC5oVHe8gz`, état interne `Ready`, créé le 24 août 2026, mais son exposition est désactivée.
- Le dossier de migration local indique `NOT_BUILT_FOR_OVH`, `deployedOvh=false`, `dnsOvh=false`. Aucune preuve de service MIDAS actif sur OVH n'a été trouvée.
- Les branches distantes vérifiées restent `main=e2a1578aebd1ebba247dee29cb41c3ab539a43fc` et `fix/local-open-source-audit-20261006=e3ae5f817bcd1a5d543f09b7da9691e862fcd42e`. La branche T1 locale contient de nombreux jalons postérieurs non publiés.
- Les autres worktrees avec WIP ont été laissés intacts.

## Code intégré localement

- Le connecteur MetaApi existant est réutilisé. Ses lectures couvrent maintenant compte (solde, équité, marge), cotation horodatée, positions fournisseur, historique borné et statut de provisioning.
- Le statut de provisioning doit correspondre exactement à `MIDAS-Vantage-MT4-RO`, `VantageMarkets-Live 6`, `mt4`, `DEPLOYED`, `CONNECTED`.
- Les réponses malformées, identités divergentes, montants non finis, périodes invalides, données tardives après déconnexion, HTTP 202, refus, quotas et timeouts échouent de façon fermée.
- La reconnexion crée une nouvelle génération et invalide les lectures de l'ancienne connexion.
- La fabrique `server-config.ts` est marquée `server-only`, lit exclusivement les noms de variables serveur et refuse `LIVE_TRADING_ENABLED=true`.
- Le formulaire navigateur ne reçoit plus de jeton MetaApi. Les anciennes connexions chiffrées restent révocables et listables, mais aucune nouvelle saisie MetaApi n'est acceptée côté client.
- Les méthodes d'ordre du connecteur restent exclusivement reliées au moteur paper local. Aucune méthode d'ordre MetaApi n'est appelée et le connecteur n'est pas rendu accessible au moteur live applicatif ; D2=A et NIYAMA sont conservés.

## Stockage du secret — action directe de l'opérateur

Ne jamais placer le jeton dans Git, une commande de terminal, un ticket, un log, le frontend, une variable `NEXT_PUBLIC_*` ou un fichier `.env*` lu par un agent.

Pour le projet Vercel existant, l'emplacement prévu est l'interface Vercel du projet **midas**, `Settings` → `Environment Variables` :

- `METAAPI_TOKEN` : variable sensible, limitée à l'environnement explicitement choisi ;
- `METAAPI_ACCOUNT_ID` : variable sensible ;
- `METAAPI_REGION` : configuration bornée au slug régional MetaApi ;
- `LIVE_TRADING_ENABLED` : valeur littérale `false`.

Le compte MetaApi doit rester configuré avec le mot de passe investisseur/lecture seule. L'ajout de variables ne constitue ni un déploiement ni une autorisation de déployer.

Pour un futur service OVH, aucun gestionnaire de secrets ou service MIDAS déployé n'est actuellement prouvé. L'opérateur d'infrastructure devra d'abord fournir une injection de secrets par le gestionnaire/service manager OVH choisi, avec fichier monté ou variable protégée lisible seulement par l'identité du service. Tant que ce mécanisme n'existe pas, ne pas créer de fichier secret ad hoc.

## Preuves locales

| Contrôle | Résultat | Portée |
| --- | --- | --- |
| Tests ciblés Node MetaApi/contrats/sécurité | PASS, 30/30 | réponses synthétiques, aucun fournisseur |
| Tests ciblés Vitest frontière UI/API | PASS, 9/9 | aucun jeton navigateur |
| TypeScript | PASS | arbre local |
| ESLint ciblé | PASS | fichiers modifiés |
| Suite unitaire | PASS, 916/917 + 1 SKIP | skip PostgreSQL faute de `PG_TEST_DSN`, aucun faux PASS |
| Suite Vitest complète | PASS, 105/105 | arbre local |
| Build direct sans configuration synthétique | FAIL attendu | route cron inchangée exige Supabase au chargement |
| Build Node 24 avec lanceur synthétique allowlisté | PASS, 177 pages | aucun `.env*` ni secret réel ; premier essai sandbox bloqué sur Google Fonts, relance réseau réussie |
| MetaApi Vantage réel | BLOCKED | variables serveur absentes du processus ; aucune valeur lue ou affichée |
| Binance réel/testnet | BLOCKED | identifiants absents ; permissions non présumées |
| PostgreSQL de ce delta | NON REJOUÉ | aucune migration ni requête SQL modifiée ; preuves antérieures inchangées réutilisées |
| Paper, risque, kill-switch, idempotence, rapprochement | PASS réutilisé | code inchangé ; suite unitaire fraîche inclut les contrats concernés |
| Déploiement OVH/Vercel | NON EFFECTUÉ | interdit sans validation explicite |

La latence mesurée par les tests est seulement une borne locale contrôlée (timeout de 10 s et reprises bornées), jamais une mesure fournisseur. Une preuve fournisseur future doit enregistrer uniquement les durées, états et nombres de lignes, jamais les en-têtes d'authentification.

## Vérification fournisseur encore requise

Après saisie directe des variables dans le gestionnaire de secrets du runtime autorisé et après autorisation séparée de lancer ce runtime, exécuter une seule recette lecture seule : identité/provisioning, compte, positions, historique récent, cotation d'un symbole autorisé, déconnexion puis reconnexion. Vérifier qu'aucune requête autre que `GET` n'est émise. Binance doit avoir sa propre recette : Testnet d'abord, puis clé personnelle lecture seule avec trading et retraits désactivés et liste IP minimale si le fournisseur le permet.

L'exécution automatique future reste seulement préparée par les garde-fous paper existants (plafonds, arrêt d'urgence, idempotence, rapprochement et confirmation). Elle est interdite tant que les E2E fournisseur, limites, arrêt d'urgence et rapprochement ne sont pas validés indépendamment et que `LIVE_TRADING_ENABLED` n'a pas reçu une décision ultérieure explicite.
