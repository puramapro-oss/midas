# Dernière phase technique depuis 6beaf82

Ce lot ne donne aucune autorisation financière. LIVE=false, D2=A, NIYAMA=DENIED,
arrêt global actif et consentements pending restent obligatoires.

## Corrections et périmètre des preuves

- Kraken : identité client calculée par titulaire et clé durable, vérifiée si
  renvoyée ; marché contradictoire refusé. La clé durable reste distincte du
  cl_ord_id fournisseur dans le reçu. Relecture/annulation utilisent le même contrôle.
- Risque : horodatages et nombre de positions non finis ou incohérents refusés,
  multiplicateur nul refusé ; notionnel au maximum du prix attendu et du prix
  limite. L'âge de l'arrêt d'urgence mesure la lecture effective, non la date du
  dernier changement ; le temps passé dans les appels fournisseur compte.
- Admission : révision du journal lue avant les positions, comparée sous verrou
  PostgreSQL par utilisateur/fournisseur. Une intention non résolue interdit une
  autre soumission. Une réconciliation modifie la révision ; un ancien état de
  risque ne peut plus servir à une nouvelle intention. Rejeu de la même clé permis,
  sans nouvelle soumission. Anciennes primitives SQL inaccessibles à service_role.
- MetaApi : cotation périmée distincte d'un refus d'authentification, toujours
  bloquante ; seulement horodatage et seuil exposés. Spécifications incohérentes
  ou rendues après déconnexion refusées. Aucun rafraîchissement artificiel de date.
- Agents : source dont valid_until est atteint exclue du bus. Une validité inconnue
  reste inconnue, jamais convertie en donnée fraîche. L'absence de modèle vérifié
  continue d'imposer HOLD ; ces corrections ne certifient pas une inférence réelle.
- Stripe : événements d'abonnement confrontés à l'état courant du fournisseur,
  identité client/propriétaire/application contrôlée ; panne = retry, sans ancien
  état comme fallback. Échec de révocation des primes propagé. Avant collecte et
  fulfillment payé, un contrôle SQL en lecture seule refuse les dépendances de
  stockage manquantes. Ce contrôle structurel ne certifie ni idempotence financière
  centrale ni circuit commercial ; il ne crée aucun registre ou portefeuille.

Le test SQL reproduit l'ancienne double réservation puis lance deux sessions
concurrentes dans un schéma temporaire isolé, supprimé après vérification. Les
tables financières MIDAS restent inchangées. Les tests fournisseurs utilisent
des réponses synthétiques ; aucun ordre ou paiement réel.

## Blocages : responsable et nature

| Sujet | Nature | Condition restante |
| --- | --- | --- |
| Ouverture Kraken SL/TP | Qualification technique + politique financière | Kraken ne fournit pas la double clôture atomique exigée dans le chemin qualifié. Conserver KRAKEN_ATOMIC_PROTECTION_UNAVAILABLE. L'alternative stop natif/TP supervisé requiert encore implémentation, qualification des ordres enfants et acceptation explicite de ses risques résiduels. Ce n'est pas une clé manquante. |
| MetaApi marge/trade | Permission fournisseur | Token actuel lecteur ; calculateMargin403 dans les preuves conservées. Administrateur du compte existant : reader+writer avec calculateMargin/trade, ressource limitée au compte ; jamais demander au token lecteur de s'élever. |
| MetaApi cotations | Donnée fournisseur périmée | Réponse authentifiée EURUSD du vendredi, non négociable le samedi ; attendre une cotation fraîche validée, sans changer le seuil ni confondre avec un problème d'authentification. |
| MetaApi taille | Minimum fournisseur / limites approuvées | Minimum EURUSD0,01 lot, contrat100000, notionnel d'environ1124USD au dernier prix, plafond100USD. Aucun relèvement ; qualifier un instrument réellement compatible avant ordre. |
| IA/SMARANA personnelle | Dépendance réservée | Runtime et contrat autorisés manquants : inférence, consentement mémoire/révocation, annulation, preuve de fin. Les six agents existants ne constituent pas la preuve d'un modèle opérationnel. |
| Clients Stripe | Dépendance réservée + recette technique | Central forwarding/secret/endpoint, stockage financier et idempotence à intégrer par contrat avec le propriétaire T06. Ne pas créer payments/increment_wallet_balance pour obtenir artificiellement un PASS. Aucune collecte tant que le prérequis local est faux. |
| Consentements | Autorisation financière distincte | Deux pending existants à conserver. Responsable mandaté + référence réelle selon FINANCIAL-APPROVAL.md, seulement après qualification. |

## Migration et retour arrière

20261017100500 ajoute un contrôle de stockage en lecture seule ;
20261017101500 ajoute la réservation gardée et sérialise les transitions. Aucun
plafond, consentement, clé ou donnée métier n'est modifié. Elles restent en place
en cas de rollback de l'application vers6beaf82 : lectures et réconciliation
restent disponibles, ancienne soumission non gardée refusée. Ne pas restaurer un
dump pour annuler ce code et ne pas réaccorder la primitive non gardée.

Preuves opérationnelles et SHA déployé : rapport T1 et dossier
`.coord/handoffs/MIDAS-T1-20261012/technical-final-20261017/` dans le dépôt de coordination.
Les preuves antérieures de restauration/OAuth ne sont pas remplacées par ces tests.

Référence cotations : [MetaApi readSymbolPrice](https://metaapi.cloud/docs/client/restApi/api/retrieveMarketData/readSymbolPrice/).
Le GET existant maintient une souscription temporaire12min ; aucun nouveau flux,
token ou abonnement payant n'est nécessaire pour l'appeler. Cela ne garantit pas
qu'un marché fermé fournisse une nouvelle cotation.
