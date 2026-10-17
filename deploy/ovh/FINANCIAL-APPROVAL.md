# Approbation financière personnelle MIDAS

Cette procédure distingue consentement, approbation d'un compte et activation du moteur. Elle n'active aucun ordre. D2=A, NIYAMA=DENIED, `LIVE_TRADING_ENABLED=false` et l'arrêt global restent actifs pendant la préparation.

## Autorités existantes et limite du mécanisme

- Le titulaire authentifié enregistre son consentement depuis `/dashboard/settings/exchanges`. Ces deux demandes existent déjà : ne pas les recréer.
- `DECISIONS-TISSMA.md` attribue la décision D2 à Tissma et conserve D2=A. Aucun mandat d'approbateur financier par compte n'est défini dans le code ou la configuration inspectés. Le rôle applicatif `super_admin` ne constitue pas un tel mandat.
- L'opérateur serveur autorisé peut techniquement appeler `midas.approve_live_trading_authorization` avec `service_role`. C'est une capacité technique, pas la preuve d'une décision financière. Les rôles `anon` et `authenticated` n'ont pas cette permission.
- Il n'existe actuellement ni écran de revue financière, ni tâche automatique d'approbation. La fonction SQL ne vérifie pas l'identité d'un signataire humain : la décision et son mandat doivent être traçables avant son utilisation. Ne pas créer une référence pour faire passer le contrôle de format.

## Préparation en lecture seule

1. Vérifier l'UUID Google confirmé, sa correspondance exacte avec `MIDAS_PERSONAL_OWNER_ID`, les acceptations légales et l'appartenance des identifiants personnels au titulaire.
2. Relire les demandes persistantes : même utilisateur/fournisseur, source `system`, version égale à la version active, absence de révocation et consentement datant d'au plus 30 jours. Conserver l'identifiant et l'horodatage exacts ; ne pas signer à nouveau à la place du titulaire.
3. Vérifier les plafonds serveur et les préférences individuelles ; appliquer le minimum des deux, sans hausse implicite. Vérifier permissions, tailles minimales, protections, arrêts d'urgence et réconciliation. Une lecture fournisseur réussie ne certifie pas le trading.
4. Réunir les preuves et la décision financière explicite du responsable mandaté : compte, fournisseur, périmètre, limites, date et référence vérifiable. Les conditions techniques non qualifiées restent des blocages, pas des permissions à contourner.

## Écriture réservée à une décision effectivement obtenue

Après qualification et mandat explicite seulement, un opérateur habilité utilise le client serveur existant ; la clé `service_role` reste sur OVH. Aucun accès SQL superutilisateur ne doit remplacer ce contrôle d'application.

Paramètres de `approve_live_trading_authorization` : UUID utilisateur, fournisseur, connexion client nulle pour `system`, source, version et horodatage réellement enregistrés, référence réelle de la décision. Le format de référence accepté est `^[A-Za-z0-9][A-Za-z0-9._:/-]{7,127}$` ; ce format seul ne prouve pas l'autorisation. Pour une connexion `user`, le RPC exige une connexion du même titulaire/fournisseur, `verified_live`, permissions `read,trade`.

Relire immédiatement les valeurs `status`, `approved_at`, `approval_ref` et la bonne identité. Ne pas toucher à l'autre fournisseur ou aux autres comptes. Le RPC peut remplacer des champs : vérifier à nouveau la demande et sa non-révocation au moment de l'opération ; ne pas utiliser un ancien relevé comme permission permanente.

L'approbation d'un compte ne modifie ni D2, ni NIYAMA, ni le flag live, ni l'arrêt d'urgence. L'activation éventuelle exige sa propre décision canonique. Le premier ordre exige ensuite une confirmation spécifique du compte, du marché et du montant. Cette procédure ne fournit aucune commande d'activation ni référence fictive.

## Blocages qualifiés le 17 octobre 2026

- Kraken Spot : `validate=true` accepte séparément une entrée avec stop-loss ou une entrée avec take-profit sans créer d'ordre. Le fournisseur refuse `cl_ord_id` avec Conditional Close (`EOrder:cl_ord_id is not supported on conditional close`). Ces validations ne prouvent ni une double protection atomique, ni une exécution, ni un stop déclenché. Le blocage `KRAKEN_ATOMIC_PROTECTION_UNAVAILABLE` doit rester actif.
- MetaApi : le token de production cible le compte existant avec `reader` uniquement. Le manifeste authentifié indique les rôles `reader,writer` pour la lecture/écriture et le groupe `trade` avec les méthodes `trade` et `calculateMargin`. Lectures compte/spécification HTTP200, calcul de marge HTTP403 `ForbiddenError`. Ne pas appeler `/trade` avec ce token lecteur. L'absence d'accès provisioning n'est pas, à elle seule, la preuve d'une absence de droit de trading ; les deux permissions sont distinctes.
- Le contrat EURUSD comporte 100000 unités par lot et un minimum de 0,01 lot. Qualifier un instrument et un minimum compatibles avec les plafonds en vigueur ; ne pas transformer la marge requise en montant notionnel.

Sources fournisseur : [Kraken Add Order](https://docs.kraken.com/api-reference/trading/add-order), [Kraken WebSocket OTO](https://docs.kraken.com/exchange/api-reference/spot-websocket-v2/add_order), [MetaApi gestion des permissions](https://github.com/metaapi/metaapi-javascript-sdk/blob/main/docs/tokenManagementApi.md), [MetaApi calcul de marge](https://metaapi.cloud/docs/client/restApi/api/calculateMargin/).
