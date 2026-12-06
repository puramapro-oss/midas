# T1 — Nouveau token MetaApi : saisie et rotation préparées

**PASS préparation et contrôles locaux ; BLOCKED installation/qualification du nouveau token, car son dépôt privé n'a pas encore été effectué.**

Reprise du worktree T1 `midas/.worktrees/midas-t1-integration-20261012`, branche `codex/midas-t1-integration-20261012`, release produit **813580358398ad2aea348d655d3ad9e9401e8010**. Le lot T09 est clos séparément au commit `9438a7e` ; aucun de ses fichiers, ni ceux des autres terminaux, n'est modifié.

## État réel OVH

Contrôle SSH du 20 octobre 2026 à **11:31:17 UTC** :

- Coffre MIDAS production régulier, `root:root`, mode `0600`, token actif unique.
- Quatre services MIDAS applicatifs `running/healthy`, image `purama-midas:8135803…`, token de chaque conteneur identique au coffre.
- `LIVE_TRADING_ENABLED=false`, `MIDAS_D2_DECISION=A`, `NIYAMA_LIVE_EXECUTION=DENIED`.
- PostgreSQL : arrêt global `true`, deux consentements propriétaire `pending`, zéro intention et zéro position MIDAS.
- `/opt/purama/apps/midas/runtime/metaapi-token.secret` absent. Une seconde vérification de seule existence retourne encore 1 ; aucun secret lu par cette commande.

Preuve expurgée : `ovh-before.json`, générée par `inspect-ovh.py`. Ce dernier lit les valeurs uniquement dans le processus OVH et ne renvoie que des états, comparaisons booléennes et compteurs. Aucun appel fournisseur, ordre, mutation du coffre, redémarrage ou changement de consentement n'a été exécuté dans ce lot.

Les derniers refus MetaApi HTTP403 du token lecteur sont documentés dans le handoff du 17 octobre. Ils n'ont pas été rejoués inutilement et ne sont **pas attribués au nouveau token encore inconnu**.

## Saisie privée réutilisée

Le script existant a été relu et son `--self-test-metaapi` passe avec valeurs fictives. L'ancien installateur à deux secrets reste archivé et bloqué. Utiliser uniquement :

```sh
bash /Users/matissdornier/purama/.coord/handoffs/MIDAS-T1-20261012/configure-production-secrets-macos.sh --stage-metaapi
```

Exécuter dans un Terminal Mac ; coller le token dans la fenêtre macOS masquée, jamais dans Codex. Le script transmet par stdin SSH vers OVH, sans secret dans la ligne de commande, l'historique ou la sortie. Il dépose un seul candidat `0600`, refuse le symlink et l'écrasement d'un candidat différent, et conserve le coffre actif intact.

Le filtrage de portée exige le compte Vantage existant et les droits REST reader/writer avec les méthodes `calculateMargin` et `trade` prévues par le manifeste déjà vérifié. Le décodage des claims ne prouve pas la signature ; les lectures authentifiées et le calcul de marge doivent encore valider l'acceptation fournisseur. En cas de refus du script, fournir seulement son code d'erreur, sans le token.

## Outil de rotation livré et testé

`deploy/ovh/metaapi-token-maintenance.py` est un outil opérationnel séparé de l'application. Il n'est pas encore exécuté sur le nouveau token.

- Lecture bornée des fichiers privés sans symlink/hardlink, vérification des modes, des clés dupliquées et des garde-fous.
- Verrou exclusif local de rotation ; aucun changement de compte MetaApi, de région, de limite ou de secret tiers.
- Contrôle du token : forme JWT, algorithme attendu, expiration éventuelle, portée exacte au compte, rôles et méthodes REST. Aucune fabrication ou modification du JWT signé.
- Comparaison des identités terminales ancien/nouveau token ; compte réel MT4 Vantage, USD, trading autorisé par le compte et mode investisseur absent.
- Lecture des positions, ordres, spécifications et cotations de cinq instruments existants ; contrôle des minima notionnels, de la fraîcheur, des spreads, des limites effectives personnelles/serveur et des déclarations SL/TP.
- Un seul `POST /calculate-margin` par qualification, sans retry automatique ; aucun endpoint `/trade` possible dans cet outil. Le calcul reste un diagnostic, même si le minimum de l'instrument dépasse un plafond d'exécution.
- TLS normal obligatoire, redirections refusées, sorties expurgées, core dumps désactivés ; aucun header ou corps d'erreur fournisseur brut imprimé.
- Avant remplacement : sauvegarde du token actif dans un répertoire privé `runtime/metaapi-rotation-*` mode `0700`, ancien token `previous-token.secret` mode `0600`, reçu privé `0600`.
- Remplacement atomique de **la seule ligne `METAAPI_TOKEN`**, conservation de tous les autres octets, fsync et relecture. Changement concurrent du coffre/candidat refusé ; erreur après renommage récupérée quand le coffre correspond encore exactement à notre écriture.
- Retour arrière limité au token : refuse un autre compte/région ou un token actif remplacé depuis. Il préserve les autres paramètres courants. Il peut restaurer le coffre si les services sont arrêtés, en exigeant toujours leurs garde-fous et l'arrêt global.
- Aucun passage de `METAAPI_TRADING_PERMISSION_CONFIRMED` à true, aucune approbation financière, aucun redémarrage implicite.

