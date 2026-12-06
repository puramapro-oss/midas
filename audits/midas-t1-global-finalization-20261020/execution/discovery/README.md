# Découverte d'ordre inconnue — contrat isolé

Date : 2026-10-20. Périmètre : deux nouveaux fichiers `src/lib/live-execution/order-discovery.ts` et `order-discovery.test.tsx`. Aucun symbole existant modifié, aucun raccordement au worker, aucune mutation SQL, aucun accès fournisseur, aucune clé, aucun ordre.

## Résultats

| Contrôle | Résultat | Preuve |
| --- | --- | --- |
| Tests nouveaux du contrat pur | PASS — 85/85 | `tests.log` |
| ESLint des deux fichiers | PASS — exit 0 | `lint.log` |
| TypeScript strict des deux fichiers | PASS — exit 0 | `typecheck.log` |
| Appel réseau dans les tests | PASS — `fetch` espionné, refusé et vérifié inutilisé après chaque cas | source des tests |
| Appels fournisseur, normalisation de réponses réelles | NON TESTÉ | Aucun appel autorisé/exécuté dans ce lot |
| Adoption durable d'un ordre découvert et reprise autonome | BLOCKED — contrat suivant requis | `../REMAINING-CONTRACTS.md` |

Les 85 cas sont supplémentaires aux validations précédentes. Ils ne démontrent ni permission fournisseur, ni exécution réelle, ni reprise PostgreSQL. Le build complet reste à la charge du parent sur le candidat final.

Le premier lancement, conservé dans `tests-initial.log`, exposait deux erreurs du harnais : le retour implicite du spy dans `beforeEach`, appelé comme nettoyage par Vitest, et le dépliage des tableaux de pages par `it.each`. Les fixtures ont été corrigées. Une annotation explicite de tuple `[unknown]` corrige aussi l'inférence TypeScript du cas malformé `toString`. Le résultat final est celui de `tests.log`. L'avertissement Vite sur le futur chargeur natif existe dans la configuration commune ; aucun changement de configuration n'a été effectué.

## Contrat livré

`buildOrderDiscoveryPlan` prépare une lecture des segments ouverts **et** clos à partir du compte, propriétaire, fournisseur, identité client et `createdAt` initial du journal durable. Il conserve les formats existants (Kraken : 32 caractères hexadécimaux ; MetaApi : `MD_` puis 16 caractères hexadécimaux), sans recalculer l'identifiant. Le plan copié est gelé.

`validateOrderDiscoveryPages` accepte exclusivement des observations normalisées injectées. Chaque page doit certifier son compte, propriétaire, fournisseur, fenêtre, segment, curseur, fin de pagination et horodatage. Toutes les pages doivent être récentes et les deux segments complets. L'identité client, le compte, le propriétaire, le fournisseur, le symbole, le sens, le type, la quantité et la fenêtre temporelle doivent correspondre exactement. Les duplications identiques du même ticket sont coalescées ; les duplications contradictoires, plusieurs tickets, absence, pages incomplètes ou erreurs restent `unknown`.

Chaque résultat de validation contient `canAdopt=false`, `canConfirm=false`, `canResubmit=false`, y compris lorsqu'un candidat unique est trouvé. Un candidat ne contient que les champs d'identité autorisés, aucun statut d'exécution, remplissage, frais ou instruction externe. Les accesseurs des objets de données sont refusés sans être évalués.

Les bornes par défaut sont 100 lignes/page, 10 pages, 1 000 lignes, une fenêtre d'une heure, une fraîcheur de 5 secondes, une durée de 8 secondes et une tolérance d'horloge de 1 seconde. Les plafonds techniques absolus sont 100 lignes/page, 20 pages, 1 000 lignes, 24 heures de fenêtre, 5 secondes de fraîcheur, 10 secondes de durée et 5 secondes de tolérance. Ce sont des budgets de lecture, pas des plafonds financiers. Le cas de 1 000 lignes est testé.

## Limites et raccordements obligatoires

Ce module n'importe aucun SDK et ne lit ni secrets, ni horloge globale, ni réseau. Il ne garantit pas qu'un fournisseur renvoie l'identité client exacte ou une pagination exhaustive : un futur normaliseur doit préserver et prouver ces informations sans les inventer. Ses entrées sont des données JSON normalisées ; il n'est pas un bac à sable pour des objets JavaScript exécutables ou des Proxies.

Pour Kraken, la capacité SDK `cl_ord_id` identifiée précédemment reste à qualifier sur les lectures autorisées et la pagination réelle. Pour MetaApi, l'identité effectivement envoyée est `clientId` ; le `comment` ne peut pas la remplacer. Les lecteurs actuels ne préservent pas toutes les preuves nécessaires. Aucun de ces raccordements n'est livré dans ce lot.

Avant une récupération autonome, il reste à raccorder les lecteurs en lecture seule, préserver le `created_at` initial dans la requête du worker, puis ajouter une adoption transactionnelle conditionnelle et unique du ticket sur l'intent original, avec tests SQL d'isolation, concurrence, redémarrage et journalisation. La lecture du reçu existant et ses protections doivent ensuite rester obligatoires. Une recherche vide, incomplète ou ambiguë ne doit jamais permettre une nouvelle soumission. Les contrats de modification SL/TP restent distincts et non implémentés, comme documenté dans `../REMAINING-CONTRACTS.md`.

## Reproduction

Runtime utilisé :
`/private/tmp/midas-t1-node24-20261012.NRxe8k/node-v24.21.0-darwin-arm64/bin/node`

Depuis le worktree T1, avec ce runtime :

```sh
node node_modules/vitest/vitest.mjs run src/lib/live-execution/order-discovery.test.tsx --maxWorkers=1
node node_modules/eslint/bin/eslint.js src/lib/live-execution/order-discovery.ts src/lib/live-execution/order-discovery.test.tsx
node node_modules/typescript/bin/tsc --noEmit --strict --target ES2022 --module ESNext --moduleResolution bundler --skipLibCheck --types node,vitest/globals src/lib/live-execution/order-discovery.ts src/lib/live-execution/order-discovery.test.tsx
```

Aucune installation, aucun build, aucun commit ou déploiement effectué par ce sous-lot. Les empreintes additionnelles figurent dans `evidence.json` ; les manifests précédents sont conservés.
