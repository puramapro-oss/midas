# MIDAS T2 — identité et permissions, 2026-10-12

LOCAL_DELTA_TESTED; INTEGRATION_NOT_VALIDATED. Livraison par commit local demandée explicitement par l'utilisateur; SHA final dans le handoff T2 de coordination.

## Identité et périmètre

- Session : `01a12d4f-f266-7e12-a2c1-ffbf53912d41`.
- Worktree : `/Users/matissdornier/purama/midas/.worktrees/midas-t2-identity-20261012`.
- Branche : `codex/midas-t2-identity-20261012`.
- Base : `9cf7b1d5c349b2d8b1dc2da6463c01bdb217bded`; état initial propre. Le commit contenant ce rapport est le lot T2; sa liste exacte s'obtient avec `git show --stat HEAD` dans cette branche.
- Propriété : registre T1 `midas/OWNERSHIP-MIDAS-T1-20261012.md`, y compris transferts explicites SW, useAuth, chiffrement et useRealtime. Aucun fichier produit T3/T4/T5/T6/T7 ni manifest commun modifié.
- Instructions racine/locales, politique, locks, fiche T1 et fichiers de reprise lus. Contrôle de démarrage : `POLICY_OK`.
- Aucun accès à un compte tiers, provider authentifié, DB distante, paiement/ordre, secret réel, fichier `.env*`, push ou déploiement. Pas de nettoyage ni copie du WIP principal. D1=C, D2=A, D4=A conservés.

## Défauts reproduits et corrigés

| Fichiers produit | Défaut avant correction | Comportement corrigé / preuve |
|---|---|---|
| `src/app/api/auth/callback/route.ts` | `next=@attacker.invalid` change l'autorité de la redirection | Chemin local absolu et même origine; cookies du succès préservés; erreurs génériques |
| `src/app/api/legal/my-data/route.ts` | Erreurs de 16 lectures ignorées, export incomplet présenté 200 | Erreur résolue ou rejetée => 503 générique; réponses privées/no-store; projections et filtres serveur conservés |
| `src/app/api/legal/accept/route.ts`, `cookie-consent/route.ts` | Message stockage brut dans debug / rejet non traité | Erreur générique, identité et version imposées serveur; consentement anonyme sans écriture conservé |
| `src/app/api/account/delete/route.ts` | Exceptions auth/stockage non contenues par POST et DELETE | Réponse 500 générique; quatre cas rouges avant correction, verts après; pas d'accès service quand auth échoue |
| `src/hooks/useAuth.ts` | Profil A/admin tardif restauré après logout ou passage B; session nulle ne purgeait pas refetch | Révision des requêtes, identité active, invalidation au logout/unmount, aucune restauration périmée, callback auth synchrone, stockage refusé traité |
| `src/hooks/useRealtime.ts` | Retry non annulé, callback A livré au callback B, timers doublés | Abonnement invalidé au cleanup, timer unique annulé à fermeture/succès, événements et retries tardifs ignorés |
| `public/sw.js` | Réponses API privées conservées et restituées hors ligne au compte suivant | Aucun cache API; purge anciens caches MIDAS, assets publics same-origin seulement, offline shell public seulement |
| `src/lib/exchange/encryption.ts` | Décodage hex tronquait silencieusement des enveloppes invalides | Format complet strict, clé 32 octets hex, IV 16 octets et tag GCM 16 octets; format persistant inchangé, texte vide réversible |
| `src/middleware.ts` | Cookies de révocation perdus dans les nouvelles réponses; matcher ignorait des paramètres API finissant par `.json` | Cookies conservés sur redirects/403; API et espaces protégés toujours matchés, y compris `/api/tax/2025.json`; assets statiques exclus |

Les deux handlers POST/DELETE `api/account/delete` conservent l'identité issue de getUser, le filtre owner, la confirmation explicite et les 30 jours existants; aucune nouvelle règle métier. Aucun handler GET n'y existe. Dix fichiers produit sont corrigés au total.

## Cartographie et frontières

`routes.md` et `inventory.json` : 157 fichiers API, 195 handlers, contrôles par méthode, lignes de filtres et SHA256. Un contrôle présent dans un fichier ne certifie pas toutes ses branches. Les deux routes mixtes ont des classifications GET/POST distinctes.

