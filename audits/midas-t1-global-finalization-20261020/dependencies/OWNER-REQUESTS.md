# Demandes de coordination — T1 vers propriétaires

Ces textes sont prêts à être transmis par T1 dans les boîtes existantes.
Ils ne sont ni un ACK, ni une délégation d'ownership, ni une autorisation
financière. Ne pas redemander de clé API pour ces dépendances de code.

## MIDAS T06 — deux invariants de supervision

Base propriétaire vérifiée :
`fea032ca649b403aa8ccc255fbdbfd2c5c143558`.
Demande existante :
`.coord/handoffs/MIDAS-T1-20261012/T1-TO-T06-SUPERVISION-DEFECTS-20261020.md`.

T1 fournit maintenant `T06-proposal.patch`, ses empreintes
`T06-proposal.json`, et deux tests PASS sur copie isolée. Merci de recevoir
ou corriger la proposition dans votre worktree :

- les observations futures doivent rester inconnues ; une sauvegarde ou
  restauration datée du futur ne doit pas être certifiée fraîche ;
- une tâche non classifiée ne doit jamais être réinterprétée comme non
  financière ; l'admission exige un booléen false explicite ;
- préserver la reprise uniquement explicite, `financialActions=forbidden`,
  `automaticRestarts=forbidden`, et la déduplication des alertes ;
- remettre commit exact, tests affectés et ACK d'intégration T1, avec la
  liste des fichiers consommables et les limites de recette.

Ne pas déployer sous l'ancien ACK f630067. Les deux nouveaux PASS concernent
la proposition, pas votre branche inchangée.

## FINAL16 T03 IAO/KARTA, T04 SMARANA et intégrateur T16

Boîtes existantes :
`.coord/handoffs/FINAL16-20261012/T03/FROM-MIDAS-T1-POST-HTTPS-20261017.md`
et son équivalent T04.

Les commits locaux `3941b7e` / `3e495cd` sont disponibles ; MIDAS consomme
toujours l'ancien contrat du paquet 0.1.0. Merci de fournir :

1. La lignée canonique choisie et son artefact immuable intégré, sans
   écraser les 17/7 chemins sales des checkouts canoniques.
2. Le port autorisé et sa configuration de service : identité serveur/
   tenant, isolation, quota et budget refusant l'appel hors autorisation.
3. Le consentement mémoire et sa révocation, avant lecture et avant
   écriture, avec un reçu vérifiable.
4. Annulation réellement propagée, deadline, reçu de fin/refus du modèle,
   attribution des coûts et mode indisponible explicite.
5. Pour le propriétaire : endpoint du moteur open source déjà disponible,
   modèle et ressources mesurés, sans achat ni nouveau moteur MIDAS.
   Pour les clients : fournisseur API autorisé, séparé des ressources privées.

Critère d'intégration : contrats et artefact compatibles avec les wrappers
MIDAS, test isolé de consentement/révocation/timeout/isolation puis recette
de service autorisée. Aucune suppression de `userId` ou désactivation des
contrôles pour rendre une réponse artificiellement disponible.

## MIDAS T07 / T08 — réception des lots UI et clients

T07 : confirmer le transfert consommable du delta `c257d3d` et les attentes
de recette navigateur/build sur le candidat unique. T1 a corrigé le
harnais de sentiment devenu périmé ; aucune règle produit affaiblie.
Les autres échecs de vos suites ne sont pas déclarés clos par ce correctif.

T08 : confirmer le transfert du delta `a73dbb0` et de la migration du ledger
Stripe, la compatibilité/retour arrière, les ACL attendues et le traitement
des événements `manual_review`. Fournir le contrat VAJRA consommable ou
maintenir le mode indisponible. La validation Stripe doit utiliser
l'environnement autorisé sans paiement réel ni donnée client inventée.

Les deux worktrees restent en lecture seule pour T1 tant que la réception
n'est pas explicite ; aucun merge partiel ou changement de consentement.

## FINAL16 T01 / T08 infrastructure — fenêtre unique

Regrouper seulement les deltas reçus et qualifiés dans un candidat exact ;
énumérer les autres comme exclus. L'ancien ACK concernait exclusivement
f630067 et a expiré à 17:06 UTC le 20 octobre.

Avant un nouvel ACK : image candidate et empreinte, espace réel, sauvegarde
fraîche et copie hors hôte, rollback vers l'image f630067 saine, absence
de maintenance concurrente, puis fenêtre UTC et périmètre des quatre
services MIDAS. Migration éventuelle T08 à qualifier séparément avant
inclusion explicite ; ne pas la glisser dans une fenêtre image seule.

Exclusions invariantes : autres applications, staging, clés et secrets,
consentements, plafonds, arrêts d'urgence, DNS, Vercel, ordres réels/démo.
Préserver LIVE=false, D2=A et NIYAMA=DENIED.
