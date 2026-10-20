# T1 — contrôles après déploiement FINAL16, 20 octobre 2026

**Résultat : corrections T1 locales PASS ; qualification du trading BLOCKED.**
Aucun ordre réel ou démo, aucune mutation OVH pendant ce lot, aucune clé créée
ou remplacée, aucun consentement approuvé. Les valeurs financières restent
inchangées. Les résultats simulés ne démontrent pas une exécution fournisseur.

## Reprise exacte et périmètre

- Worktree : `midas/.worktrees/midas-t1-integration-20261012`, branche
  `codex/midas-t1-integration-20261012`.
- Preuves précédentes : `2ba514da16044c37737e2fa6aee50afba87fa308`.
  Les **33 empreintes** ont été vérifiées ; pas de rejeu du déploiement, du
  préflight ou des suites invariantes. Voir `recovery.json`.
- Produit OVH inchangé : `f630067fcbf7a4e51aa8a111da992094e26216e5`,
  image `sha256:a348a758059fd5825c6bc58ca87981372a515cd29b74afb04ceb710f0c1ca91f`.
- Correctifs locaux : **`fdbb2a32644e2cbca8608fee3edaad4bade4b8c1`**,
  non déployés. Leur build local utilise une configuration publique synthétique ;
  cet artefact ne doit pas être déployé.
- L'ACK FINAL16 antérieur couvre exclusivement f630067, quatre services et sa
  migration. Il n'autorise pas une autre image. Une nouvelle demande précise est
  déposée au coordinateur ; aucun accord supplémentaire n'est présumé.
- LOCKS et réservations relus. Aucun fichier des worktrees IAO, SMARANA, MIDAS
  T06/T07/T08, ni autre application modifié. Pas de fusion, DNS ou Vercel.

## Matrice des preuves

| Point | Résultat | Preuve et limite |
| --- | --- | --- |
| Déploiement FINAL16, HTTPS, REST/RPC | PASS acquis | Rapport `../midas-t1-coordinated-deploy-20261020/README.md` et 33 empreintes ; préflight 61 PASS, TLS vérifié, endpoints 200. Non rejoués |
| État OVH après déploiement | PASS borné | `runtime-current.json`, 16:19:38 UTC : quatre healthy, zéro redémarrage, 7 245 656 064 octets libres |
| MetaApi identité et marge | PASS acquis, lecture seulement | Audit de déploiement : compte Vantage existant, BUY/SELL margin HTTP200 ; nouveau token chargé, aucune raison de redemander une clé |
| Cotation admissible | PASS historique seulement | ETHUSD dans le relevé précédent ; pas une cotation courante ni une permission d'ordre |
| Intégrité de l'historique MetaApi | PASS local, non déployé | 17 nouvelles régressions, reçus ambigus refusés, coûts inconnus non transformés en zéro, doublons traités |
| Reprise transport → adaptateur → moteur | PASS simulé | `isolated-history-recovery.log` : historique incomplet → unknown → réconciliation complète, une seule soumission fictive, aucun fetch réel |
| SL/TP MetaApi effectifs | BLOCKED | Validations isolées et code SL/TP déjà déployés ; absence de compte MT4 démo distinct accessible, aucun déclenchement fournisseur observé |
| Kraken protection | BLOCKED | Dry-runs séparés SL ou TP acquis ; double protection atomique non démontrée, garde `KRAKEN_ATOMIC_PROTECTION_UNAVAILABLE` conservée |
| CoinMarketCal | FAIL fournisseur / BLOCKED calendrier | `calendar-mac.json` : GET V2/usage 403 ForbiddenException ; `calendar-ovh.json` : variable absente du coffre production |
| Temporalité calendrier | PASS local, non déployé | 5 nouvelles régressions : événement passé ou après la fenêtre ne devient plus imminent par arrondi |
| Six agents | PASS de structure, BLOCKED qualification complète | Trois cycles réels HOLD ; quatre observations admises, calendrier indisponible, risque indépendant. Inférence non vérifiée |
| IAO/SMARANA | BLOCKED propriétaire | `canonical-dependencies.json` : paquet consommé inchangé ; aucune nouvelle livraison intégrée prouvée |
| Watchdog actuel | PASS borné | Quatre dernières observations healthy, aucune erreur fatale dans les logs bornés ; environ 38 minutes depuis le déploiement, pas 24 heures |
| Nouveau module supervision T06 | FAIL local, non déployé | 2 PASS / 2 FAIL : fraîcheur future et classification financière absente ; demandes envoyées au propriétaire |
| Consentements et RPC | PASS de conservation / BLOCKED approbation | Deux pending non révoqués, aucune référence/date d'approbation, RPC restrictif service_role seul ; aucune écriture |
| Sauvegarde et rollback | PASS acquis, non exécuté | Sauvegarde chiffrée 20261020T151812Z + copie hors OVH vérifiées précédemment ; rollback 8135803 disponible |
| Endurance et sinistre réel | BLOCKED / NON TESTÉ | Ni endurance 24 h, ni arrêt partagé, ni restauration de production lancés par ce lot |

