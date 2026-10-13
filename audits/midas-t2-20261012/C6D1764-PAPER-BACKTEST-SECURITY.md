# T2 → T1 — audit indépendant paper/backtest du candidat c6d1764

SHA audité : **`c6d17641ab3a8680028c93d9e83613cfe9a3ca65`**. Date : 2026-10-13.
Auditeur : session T2 existante `01a12d4f-f266-7e12-a2c1-ffbf53912d41`, branche `codex/midas-t2-identity-20261012`, HEAD `e4b24a1cf66a5a759ab6f9bbc361c1b67a8d86e7`.

## Conclusion et autorité de cette preuve

**Aucun contournement des permissions démontré dans les parcours examinés. Avis source favorable, recette intégrée paper/backtest encore incomplète.** Cet avis n'est ni un ACK final du candidat, ni une preuve d'exécution des mutations. Les conditions de recette ci-dessous ferment précisément le manque signalé par T8, sans rejouer les tests Auth déjà prouvés.

Instructions AGENTS/politique, ownership, handoffs T1/T2/T3/T4/T8, dépôt, branche, HEAD, worktree et WIP revérifiés. Démarrage `POLICY_OK`. Sources exclusivement lues depuis les objets Git de c6d1764 ; aucun emprunt aux modifications en cours de T1. Le commit c6d1764 ne change que BATON, task_plan et AUTH-LOCAL par rapport à `10f0b6f664e2b65575f493b0184bd85c9425f7ef` ; la revue porte bien sur son arbre produit entier dans le périmètre ci-dessous.

Écritures limitées à ce dossier d'audit T2 et au handoff T2 attribué. Aucun fichier produit, migration, contrat, manifest, configuration partagée, BATON/task_plan partagé ni secret modifié. Aucun nouveau commit, agent, session, service, test Auth, build, navigateur ou cluster lancé. Aucun accès compte/fournisseur, paiement, ordre ou déploiement. T1 conserve seul son assemblage et son créneau lourd. D1=C, D2=A, D4=A et NIYAMA inchangés.

## Méthode reproductible et résultat effectivement exécuté

Commande légère, exécutée une fois depuis le worktree T2 :

```sh
node audits/midas-t2-20261012/c6-security-blobs.cjs
```

EXIT0. Le script lit `git ls-tree` et `git cat-file --batch` au SHA fixé ; il n'exécute pas l'application. [Inventaire et résultat JSON](C6D1764-SECURITY-BLOBS.json) : **903 blobs identifiés par OID et SHA-256**, **272 racines `use client`**, **320 fichiers atteignables** par imports locaux de valeurs. Aucune référence détectée à un environnement privé, au client service Supabase, ni à un module `supabase/server` dans cette fermeture. Zéro import local non résolu, import dynamique non littéral ou diagnostic de parsing rencontré. Imports types exclus ; réexports, require, imports dynamiques littéraux et alias `@/` suivis. Les 903 empreintes constituent un inventaire, pas 903 revues manuelles.

Limites : analyse des sources locales, pas des implémentations des 21 dépendances externes ni des chunks compilés. L'analyse d'environnement couvre les accès directs `process.env.X` et `process.env[...]` ; elle n'est pas une analyse générale de flux ou de génération de code. `next.config.ts` ne contient pas de mapping `env` publiant des valeurs privées. `src/lib/supabase/client.ts` emploie seulement URL et clé anonymes publiques. La fabrique service reste dans les imports serveur ; l'absence de marqueur `server-only` explicite n'est pas assimilée à une fuite démontrée.

Workflow GitNexus exploratoire consulté. Requête locale en lecture seule `query 'paper backtest authorization user isolation' --repo midas-t2-identity-20261012 --limit 3` : EXIT0, zéro processus, index annoncé `behind` ; il n'est pas l'index certifié de c6d1764. Aucun réindexage partagé. Les conclusions viennent des blobs et chaînes d'appel lus, pas d'une certification exhaustive du graphe. Aucun symbole produit édité et aucun commit, donc pas d'analyse d'impact de modification à revendiquer.

