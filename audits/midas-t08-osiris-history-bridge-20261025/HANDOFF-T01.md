# Handoff T08 vers T01 — OSIRIS historique utile à MIDAS

Statut : `DONE_LOCAL`, intégration non exécutée
Branche : `codex/midas-t08-osiris-history-bridge-20261025`
Parent exact : `4b2cede4d7922a48d2068f28720a0e3db1aad37e`
Commit : le commit atomique contenant ce handoff

## À recevoir

- `src/lib/intelligence/world/osiris-history-contracts.ts`
- `src/lib/intelligence/world/osiris-history-boundary.ts`
- `src/lib/intelligence/world/osiris-history-boundary.test.ts`
- export depuis `src/lib/intelligence/world/world-intelligence.ts`
- documentation namespace et dossier d'audit T08

Contrats : `osiris.world-history/1` → `midas.osiris-history-bridge/1`.
Entrée publique et traçable uniquement ; sortie gelée, versionnée, sans autorité
d'ordre. Les trois horloges de disponibilité sont coupées à `asOf`. Donnée
manquante, fraîcheur indéterminée/périmée, preuve non factuelle, droits ou revue
insuffisants produisent `HOLD`.

## Action T01

1. Appliquer/reprendre le commit exact après contrôle de collision.
2. Injecter le cutoff du backtest, jamais l'horloge murale implicite.
3. Conserver traces, exclusions et reçu de déduplication avec l'analyse.
4. Faire échouer fermé toute erreur contractuelle.
5. Rejouer sous Node 24 les tests affectés, TypeScript, lint et build du candidat
   intégré, puis un E2E avec un lot OSIRIS public autorisé.

Le détail des preuves, limites et blocages se trouve dans `VALIDATION.md`.
Aucun secret, consentement, limite financière, ordre, provider, production ou
déploiement n'a été modifié.
