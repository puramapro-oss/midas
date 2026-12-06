# T08 — validation locale du pont historique

Date : 2026-10-25
Parent : `4b2cede4d7922a48d2068f28720a0e3db1aad37e`

## PASS

- Tests du pont : 7/7. Couverture directe de provenance/licence, normalisation
  de fuseaux, immutabilité, révisions invisibles au cutoff, déduplication,
  conflits, chaîne cassée, séparation fact/reconstruction/prediction/simulation,
  trous, fraîcheur absente ou expirée, droits, sources inconnues, URL privée,
  digest, cutoff triple et absence d'autorité financière.
- Namespace mondial MIDAS : 23/23.
- Régression bornée avec le loader canonique : 122/123 ; l'unique échec
  `sentiment-source-boundary.test.ts` est reproduit à l'identique sur le parent
  propre `4b2cede` et n'est pas causé par ce lot.
- TypeScript global : PASS après installation locale exacte du lockfile.
- ESLint global : PASS (0 erreur ; 81 avertissements hérités hors lot).
- Build Next 16.4.1 : PASS, 184 pages.
- `git diff --check` : PASS.
- Le test de charge existant du compilateur mondial est inclus dans la suite
  namespace et reste PASS ; il s'agit d'une mesure locale, pas d'un benchmark de
  production.

## Sécurité et dépendances

- Aucun accès réseau, provider, secret, compte, caméra ou donnée privée dans le
  pont ; aucune API d'ordre ou de mutation.
- `npm audit --omit=dev` signale 6 vulnérabilités préexistantes (5 high, 1
  moderate) dans `zod`, `undici` et leurs dépendants, sans correctif automatique
  proposé. Le lockfile et les dépendances n'ont pas été modifiés par ce lot.
- Le projet déclare Node 24.x ; les gates fraîches ont tourné sous Node 26.0.0.
  Le build passe, mais la compatibilité Node 24 de ce nouveau delta n'est pas une
  preuve fraîche de cette session.
- GitNexus 1.6.12 ne peut pas lire l'index partagé : stockage 43, moteur 42.
  L'impact du nouveau symbole et la détection graphe restent `UNKNOWN`; tests,
  analyse textuelle et diff borné constituent les preuves locales.

## Limites de couverture

- Les fixtures sont publiques et synthétiques ; aucune source OSIRIS réelle,
  archive, base, navigateur, provider ou runtime déployé n'a été interrogé.
- La présence et la cohérence déclarative des licences/droits sont validées ;
  leur exactitude juridique et l'autorité effective de la source restent à la
  charge de l'ingestion OSIRIS autorisée.
- Le format du digest est vérifié, pas son contenu, car le contrat ne transporte
  pas les octets sources.
- La protection URL est syntaxique. Aucun DNS n'est résolu et aucune défense de
  transport contre le DNS rebinding n'est revendiquée, puisque le pont ne fait
  aucun appel réseau.
- L'adoption runtime, la persistance des traces et l'E2E OSIRIS→MIDAS relèvent de
  T01. Aucun déploiement n'a été effectué.

## Blocages hors lot

- `BLOCKED_BASELINE_SENTIMENT` : la régression bornée conserve 1 échec hérité
  (`observations[0]` absent) dans `src/lib/agents/sentiment-source-boundary.test.ts`.
  Responsable : propriétaire du module sentiment / coordinateur T01.
- `BLOCKED_DEPENDENCY_AUDIT` : les 6 advisories de production préexistants sont
  à qualifier par le propriétaire des dépendances partagées ; aucun bump aveugle
  n'est autorisé dans ce lot.
- `BLOCKED_GRAPH` : index GitNexus partagé incompatible, responsable
  infrastructure/index du dépôt.