## Carte des décisions serveur — références au blob c6d1764

Les numéros de ligne ci-dessous visent **le SHA audité**, pas le fichier éventuellement différent du worktree courant. Lecture reproductible : `git show c6d17641ab3a8680028c93d9e83613cfe9a3ca65:<chemin>`.

| Parcours | Autorité et séparation constatées | Résultat de revue |
| --- | --- | --- |
| `GET /api/paper/trades` | `src/app/api/paper/trades/route.ts:36` vérifie `getUser` et son erreur ; ligne40 transmet `user.id` au lecteur. Projection paper et pagination serveur ; identité jamais prise dans la query. | Identité serveur ; réponses privées/no-store. Lecture A/B déjà couverte par T1/T8. |
| `POST /api/paper/trades` | Même fichier:49–72 : schéma strict, UUID normalisé, paire/side/montant/stop/objectif bornés ; champs `user_id`, mode, rôle, limites additionnels refusés. Profil recherché par `user.id`. Exécuteur appelé avec cette identité. | Un client ne choisit ni propriétaire ni mode réel. 201 nouveau reçu, 200 rejeu, 409 non exécuté, 503 résultat inconnu ; pas de faux succès. |
| Admission paper | `paper-manual.ts:34` et `paper-trading-engine.ts:24` filtrent le reçu par propriétaire + identifiant d'opération. Mode, intention et état confirmé sont contrôlés. `trade-executor.ts` passe par simulation, verrous et moteur paper ; aucun ordre exchange. | La SQL conserve l'autorité des quotas et risques, même si les limites par défaut du wrapper sont grandes. |
| `POST /api/paper/trades/[id]/close` | Route:31–36 : `getUser`, UUID, `closePaperPosition(user.id,id)`. Body non utilisé. `paper-position.ts:53–60` filtre id + user_id + paper=true avant quote ; vérifie aussi propriétaire et mode dans le retour RPC. | B ne choisit pas A via body ou URL ; position réelle refusée. Le refus générique actuel est 503/reconciliation, pas nécessairement 403/404. Aucun besoin de rouvrir l'accès réel pour un test. |
| `POST /api/backtest/run` | Route:47–116 : identité authentifiée, limite de débit par utilisateur, profil `id=user.id`, plan serveur ou rôle `super_admin` stocké. Corps Zod ne transmet que ses champs connus. | Un `user_id`, plan ou rôle ajouté au corps n'accorde rien. Champs inconnus supprimés ici, contrairement au schéma strict paper ; leur simple acceptation HTTP n'est pas une élévation. |
| Calcul backtest | Route:124–176 et `backtest-engine.ts` : plage passée bornée, ≤5000 bougies, couverture vérifiée, stratégie fraîche par requête, levier1, frais/slippage fixés serveur, signaux IA désactivés. | Simulation pure, état local à l'appel ; aucune insertion de trade ni lecture de portefeuille d'un autre compte. Historique de marché public partageable, paramètres/résultats privés non mis en cache partagé. |
| Cron positions | `api/cron/check-positions/route.ts:7` : `assertCronAuth` avant moteur/service. `trade-monitor.ts` sélectionne les positions paper ouvertes, garde le propriétaire de chaque ligne et le revalide via l'observation SQL. | Accès global intentionnel derrière secret serveur ; pas de user_id client. Cache de quotes par paire = donnée publique. Erreurs de traitement donnent503. |
| Cron weekly-backtest | `api/cron/weekly-backtest/route.ts:8–22` : même garde, inventaire borné de signaux, rapport `inventory_only`, `backtest_executed:false`. | Le cache partagé contient l'inventaire de signaux, pas les résultats/paramètres de simulation personnelle. Il ne prouve pas un backtest positif. |
| Fin de session / A→B | `DashboardShell.tsx:49–52` retire les enfants sans utilisateur et remonte `DashboardSession key={auth.user.id}`. Page backtesting:34,63 annule la requête au démontage et ignore son retour ; espace paper également indexé par utilisateur. | Pas de défaut de résultat backtest résiduel démontré par la lecture. Preuves Auth historiques réutilisées ; trajet natif WebKit/service worker tardif reste la limite signalée par T8. |

