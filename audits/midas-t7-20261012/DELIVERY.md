# T7 — livraison UI locale, intégration et recette visuelle en attente

Branche `codex/midas-t7-ui-20261012`, base `9cf7b1d5c349b2d8b1dc2da6463c01bdb217bded`.
Auteur T7, session `01a12d50-390a-72d1-ad24-2122cff28bf3`. Ce rapport supersède le statut de préparation de PREPARATION.md, dont les reproductions restent historiques. Le SHA du commit contenant ce dossier est remis dans `.coord/handoffs/MIDAS-T1-20261012/T7.md`; aucun SHA auto-référent n'est inventé.

**Statut : candidat UI local, dépendant de l'intégration T4/T3 par T1. Aucun écran affiché, aucune validation visuelle, aucun build de ce lot.** Les tests React/jsdom utilisent données, réseau, auth et Supabase synthétiques. Aucun API réel, navigateur, provider, ordre réel ou DB distante appelé. Aucun fichier E2E T8, moteur financier, API, DB, auth, NIYAMA, configuration ou traduction globale modifié par T7. Quatre dépendances publiées sont reprises byte pour byte avec leur provenance ci-dessous.

## Parcours inventoriés et vérifiés

L'inventaire `routes-source.json` couvre 50 pages dashboard : 27 redirigées vers l'aide par NIYAMA et 23 non bloquées par ce filtre, restant soumises à l'authentification et à leurs propres permissions. Il ne constitue pas une autorisation générale d'accès. M4 intégré et PR24 publiés ont été comparés avant modification; aucune reconstruction des huit deltas ChatGPT non publiés.

| Parcours | Preuve actuelle | Limite |
| --- | --- | --- |
| Connexion, expiration, changement de compte, déconnexion | Tests React du shell, paper et paramètres : retrait du contenu privé, reset au changement de compte, refus401/403 synthétiques | Login, révocation serveur, logout et stockage réels T2/T8 non testés; useAuth/signOut inchangés |
| Accueil et navigation | Source du shell et des navigations; tests du shell et du Select, liens conservés, badge Éducation | Page d'accueil elle-même, navigation mobile, focus visible et contraste non affichés |
| Données `/dashboard/markets` | 7 tests React : USD CoinGecko, date UTC, couverture8/8, devise/valeur absente/périmée/invalide, erreur et reprise, annulation | Aucun prix réel/provider ni comparaison visuelle |
| Analyses | NIYAMA PASS; aucune réactivation des analyses personnalisées/agents/ordres réels | Refus navigateur intégré T8 restant |
| Simulation `/dashboard/backtesting` | 7 tests React du lecteur canonique T4 : nullable, couverture, configuration, ratios, avertissements, erreur et capital invalide | Moteur livré T4 requis à l'intégration; aucune performance financière future déduite |
| Simulation et historique `/dashboard/paper` | 23 tests React/contrat : HTTP400/401/403/429/500/503, DTO invalide, vide confirmé, total hors page, frais inclus, brouillon, timeout, identité, clôture et rapprochement | Ouverture volontairement indisponible jusqu'au contrat durable T3; close/API/DB intégrés non testés |
| Rapports | Contrat T4 lu et formats UI rapprochés; aucune page rapport dédiée trouvée | Export trades toujours interdit par NIYAMA; PDF/API/cron sont les preuves du propriétaire T4, pas une preuve T7 |
| Paramètres `/dashboard/settings` | 4 tests React : confirmation de la ligne serveur, double envoi, brouillon au refetch/erreur, reset identité, contrôles financiers inactifs, onglets clavier | Enfants non transférés (voix, profil, notifications, interface, trading) non réécrits; persistance réelle non testée |
| Chat éducatif `/dashboard/chat` | 7 tests React : erreurs401/403/429/503, déduplication, saisie conservée, conversation obsolète, IME,200 invalide | Pas de provider/mémoire/historique réel; contrat T6 non intégré |

Les autres pages non bloquées n'ont reçu qu'un inventaire source : achievements, alerts, breathing, buddies, challenges, chat/voice, classement, community, contest, gratitude, help/faq, help, lottery, ma-memoire, share, stories, wrapped. Elles ne sont pas déclarées fonctionnellement ni visuellement validées.

## Corrections