Une empreinte interne du candidat est conservée dans le seul reçu privé OVH pour empêcher un rollback sur une rotation différente ; elle n'est pas publiée dans les preuves. Aucun véritable token, empreinte de token ou sauvegarde privée n'est présent dans ce commit.

## Tests

| Contrôle | Résultat | Preuve |
|---|---|---|
| Moteur d'exécution existant, transport MetaApi, marge, SL/TP, partiels, annulations, fermeture, réconciliation, frontières | **161 PASS**, 14 fichiers, 0 échec | `live-simulation.log`, Vitest Node 24.21.0 |
| Outil de rotation | **19 PASS** | `rotation-tests.log`, tokens fictifs, fichiers temporaires isolés, aucun réseau |
| Régressions ajoutées | Deux cas rollback puis deux cas atomicité/arithmetic reproduits en rouge et corrigés | `rotation-tests-red.log`, `rotation-atomic-red.log` ; ancien token fictif sauvegardé et restauré |
| Saisie masquée existante | **PASS fictif** | `--self-test-metaapi` : portée, méthodes, rôles, 0600, idempotence, refus d'écrasement/symlink |
| Syntaxe Python | **PASS** | AST des deux scripts et de l'inspection |
| GitNexus avant corrections de symboles | **LOW**, 1 appelant direct par fonction, zéro processus produit identifié | `impact-*.log`, index privé T1 uniquement |
| Politique et disque Mac | `POLICY_OK`, 34 Gio libres au départ | Pas de build, installation, nettoyage ou modification d'index partagé |

Les **180 tests automatisés distincts** sont locaux. Ils utilisent des transports, comptes et autorisations fictifs ; des flags autorisants dans une fixture n'affectent pas l'environnement OVH. Ils ne prouvent pas l'exécution réelle de SL/TP, une fermeture chez le broker ou une nouvelle permission fournisseur. La restauration du token est testée sur fichiers fictifs, pas exécutée sur le coffre production.

`detect-changes` avant commit : delta **LOW**, 59 symboles, zéro processus affecté identifié. Comparaison historique avec `main` : **CRITICAL**, 2 170 fichiers, 12 036 symboles, 423 processus ; avertissement communiqué, aucune fusion globale. Les seuls journaux de ce lot ont eu leurs espaces terminaux normalisés pour `git diff --check`. Les preuves historiques et le script de saisie existant sont inchangés.

## Reprise exacte après dépôt

1. Vérifier le candidat sans afficher sa valeur, puis les réservations et garde-fous. La présence du dépôt est le seul élément humain actuellement attendu.
2. Exécuter l'outil avec `--install` depuis OVH via stdin SSH, avec les tests ci-dessus préalablement PASS. L'outil vérifie le fournisseur puis sauvegarde/remplace le token dans la même opération. Tout refus d'identité/permission/marge bloque le remplacement.
3. Recréer uniquement `app`, `watchdog`, `live-worker`, `analysis-worker` avec le Compose de la release active et `--no-build --no-deps`. Vérifier les images, la concordance token/coffre, les garde-fous et les identifiants des conteneurs tiers. Aucun build ou démarrage d'une autre application.
4. Exécuter le préflight actif, vérifier santé/HTTPS, SQL et lectures. Les contre-tests locaux déjà réussis ne sont pas à rejouer sans nouveau delta.
5. Si chargement, santé ou préflight échoue : utiliser `--rollback /opt/purama/apps/midas/runtime/metaapi-rotation-…` avec le répertoire **réel retourné par l'installation**, puis recharger les mêmes quatre services et revérifier. Ne pas restaurer un ancien dump PostgreSQL ni une ancienne configuration complète.

Commande agent préparée, à exécuter seulement après dépôt constaté et présentation de son effet :

```sh
ssh -o BatchMode=yes -o ConnectTimeout=10 purama-ovh 'python3 - --install' < deploy/ovh/metaapi-token-maintenance.py
```

Le coffre doit conserver le candidat privé jusqu'à la fin de la vérification ; aucun fichier de secret n'est supprimé automatiquement par ce lot. Le répertoire de rollback est créé lors de l'installation, pas inventé ici.

## Verdict et activation ultérieure

- **PASS** : état des services/protections contrôlé, saisie sécurisée testée, outil et rollback fictif testés, simulation du moteur PASS.
- **FAIL** : aucun échec restant dans les tests de ce lot. Les limites techniques historiques du produit ne sont pas réputées résolues.
- **BLOCKED** : nouveau token absent du canal privé ; identité/droits effectifs, calcul de marge réel, cotations et SL/TP déclarés du nouveau token, installation, rechargement et préflight après rotation non exécutés.

Avant toute activation financière, il restera à qualifier l'instrument avec les limites approuvées et ses protections, appliquer la procédure légitime de `deploy/ovh/FINANCIAL-APPROVAL.md` aux consentements existants, puis obtenir l'autorisation distincte du compte, marché, sens, montant et politique du premier test. Le succès de `calculateMargin` ne remplace ni ces approbations ni une preuve d'exécution réelle. LIVE=false, D2A/NIYAMA et l'arrêt global restent actifs.

Sources fournisseur relues pour ce lot : [calcul de marge](https://metaapi.cloud/docs/client/restApi/api/calculateMargin/), [authentification](https://metaapi.cloud/docs/client/restApi/auth/), [spécifications et distances SL/TP](https://metaapi.cloud/docs/client/models/metatraderSymbolSpecification/), [commandes de trading documentées, non appelées](https://metaapi.cloud/docs/client/models/metatraderTrade/).