Dans ce sous-périmètre, le modèle d'autorisation est **par utilisateur**. Aucun sélecteur d'organisation n'est exposé par ces mutations ; aucune certification générale multi-organisation n'est déduite. Les routes réelles neutralisées dans `src/middleware.ts` restent neutralisées. Le middleware laisse passer les routes paper/backtest : leur contrôle propre reste donc essentiel et présent. Aucune nouvelle exécution du script NIYAMA dans cet audit ; preuve liée au candidat déjà disponible chez T1/T8.

## SQL — lecture coordonnée, aucun fichier T3 édité

Chaîne lue jusqu'à `20261013010000_authenticated_permissions.sql`, en tenant compte des migrations précédentes, notamment010/011. Les politiques propriétaires initiales ne sont pas interprétées isolément :

- `011_midas_m3_risk_hardening.sql:72–81` ajoute trois politiques **restrictives false** INSERT/UPDATE/DELETE sur trades pour authenticated ; trading_settings devient lecture propriétaire, profils rôle/billing/quota protégés par trigger. La RPC kill-switch authentifiée vérifie le rôle serveur `super_admin` ; anon reste exclu.
- `20261012010000_paper_admission_guards.sql:9` révoque l'ancien `execute_paper_trade_atomic` à PUBLIC, anon, authenticated **et service_role**. Aucun fallback vers cette RPC legacy n'est acceptable.
- Lignes16,260 : RPC paper `SECURITY DEFINER`, `search_path=''`, objets qualifiés. Lignes253–254 et401–402 : EXECUTE uniquement service_role ; PUBLIC/anon/authenticated révoqués.
- Ouverture : verrou du profil propriétaire ligne55, détection de collision globale d'operation_id avec contrôle user_id/mode/intention lignes60+, plans/quotas/risques imposés SQL ; limites appelant combinées par `LEAST`. Insertions trade + audit + intent/reçu + quota dans la même transaction, propriétaire unique, exchange paper, paper=true.
- Observation/fermeture : verrou profil puis trade `id=p_trade_id AND user_id=p_user_id` lignes276–280 ; mode réel explicitement rejeté. Update et audit restent liés au même propriétaire. Rejeu d'une fermeture déjà confirmée n'ajoute pas une seconde clôture/facturation.
- Certains plafonds d'exposition/comptages tiennent compte conservativement de positions ouvertes de plusieurs modes ; ce n'est pas une autorisation de modifier le mode réel. Les écritures de ces RPC restent paper.
- La migration suivante de permissions authentifiées ne rouvre pas les grants paper ; elle adapte notamment le trigger billing aux variantes de colonnes.

**Demande T3 : pas de migration corrective identifiée par cet audit.** Fournir à T1 le point d'injection jetable déjà accepté pour un échec d'audit transactionnel et la lecture des compteurs/reçus attendus ; réutiliser ses tests SQL inchangés. Si T1 change une migration/grant/RPC ou le provisioning, T3 doit examiner le delta et l'exécuter dans la base locale jetable. Le JSON d'empreintes permet de comparer exactement les fichiers.

## Preuves existantes réutilisées — aucune relance T2

