# T7 — préparation UI et preuves de défauts

Document historique de préparation. Le statut courant, les correctifs et les preuves sont dans [DELIVERY.md](DELIVERY.md); les reproductions ci-dessous restent attachées à la base avant correction.

Base : `9cf7b1d5c349b2d8b1dc2da6463c01bdb217bded`. Branche : `codex/midas-t7-ui-20261012`.
Autorité : `OWNERSHIP-MIDAS-T1-20261012.md` dans le checkout principal; coordination dans `.coord/handoffs/MIDAS-T1-20261012/T7.md` à la racine PURAMA.

## Statut et portée

Préparation, source et reproductions synthétiques seulement. Aucun fichier produit modifié, aucun écran affiché, aucune validation visuelle/clavier, aucun serveur ou navigateur lancé. Pas de commit à ce jalon. API, moteur, DB, types partagés et configuration restent propriétaires T2–T6/T1. Aucun secret, fournisseur, ordre réel, déploiement ou autre worktree modifié.

`POLICY_OK` au démarrage. Ancêtre M4 `aafbffe` présent dans la base; aucun delta paper après M4. Le BATON M4 « non mergé » est historique. Ses E2E anonymes/401 ne prouvent pas le rendu authentifié. PR24 publié `e3ae5f817bcd1a5d543f09b7da9691e862fcd42e` comparé, sans import de son ancienne page backtesting ni assimilation aux patches ChatGPT non publiés.

## Inventaire des parcours

`routes-source.json` inventorie les 50 pages dashboard présentes : 27 correspondent aux préfixes NIYAMA de redirection vers l'aide; 23 autres passent ce filtre mais restent authentifiées. Ce classement statique ne prouve ni les permissions internes ni l'accès effectif. Les pages sociales/annexes non exposées par la navigation principale restent NON TESTÉES; aucune nouvelle permission n'est déduite de leur présence.

| Parcours demandé | Source inspectée et état | Vérification restant à faire |
| --- | --- | --- |
| Connexion/déconnexion | Login public, dashboard protégé; login et contrôles auth hors scope T7 | Auth synthétique T2/T8, session expirée/révoquée, stockage et retour après login |
| Accueil | Dashboard éducatif M4; navigation desktop et mobile existante | Petit écran, clavier, focus, menu, réduction des effets du shell |
| Données | Marchés autorisés; valeurs absentes ramenées à zéro; course sur sparklines | Contrat T5 USD/USDT/provenance/horodatage, réseau et rafraîchissement |
| Analyses | Analyse personnalisée/agents/trading réel interdits par NIYAMA | Vérifier maintien des refus sans réactiver les pages |
| Simulation | Paper, six paires USDT dans le formulaire existant | Contrats T3/T4 et tous états décrit ci-dessous |
| Historique | Historique paper; couverture GET base limitée à100 sans indication | Pagination, complétude, total séparé de la page, résultat net/brut inconnu |
| Rapports | Pas de page dédiée trouvée; export trades interdit, export report authentifié, PDF cron T4 | Contrat T4; aucune promesse d'export validé côté UI |
| Paramètres | Page existante, profil et préférences; refetch pouvant écraser le brouillon | Erreur sauvegarde/stockage, confirmation serveur, transfert DataTab |
| IA éducative | Chat autorisé; entrée effacée avant succès, statut « En ligne » constant | Contrat T6, quota exact, refus/erreur/reprise, réponses d'ancienne conversation |

## Reproductions exécutées

Commande, depuis ce worktree :

```sh
/private/tmp/midas-t1-node24-20261012.NRxe8k/node-v24.21.0-darwin-arm64/bin/node audits/midas-t7-20261012/reproduce-baseline.mjs
```

Node `v24.21.0`, EXIT=0, huit défauts reproduits. Le script extrait les corps des handlers de la source réelle et les exécute avec IO synthétiques; il exécute aussi le calcul pur existant. Il imprime base et SHA256 des sources. Il ne monte pas React, n'appelle pas de serveur et ne teste aucune permission intégrée. Son succès signifie **défaut reproduit**, jamais correction validée. Ce diagnostic est attaché à la base avant correction; ce n'est pas une suite de régression à conserver verte après correction.

1. HTTP403 remplace l'historique existant par un vide et des totaux zéro, sans erreur.
2. HTTP429 produit le même défaut.
3. HTTP500 produit le même défaut.
4. HTTP200 `{}` est accepté comme historique vide.
5. Une réponse plus ancienne arrivée après la nouvelle écrase les données courantes.
6. Deux appels simultanés du handler d'ouverture produisent deux requêtes et deux succès pour201 `{}`.
7. Une clôture200 `{}` confirme « Position clôturée : +0.00$ » sans transaction reçue.
8. La clôture manuelle calcule déjà le net : entrée100, sortie110, quantité1, engagement100 donnent pnl9.9/frais0.1; soustraire encore les frais donne9.8.

