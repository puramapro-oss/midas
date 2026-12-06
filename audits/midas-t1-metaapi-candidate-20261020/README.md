# T1 — nouveau token MetaApi : qualification réelle sans ordre

Contrôle fournisseur : **2026-10-20 à 12:29:21 UTC**.
Base outils : `c593a6a9b23ee12543f80b4e37be2d8f78764f26`.
Produit OVH inchangé : `813580358398ad2aea348d655d3ad9e9401e8010`.

## PASS vérifiés

- Nouveau token déposé dans `/opt/purama/apps/midas/runtime/metaapi-token.secret`,
  root:root/0600, distinct de celui du coffre actif `runtime/.env`.
  **Déposé ne signifie pas activé** : les quatre services utilisent encore l'ancien.
- Comparaison interne avec le coffre staging : candidat distinct, séparation conservée.
- Claims limités au compte existant, REST reader/writer, permissions
  `calculateMargin` et `trade` couvertes par les méthodes avec jokers.
  Le validateur corrigé est utilisé ; aucune valeur de secret ni claim brut retourné.
- Authentification réelle du nouveau token : `/account-information` HTTP200.
  Même login que l'ancien token, identité MT4/VantageMarkets-Live 6 conforme,
  compte réel USD, `tradeAllowed=true`, `investorMode=false`.
  Login, identifiant de compte et soldes ne figurent pas dans les preuves.
- Ancien token encore accepté en lecture HTTP200 : retour arrière fournisseur
  encore possible au moment du contrôle. Aucun token révoqué.
- Positions et ordres HTTP200 ; spécifications et prix des cinq instruments HTTP200.
- **`POST /calculate-margin` HTTP200**, résultat numérique valide, marge libre
  suffisante pour le calcul diagnostique. Entrée : EURUSD, BUY, 0,01 lot, prix1,12255.
  Ce calcul ne constitue pas un ordre et ne rend pas cette taille admissible.
- Les cinq spécifications déclarent ordres marché, mode de trading complet,
  SL et TP supportés ; distance minimale déclarée0.
- 15 sondes fournisseur HTTP200 dans la tentative tracée ; latences284–929ms.
  Ces quinze sondes constituent un contrôle ponctuel, pas une preuve d'endurance.
- Coffre actif et candidat inchangés pendant la qualification ; zéro service
  recréé, zéro appel `/trade`. LIVE=false, D2A=A, NIYAMA=DENIED et arrêt global actif.

## FAIL / incident observé

La première invocation du qualificateur s'est arrêtée avec `TimeoutError`.
Elle n'avait pas de suivi par endpoint : impossible d'attribuer ce premier délai
à un endpoint précis après coup. Aucun HTTP403 n'a été établi dans cette tentative.

Une seconde tentative instrumentée a contrôlé séparément ancien/nouveau token,
lectures et marge :15/15 HTTP200. Le délai initial n'a pas été reproduit. Aucun
timeout augmenté, retry illimité, bypass TLS ou permission contournée.
Preuves : `provider-qualification.json`, puis `provider-trace.jsonl`.

## BLOCKED — admission financière

Mesures ponctuelles à la réception des réponses ; elles ne sont pas des prix
garantis pour une décision future. Les limites effectives sont le minimum des
plafonds serveur et des réglages du propriétaire.

| Instrument | Notionnel minimum USD | Spread, points de base | Âge du prix | Blocages observés |
| --- | ---: | ---: | ---: | --- |
| EURUSD | 1122,55 | 1,25 | 3,89s | Minimum au-dessus du plafond100USD |
| LTCUSD | 59,30 | 171,78 | 0,22s | Spread>25bps ; demi-spread>slippage20bps |
| ADAUSD | 22,07 | 294,25 | 0,78s | Spread>25bps ; demi-spread>slippage20bps |
| XLMUSD | 17,77 | 147,39 | 16,48s | Prix>5s ; spread>25bps ; demi-spread>20bps |
| BCHUSD | 27,60 | 122,47 | 0,57s | Spread>25bps ; demi-spread>slippage20bps |

Aucun des **cinq instruments examinés** ne passe tous ces contrôles.
Cela ne prouve pas que tous les instruments du fournisseur sont inadmissibles.
La moitié du spread est l'estimation conservatrice déjà utilisée dans cette
revue ; ce n'est pas une mesure de slippage d'exécution.

L'ancienne panne de permission `calculateMargin` est résolue pour le nouveau token.
Les contraintes de taille, spread et fraîcheur sont distinctes de ses permissions.
Ne relever aucun plafond et ne désactiver aucun contrôle pour obtenir un PASS.

## Limites des preuves SL/TP et trading

Les spécifications réelles annoncent SL/TP. **Aucun placement, modification,
annulation ni déclenchement de stop réel n'a été envoyé.** La permission `/trade`
est déclarée dans le token mais son usage réel n'a pas été éprouvé.
Le calcul de marge et les lectures ne certifient pas une exécution réelle,
une protection atomique, un stop garanti ou une absence de slippage.

