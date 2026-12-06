# Specs Playwright gelées

25 fichiers portent `test.skip(true, 'PROD gelée …')` et le socle `https://midas.purama.dev`. Le run `47599355545` du commit `44d7778` a enregistré 738 skips : les tests inscrits par Playwright, développés par les boucles, sur 3 projets. Le dépôt contient 215 appels `test(` statiques dans ces fichiers. Ce registre ne réactive rien.

Ces specs sont pré-NIYAMA. Elles visent la production, attendent d'anciens parcours promotionnels, et plusieurs ne font qu'un redirect vers `/login` ou un `console.log`. Les réactiver telles quelles, ou assouplir leurs assertions pour obtenir un PASS, est refusé.

Remplacements déjà exercés sur `https://127.0.0.1:4612` :

| Spec gelée | Remplacement |
|---|---|
| `legal-complete.spec.ts`, `legal-compliance.spec.ts` | `niyama-routes.spec.ts`, `local-closure.spec.ts`, `full-final-audit.spec.ts` |
| `signout-critical.spec.ts`, `signout-flow.spec.ts`, `verify-auth.spec.ts` | `auth.spec.ts`, `auth-session.spec.ts`, `login-hydration.spec.ts` |
| `perf.spec.ts` | `local-performance.spec.ts` |
| `checkout-redirect.spec.ts` | `stripe-connect-pages.spec.ts`, `stripe-webhook-security.spec.ts`, `dispatch-stripe-invoice.spec.ts` |
| `audit-100.spec.ts`, `audit-buttons.spec.ts`, `audit-live.spec.ts`, `verify-buttons.spec.ts`, `full-audit.spec.ts`, `bugfixes.spec.ts`, `final-bugs.spec.ts`, `three-bugs.spec.ts` | contrats isolés de `local-public-contracts.spec.ts`, `security.spec.ts`, `api.spec.ts` |
| `bloc1.spec.ts`, `bloc2.spec.ts`, `bloc3.spec.ts`, `bloc4.spec.ts`, `bloc-v7.spec.ts`, `phase14.spec.ts`, `sim21.spec.ts`, `tutorial-guide.spec.ts` | `niyama-routes.spec.ts` et `p4-p5.spec.ts` pour les routes encore au contrat |
| `particles.spec.ts`, `particles-everywhere.spec.ts` | aucun. Le visuel Pollinations / particules n'est pas un contrat actuel |

Le run `47607443070` du commit `b9a96b3`, repris à l'identique par `47608769968` sur `8b029a4`, a enregistré 1512 passes et 984 skips sur 4 projets. 984 = 246 tests inscrits × 4. Ces 246 restent les scénarios gelés, pas des assertions assouplies. Ce lot ne les décommente pas et ne supprime pas les 25 fichiers.

Le projet `Pixel 5` couvre la même suite isolée. `e2e/a11y-android.spec.ts` garde les règles axe `document-title`, `html-has-lang`, `image-alt`, `button-name`, `label` et `link-name`, avec `toEqual([])`. Le run `47612551037` du commit `de2133a` a passé ces règles sur `/`, `/login`, `/register`, `/forgot-password`, `/offline`, `/status`, les six pages `/legal/*`, `/pricing`, `/changelog`, `/contact` et `/onboarding` : 64 succès, 1564 tests passés, 984 skips, 15,4 min. `checks/frozen-registered.test.mjs` justifie chacune des 246 inscriptions. Les routes legacy désactivées ne sont pas ajoutées. La session synthétique et l'axe authentifié sont dans `e2e/isolated-dashboard.spec.ts`. Leur pied de log n'est pas celui de `de2133a`. Réactiver les 25 fichiers contre `https://midas.purama.dev` reste refusé.

Les deux titres `contest-weekly` et `contest-monthly` de `bloc2.spec.ts` ne sont pas exercés par `isolated-dashboard` ni `niyama-routes`. `e2e/isolated-cron.spec.ts` reprend le refus sur `https://127.0.0.1:4612` : GET sans en-tête `Authorization`, statut exact 401, corps exact `{ error: "Unauthorized" }`. Le secret isolé n'est pas envoyé. Les assertions gelées `not.toBe(404)` et `console.log` restent dans le fichier skippé. Ce paragraphe ne les décommente pas.

Une inscription `COVERED` nomme un fichier de remplacement. Elle ne prouve pas que chaque assertion gelée est rejouée. `GET /api/cross-promo` n'est pas une attente promotionnelle : le contrat isolé est 401 `{ error: "Non autorisé" }` dans `e2e/niyama-routes.spec.ts`. Le fichier gelé reste skippé.

Les contrats ajoutés ensuite restent sur `https://127.0.0.1:4612` : le lien « Créer un compte éducatif » va vers `/register`, le document est `lang="fr"`, le pied légal de l'accueil porte exactement `/legal/cgu`, `/legal/cgv`, `/legal/privacy` et `/legal/mentions`, un mot de passe refusé par le point d'échange local reste sur `/login`, la sidebar synthétique est visible à 1280 px sans clic de déconnexion, et `/` à 768 px ne dépasse pas la largeur du document. Les 25 fichiers gelés restent skippés. Ce paragraphe ne les réactive pas.