## CoinMarketCal : cause démontrée et limite du diagnostic

Un seul GET borné à `https://api.coinmarketcal.com/v2/usage`, à 16:15:59 UTC
depuis le Mac, avec l'identifiant existant du coffre maître. TLS vérifié,
redirections refusées, en-tête `x-api-key`, sans espace/retour ligne/quotage
parasite. Réponse 403 en 211 ms, JSON `Forbidden`, en-tête
`x-amzn-ErrorType: ForbiddenException`, sans challenge Cloudflare ni champ
`error` V2. Ni valeur de clé ni corps arbitraire conservé.

La clé n'a pas le préfixe documenté pour V2. **Cela suggère une incompatibilité
de version, sans prouver que la clé est révoquée ou invalide**. La réponse de
passerelle ne distingue pas une clé ancienne, une restriction d'accès/IP ou un
problème d'habilitation. Aucune de ces sous-causes n'est déclarée certaine.
Les contrôles de format ne démontrent aucun défaut local à corriger.

À 16:16:01 UTC, le coffre MIDAS OVH contient zéro variable
`COINMARKETCAL_API_KEY` : aucun appel fournisseur n'a été lancé depuis OVH.
Le connecteur MIDAS reste explicitement `retired_endpoint`. Le 403 est donc
celui du diagnostic de l'accès existant, pas celui d'un appel calendrier émis
par le worker de production. Ne pas recopier une clé refusée pour masquer
l'absence de configuration.

Le titulaire doit vérifier **l'accès V2 existant** dans CoinMarketCal →
Developer → API keys, ses restrictions et son habilitation. Si le portail
confirme l'accès mais le refuse encore, le support doit expliquer ce 403 à
partir de l'endpoint et de l'heure, sans envoyer le secret dans Codex.
Après accès valide seulement : réutiliser le canal privé, adapter et qualifier
le contrat V2 réel (enveloppe `data`, pagination, identifiants, dates estimées
et droits de données). Cette adaptation n'est pas déclarée terminée ici.

