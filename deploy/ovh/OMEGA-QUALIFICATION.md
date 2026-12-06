# Qualification MIDAS — 17 octobre 2026

Les contrôles d'exécution restent `LIVE_TRADING_ENABLED=false`, D2=A, NIYAMA=DENIED et arrêt global actif. Les deux consentements existants restent pending. Voir FINANCIAL-APPROVAL.md pour la procédure distincte d'approbation.

## Reprise et observation

Le scheduler live ne soumet plus une intention pour la réconcilier. Il consulte les seules intentions déjà journalisées, vérifie propriétaire/fournisseur/clé durable, charge leur connexion d'origine et expose seulement la lecture d'ordre. Les transports de mutation sont remplacés par un refus explicite. Une indisponibilité d'un compte n'interrompt pas les autres. Un résultat inconnu reste inconnu ; un identifiant fournisseur manquant ne provoque aucune nouvelle soumission.

Le watchdog conserve les sondes en état dégradé, sans redémarrage toutes les trois erreurs fournisseur. Première alerte, rappel horaire après livraison réussie, nouvelle tentative après échec et notification de rétablissement. Son healthcheck exige maintenant un cycle récent. Le contrôle MetaApi conserve les étapes déjà réussies : une cotation invalide/périmée ne devient plus une erreur générique d'authentification. La fraîcheur exigée reste inchangée.

## Réglages de fréquence préparés, non activés

`POST /api/automation/policy-preview`, session requise, retourne un brouillon ; aucune persistance ni activation. Les limites de positions sont le minimum du profil, du plafond serveur approuvé et de la préférence actuelle du compte authentifié. Les montants, leviers et pertes ne changent jamais.

| Mode | Score minimal heuristique | Analyse | Entrées maximales/heure | Délai entre entrées | Positions demandées |
|---|---:|---:|---:|---:|---:|
| Prudent (`prudent`) | 0,85 | 60 min | 1 | 60 min | 1 |
| Équilibré (`balanced`) | 0,80 | 30 min | 2 | 30 min | 2 |
| Dynamique (`dynamic`) | 0,70 | 15 min | 4 | 15 min | 3 |
| Personnalisé (`custom`) | ≥0,70 | ≥15 min | ≤4 | ≥15 min | bornées par compte/serveur |

Le score n'est pas une probabilité de gain. Ces réglages n'imposent aucun nombre minimal de transactions. Leur raccordement à une politique autonome active nécessite une qualification distincte des signaux, coûts nets et risques ; le worker éducatif reste inchangé. Aucun bouton ne prétend activer cette politique.

## Kraken : alternative étudiée, ouvertures bloquées

Les validations fournisseur précédentes démontrent l'acceptation isolée d'un SL ou TP conditionnel, sans ordre réel. Elles refusent `cl_ord_id` sur la fermeture conditionnelle. La documentation décrit un seul type d'ordre secondaire, pas une double protection atomique : https://docs.kraken.com/api-reference/trading/add-order et https://support.kraken.com/articles/360038640052-conditional-close.

Alternative candidate : stop natif attaché à chaque remplissage, TP surveillé par le serveur, journal préalable et réconciliation de chaque enfant. Un TP logiciel ne remplace pas un TP natif garanti. Annuler le stop avant une vente expose à une fenêtre sans protection ; vendre avant son annulation expose à une double vente. Une coupure, un remplissage partiel ou un gap peut aggraver ces risques. L'arrêt des nouvelles entrées, la conservation du stop natif et le passage en état inconnu sont obligatoires tant que le fournisseur ne confirme pas chaque transition. Les stops au marché ne garantissent pas le prix d'exécution.

Cette alternative n'est pas autorisée ni raccordée aux ouvertures. Il manque une primitive fournisseur vérifiée pour la transition sûre, une association durable des ordres enfants, la qualification des courses et une acceptation explicite du risque résiduel. Ne pas retirer KRAKEN_ATOMIC_PROTECTION_UNAVAILABLE pour faire passer un test.

## Inférence personnelle et clients

Les six agents existants restent l'unique ensemble. Les calculs technique/patterns/sentiment/on-chain ne sont pas une preuve d'inférence open source. Calendrier indisponible et modèle indisponible restent explicitement dégradés/HOLD. Le paquet SMARANA 0.1.0 ne fournit pas le contrat nécessaire de consentement/révocation mémoire ; aucun accès direct alternatif ne doit contourner IAO/SMARANA/KARTA/AKASHA/VAJRA.

Architecture préparée : endpoint d'inférence personnel privé derrière l'interface IAO autorisée, modèle sous licence vérifiée, budget CPU/RAM/disque explicite, limite de concurrence 1, délai borné, sortie structurée validée, indisponibilité → HOLD. Ne pas dimensionner sur la RAM temporairement libre lorsque les autres applications sont arrêtées. Ne télécharger aucun poids tant que la réserve disque et la capacité en charge normale ne sont pas garanties. Les clients utilisent leur routage API/Cloud distinct avec identité et budget propres, jamais cet endpoint personnel.

## Sauvegardes

Le script de production exporte désormais aussi chaque dump PostgreSQL et RDB en CMS AES-256-GCM, destinataire RSA3072 public uniquement sur OVH. Les originaux existants restent privés et conservés : il ne s'agit pas d'une preuve de chiffrement intégral du disque. La clé privée de restauration est hors OVH ; un déchiffrement et une comparaison SHA256 sont requis pour certifier chaque chaîne de récupération. Les copies CMS peuvent être exportées sans exposer les données ; conserver la clé privée et le certificat hors dépôt et hors logs.

Rollback applicatif : ancienne image/configuration, quatre seuls services applicatifs MIDAS. Aucun rollback SQL pour ce lot, aucun écrasement de consentement. Les sauvegardes du 16 octobre précèdent les consentements du 17 octobre et ne doivent pas être restaurées aveuglément.

## Ouverture commerciale

L'authentification, les tests d'isolation et une clé Stripe Live valide ne constituent pas une habilitation à proposer la gestion automatisée de fonds clients. La qualification du service et de l'entité, les exigences d'adéquation et les autorisations applicables doivent être établies avant ouverture commerciale : https://www.amf-france.org/fr/actualites-publications/dossiers-thematiques/mica. La qualification réglementaire est une décision externe ; aucun statut juridique n'est déduit d'un test logiciel.
