# MIDAS T01 — complément radar momentum — 2026-10-25

## Périmètre et propriété

- Worktree : `midas/.worktrees/midas-t01-integrated-20261025-r2`.
- Base avant réception : `626072ff4627af9ecc4b1ebb15c4626fbe5b27d8`.
- Commit produit : `e4a05e2371c465d2a81a8df27de2238177f8aff5`, arbre
  `3815b75a614d34e74ca8c3264484635f310add4d`.
- Réservation : `.coord/MIDAS-T01-MOMENTUM-RADAR-20261025.claim` et deux
  registres `LOCKS.md` append-only.
- Commit T05 reçu : `4adf7c5a793b8beabf133c75a3af14aca3222d5e`
  devient `fb6de95` après résolution limitée aux append documentaires.
- T08 OSIRIS : déjà présent sous `94ef3fd`, aucun rejeu ni modification.
- GitNexus : `UNKNOWN`, index partagé format 43 incompatible avec le moteur
  disponible format 42. Aucun rebuild transversal effectué.

## EXISTANT RÉUTILISÉ

- Momentum mono-actif EMA/RSI/volume/ATR, indicateurs momentum et régimes de
  marché existants, inchangés.
- Contrats OSIRIS de droits/redistribution et single-flight MIDAS réutilisés.
- Correctif T05 fail-closed reçu sans réécriture du code propriétaire.

## AJOUT CODÉ ET TESTÉ

- Contrat `midas.momentum-radar/1`, formule transparente
  `relative-log-return-v1`, benchmark explicite et conversion devise de base.
- Cutoff sur `observedAt` et `availableAt`, prix total-return ajusté obligatoire,
  refus des trous/non-finis/doublons/historiques courts et données périmées.
- Rangs déterministes actifs, pays, secteurs, industries et changements de
  rang ; filtres/watchlist appliqués après cache.
- Désactivation par défaut, autorisation serveur obligatoire, isolation des
  scopes, cache et chargements dédupliqués/bornés, échecs sans fallback.
- Sortie exclusivement analytique, non exécutable et sans intention d'ordre.

Preuves finales sur le delta complet :

- tests radar : 14/14 PASS, dont panne du service d'autorisation refusée
  avant tout accès cache/fournisseur ;
- tests radar + recherche/validation T05 : 26/26 PASS ;
- gate Node finale : 1173 PASS, 1 SKIP PostgreSQL non configuré, 0 FAIL ;
- Vitest : 47 fichiers, 523/523 PASS ;
- ESLint ciblé : PASS ;
- TypeScript `tsc --noEmit` : PASS ;
- build Next.js 16.4.1 : PASS, 184/184 pages générées ;
- `git diff --check` : PASS.

Le lint global reste FAIL uniquement sur quatre fichiers d'audit hérités et hors
réservation : un `no-empty` dans
`audits/midas-t09-clients-security-20261025/local-browser.mjs` et trois
`max-lines` dans `audits/midas-t1-blocker-resolution-20261020/execution/`.
Le code radar passe le lint strict ciblé. GitNexus reste `UNKNOWN` : l'impact
du symbole a été demandé explicitement, mais l'index partagé format 43 est
illisible par le moteur local format 42 ; aucun rebuild transversal n'a été
effectué.

## NON TESTÉ

- Affichage navigateur : aucun écran branché sans dataset autorisé ; le helper
  de sélection est testé mais pas une UI montée.
- Données actions, classifications point-in-time, dividendes/splits, calendriers
  et biais de survivance réels : aucun flux autorisé n'a été fourni.
- Provider, production, déploiement et trading réel : hors autorisation.
- Tentative Node directe sans le loader du dépôt : `NOT_RUN` (échec de
  résolution TypeScript avant collecte) ; le même périmètre passe 14/14 avec
  le harnais verrouillé du projet.

## BLOQUÉ EXTERNE

- MomentumRadar.fr : pas d'API documentée, de droit écrit d'extraction ou de
  redistribution vérifié. Responsable : propriétaire fournisseur/juridique.
- Écran live : besoin d'un dataset actions autorisé et d'un contrat T02/T09
  couvrant licence, classification, ajustements, FX et fraîcheur. Responsable :
  propriétaires données/OSIRIS puis T01 intégrateur.
- Commit T05 `598822cf0f57c3dc94af36e4c25274be2be6d03a` : preuve locale trouvée,
  mais aucune libération centrale vérifiée. Responsable : T05/coordinateur.

Aucun accès fournisseur, secret, abonnement, ordre réel ou démo, paiement,
migration, push ou déploiement n'a été exécuté.