- Middleware : préfixe `/api/` public au sens navigation; les handlers doivent assurer l'autorisation serveur. Les 63 routes neutralisées NIYAMA ont été exécutées via le vrai middleware et le vrai matcher Next, pour anonyme et compte A : 126 refus 403 attendus. Ce sont des appels de fonctions Next réelles, pas un serveur déployé.
- Sessions : clients serveur construits par requête avec cookies; client navigateur singleton avec clé publique; service client sans persistance. A/B/anonyme/expiré/révoqué sont des états Supabase synthétiques, pas une preuve de révocation sur un tenant réel ni du délai de révocation d'un JWT déjà émis.
- Autorisations : appels directs aux routes compte/légal, refus des trois routes admin stats/users/monitoring avant création du service client. Aucun user_id fourni par l'interface utilisé pour remplacer l'identité serveur dans les parcours testés.
- Cron : helper réel `assertCronAuth` refuse secret absent ou erroné; les handlers l'appellent avant travail. `nightly-learn` et `reset-counters` ont un contrôle local explicite du secret absent. `account-deletion` délègue GET/POST à `run` protégé. Les travaux cron eux-mêmes n'ont pas été lancés.
- Webhooks Stripe public/interne : vérification HMAC réelle locale, secrets synthétiques, handlers métier remplacés par fonctions qui échouent si appelées. Signature absente/forgée/body altéré rejetés; interne exige aussi son secret; événement inconnu signé acquitté sans action métier.
- Secrets client : fermeture des imports TS/JS locaux littéraux depuis 271 composants client, 313 fichiers atteints; aucune référence à env privée ni import serveur sensible détecté. Les dépendances externes et chunks compilés ne sont pas certifiés.
- Connecteurs : AES-GCM testé sans données réelles. `exchange/balance` lit connexion par id ET user.id avant déchiffrement; export légal exclut les colonnes chiffrées. Les routes exchange restent 403 NIYAMA. Aucun appel CCXT ni credential existant lu. Compatibilité des valeurs stockées réelles non testée.
- Caches/historiques : SW et courses profils/Realtime vérifiés localement. Revue source du snapshot T6 livré effectuée, 18/18 empreintes conformes à son manifeste : compte/mode imposés, mémoire privée exclue du bus partagé, cache chat public et fermeture préalable consentement. Voir `t6-identity-review.md`; aucune certification fournisseur/DB implicite. Le chemin `useProfile` contient encore une lecture asynchrone sans garde de génération : revue/correctif à attribuer par T1, distinct du hook useAuth corrigé.
- Organisations : aucune clé org_id/tenant_id/organization_id trouvée dans le scan ciblé src/supabase. Aucun modèle multi-organisation inventé; contrat à préciser par T1/T3.

## Validation locale

Node : `/private/tmp/midas-t1-node24-20261012.NRxe8k/node-v24.21.0-darwin-arm64/bin/node`, v24.21.0. Exécuter depuis le worktree T2. Pour les commandes ci-dessous, `NODE24` désigne ce chemin, pas le Node par défaut.

```sh
NODE24 --experimental-test-module-mocks --import ./src/lib/security/test-loader.mjs --test public/sw.test.cjs src/hooks/useAuth.test.ts src/hooks/useRealtime.test.ts src/lib/exchange/encryption.test.ts src/lib/security/identity-routes.test.ts src/lib/security/server-boundaries.test.ts src/lib/security/webhook-boundaries.test.ts src/app/api/legal/my-data/route.test.ts
NODE24 node_modules/typescript/bin/tsc --noEmit --incremental false
NODE24 node_modules/eslint/bin/eslint.js --no-ignore public/sw.js public/sw.test.cjs src/middleware.ts src/hooks/useAuth.ts src/hooks/useAuth.test.ts src/hooks/useRealtime.ts src/hooks/useRealtime.test.ts src/lib/exchange/encryption.ts src/lib/exchange/encryption.test.ts src/lib/security src/app/api/account/delete/route.ts src/app/api/auth/callback/route.ts src/app/api/legal/accept/route.ts src/app/api/legal/cookie-consent/route.ts src/app/api/legal/my-data/route.ts audits/midas-t2-20261012/*.mjs
NODE24 scripts/check-niyama-decisions.mjs
NODE24 audits/midas-t2-20261012/inventory.mjs
git diff --check
```

- Suite finale après le nouveau correctif compte : **43/43 PASS, 0 skip**, voir `final-tests.log`. Décomposition : export historique 1 + routes identité 14 + frontières 5 + webhooks 4 + auth 6 + Realtime 4 + SW 5 + chiffrement 4.
- Reproduction supplémentaire : `account-red.log`, 4 FAIL attendus avant correction (POST/DELETE × auth/stockage rejeté); `account-green.log`, 14/14 identité PASS après. Les journaux historiques 39/39 et 4/4 Realtime restent conservés (seul blanc final normalisé pour diff-check), sans additionner leurs cas aux 43.
- Typecheck global et lint du delta final : **exit 0**, `final-typecheck.log` et `final-lint.log` (vides en succès). Ni règle ni restriction désactivée.
- NIYAMA canonique : **PASS**, `final-niyama.log`, en complément des appels au middleware. Les contrôles du script incluent D4 mobile.
- Build/navigation/PG : **NON EXÉCUTÉS T2**. Registre T1 courant : créneau T3 terminé après ses résultats, puis build T6, index T7 seulement après ACK; builds T2/T5 non attribués. Demande T2 maintenue. 23 Gio libres au contrôle de reprise, aucun nettoyage ni travail lourd concurrent. Aucune preuve build héritée d'un autre HEAD. Audit npm commun non rejoué : dépendances/manifests inchangés, à joindre par T1 à sa gate intégrée.
- Loader commun de base incompatible avec React CJS/Node24 : resolver de test isolé sous `src/lib/security/test-{loader,resolver}.mjs`, à réconcilier par T1 dans son manifest/loader; aucun changement à ces fichiers communs.

