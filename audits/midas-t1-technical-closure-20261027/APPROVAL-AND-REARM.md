# Décision financière et réarmement — préparés, non exécutés

Candidat produit corrigé : `760adaf0c8192256fbff002344f119253efcc7ef`.
Base qualifiée et conservée : `f6d3c37e00dd9fc3da1f4f09fbb593782f4299c5`.
Cette fiche est un dossier de préparation. Elle ne vaut ni mandat, ni approbation
NIYAMA, ni autorisation de déployer, de réarmer ou de passer un ordre.
La procédure canonique reste `deploy/ovh/FINANCIAL-APPROVAL.md`.

## Conditions à lever dans cet ordre

1. **Démo admissible.** Désigner un compte MT5 démo USD déjà existant, distinct du
   MT4 réel, ou livrer un nouveau candidat avec conversion de devise qualifiée.
   Le compte démo actuellement configuré est EUR. Les actions AAPL, MSFT, META,
   TSLA, AMD et ORCL satisfaisaient ponctuellement les plafonds de marché du
   relevé de 19:11 UTC ; cette observation ne qualifie pas la marge en USD,
   l'exécution ni les SL/TP. Aucune nouvelle clé ou nouveau compte n'est requis
   ou créé par ce dossier. Une nouvelle cotation sera nécessaire au moment du test.
2. **Qualification broker démo.** Adopter le pool/schéma et la composition serveur
   isolés, sans importer les credentials ni les réglages du compte réel. Vérifier
   identité, devise, synchronisation, permissions, taille/step, marge, prix frais,
   spread, SL/TP et plafond effectif. Une autorisation démo doit être réelle,
   liée à ce compte, expirer en une heure au plus, permettre au plus une ouverture
   et fixer le volume. Le halt global demeure prioritaire ; aucun changement du
   halt de production pour obtenir une preuve démo. Qualifier ouverture, lecture
   du fill/position, protections effectivement attachées, modification, fermeture,
   absence de doublon après réponse perdue et réconciliation. Tout résultat
   inconnu interdit une nouvelle mutation jusqu'à observation concluante.
3. **Approbation nominative NIYAMA.** Fournir identité et mandat de l'approbateur,
   titulaire/compte/fournisseur, source des identifiants, durée, plafonds inchangés,
   preuves examinées et référence réelle de la décision. `super_admin`, Google
   propriétaire et `service_role` sont des capacités techniques, pas ce mandat.
   Les consentements existants restent à réutiliser, sans nouvelle signature.
4. **Relecture atomique.** Juste avant l'opération autorisée, vérifier les lignes
   persistantes : identité, source, version active, consentement de moins de
   30 jours, absence de révocation et d'approbation préalable. L'opérateur habilité
   utilise le RPC existant `approve_live_trading_authorization` via le client
   `service_role`, avec les paramètres exacts de cette ligne et la référence
   réellement approuvée. Le RPC compare-and-set est déjà déployé : ne pas rejouer
   la migration, ne pas utiliser un superutilisateur SQL en substitut.
5. **Déploiement ciblé.** Exiger les gates du rapport, l'image immuable, la sauvegarde
   chiffrée fraîche restaurée, le rollback et une autorisation désignant SHA,
   digest, services, fenêtre et opérateur. Garder `false/A/DENIED` et halt armé
   pendant le déploiement. Une autorisation générale de terminer MIDAS n'est pas
   une approbation d'un premier ordre financier.
6. **Réarmement contrôlé distinct.** Après qualification et décision applicables,
   vérifier l'absence d'intent/commande en état inconnu, la concordance broker/SQL,
   les limites, la disponibilité des observations et la supervision. Enregistrer
   un état avant/après et la décision D2 canonique de Tissma. Les quatre conditions
   (`LIVE_TRADING_ENABLED`, `MIDAS_D2_DECISION`, `NIYAMA_LIVE_EXECUTION`, référence
   d'approbation) doivent correspondre à la même décision ; le consentement
   approuvé ne les change pas automatiquement. L'interface d'administration
   existante conserve ses contrôles. Ne pas préparer une commande SQL de
   désarmement inconditionnelle. En cas d'échec, laisser/réarmer l'arrêt, stopper
   les nouvelles ouvertures, réconcilier les positions et restaurer l'image
   précédente selon l'autorisation ; ne pas restaurer aveuglément une base par
   dessus des fills intervenus depuis la sauvegarde.
7. **Premier ordre réel.** Confirmation spécifique du compte, instrument et montant,
   quote/risque relus à l'instant de l'ordre, observation du fill et des protections,
   puis supervision. La preuve MT5 démo ne transforme pas une permission déclarée
   MT4 réel en exécution certifiée. Aucun ordre réel n'a été envoyé par cette mission.

## Limites conservées

Les plafonds observés restent : ordre 100 USD, exposition 500 USD, perte journalière
25 USD, trois positions, levier 1, fraîcheur 5 000 ms, spread 25 bps, slippage
20 bps. Appliquer systématiquement le minimum avec les réglages du titulaire.
Les références de compte et secrets ne doivent pas figurer dans ce dossier public.

## Sources exactes des refus

| Condition | Origine | Propriétaire / preuve nécessaire |
|---|---|---|
| `LIVE_TRADING_DISABLED` | `src/lib/live-execution/authority.ts`, flag false dans compose | T01/opérateur, décision ciblée après qualification |
| `D2_NOT_LIVE_APPROVED` | même fichier, D2 canonique A | Tissma, décision canonique applicable |
| `NIYAMA_NOT_APPROVED` et référence absente | même fichier, consentements SQL distincts | Approbateur mandaté puis opérateur via RPC existant |
| Halt armé / indisponible | `server-admission.ts`, `account-scope-postgres.ts`, `system_settings` | Administrateur habilité après réconciliation ; protection volontaire |
| Devise démo EUR | `account-demo-market.ts`, `server-admission.ts` | Titulaire/MetaApi : compte existant compatible ou conversion qualifiée ; protection MIDAS |
| Broker ouverture/SL/TP/modification/fermeture | MetaApi/Vantage | Démo qualifiée avec reçus effectifs, pas une déclaration de permission |
| Kraken double protection atomique | Contrat fournisseur, garde MIDAS existante | Capacité réellement prise en charge ; ne pas dégrader les protections |

**État : BLOCKED — aucune approbation financière, activation ou opération de
réarmement exécutée.** Les informations nominatives et le compte compatible ont
été demandés ; aucune réponse ou référence n'a été fabriquée.
