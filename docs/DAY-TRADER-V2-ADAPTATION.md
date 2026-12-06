# Day Trader v2 — adaptation MIDAS

Date: 2026-10-25

Statut: analyse locale uniquement, désactivée de toute exécution

## Périmètre repris

MIDAS réutilise ses bougies autorisées et ajoute une adaptation indépendante de l'Opening Range Breakout (ORB) du pack Day Trader v2. Le module `src/lib/trading/day-trader-v2.ts` calcule une plage d'ouverture sur un nombre explicite de bougies et ne confirme un dépassement haussier que sur la dernière bougie entièrement clôturée.

Le résultat distingue marché fermé, état de marché inconnu, erreur de connexion, prix périmé, plage en formation, confirmation en formation, données invalides ou discontinues, attente et déclenchement analytique. Chaque résultat porte `analysis_only: true` et `order_authorized: false`.

## Réutilisation sans doublon

- Les bougies utilisent le contrat `Candle` existant de MIDAS.
- Les frais, spreads, slippage, sizing/Kelly, limites, SHIELD, sorties, alertes et actualités restent ceux déjà présents dans MIDAS.
- Vantage MT4 via MetaApi et Kraken restent les seuls connecteurs existants; ce module n'importe et n'appelle aucun connecteur.
- Le radar momentum validé localement n'est ni modifié ni retesté.
- Le WIP Monte-Carlo/SEC de `midas-final-max` reste exclu: aucun propriétaire explicite n'a été trouvé dans les registres consultés.

## Limites de qualification

L'adaptation ne fournit pas de données, de calendrier de séance ou d'état de marché. Ces éléments doivent provenir d'une source déjà autorisée et qualifiée. Aucun signal analytique ne peut autoriser un ordre. Le pack amont et ses 315 tests constituent une preuve du pack source, pas une preuve de raccordement MIDAS ni de disponibilité réelle des fournisseurs.

Cette livraison n'effectue aucun appel fournisseur réel, aucun ordre, aucune migration et aucun déploiement.