## GitNexus et commit

Index isolé sur la base exacte : 16727 nœuds, 28287 relations, 236 processus. **PARTIAL** : 757 points d'entrée, 545 branches, 7 limites de parcours et 33 limites d'appels omis. Pas de réindex identique.

Impacts avant écriture : useAuth CRITICAL (15 directs/8 processus), useRealtime LOW (1 direct/0 processus), encrypt/decrypt LOW (1/1 chacun), getEncryptionKey LOW (2/2), updateSession LOW (1 middleware); handlers et matcher UNKNOWN pour les entrées framework. Les impacts POST et DELETE compte ont été exécutés séparément avant le complément : UNKNOWN, aucun appelant résolu ne prouve leur absence. Avertissements communiqués avant les modifications critiques.

```sh
GITNEXUS_HOME=/private/tmp/midas-t2-security-20261012.SCaCvp/graph-home GITNEXUS_STORAGE_PATH=/private/tmp/midas-t2-security-20261012.SCaCvp/graph node /Users/matissdornier/.npm/_npx/e46929201c1128dd/node_modules/gitnexus/dist/cli/index.js detect-changes --scope all --repo midas-t2-identity-20261012 --limit 100
```

Premier résultat, avant complément compte : exit 0, **9 fichiers produit, 40 symboles, 26 processus, risque CRITICAL**. Contrôle staged final : exit0, 38 chemins alors indexés, 46 symboles, 26 processus, risque CRITICAL; enregistré dans `gitnexus-staged.log`. Seules preuves/docs complétées après ce contrôle, aucun code changé. La sortie console abrège les listes; les nouveaux tests ne sont pas indexés. Aucune exhaustivité certifiée. Le skill `midas-keyless-hardening` §Procedure 6 prescrit : **“Do not commit if GitNexus is partial/truncated/CRITICAL.”** Le premier handoff sans commit suivait cette instruction. L'utilisateur a ensuite demandé explicitement de reprendre, corriger/tester et créer un commit sur la branche T2 : cette instruction prime sur le skill. Le commit local ne transforme pas les limites GitNexus/build/DB en PASS.

## Demandes exactes et réserves pour T1/T3

1. **T1, défaut confirmé ouvert** — attribuer `src/app/api/entraide/missions/route.ts` et son test. GET sans auth utilise service_role et restitue organizer A + participant B. Le journal expose l'erreur stockage brute. Reproduction : `NODE24 --experimental-test-module-mocks --import ./src/lib/security/test-loader.mjs audits/midas-t2-20261012/reproduce-public-missions.mjs` => `CONFIRMED_OPEN_DEFECT`. Son exit 0 confirme le défaut, pas la sécurité. Définir le contrat public expurgé ou imposer l'accès authentifié approprié; corriger aussi le POST qui appelle getUser sur le service client sans cookies. Aucune édition hors propriété.
2. **T1, revue erreurs** — les catch finaux de `src/app/api/stripe/webhook/route.ts`, `src/app/api/internal/stripe-fulfillment/route.ts` et `src/app/api/financer/route.ts` restituent error.message (source). Attribuer assainissement + tests de sentinelles synthétiques; `GET /api/financer` est un catalogue public alors que sa page est neutralisée, décision d'exposition à confirmer.
3. **T1, intégration** — réconcilier loader/test discovery, réaliser build/runtime synthétiques sur le delta intégré au créneau lourd, joindre audit des dépendances commun; examiner `src/hooks/useProfile.ts` pour les réponses fetch tardives après changement d'identité. Aucun copier-coller d'un WIP d'un autre rôle.
4. **T3, droits SQL** — revue source additive réalisée; deux SQL PR24 inchangés octet pour octet, nouvelle RPC service-only et ancienne RPC révoquée même à service_role. Le serveur doit toujours imposer p_user_id. Fournir SHA et résultats PG pour ACK lié au commit : `has_function_privilege`, appels RPC anon/A/B refusés, collision UUID A/B, observation du trade B avec A, refus du réel, mutations directes trades/intents/journal/quota, élévation profiles.role/plan. Détail et empreintes dans `sql-review.md`. Aucun SQL édité par T2, aucune preuve RLS réelle déduite de mocks.
5. **T6/T7 via T1** — revue identité du snapshot T6 terminée en lecture seule, limites et conditions de réouverture dans `t6-identity-review.md`; attendre SHA final pour acceptation liée au commit. Parcours navigateur suppression compte T7 encore attendu.

Ce rapport décrit le lot local T2 et les simulations exécutées. Les empreintes des entrées de validation sont dans `validation-inputs.json`; le handoff de coordination fournit le SHA réel après commit et vérification. Les revues T3/T6 restent des observations de sources externes, pas des packages intégrés. Ce rapport n'est ni une certification d'isolation SQL/organisationnelle, ni une recette navigateur/Store, ni une autorisation de mise en production.