- **Paper** : tous les HTTP en erreur et enveloppes invalides retirent les totaux; le vide exige une réponse complète valide. Pagination50 distincte du total historique (borne10000), couverture et lecture non atomique explicitement annoncées. USDT, quantité de base, notionnel, frais et P&L net réalisé séparés; aucun P&L latent, seconde déduction de frais ou substitution USD/EUR. Dates UTC, nombres finis, petites quantités jusqu'à8 décimales, zéro négatif normalisé. Pas de calcul financier d'autorité dans le navigateur.
- **Reprise paper** : requêtes annulées après20s ou démontage, génération courante seule retenue, identité séparée, brouillon et pagination conservés aux erreurs. Données périmées après60s/retour de visibilité, clôture suspendue. Un seul POST de clôture en cours; reçu fermé lié au bon ID exigé avant succès. Réponse incertaine retire les données et invalide toute lecture concurrente; pagination verrouillée durant l'envoi. Un GET confirmant la clôture efface l'avertissement sans renvoyer le POST. L'ouverture ne fait aucune requête tant que le contrat durable T3 n'est pas livré; le formulaire reste préparatoire et l'indisponibilité est explicite.
- **Backtest et marchés** : lecteur canonique T4, hypothèses et couverture vérifiées, ratios indéfinis affichés comme tels; aucun capital ou ratio999 inventé. Marchés CoinGecko USD seulement, prix8/8 datés et valides; anciennes sparklines USDT retirées de cet affichage USD et indisponibilité annoncée. Recherche et filtre conservés. Délais/annulation et invalidation des anciens succès à l'erreur.
- **Chat et paramètres** : aucune confirmation avant réponse valide; blocage immédiat des doubles envois; texte saisi pendant une requête conservé. Ancienne conversation ignorée, quota inconnu annoncé, aucune présence « en ligne » fictive. Sauvegarde profil/notifications confirmée par la ligne du compte; paramètres financiers en lecture seule; préférences d'interface locales distinguées des capacités réellement appliquées. Brouillons conservés après erreur/refetch, espace local séparé par utilisateur.
- **UI partagée** : Select garde son API et reçoit nom accessible, erreurs annoncées, navigation flèches/Home/End/Entrée/Espace/Escape/typeahead, sortie de focus et options désactivées. Onglets paramètres au clavier, menus nommés et Escape, régions de tables défilantes nommées, captions/en-têtes, libellés longs pouvant revenir à la ligne, navigation compacte et padding mobile. Faux bouton historique DataTab désactivé, lien données sans imbrication de boutons. Shell respecte prefers-reduced-motion et ne monte pas les effets ambiants dans ce mode. Styles/design system existants réutilisés, pas de refonte esthétique.

Les changements de présentation sont implémentés et vérifiés par source/DOM là où testés. **Lisibilité, mise en page desktop/mobile, contraste, focus visible, zoom et performances sur appareil modeste ne sont pas validés visuellement.**

## Dépendances exactes et compilation

`dependencies.json` lie quatre blobs identiques au commit T4 `fee8c02f6f265bea819c5b1cd5a96ba02ba47f56` : backtest-client.ts, backtest-contract.ts, trading-backtest.ts et candle-contract.ts. Le dernier conserve le blob T5 `158ebe5a836c6e970b181292b8e55ef0f7c49f20`. Le contrat T4 committé autorise explicitement leur consommation. Aucun WIP T1/T3/T4/T6 copié.

T7 seul ne contient pas les moteurs T4 associés : `tsc --noEmit --incremental false` donne **7 erreurs dans backtest-engine.ts, backtest-stats.ts et leurs anciens tests**, aucune dans l'UI T7. Ce n'est pas un candidat autonome compilable. Les 8 erreurs nullable signalées par T4 sur l'ancienne UI sont corrigées.

`typecheck-with-delivered-t4.mjs` fournit une preuve complémentaire bornée : le compilateur lit les sources T7 actuelles et38 blobs exacts du commit T4 en mémoire (36src +2helpers de test), sans écrire les moteurs/API dans ce worktree. **0 diagnostic**. `typecheck-overlay.json` contient SHA256 des blobs et des sources effectivement compilées. Statut explicite `READ_ONLY_TYPESCRIPT_OVERLAY_NOT_INTEGRATED` : cette preuve ne remplace ni assemblage T1, ni build, ni runtime intégré.

## Validation exécutée

Node applicatif `v24.21.0`, npm11.19.0, installation isolée773 paquets fournie par T1; manifests et lockfile T7 inchangés. Préfixe de commandes : `PATH=/private/tmp/midas-t1-node24-20261012.NRxe8k/node-v24.21.0-darwin-arm64/bin:$PATH`. Commandes, exits, sources et empreintes sont enregistrés dans `validation-manifest.json`.

