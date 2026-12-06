# Parcours MT4/MT5 démo distinct — préparation T1, 26 octobre 2026

Ce parcours n'autorise aucun ordre réel. Aucune commande d'ordre n'est exécutée
par les outils de préparation. Les flags et arrêts de production restent actifs.
Le staging existant cible le compte réel : **il ne constitue pas un compte démo**.

## Accès préalable

Le titulaire ouvre Vantage → comptes de trading et MetaApi → MetaTrader accounts.
Il désigne un compte MT4 explicitement démo existant, et vérifie son serveur,
son login et sa propriété. Ne pas créer un doublon ou acheter un accès si un
compte existant convient ; un éventuel coût ou nouvel abonnement exige une décision.

Le compte MetaApi et son accès doivent être distincts du compte réel. Réutiliser
un accès démo existant autorisé ; ne pas étendre la portée du token production.
L'accès minimal de qualification exige les lectures compte/positions/ordres/
historique/spécifications/prix et les méthodes calculateMargin/trade sur ce seul
compte, sans administration globale. Les droits déclarés sont confrontés à une
lecture fournisseur authentifiée.

Une configuration privée de qualification est prévue dans
`/opt/purama/apps/midas/runtime/metaapi-demo.env` (root0600, répertoire privé).
Elle n'est pas créée par ce lot. Si un coffre démo canonique existe déjà, faire
confirmer son emplacement et réutiliser son canal sécurisé avant tout nouveau dépôt.
Noms nécessaires uniquement :

- `METAAPI_DEMO_ACCOUNT_ID`
- `METAAPI_DEMO_REGION`
- `METAAPI_DEMO_TOKEN`
- `METAAPI_DEMO_LOGIN`
- `METAAPI_DEMO_SERVER`
- `METAAPI_DEMO_PLATFORM` (`mt4` ou `mt5`, valeur explicite et vérifiée)

Aucune valeur dans Codex, argv, historique, logs, Git ou environnement de production.
Aucun fallback vers `METAAPI_TOKEN`, le staging, une connexion client ou le propriétaire.

## Contrôle d'identité sans ordres

L'outil `metaapi-demo-preflight.py` réutilise le validateur de token et le lecteur
HTTPS de `metaapi-token-maintenance.py`. Depuis une copie vérifiée de ces deux
fichiers sur OVH, `python3 -B metaapi-demo-preflight.py` effectue seulement trois GET
sur le **compte démo** : compte, positions, ordres.

Il refuse un même identifiant/token que la production, une portée étrangère,
une identité serveur/login divergente, un mode investisseur ou inconnu et tout
compte contenant déjà des ordres/positions. Il ne ferme ni ne supprime rien.
Le type renvoyé doit être exactement `ACCOUNT_TRADE_MODE_DEMO` et la plateforme
doit correspondre exactement à `METAAPI_DEMO_PLATFORM` (`mt4` ou `mt5`) ; un nom
de serveur contenant « demo » ne suffit pas. Une qualification MT5 démo ne
qualifie pas le compte MT4 réel : identités, tickets, règles et preuves restent
séparés.
Source : [modèle de compte MetaApi](https://metaapi.cloud/docs/client/models/metatraderAccountInformation/).

Un PASS signifie **identité et séparation seulement**, pas marge, marché, ordre
ou SL/TP qualifié. Le script ne contient aucun appel `/trade`.

## Qualification progressive, après accès démo vérifié

Utiliser un environnement éphémère MIDAS séparé, sans route publique, cron
autonome, base de production ni token réel. Journal et files propres à cette
qualification ; même code d'admission, risque et adaptateur que le candidat.
Ne pas activer le moteur de production pour obtenir un résultat démo.

| Étape | Preuve requise et condition d'arrêt |
| --- | --- |
| Identité et séparation | PASS du contrôle précédent, vérifié immédiatement avant la session ; arrêter sur toute dérive de compte |
| Marché et marge | Spécifications démo actuelles, min/step/tick, devise, frais connus, BUY/SELL margin ; quote ≤5s, spread ≤25bps, aucun minimum inventé |
| Risque | Conserver notionnel100USD, exposition500USD, perte25USD/j, positions3, levier1, slippage20bps ; exigences plus strictes du compte prévalent |
| SL/TP avant ouverture | Mode/type permis, SL et TP supportés, côté/prix/grille/distance ; toute donnée absente refuse l'ouverture |
| Ouverture protégée | Une opération démo bornée, SL/TP inclus, reçu exact puis lecture de position confirmant les deux protections ; aucune réussite déduite du seul HTTP200 |
| Annulation/limite | Uniquement ticket de cette qualification ; relire le remplissage concurrent, aucun cancel global |
| Fermeture/réduction | Identifiant exact de la position démo, sens réduisant, volume restant et min/step ; ne pas fabriquer de partiel inférieur au minimum |
| Déclenchement SL/TP | Capturer position, ordre enfant/historique et frais ; attendre les conditions de marché, sans prétendre garantir le prix ou simuler un déclenchement réel |
| Pannes et doublons | Couper uniquement le transport du harnais ; même clé durable, réconciliation avant toute resoumission, statut unknown maintenu si doute |
| Reprise et arrêt | Redémarrer seulement le harnais, journal conservé ; arrêt bloque toute nouvelle ouverture, aucune liquidation réelle |
| Fin | Relire positions/ordres et journal démo, traiter seulement les tickets du run, vérifier production strictement inchangée |

SL/TP absents après une ouverture : arrêter immédiatement toute nouvelle ouverture,
réconcilier et demander une fermeture démo réduisant l'exposition via le même
contrôle d'identité. Si le fournisseur est indisponible, conserver l'incertitude et
alerter ; ne pas déclarer la position fermée.

Les contraintes de stop/freeze viennent de la
[spécification MetaApi](https://metaapi.cloud/docs/client/models/metatraderSymbolSpecification/).
Les commandes disponibles sont documentées par le
[contrat de trade](https://metaapi.cloud/docs/client/models/metatraderTrade/).
Leur disponibilité ne prouve pas leur qualification sur ce compte.

Un partiel impossible à provoquer ou un stop non déclenché reste NON TESTÉ.
Il n'est pas remplacé par un PASS de simulation. Une réussite démo ne vaut ni
qualification de liquidité réelle, ni mandat financier, ni autorisation d'activation.

## État de ce lot

Préparation et tests isolés disponibles ; aucun compte démo configuré accessible
n'a été confirmé, aucun ordre démo ou réel envoyé. Aucun nouveau service lancé.
Les huit validations isolées SL/TP utilisent une trace de spécification historique
et des transports fictifs ; les249tests du lot précédent restent des preuves locales.
