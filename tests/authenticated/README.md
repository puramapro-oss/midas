# Données A/B pour la recette authentifiée locale

Auteur unique : T1. **Préparé et testé comme fixture; aucun parcours Auth/API/SQL/navigateur exécuté par ce dossier.** Il réutilise l'historique synthétique T4 déjà intégré, sans créer de faux backend ni remplacer les agents. Ce n'est pas un dataset inédit pour évaluer les prévisions.

## Contrat de chargement, à réaliser après libération du créneau lourd T7

1. Démarrer un backend Auth réel et PostgREST sur une base PostgreSQL neuve, locale et jetable. Vérifier PID, cwd, ports libres et identité de cette base. Le harnais `tests/paper/schema.mjs` fournit une fonction auth.uid simulée : il ne suffit PAS comme service Auth. Ne pas utiliser une base distante, lire un .env ou réutiliser des identifiants de production. Les binaires PostgreSQL/PostgREST sont présents; aucun runtime Auth réel n'est raccordé au banc actuel.
2. Appliquer les migrations locales compatibles et vérifier les permissions/contraintes. Créer deux utilisateurs synthétiques avec l'API Auth locale; conserver les mots de passe uniquement en mémoire. Passer leurs UUID retournés à `buildAuthenticatedHistoryFixture({userAId,userBId})`. Refus des UUID invalides ou identiques; aucun jeton/session généré par la fixture.
3. Depuis l'administrateur de CETTE base jetable seulement, charger les deux profils ordinaires et les122 positions fermées. Les UUID de positions sont déterministes : charger dans une base vide; aucun upsert/écrasement de données préexistantes. Ne pas accorder de permission INSERT/UPDATE aux clients pour charger le jeu.
4. Connecter MIDAS à ce runtime via configuration de test éphémère autorisée, sans désactiver CSP, RLS, NIYAMA ou middleware. Le banc actuel n'a que des clés fictives non JWT et n'est pas un backend Auth. Ne pas masquer cette absence par une réponse `getUser` simulée ou un cookie forgé.

## Oracles et parcours à prouver sur le SHA intégré

Période fermée : du2026-10-01T00:00:00Z au2026-10-12T00:00:00Z, USDT. A=120 positions, brut1200/frais240/net960; B=2 positions, brut−20/frais4/net−24. Le jeu mélange bases `gross`/`net`; ne pas soustraire les frais deux fois. Pagination UI attendue A50/50/20, B2; respecter séparément la limite contractuelle API10. `historyOracleSql` utilise trois paramètres liés, à exécuter avec le vrai PostgreSQL; le test arithmétique local ne prouve pas son exécution SQL.

- Connexion réelle A dans Chromium/Desktop Chrome puis iPhone14/WebKit; comparer historique UI, `/api/paper/trades`, stockage SQL et `/api/export/report` sur la même période/devise. Une query `user_id=B` ne doit pas changer l'identité dérivée des cookies.
- Avec le JWT A, accès PostgREST direct aux lignes B : zéro ligne; écritures non autorisées refusées. Inverser A/B. Un403 NIYAMA pour `/api/export/trades` reste le résultat attendu, pas une raison d'activer l'export.
- Déconnexion par menu et profil, puis hook : observer l'appel Auth réel AVANT suppression locale/navigation, tenter une réutilisation du refresh token, absence de profil/permissions restaurés par réponse tardive. Un `{error:null}` local n'atteste pas la révocation. Un JWT d'accès déjà émis peut rester valide jusqu'à son expiration : ne pas revendiquer sa révocation immédiate.
- Expiration réelle et refresh, changement A→B avec réponse A retardée, refus de permission, coupure réseau/logout hors ligne, reprise. Préserver les brouillons et refuser les réponses d'une autre identité. Une révocation serveur hors ligne reste non prouvée.
- Double soumission/ouverture et clôture paper : une intention stable/un reçu atomique, erreurs et relecture sans second ordre. Aucun ordre réel, aucun Polymarket transactionnel.
- Mesurer froid/chaud et p50/p95/p99 sur ces parcours, pas seulement les pages anonymes. Enregistrer navigateur/version, PID, BuildID, SHA exact, dépendances, configuration et empreinte fixture; n'additionner aucun résultat d'autres branches.

Test de données uniquement (Node24) :

```sh
node --experimental-strip-types --experimental-test-module-mocks --import ./test/register-test-loader.mjs --test tests/authenticated/history-fixture.test.mjs
```

Responsable préparation/runtime/contrat : T1. Recette indépendante après livraison du SHA : T8 existant. Reste ouvert T8-06/08 tant que le backend et les parcours ci-dessus ne sont pas réellement exécutés. Aucun secret réel demandé.
