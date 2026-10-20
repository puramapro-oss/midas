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

## État vérifié le 20 octobre 2026 à 13:49 UTC

- Kraken Spot : `validate=true` accepte séparément une entrée avec stop-loss ou une entrée avec take-profit sans créer d'ordre. Le fournisseur refuse `cl_ord_id` avec Conditional Close (`EOrder:cl_ord_id is not supported on conditional close`). Ces validations ne prouvent ni une double protection atomique, ni une exécution, ni un stop déclenché. Le blocage `KRAKEN_ATOMIC_PROTECTION_UNAVAILABLE` doit rester actif.
- MetaApi : le nouveau token a été installé et chargé le 20 octobre. Portée du compte, rôles reader/writer et méthodes calculateMargin/trade contrôlés ; authentification et calculs de marge HTTP200 depuis le processus de production. L'ancien diagnostic reader/403 est résolu et ne justifie aucune nouvelle clé. Aucun appel `/trade` : les droits déclarés ne prouvent pas une exécution.
- ETHUSD a passé les contrôles ponctuels de taille, spread, fraîcheur et marge ; cette observation historique ne vaut ni cotation actuelle ni qualification des SL/TP effectifs. Le contrat EURUSD reste trop grand pour le plafond au prix examiné. Ne pas transformer la marge requise en notionnel.
- Deux consentements `system` présents : Kraken le 17 octobre à07:04:21.042544Z, MetaApi à07:04:31.702552Z ; `pending`, version courante, non révoqués, moins de30jours, `approved_at=null`, aucune référence. Trois acceptations légales présentes. Aucun défaut de synchronisation démontré.
- La qualification sur un compte MT4 démo distinct et le déploiement des correctifs SL/TP restent bloqués. Aucun mandat financier nominatif supplémentaire n'a été trouvé. Le rôle Google propriétaire et le droit SQL service_role ne doivent pas être assimilés à ce mandat.

Preuves : [rapport catalogue et rotation](../../audits/midas-t1-metaapi-catalog-20261020/README.md),
lecture actuelle `audits/midas-t1-blockers-20261020/runtime-current.json`.

## Dossier de décision à obtenir, sans référence fictive

Le responsable mandaté doit fournir une décision identifiable précisant son identité
et son mandat, le titulaire et le compte concernés, le fournisseur, la source des
identifiants, les limites inchangées, le périmètre et la durée autorisés, les preuves
de qualification examinées et la référence du document effectivement approuvé.
Les décisions Kraken et MetaApi restent distinctes. La demande de finalisation
technique ne remplit pas ce dossier.

L'opérateur n'extrait les paramètres qu'au moment d'une décision valable :

| Paramètre RPC | Source obligatoire |
| --- | --- |
| `p_user_id` | UUID du titulaire vérifié et ligne existante |
| `p_provider` | Fournisseur explicitement approuvé |
| `p_connection_id` | NULL pour le consentement personnel `system` |
| `p_credential_source` | Valeur de la demande existante |
| `p_consent_version` | Version enregistrée, encore courante |
| `p_consented_at` | Horodatage exact enregistré, encore valable |
| `p_approval_ref` | Référence réelle de la décision mandatée |

Limite de l'ancien RPC, constatée avant le déploiement du 20 octobre : il pouvait insérer/remplacer une ligne et remettre
`revoked_at` àNULL. Il ne fournissait pas une opération compare-and-set sur une
demande non révoquée, ni une vérification du mandat humain. **Aucune utilisation
automatique en production dans cet état** ; une relecture seule ne supprime pas
la course avec une révocation. La migration corrective
`20261020140000_live_approval_existing_consent.sql` corrige ce défaut : verrou
sur la demande existante, comparaison exacte de ses champs, refus d'une
révocation, d'une approbation antérieure ou d'une identité modifiée, aucune
insertion et aucune remise àNULL de `revoked_at`. Elle exige également
`auth.role() = service_role`.

**Mise à jour vérifiée à 16:19:38 UTC le 20 octobre 2026 :** cette migration a
été appliquée lors du déploiement coordonné de `f630067`. La définition du RPC
en production correspond au candidat ; seul `service_role` peut l'appeler.
Les deux demandes restent `pending`, sans référence ni date d'approbation.
Aucune approbation n'a été exécutée. Les correctifs SL/TP de cette release sont
déployés ; leur qualification fournisseur effective reste à réaliser sur un
compte démo distinct. Ne pas redéployer cette migration pour la préparation
financière. Preuve : `audits/midas-t1-postdeploy-blockers-20261020/runtime-current.json`.

Relire la demande avant toute future écriture. Le contrôle atomique ne vérifie pas le
mandat humain : la décision documentée reste indispensable. Ne pas utiliser le
privilège superutilisateur comme substitut au contrôle service_role.

Sources fournisseur : [Kraken Add Order](https://docs.kraken.com/api-reference/trading/add-order), [Kraken WebSocket OTO](https://docs.kraken.com/exchange/api-reference/spot-websocket-v2/add_order), [MetaApi gestion des permissions](https://github.com/metaapi/metaapi-javascript-sdk/blob/main/docs/tokenManagementApi.md), [MetaApi calcul de marge](https://metaapi.cloud/docs/client/restApi/api/calculateMargin/).
