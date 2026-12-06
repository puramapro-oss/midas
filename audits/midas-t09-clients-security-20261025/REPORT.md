# T09 — audit clients, identité, autorisations et facturation

État : **DONE_LOCAL** pour le lot de corrections et sa qualification locale. **BLOCKED pour certification/activation externe** : ce rapport ne valide ni OAuth fournisseur, ni VAJRA déployé, ni paiement ou trading réels.

Base vérifiée : `e020582db6a4157cef0d1320df4e2401bcd36199`. Branche privée `codex/midas-t09-clients-security-20261025`. Ancien worktree T09 OSIRIS et branches T1/T07/T08 préservés. Sources/dépendances existantes réutilisées ; aucun abonnement, clé ou service créé. Le slot lourd partagé a été réservé puis libéré par T09 pour ses seuls builds/E2E. Aucun déploiement, migration partagée, paiement, ordre, modification de secret ou d'approbation financière.

## Défauts démontrés et corrigés

Sévérités qualitatives locales, sans CVSS inventé. Les fichiers `*-baseline.log` montrent les contre-exemples avant correction ; les échecs exploratoires restent conservés.

| ID | Sévérité | Cause et correction | Preuve |
|---|---|---|---|
| C01 | Élevée | Des API cookie acceptaient une mutation JSON `text/plain` issue d'une autre origine. Vérification exacte d'Origin, refus intersites et des mutations avec cookie sans Origin, avant session. Origine publique configurée respectée derrière Docker. Les transports signés sans cookie conservent leurs propres contrôles. | `api-mutation-origin.test.ts`, baseline 24 échecs sur 30 cas initiaux ; HTTP compilé |
| C02 | Moyenne | Portail Stripe et notifications renvoyaient des erreurs fournisseur/SQL brutes. Réponses génériques privées, erreur d'authentification refusée ; aucun appel Stripe après échec du profil. | `client-mutations.test.ts` |
| C03 | Moyenne | PATCH notifications vide/malformé marquait toutes les notifications lues. Sélection explicite validée, UUID bornés, propriétaire imposé, corps ambigu refusé. | `client-mutations.test.ts` |
| C04 | Moyenne | Les erreurs de lecture/écriture de préférences pouvaient produire un succès, voire une insertion après une lecture refusée. Les résultats sont vérifiés ; initialisation concurrente sans écrasement ; réponse manquante refusée. | `client-mutations.test.ts` |
| C05 | Moyenne | L'interface marquait les notifications lues malgré HTTP 503, panne réseau ou réponse non confirmée. État conservé et message accessible ; mutations sérialisées ; contenu externe rendu comme texte. | 8 tests `NotificationBell.security.test.tsx`, dont 6 régressions initialement rouges |
| C06 | Moyenne | Compteurs/TTL Redis incohérents et Retry-After négatif acceptés. Entiers et bornes vérifiés, refus fermé ; plafonds et quotas identiques. | `rate-response-boundary.test.ts`, suites quota/backtest/chat |
| C07 | Élevée (disponibilité/cohérence) | Checkout écrivait une colonne de facturation via les droits utilisateur, interdits par le trigger ; profils `public` et `midas` pouvaient diverger. Association serveur conditionnelle des deux profils avant Checkout ; identifiant existant réutilisé, conflit et écritures incertaines refusés, même clé d'idempotence conservée. | 8 tests `checkout-customer-boundary.test.ts`, SQL protect_billing_columns relu ; fournisseur entièrement simulé |
| C08 | Moyenne | Export limité à l'ancien stockage exchange : métadonnées des connexions courtier et consentements financiers absentes. Deux projections explicites ajoutées, toujours filtrées par identité serveur ; aucun ciphertext, clé ni référence interne d'approbation. | `current-data-export.test.ts`, 18 lectures isolées A/B |
| C09 | Élevée | Les GRANT directs permettaient au rôle authenticated d'écrire lui-même échéance/statut/version/date des données légales. Migration proposée retirant ces écritures directes ; lectures RLS et écritures des API service_role conservées. | `legal-acl-result.json`, PostgreSQL WASM local, ancien accès reproduit |
| C10 | Élevée | Le cron pouvait réclamer une échéance périmée après report ; un upsert pouvait réinitialiser une suppression déjà executing ; annulation sans ligne pouvait annoncer un succès. Claim lié à l'identité/date exacte, programmation atomique réservée au service, conflit explicite si prise en charge et annulation confirmée. Délai existant de 30 jours conservé. | `deletion-race.test.ts`, SQL local, migration proposée |