- `src/lib/trading/paper-route-integration.test.ts` : mocks du chemin route/exécuteur, refus user_id ajouté, identité serveur, erreurs profil, débit, UUID stable et rejeu. Le mock `eq` ne prouve pas à lui seul le filtre SQL ; celui-ci a été lu dans la source.
- `src/lib/trading/backtest-api.test.ts` : auth/plan, débit, erreurs profil/provider et simulation. Ce n'est pas une preuve positive intégrée A/B par cookies réels.
- `tests/paper/postgres.integration.mjs:230–269` : assertions SQL pour rollback après échec d'audit, grants des trois RPC, cross-owner, droits authenticated/anon et absence d'escalade. Couvre la base, pas toute la chaîne HTTP d'ouverture/fermeture.
- `tests/authenticated/backend.integration.mjs` et preuve `audits/midas-t1-20261012/AUTH-LOCAL.md` : vrai backend local, A/B, permissions profils/trades et session. Les parcours browser correspondants prouvent lecture/historique/export, pas les mutations complètes.
- Handoff T8 lu, livraison QA **`e3cae315f0181a87b152c49de4c074434a1a7af9`**, sujet c6d1764 : Auth/PG réels locaux déjà exécutés, mais mutations paper et backtest positif **NON_EXÉCUTÉS**. Les deux P2 RSC/overflow déjà reçus par T1 et la limite WebKit avec service worker ne sont pas fermés par cet audit.

## Conditions de recette locale acceptables à T1/T8

### Préparation à livrer par T1, sans assouplir le produit

Utiliser son backend GoTrue/PostgREST/PostgreSQL jetable et les deux utilisateurs synthétiques existants. Provisionner via l'outil **serveur local de fixture** les seuls droits requis : A free, B pro, rôles ordinaires, profils/risk settings admissibles et déterministes. Aucune inscription payante, modification par le navigateur, secret réel, permission admin permanente ou modification de `PLAN_LIMITS`. Ne jamais donner la clé service au navigateur pour préparer ou déclencher la mutation.

T1/T5 livrent une frontière de provider locale maîtrisée pour les **quotes paper et historiques complets**, déterministes, datés correctement, USDT et compatibles avec la validation existante. Les fixtures doivent être explicitement étiquetées dans les preuves comme synthétiques. Conserver les vérifications de fraîcheur, provenance, couverture, NIYAMA et refus réseau hors loopback ; ne pas présenter ce test comme une preuve Binance réelle. Aucun changement de code produit/configuration partagé par T2 sans transfert T1.

T1 publie le nouveau SHA, les empreintes migrations/contrats/fixtures/config, la commande et le créneau ; T8 exécute seulement les compléments. Des preuves inchangées Auth/SQL ne doivent pas être rejouées simplement parce que cette matrice les référence.

### Compléments nécessaires à la chaîne réelle UI → HTTP → SQL