| Commande | Résultat | Preuve |
| --- | --- | --- |
| `npm test` | 55/55 PASS,5 fichiers à la gate; périmètres hors paper inchangés depuis | ui-final.log |
| `./node_modules/.bin/vitest run src/app/dashboard/paper/paper-ui.test.tsx` après les deux derniers scénarios | 23/23 PASS; remplace les21 paper de la gate, soit57 cas distincts actuellement vérifiés | ui-paper-recovery-final.log |
| `./node_modules/.bin/eslint src` puis seuls page/test paper modifiés après gate | EXIT0 + EXIT0 | lint-final.log, lint-paper-recovery-final.log |
| `./node_modules/.bin/tsc --noEmit --incremental false` | EXIT2,7 erreurs dépendance T4 décrites ci-dessus | typecheck-final.log |
| `node audits/midas-t7-20261012/typecheck-with-delivered-t4.mjs` | EXIT0,0 diagnostic avec38 blobs livrés superposés en mémoire | typecheck-overlay-final.log, typecheck-overlay.json |
| `node scripts/check-niyama-decisions.mjs` | EXIT0, D1=C D2=A PASS | niyama-final.log |
| `git diff --check` puis `git diff --cached --check` | Contrôles de patch avant commit, enregistrés au manifeste/handoff | Aucun conflit ou whitespace volontairement masqué |

55+23 n'est pas un total78 : les21 anciens cas paper sont remplacés par les23 actuels. Avertissement Vite CommonJS préexistant conservé, configuration T1 non modifiée. Les journaux exploratoires avec erreurs restent historiques; seules les preuves ci-dessus portent la livraison. Le premier diff-check staged a signalé six lignes vides finales dans des logs; seules ces lignes vides ont été normalisées, sans retrait de diagnostic, et les empreintes actualisées avant le contrôle final. Tests backend complets, build, navigateur et DB non exécutés par T7.

## Impact et limites de preuve

Index isolé T7 terminé :16823 nœuds,28459 relations,354 clusters,237 parcours. Troncatures759 entrées,546 branches,7 parcours bornés; aucun index principal WIP modifié. L'index précède certaines corrections finales et les nouveaux fichiers ne sont pas tous couverts. Les résultats UNKNOWN/NOT_FOUND ne signifient pas absence d'impact. Impact Select/handleSelect HIGH (5 appelants directs/3 parcours pour Select), averti avant modification, API préservée. Le petit garde IME handleKeyDown a reçu son impact après l'édition : limite procédurale consignée, non présentée comme impact préalable.

Détection staged `detect-changes --scope staged --limit 300 --repo midas-t7-20261012` dans `detect-staged.log` : **97 fichiers,166 symboles,19 parcours, CRITICAL**, avant ajout du reçu de cette détection. La sortie CLI n'affiche que15 symboles/10 parcours malgré limit300; à lire avec le manifeste explicite des chemins, sans exhaustivité revendiquée. La pré-détection suivie avait classé le lot CRITICAL (22 fichiers,85 symboles,19 parcours), avertissement transmis : shell, chemins d'identité via useAuth et Select partagé. Aucun useAuth/signOut édité et NIYAMA inchangé. Le graphe partiel ne certifie pas une absence exhaustive de régression. `detect-all.json` est une sortie texte CLI historique malgré son suffixe.

## Handoff T1/T8 et blocages restants

1. T1 reçoit le commit UI pour revue/réconciliation avec T4; ne pas intégrer seulement les types nullable sans le moteur livré. BATON/task_plan se réconcilient manuellement, sans écraser les jalons des autres rôles. Les quatre dépendances communes restent des blobs de leurs propriétaires.
2. T3 a livré uniquement SQL `9b2220591a67b30aebf5dd8df01cef9b1123fed6`; son adaptateur TypeScript dépend encore de PaperQuote.pair committé par T1. Aucune ouverture réactivée en attendant. Reprise : UUID stable + intention identique, état paper_executed/audit recorded, refus/rejeu/inconnu et clôture à valider avec les propriétaires, sans réinventer le contrat.
3. Build/browser T7 nécessitent un créneau distinct écrit T1 (registre, paragraphes de sérialisation/T7). Demande déjà transmise, **aucun créneau attribué** à la clôture locale. T8 attend `SHA_FINAL_INTEGRE`, toujours NONE. La fin des index/PG d'autres rôles n'autorise pas un navigateur. `T8-SCENARIOS.md` prépare les essais de données courtes/longues/absentes/invalides; aucun fichier E2E T8 modifié.
4. DISK_PRESSURE au dernier contrôle :13GiB libres/99%; aucune installation, suppression, serveur ou build supplémentaire lancé. Packages communs hors Git racine : provenance immuable UNKNOWN signalée par T1, inchangés ici.
5. Dette non traitée : usePerformance/PortfolioOverview historiques restent liés aux parcours portefeuille interdits ou non montés, aucun réveil de ces parcours. Révocation/auth réelle, sous-écrans settings hors transfert, parcours annexes, rapport UI, contrat T6 intégré, clavier navigateur/lecteur d'écran, mobile/contraste/CPU demeurent NON TESTÉS.

Pas de push, déploiement, migration extérieure, envoi, nettoyage, modification de worktree tiers ou certification finale. Après remise du SHA, arrêt des écritures T7; reprise seulement sur le delta/contrat/créneau remis, sans rejouer les preuves inchangées.