C07 ne rapproche pas arbitrairement des identifiants contradictoires : ce cas reste une erreur sans mutation fournisseur. Le ledger Stripe existant n'a pas été recodé. C09/C10 n'altèrent aucun document juridique ni consentement stocké. Aucun statut financier n'est transformé en approved.

## Couverture du parcours

| Domaine | Résultat | Portée exacte |
|---|---|---|
| Inscription, connexion, session, logout, ONE ID | PASS_LOCAL | Hooks/contrats Supabase, rejet anonyme/expiré/révoqué, nettoyage de session, formulaire Chrome. Aucun second fournisseur d'identité. Google complet non exécuté. |
| Redirection OAuth | PASS_LOCAL | Callback PKCE simulé, cookies et origine publique ; redirections host/userinfo/antislash/contrôles rejetées ; GET sans code HTTP local. |
| Isolation et rôles | PASS_LOCAL borné | Identité serveur, propriétaire A/B dans API/export, interdiction client des clés système, administrateur serveur ; RLS/ACL des trois tables légales exécutées en SQL local. Pas de certification de toutes les tables OVH. |
| Consentements financiers, révocation | PASS_LOCAL | Pending uniquement à la demande ; service_role et référence/autorité distinctes conservés. Les fixtures ne prouvent pas le statut actuel des consentements en production. Révocation de clé chez le courtier reste distincte de sa suppression MIDAS. |
| VAJRA | BLOCKED_CONTRACT | Aucun module/contrat exécutable VAJRA retrouvé dans ce candidat. Aucun broker parallèle ni permission implicite ajouté. Livraison versionnée et réception par son propriétaire nécessaires. |
| Quotas/budgets | PASS_LOCAL borné | Quotas existants par utilisateur/plan, compteur atomique, données Redis invalides refusées ; risque/arrêt d'urgence inchangés. Aucun budget Cloud VAJRA réel attesté. |
| Stripe et abonnements | PASS_LOCAL | Checkout/portail simulés, réutilisation client, propriété des abonnements, ordre d'événements, erreurs SQL/effets incertains ; HMAC Stripe réellement calculé localement avec secrets fictifs, ledger simulé. Aucun appel API Stripe ni paiement. |
| Export/suppression | PASS_LOCAL + MIGRATION_REQUIRED | Export de métadonnées sans clés ; planification/annulation et prise en charge contrôlées. Aucune suppression réelle. Le cron existant appelle Auth deleteUser : T01/ONE ID doit confirmer le périmètre de l'instance Auth cible avant exploitation. |
| Audit trail | PASS_LOCAL borné | Version/date serveur, registres broker et Stripe, refus d'erreurs silencieuses. Conservation juridique à l'identique ; aucune nouvelle garantie de journal immuable global. |
| CSRF, XSS, injections, SSRF | PASS_LOCAL borné | Origine exacte au middleware couvrant `/api/:path*`, validation Zod, requêtes structurées, notification échappée par React, callback local. URLs courtiers construites côté serveur, région contrainte ; aucune requête SSRF vers un tiers. Ce n'est pas une preuve d'absence universelle de vulnérabilités. |
| Secrets/logs/client | PASS_LOCAL borné | Fixtures uniquement ; erreurs expurgées, chiffrement existant testé, exports à liste de colonnes. Scan direct des modules client : zéro référence à une variable privée ; pas une analyse exhaustive des flux transitifs. |

## Tests et limites