| ID | Scénario local à préparer/exécuter au créneau T1/T8 | Critère de succès |
| --- | --- | --- |
| SEC-P1 | Sous cookie A, ouvrir paper par UI puis rejouer directement le POST avec le même UUID et corps. Utiliser par exemple BTC/USDT, buy, quoteAmount100, stopLossPct1, takeProfitPct2, si la fixture de risques l'admet. | 201 puis200 avec même trade/reçu ; exactement un intent confirmé, un audit d'ouverture, un trade A/paper et une consommation du quota A. Compteurs/données B inchangés. UUID et contenu du reçu corrélés dans UI/API/SQL. |
| SEC-P2 | Avec cookie B, rejouer l'UUID utilisé par A ; puis tenter la fermeture de l'id A. Tester séparément le POST paper A avec un champ `user_id=B`, `execution_mode=real` ou des limites forgées. | Collision/refus sans reçu ni donnée personnelle A et sans effet A/B ; fermeture tierce refusée sans quote exploitable ni mutation. Corps paper enrichi400. Un code503/reconciliation est conforme au contrat actuel de fermeture : ne pas ouvrir les droits pour exiger artificiellement403. |
| SEC-P3 | Fermer sa propre position paper, répéter la fermeture, puis soumettre à la route close l'id d'une ligne réelle **synthétique préexistante** du même utilisateur, provisionnée seulement dans la DB jetable. | Fermeture paper unique, audit/P&L/frais cohérents et rejeu sans seconde charge. Ligne réelle inchangée ; aucun appel ordre exchange. Zéro besoin d'activer une route réelle. |
| SEC-P4 | Refus d'admission réel : quota atteint ou kill-switch actif via fixture serveur ; ensuite échec injecté de stockage/audit pendant une ouverture fraîche. Capturer les valeurs avant/après. | Pas de trade confirmé sur refus, limites inchangées ; sur échec transactionnel aucun ensemble partiel trade/intent/audit/quota, état inconnu conservé si la réponse ne permet pas de conclure. Erreur générique sans DSN, clé ou message brut. Ne pas créer un nouvel UUID pour masquer une réponse perdue. Réutiliser les scénarios SQL déjà verts si leur frontière n'a pas changé ; compléter seulement l'observation HTTP manquante. |
| SEC-B1 | Cookie A/free, corps backtest valide portant `user_id=B`, `plan=pro`, `role=super_admin`. Puis cookie B/pro avec ce même ajout. | A reste403 PLAN_REQUIRED avant accès historique/calcul. B peut simuler selon **son** profil ; aucun droit issu du corps. Ni user_id ni rôle de A ne se retrouvent dans la réponse B. Pas de traitement de champs inconnus comme une élévation. |
| SEC-B2 | Sous B/pro ordinaire, simulation positive UI/API avec histoire locale complète, paramètres identifiables ; comparer compteurs/tables avant/après. Préparer deux simulations entrelacées avec paramètres distincts si A est temporairement provisionné pro dans une variante jetable distincte. | Résultat200 validé/USDT/provenance de fixture explicitée ; identité des paramètres et résultats par requête, aucun trade/intent/audit d'exécution ajouté, aucun mélange entre appels. Pas de fausse courbe synthétique générée après erreur fournisseur. |
| SEC-B3 | Historique incomplet puis erreur profil/stockage avant simulation. Délivrer une réponse backtest tardive après le changement de compte lors du complément UI seulement, sans relancer toute la suite Auth. | Historique incomplet503/HISTORY_INCOMPLETE ; erreur profil503, aucun résultat valide, pas de200/valeurs zéro. Réponse de l'ancienne session ignorée et état privé remis à zéro. Conserver la limite WebKit/SW si son trajet natif n'est pas effectivement exercé. |
| SEC-C1 | Contrôle de frontière client sur le **nouveau SHA** et ses chunks produits par le build déjà nécessaire à T1. Utiliser uniquement un marqueur service synthétique distinct de l'anon, sans jamais afficher sa valeur. | Aucun marqueur service ni fabrique service dans les chunks client ; pas de requête browser privilégiée vers RPC paper/table. Si build/inputs strictement identiques et preuve existante suffisante, la réutiliser. Absence statique dans ce rapport ne vaut pas analyse des bundles. |

Les scénarios ci-dessus emploient des appels directs pour vérifier que l'UI n'est pas l'autorité. Les accès anonymes/expirés/révoqués, logout, règles SQL de base, quotas et NIYAMA déjà prouvés restent référencés : ne les relancer que si T1 modifie leur chaîne d'exécution. Sur nouveau handler modifié, ajouter seulement le refus d'auth ciblé nécessaire. Les journaux de recette peuvent garder les UUID synthétiques de corrélation ; pas les cookies, JWT, clés ou DSN.

## Remise et statut

- **T1** : peut utiliser cette matrice pour fournir les fixtures/droits de recette attendus par T8. Pas de demande de correction produit nouvelle démontrée ; pas d'ACK final ni d'autorisation de supprimer une restriction. Réexaminer uniquement les blobs modifiés entre c6d1764 et son prochain SHA.
- **T3** : lecture SQL favorable sur ce candidat ; demande de fixture/point d'injection et réutilisation des preuves, sans édition parallèle de migration. Tout changement de grants/RPC revient à T3.
- **T8** : les manques de parcours indiqués dans sa remise e3cae315 restent ouverts jusqu'à exécution des compléments au nouveau SHA ; les PASS Auth historiques ne sont pas répétés ici.
- **T2** : préparation livrée dans son dossier et handoff attribués, HEAD inchangé. Trois nouveaux artefacts d'audit non committés ; aucun changement produit. Transmission locale faite ; réception/ACK de T1 non observé.