Sources consultées : [authentification](https://coinmarketcal.com/developer/docs/authentication),
[erreurs](https://coinmarketcal.com/developer/docs/errors),
[migration V1/V2](https://coinmarketcal.com/developer/docs/migration-v1),
[événements](https://coinmarketcal.com/developer/docs/events).

## Défauts T1 corrigés

1. `createMetaApiTradeTransport.readOrder` : l'ancien agrégateur interprétait
   l'absence de commission/swap comme zéro, comptait plusieurs fois un deal
   dupliqué et acceptait des preuves d'identité/coûts incohérentes. Désormais :
   identité ordre/position contrôlée, valeurs numériques finies obligatoires,
   doublons identiques comptés une fois, contradictions et débordements refusés.
   Une annulation explicitement sans exécution n'invente pas de position.
   Une lecture incomplète reste inconnue et conserve l'identité de reprise.
   Des coûts optionnels absents pourront donc bloquer la confirmation : c'est
   une incertitude conservée, pas une preuve de frais nuls.
2. `assessEventImpact` : le bornage à zéro des dates passées et l'arrondi inférieur
   des dates futures incluaient des événements hors fenêtre. Les bornes sont
   maintenant respectées, sans changer la stratégie ou activer la source.
3. Documentation financière actualisée : la migration restrictive appliquée
   n'est plus présentée comme encore à déployer. La décision humaine reste
   nécessaire ; aucune procédure d'approbation automatique ajoutée.

Référence fournisseur pour les preuves de coûts et d'identité :
[MetaTrader deal](https://metaapi.cloud/docs/client/models/metatraderDeal/),
[MetaTrader order](https://metaapi.cloud/docs/client/models/metatraderOrder/).

GitNexus avant édition : transport HIGH (deux appelants directs, huit symboles
amont, deux routes), calendrier CRITICAL (deux appelants, neuf symboles,
huit processus). Avertissement donné avant modification. La méthode dynamique
readOrder n'a pas de graphe propre exhaustif ; revue des consommateurs ajoutée.
L'index privé avait une erreur FTS ; reconstruction complète réussie, sans
modifier les dépôts partagés. `product-detect-changes.json` a été vérifié avant
le commit : six fichiers attendus, deux fonctions produit et leurs tests/docs.
Les compteurs de processus de l'index ne constituent pas une couverture complète.
Le contrôle précommit documentaire est LOW, sans processus produit supplémentaire.
La comparaison demandée avec `main` couvre tout l'historique de la branche :
2 444 fichiers, 12 686 symboles, 423 processus, risque CRITICAL et listing tronqué
(`main-comparison.json`). Ce résultat a été signalé ; il ne certifie pas cette
divergence historique. Le diff produit entre f630067 et fdbb2a3 contient
uniquement les deux fichiers corrigés et leurs deux nouveaux fichiers de tests.
Aucune fusion avec main ni correction des composants hors périmètre effectuée.

## Tests exécutés, sans double comptage

| Suite | Résultat |
| --- | --- |
| Vitest ciblé Node 24.21.0, sept fichiers | 91 PASS |
| Agent calendrier node:test Node 24.21.0 | 5 PASS |
| Intégration isolée historique → moteur | 1 PASS |
| Contrats module T06 réservé, import du blob vérifié | 2 PASS / 2 FAIL |
| TypeScript, ESLint produit + nouveaux harnais | PASS |
| Build Next.js Webpack, Node 24.21.0, sémaphore partagé | PASS local ; configuration synthétique non déployable |

**97 tests T1 PASS ; 99 PASS / 2 FAIL au total sur 101 cas distincts.**
Les 23 nouveaux tests T1 comprennent 17 historiques, 5 temporels et une reprise
intégrée. La première reproduction avant correction échouait sur 19 cas parmi
20 ; deux cas supplémentaires ont ensuite été ajoutés. Les exécutions initiales
sous Node 26 sont conservées comme traces, pas additionnées aux 97 PASS.
Les 293 tests et 11 contrats précédemment validés ne sont pas rejoués/ajoutés.

La nouvelle intégration utilise les vrais transport, adaptateur, moteur et
contrôle de risque, avec fetch injecté entièrement synthétique et journal en
mémoire. Le fetch global interdit toute sortie ; zéro appel réseau vérifié.
Les arguments d'autorisation sont des fixtures, sans mutation de process.env
ou de configuration réelle. Une seule soumission fictive, puis réconciliation
et replay sans nouveau transport. Cela ne valide ni PostgreSQL durable, ni
la liquidité, ni le déclenchement d'un stop, ni un ordre fournisseur.

Rejouer seulement si le candidat ou un contrat change :

```sh
NODE24=/private/tmp/midas-t1-node24-20261012.NRxe8k/node-v24.21.0-darwin-arm64/bin/node
"$NODE24" node_modules/vitest/vitest.mjs run --config audits/midas-t1-postdeploy-blockers-20261020/vitest.config.mts
"$NODE24" --test audits/midas-t1-postdeploy-blockers-20261020/supervision-contract.test.mjs
```

La deuxième commande reproduit volontairement les deux défauts du commit T06
épinglé ; elle refuse un blob différent avant import. Aucune commande financière.

## Protections et consentements

- `LIVE_TRADING_ENABLED=false`, D2=A, NIYAMA=DENIED, arrêt global=true.
  Arrêts personnels inchangés depuis la sauvegarde : Kraken=false,
  MetaApi=true. Ne pas prétendre que tous les arrêts individuels sont actifs.
  Le blocage global et les autres gardes restent applicables.
- Trois acceptations légales ; zéro intention et zéro position en base.
- Kraken : consentement `2026-10-17T07:04:21.042544Z`, pending.
- MetaApi : consentement `2026-10-17T07:04:31.702552Z`, pending.
- Non révoqués, `approved_at=null`, référence absente. Le RPC déployé vérifie
  la demande existante atomiquement et impose service_role ; il n'a pas été appelé.
- Le rôle super-administrateur et une clé service_role ne constituent pas un
  mandat financier. La décision D2 appartient à Tissma selon le registre ; un
  approbateur financier par compte et sa décision vérifiable restent à désigner.
  Voir [procédure existante actualisée](../../deploy/ovh/FINANCIAL-APPROVAL.md).

Kraken OTO documente une fermeture conditionnelle par exécution ; il ne prouve
pas une paire SL/TP atomique pour le compte Spot. Un stop natif et un TP logiciel
comporteraient des risques résiduels de course lors de fermeture/annulation ;
aucune telle architecture n'est acceptée ou activée dans ce lot.
[Documentation Kraken](https://docs.kraken.com/exchange/api-reference/spot-websocket-v2/add_order).

MetaApi : le token actuel n'est plus bloqué par le calculateMargin 403 historique.
`METAAPI_TRADING_PERMISSION_CONFIRMED` reste UNSET ; les droits déclarés reader/
writer/margin/trade ne remplacent pas les essais de mutation en démo.
Le compte démo est absent du chemin privé prévu, et aucun nom de configuration
démo n'a été trouvé dans le coffre maître examiné. Ne pas utiliser le staging,
qui cible le compte réel. Procédure prête :
[qualification démo distincte](../../deploy/ovh/METAAPI-DEMO-QUALIFICATION.md).

## Dépendances réservées et interventions nécessaires

| Responsable | Action précise | Preuve / état |
| --- | --- | --- |
| Titulaire CoinMarketCal / support | Vérifier accès V2 existant et expliquer le refus ; aucun secret dans Codex | 403 passerelle, clé absente d'OVH ; BLOCKED |
| Titulaire Vantage / MetaApi | Désigner un MT4 démo existant distinct ; déposer par canal privé les paramètres documentés, sans créer de doublon | Configuration démo absente ; BLOCKED |
| MIDAS T06 supervision | Refuser les timestamps futurs ; exiger `financial === false` pour un plan non financier ; fournir commit et contrats corrigés | 2 FAIL reproductibles ; demande déposée, ACK non présumé |
| FINAL16 T03 IAO/KARTA et T04 SMARANA | Fournir artefact canonique intégré, endpoint autorisé, identité/budgets, consentement/révocation mémoire, annulation et preuve de fin | Aucune nouvelle livraison intégrée ; trois cycles HOLD ; BLOCKED |
| FINAL16 T01 / T08 infrastructure | Coordonner nouveau candidat fdbb2a3, capacité de build >=8 Gio selon gate existant, sauvegarde fraîche et fenêtre quatre MIDAS | Ancien ACK non réutilisable ; aucune nouvelle image OVH construite ; BLOCKED |
| Responsable financier mandaté | Après qualification, décision distincte par compte avec vraie référence et périmètre ; pas de conversion automatique pending | Mandat/décision absents ; BLOCKED |

T07 interface et T08 clients conservent leurs réservations et demandes précédentes ;
aucune qualification globale clients/Stripe n'est déduite de ce lot.
Les deux défauts T06 concernent un module local **non déployé** : timestamps
futurs classés fresh, tâche sans classification financière reclassée non
financière. Aucun exécuteur de récupération n'a été appelé.
Voir copie de la demande dans `coordination-t06.md`.

## Plan de reprise et retour arrière

1. Réception des réponses propriétaires, sans fusion présumée ni nouvel audit
   invariant. Rejouer uniquement les contrats affectés.
2. Pour fdbb2a3, image de production à construire avec configuration prévue
   après contrôle d'espace, sauvegarde fraîche et ACK explicite. Garder les
   quatre services seuls, sans dépendances ni activation financière.
3. Le rollback de ce prochain correctif sera **f630067 actuellement sain**,
   sans revenir sur la rotation du token ou la migration restrictive.
   L'ancienne image 8135803 demeure une preuve du rollback précédent, pas une
   instruction de dégrader automatiquement la protection SQL.
4. Environnement démo séparé et identité démontrée, puis ouverture protégée,
   lecture des deux protections, modification, annulation, fermeture, panne,
   doublons et reprise. Tout cas non provoqué reste NON TESTÉ.
5. Qualification Kraken et décisions financières réelles avant toute activation.
   Une autorisation spécifique du premier ordre/politique reste requise.

Aucun coût, abonnement, service, achat ou ressource IA supplémentaire créé.
Les coûts réels d'exploitation et une disponibilité 24/7 ne sont pas mesurés
par ce lot. Aucune promesse de gains, de précision parfaite ou de risque nul.