Source hashes :

| Source | SHA256 |
| --- | --- |
| src/app/dashboard/paper/page.tsx | 12195b837b03666ec1a0512a13248b951f0adae9f55a91e8e2ab8d7549fe2923 |
| src/app/dashboard/paper/PaperOpenForm.tsx | bd988981e51d13cbe7678e4b291206345e28c53d90c37a4f96bd4f38d4d2ade2 |
| src/lib/trading/paper-trading.ts | ea06ea4a44e9b7dabccc5be94fcf796281b35ef5dba84b93fb1242933bced16e |

## Contrats et décisions à conserver

- T4 propose GET paginé avec scope/asOf/complétude, totaux de l'historique séparés des lignes visibles, USDT explicite, P&L réalisé uniquement, winRate nullable. Aucun zéro fabriqué en cas d'erreur. Implémentation/tests non livrés à ce jalon.
- T1 a accepté une provenance `pnl_basis` explicite pour les nouvelles transactions; pas de backfill implicite. Legacy ambigu => `HISTORY_BASIS_UNKNOWN`. Le DTO doit porter recordedPnl/pnlBasis/grossPnl/netPnl. T7 ne soustrait pas les frais à nouveau et ne recalcule pas une autorité financière.
- T3 propose UUID stable avec requête identique à la reprise; une réponse perdue reste incertaine. Pas de nouvel UUID automatique ni confirmation sans reçu valide. Contrats POST/close finaux non livrés.
- T5 doit confirmer la devise/provenance de chaque endpoint marchés. CoinGecko USD ne devient pas USDT par un changement de libellé.
- T6 possède désormais /api/chat; T7 attend succès/erreur/quotas/persistance. Une indisponibilité mémoire ou fournisseur ne doit pas apparaître comme « En ligne » prouvé.
- D1=C, D2=A, D4=A conservés. Aucune réactivation de portefeuille/agents/analyses/export interdits.

## Matrice de recette préparée, NON EXÉCUTÉE

| Famille | Cas synthétiques | Résultat attendu |
| --- | --- | --- |
| Chargement | Réponse retardée; première visite; refresh | Pas de total zéro avant données valides; état occupé annoncé |
| Vide | Succès valide de couverture complète avec zéro opération | Vide seulement sur succès; net nul distinct d'indisponible |
| Erreur | 400/401/403/429/500/503, HTML, JSON tronqué, réseau coupé | Message public précis, pas de données de succès fabriquées; données privées masquées après perte d'accès |
| Périmé | Succès puis refresh en erreur, réponses inversées, changement de page | Dernier snapshot étiqueté périmé si conservé; seule requête courante autorisée à remplacer l'état |
| Contrat | Champs absents, NaN/Infinity, mauvaise devise, dates invalides, provenance inconnue | Refus explicite du DTO; aucun total/P&L calculé par défaut |
| Soumission | Double clic, Entrée rapide, timeout après envoi, démontage | Une requête en cours, brouillon conservé, pas de retry financier aveugle |
| Présentation | Valeurs nulles/zéro/petites/grandes, texte long, frais/quantité | Unités explicites, arrondis d'affichage seulement, dates avec fuseau indiqué |
| Accessibilité | Tab/ShiftTab/Entrée/Espace/Escape, erreurs, table horizontale | Nom accessible, focus visible/préservé, annonce sans répétition excessive |
| Responsive | Largeurs320/390/1440, long libellé, zoom200% | Pas de débordement de page; table seule défilante et nommée |
| Mouvement/perf | prefers-reduced-motion, CPU modeste, rafraîchissements | Pas d'animation permanente nécessaire à la lecture; requêtes annulées/ignorées après démontage |

T7 ne modifie aucun E2E M4/T8. T8 a l'accord pour ajouter ses scénarios QA propres sur le SHA intégré remis par T1. Deux comptes et révocation restent une preuve intégrée distincte d'un harness UI. Navigateurs/installation/build restent sérialisés par T1.

## Dépendance de reprise

Prochain travail : recevoir créneau GitNexus T7, installation isolée publiée, puis contrats livrés T4/T3 et marché/chat T5/T6. Exécuter impacts exacts avant les symboles UI, corriger en conservant M4, tests ciblés, inspection synthétique sur créneau T1/T8, gates requises et detect_changes avant commit `[CODEX]`.

Transferts demandés dans le handoff : Select, Header, Sidebar, BottomNav, UserMenu et DataTab, pour leurs seuls défauts constatés. Hors transfert, ces fichiers restent intacts. Aucun défaut présenté comme corrigé dans ce dossier de préparation.