- `acceptance-node.log` : **223/223** PASS, zéro SKIP ; `affected-routes.log` : **6/6** PASS supplémentaires (backtest/chat affectés par le limiteur).
- `client-ui-regression.log` : **32/32** PASS, composants React/jsdom ; paiement et authentification simulés.
- Tests complémentaires courtier : **10/10** Node (`broker-boundaries.log`) et **22/22** Vitest (`broker-client-isolation.log`). Totaux non dupliqués : **239 tests Node et 54 tests Vitest**, plus les contrôles SQL et HTTP ci-dessous.
- `legal-acl-result.json` : **31 contrôles** PASS sur PGlite, moteur PostgreSQL WASM en mémoire, données fictives. Aucun PostgreSQL partagé. Pas de preuve de concurrence multi-processus, WAL/crash natif ou configuration OVH.
- `local-browser-result.json` : **14 contrôles** PASS sur build Next production local et Chrome installé, contexte neuf ; réseau navigateur hors loopback bloqué, serveur arrêté après test. Première tentative sans moteur Playwright conservée dans `initial-local-browser-*`.
- Build Next local final PASS, TypeScript du build PASS ; ESLint ciblé PASS ; `git diff --check` PASS. Configuration publique synthétique `.invalid` : artefact de test, pas un candidat de déploiement.
- Les logs ont uniquement leurs espaces terminaux normalisés pour Git ; empreintes avant/après dans `log-normalization.json`. Les contre-exemples rouges ne sont pas additionnés aux passes. Les répétitions initiales/finales ne sont pas additionnées. Les 31 contrôles SQL et les 14 contrôles HTTP/navigateur sont distingués des tests unitaires.

GitNexus : index privé actualisé, impact préalable ; `applyLimit` CRITICAL (2 appelants directs, 7 parcours) signalé avant édition. Les entrées Next sont souvent UNKNOWN et les processus du graphe sont plafonnés : revue des routes/appelants et tests complètent ces limites. PDG explain sans finding sur trois frontières revues ; cela ne démontre pas l'absence de flux non modélisés. Analyse de changements pré-commit : 219 symboles touchés, 81 parcours affectés, risque CRITICAL ; les chemins source modifiés restent dans le périmètre annoncé. Les homonymes de méthodes de mocks gonflent certains rapprochements du graphe. Aucun indicateur partial/truncated dans le résultat detect_changes ; plafonds de construction de processus explicités dans le log d’indexation. Aucun merge global main.

## Migration et reprise T01

Migration proposée : `supabase/migrations/20261025093000_client_legal_write_boundary.sql`.

**Exécutée uniquement dans la base éphémère de test, jamais sur OVH/staging/production.** Elle retire les écritures directes sur trois tables légales et ajoute `midas.schedule_account_deletion(uuid,text)`, service_role seul. Pas de réécriture de données, consentements, documents, plafonds ni secrets.

Ordre d'intégration : revue du commit complet → qualifier ACL et conflit schedule/cron sur PostgreSQL natif isolé par le propriétaire base → appliquer la migration sur la cible dans une fenêtre autorisée → déployer le code ensemble → vérifier origine publique, session A/B, export, planification/annulation et webhooks en mode test. Sans RPC, la nouvelle route refuse la demande ; aucun fallback non atomique.

Rollback : conserver données, ACL restrictives et fonction additive ; aucun DROP ni restauration écrasant les reçus. L'ancien code est compatible avec la présence de la fonction mais réintroduit la course de suppression : si rollback applicatif, suspendre les seules tâches de suppression MIDAS jusqu'au correctif qualifié. Aucun plan d'effacement de compte partagé ne doit être improvisé. Le patch est un commit unique à recevoir dans T01 ; ne pas fusionner tout l'historique d'un autre terminal.

## Dépendances et actions restantes

1. **T01 / propriétaire PostgreSQL** : recevoir le commit et qualifier/appliquer la migration dans le cadre autorisé ; la concurrence PostgreSQL native et les droits réels de la cible ne sont pas certifiés ici.
2. **ONE ID / T01** : confirmer que deleteUser concerne l'instance MIDAS isolée ou recevoir le contrat de suppression commun si Auth est partagé ; ne pas effacer des identités d'autres applications sur une hypothèse.
3. **Propriétaire VAJRA** : fournir contrat versionné et runtime autorisé (identité, portée, révocation, budgets, preuves de refus). Les tests de mocks ne remplacent pas ce raccordement.
4. **Responsables release/financier** : recette externe OAuth/Stripe en environnement de test coordonné avant ouverture clients ; consentements/approbations financières et qualification fournisseur restent distincts. Aucun secret, nouveau compte, paiement ni ordre demandé dans Codex.

Les anciennes preuves de production sont historiques ; aucun statut de service ni donnée OVH n'a été relu ou modifié par cette mission locale. La réception du handoff par T01 et toute mise en production restent à confirmer.