Les simulations du moteur, SL/TP, annulations, partiels, reprise et protections
du lot précédent restent référencées, sans les recompter comme de nouveaux tests :
`audits/midas-t1-metaapi-rotation-20261020/live-simulation.log` (161tests).
Les19tests de rotation/rollback et25tests du dépôt sont également réutilisés.
Les sources produit et les helpers de rotation n'ont pas changé dans ce lot.

## Rotation conditionnelle et retour arrière

**La condition utilisateur « si tous les tests réussissent » n'est pas satisfaite
pour l'ensemble des contrôles demandés. Aucun remplacement du coffre, aucune
sauvegarde de rotation supplémentaire et aucun redémarrage n'ont été réalisés.**
L'ancien token reste intact et fonctionnel ; le nouveau candidat privé est conservé.

La procédure opérationnelle existante est prête et testée sur fixtures. Avant
une future rotation :

1. Qualifier un instrument autorisé avec données fraîches, minimum compatible,
   spread/slippage admissibles et protections requises, sans élargir les plafonds.
2. Revérifier protections, identité/permissions du candidat et état inchangé du
   coffre ; garder LIVE=false, D2A=A, NIYAMA=DENIED et arrêt global actif.
3. Depuis ce worktree, uniquement après satisfaction des prérequis :

   ```sh
   ssh -o BatchMode=yes -o ConnectTimeout=10 purama-ovh 'python3 - --install' \
     < deploy/ovh/metaapi-token-maintenance.py
   ```

   Le helper requalifie le candidat, crée un répertoire privé0700
   `runtime/metaapi-rotation-*`, y sauvegarde l'ancien token0600 et le reçu privé,
   puis remplace uniquement `METAAPI_TOKEN` de manière atomique.
   Son autorisation technique de remplacement ne constitue pas une admission
   financière ; les critères de marché ci-dessus doivent être contrôlés séparément.
4. Conserver le **chemin exact retourné**, sans inventer une référence de sauvegarde.
   Recréer uniquement les quatre services MIDAS avec leur image actuelle :
   application, watchdog, live-worker, analysis-worker. PostgreSQL, Supabase,
   staging et applications tierces restent intacts.
5. Vérifier secrets chargés=coffre par comparaison interne, santé, protections,
   préflight et accès HTTPS. À ce stade le trading reste désactivé.
6. Si un contrôle postrotation échoue : invoquer le même helper avec `--rollback`
   et le chemin réel de sauvegarde, puis recharger ces mêmes quatre services.
   Le helper vérifie compte, région et candidat actif avant de restaurer seulement
   l'ancien token. Ne restaurer ni dump PostgreSQL ni ancienne configuration complète.

Les19tests existants couvrent sauvegarde, fichiers privés, remplacement exact,
concurrence, rollback ciblé, ancien compte, erreur après rename et services arrêtés.
Ils ne remplacent pas une vérification de rollback réel après une future rotation.

## Actions restantes

- **Aucune nouvelle clé, ressaisie de secret ou correction MetaApi demandée.**
  L'authentification et le calcul de marge du candidat sont prouvés.
- Qualification technique d'un instrument admissible et fraîcheur continue ;
  l'observation présente ne justifie pas une augmentation des limites.
- Rotation conditionnelle puis préflight ; aucune intervention humaine ordinaire
  n'est nécessaire pour ces opérations techniques déjà autorisées.
- Avant tout trading réel : approbation financière légitime des deux consentements
  encore pending et autorisation distincte des paramètres du premier test ou de la
  politique d'exécution. Aucun passage automatique pending→approved.

## Preuves

- `ovh-before.json` : présence, droits de fichier, séparation candidat/actif, services,
  protections, deux consentements pending et zéro intention/position MIDAS.
- `stage-diagnostic.json` : tous les critères de dépôt PASS, wildcard reconnu.
- `provider-qualification.json` : premier timeout, sans détails sensibles.
- `qualify-traced.py` : diagnostic lu en mémoire sur OVH avec le helper existant.
- `provider-trace.jsonl` : statuts/latences, comparaison d'identité, cotations,
  spécifications, marge et absence de mutation. Aucun token ni empreinte de token.

Ce lot ne modifie aucun code produit, clé, plafond, consentement, service, DNS,
Vercel ou fichier réservé à un autre terminal.

## Clôture du contrôle

À12:34:11UTC : quatre services toujours sains sur8135803, ancien token chargé=coffre, candidat privé distinct, LIVEfalse et gardes conservés ; arrêt globaltrue, deuxconsentements pending, zéro intention/position MIDAS (`ovh-after.json`). Aucun remplacement ou sauvegarde supplémentaire de token, aucun service redémarré.

GitNexus privé reconstruit en mode complet avant revue : impact du seul probe LOW/1appelant direct (son script)/0processus. `detect_changes` du lot :9fichiers/31symboles/0processusLOW avant ajout du manifeste et de sa preuve. Aucun fichier produit ou outil de rotation changé ; contrôle de cohérence de la trace PASS (`evidence-review.json`).
