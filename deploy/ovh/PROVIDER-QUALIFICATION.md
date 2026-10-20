# Qualification fournisseur — 17 octobre 2026

Ce document prépare la qualification ; il n'autorise ni activation ni ordre.
LIVE_TRADING_ENABLED=false, D2=A, NIYAMA=DENIED et arrêt global restent actifs.
Les deux consentements existants restent pending. Procédure distincte :
[FINANCIAL-APPROVAL.md](FINANCIAL-APPROVAL.md).

## Kraken

Les preuves OVH conservées établissent l'authentification, la lecture du compte,
les droits de la clé et la validation sans soumission de SL/TP séparés.
Conditional Close avec cl_ord_id est refusé dans la qualification existante.
Le blocage KRAKEN_ATOMIC_PROTECTION_UNAVAILABLE reste obligatoire à l'ouverture.

La [documentation REST](https://docs.kraken.com/api-reference/trading/add-order)
expose un type de clôture conditionnelle par ordre. Elle précise que l'ordre de
clôture devient indépendant et peut augmenter une exposition. Les tests
validate=true ne démontrent ni remplissage ni protection en conditions réelles.

La fermeture conserve son identifiant client déterministe propre au titulaire.
Elle demande des frais en devise de cotation (fciq) ; le reçu doit confirmer leur
devise. Frais inconnus ou en devise de base, prix moyen manquant, quantité
régressive ou reçu d'un autre ordre restent unknown. Le journal conserve
l'identifiant permettant la reprise sans resoumission.

Les simulations couvrent annulation avec remplissage concurrent, partiel puis
annulation, timeout, relecture indisponible et reçu divergent. Elles ne qualifient
pas un ordre financier réel.

Alternative à étudier avant toute acceptation de risque : stop natif et prise de
profit supervisée. Il reste nécessaire de qualifier les ordres enfants par
remplissage, le volume restant après frais, la course stop/TP/annulation, la
réconciliation après crash et le comportement pendant une panne du superviseur.
Un TP logiciel indisponible et un stop exécuté après un gap présentent des risques
résiduels. Cette alternative n'est ni implémentée comme garantie ni approuvée.

## MetaApi / Vantage

**Actualisation du 20 octobre 2026 :** le diagnostic reader/403 ci-dessous est
historique et résolu. Nouveau token installé dans le coffre et chargé par les
quatre services ; reader/writer, portée du compte et méthodes margin/trade
contrôlés ; authentification et calculateMargin HTTP200 depuis le conteneur.
Aucune nouvelle clé à créer et aucun ordre transmis. Les contraintes broker
SL/TP ont été corrigées localement ; déploiement encore bloqué par le disque.

ETHUSD a passé les lectures ponctuelles du 20 octobre ; ne pas réutiliser leur
prix comme cotation actuelle. La validation effective des ordres et SL/TP attend
un compte MT4 démo distinct. Voir [parcours démo](METAAPI-DEMO-QUALIFICATION.md)
et [plan de déploiement](PROTECTION-DEPLOYMENT-PLAN.md).

### Diagnostic historique du 17 octobre, conservé pour traçabilité

Compte existant : référence METAAPI_ACCOUNT_ID du coffre OVH. Aucun identifiant
supplémentaire n'est demandé. Le manifeste authentifié indique :

| Élément | Présent | Nécessaire pour qualifier |
| --- | --- | --- |
| Application REST | metaapi-rest-api | même application |
| Rôle | reader | reader + writer, compte existant uniquement |
| Groupe de méthodes trade | absent du token | calculateMargin, trade |
| Lectures compte/positions/historique | validées | conserver |
| Calcul de marge | HTTP403 ForbiddenError | succès en lecture/calcul après correction fournisseur |

Écran administrateur : [gestion des tokens MetaApi](https://app.metaapi.cloud/token).
Limiter la ressource au compte déjà configuré, conserver les lectures nécessaires,
ne pas donner de wildcard ni d'administration de comptes. Ne pas appeler /trade
pour tester la permission. Le token lecteur ne peut pas s'attribuer writer.
Toute éventuelle réémission imposée par le fournisseur passe par la saisie privée
OVH existante, jamais par la conversation ou un fichier versionné.

Le contrat de [commande MetaApi](https://metaapi.cloud/docs/client/restApi/api/trade/)
regroupe création, modification, annulation et fermeture sous POST /trade.
L'autorisation technique de cet endpoint n'est pas une approbation financière.
L'erreur provisioning403 est distincte ; elle ne justifie pas d'accorder une
administration globale pour utiliser le compte existant.

EURUSD : minimum0,01 lot, contrat100000 ; à la dernière cotation1,12406, notionnel
minimum1124,06USD, supérieur au plafond100USD. Ne pas réduire artificiellement
le multiplicateur ni relever le plafond. Il faut qualifier un instrument
effectivement admissible et des données fraîches ; la cotation du vendredi est
périmée le samedi. Les permissions et le marché sont deux blocages indépendants.

## Contrat abonnements MIDAS

Le récepteur exige signature Stripe et attribution MIDAS ; le forwarding exige
aussi son secret interne. Le client Stripe, le profil MIDAS et le propriétaire de
l'abonnement doivent correspondre. Un checkout terminé ne prouve pas un paiement.
Le statut courant récupéré chez Stripe prévaut sur un ancien checkout ; les
droits payants ne survivent pas à une révocation ou à un tarif inconnu.

Le schéma accepte les huit statuts Stripe et conserve le legacy cancelled.
La migration n'actualise aucun abonnement ni consentement existant. Le trading
client exige toujours un abonnement active de plan pro/ultra, puis tous les
contrôles financiers indépendants. Le propriétaire personnel conserve son
parcours distinct sans abonnement SaaS imposé.

Le raccordement central reste réservé à son responsable : destination signée,
mapping des clients et prix, retries et absence de double fulfillment. Les
chemins legacy de primes/paiements ne constituent pas une preuve de service
opérationnel : la base MIDAS inspectée n'a ni table payments ni fonction
increment_wallet_balance. Ne pas dupliquer le registre financier central pour
masquer ce contrat manquant. Aucun paiement, crédit ou abonnement réel n'est
créé par la qualification T1.

Référence du cycle : [webhooks d'abonnements Stripe](https://docs.stripe.com/billing/subscriptions/webhooks).
La qualification réelle nécessite une livraison centrale signée, un paiement
autorisé séparément et les parcours de renouvellement/révocation. Les tests locaux
avec signatures synthétiques et données isolées ne remplacent pas ces preuves.
