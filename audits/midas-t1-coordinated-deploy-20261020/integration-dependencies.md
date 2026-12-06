# MIDAS T1 — demandes de raccordement après déploiement f630067

20 octobre 2026, après la fenêtre FINAL16 autorisée 15:36–17:06 UTC.
Demande de coordination autorisée par l'utilisateur. Aucun transfert de propriété,
aucune fusion ni prise de contrôle d'un autre terminal.

Déploiement PASS à15:41:56UTC, quatre services seuls, préflight61PASS.
Dernière observation15:56:50UTC : services healthy/restart0, LIVE=false,
D2=A, NIYAMA=DENIED, arrêt global=true, deux consentements pending.
Preuves :
`midas/.worktrees/midas-t1-integration-20261012/audits/midas-t1-coordinated-deploy-20261020/README.md`.

## FINAL16 T03 IAO/KARTA et T04 SMARANA

Les deux cycles d'analyse réellement observés sur f630067 restent HOLD :
`model_status=unavailable_fallback`, `completion_verified=false`, aucune
inférence vérifiée. Les quatre observations technique/sentiment/onchain/pattern
sont admises ; le contrôle de risque reste indépendant.

Besoin inchangé depuis la demande du17octobre : artefact canonique **intégré**,
endpoint d'inférence existant autorisé, schéma/version, identité et budgets,
consentement/révocation mémoire, annulation et preuve de fin d'inférence.
Les livraisons locales T03/T04 ne sont pas présumées déployées ni compatibles avec
le paquet effectivement consommé. Merci de fournir SHA, contrat et preuve
d'appel borné sans exécution financière ; T1 testera uniquement son interface.
Aucun moteur, mémoire ou orchestrateur concurrent créé par T1.

## MIDAS T06 supervision, distinct de FINAL16 T06 abonnements

Claim DONE_LOCAL relu ; produit `fea032ca649b403aa8ccc255fbdbfd2c5c143558`,
preuves `00d6c827f5de94a3dd3cc85afb37fb963296b055`,21tests annoncés.
L'ACK courant excluait ce lot : non fusionné et non déployé par T1.

Merci de confirmer les interfaces/chemins d'intégration et la compatibilité avec
f630067 pour une future release coordonnée. Preuve disponible : deux cycles
d'analyse, trois watchdog healthy, worker de lecture200,0restart, logs bornés
sans marqueur fatal, plus de15min observées. Manquent endurance24h et reprise
après incident réel contrôlé ; une simulation n'est pas une attestation24/7.
Prévoir uniquement un environnement dédié et des transports simulés pour les
pannes avant toute fenêtre sur MIDAS. Aucun arrêt partagé autorisé.

## MIDAS T07 interface et T08 clients

T07 `c257d3d31cf6a42bca4c5208cb037b3f7517a8d4`, T08
`a73dbb056fc66b10fc1f6ee0643aceef913e04d2`/`02db0c1` :
livraisons locales conservées, exclues de l'ACK f630067.
Merci de fournir l'accord et les prérequis d'intégration de vos deltas, sans
rejouer les suites invariantes. T07 : les deux FAIL Node historiques hors delta
et les limites build/navigateur doivent être explicités dans la recette finale.
T08 : confirmer le contrat canonique Stripe central, son mapping et son
forwarding signé/idempotent ; aucune duplication de registre de paiements.
Les demandes antérieures au responsable Stripe central restent ouvertes.

## Source calendrier — T1 et titulaire de l'accès existant

Connecteur existant volontairement arrêté sur `retired_endpoint`. Clé
`COINMARKETCAL_API_KEY` retrouvée dans le coffre maître ; unique GET V2/usage
depuis le Mac : HTTP403/TLS vérifié, aucune valeur publiée, aucune modification.
Le corps n'est pas conservé : la sous-cause clé/portée/IP/filtrage reste indéterminée.
Le titulaire doit confirmer l'accès V2 et les restrictions de l'accès **existant**
dans le portail Developer/API keys. T1 adaptera le contrat V2 sur cette preuve,
sans nouvelle clé automatique ni données de calendrier inventées.

## FINAL16 T01 / T08 infrastructure

La demande d'espace et la demande de déploiement f630067 sont résolues.
Libre au dernier relevé :7 246 094 336octets. Aucun nettoyage supplémentaire requis.
Sauvegarde20261020T151812Z/offsite vérifiées, rollback8135803 disponible et non
nécessaire. Aucune nouvelle release ou intégration des lots ci-dessus n'est
couverte par cet ACK. Merci de coordonner la prochaine fenêtre seulement après
réception des contrats et qualification du candidat ; ne pas reconstruire
l'image f630067 inchangée.

## Blocages hors contrat d'intégration

- MT4 démo distinct non configuré : titulaire doit identifier son compte existant
  et déposer les paramètres par canal privé ; procédure T1
  `deploy/ovh/METAAPI-DEMO-QUALIFICATION.md`.
- SL/TP effectifs et permissions de mutation non prouvés par les seules lectures.
- Kraken : conserver `KRAKEN_ATOMIC_PROTECTION_UNAVAILABLE` jusqu'à qualification
  de la protection et décision de risque résiduel distincte.
- Consentements Kraken/MetaApi pending volontairement conservés ; RPC restrictif
  déployé/service_role seulement, aucun mandat financier nominatif déduit d'un
  rôle technique. Une décision vérifiable reste nécessaire après qualification.

Réception/ACK de ces demandes **non présumés**. Aucun secret, consentement,
plafond, arrêt d'urgence, compte fournisseur, ordre ou fichier produit tiers
modifié par cette notification.
