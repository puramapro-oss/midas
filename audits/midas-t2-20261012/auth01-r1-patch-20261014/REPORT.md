# AUTH01-R1 — patch minimal isolé remis à T1

Statut : **preuve locale rouge/vert, intégration T1 uniquement**. Contrôle des sources à 2026-10-13T23:42:35.249688+00:00. T1 réserve explicitement login/régression à T2 dans sa section23:36UTC ; aucun correctif concurrent trouvé sur les quatre sources lors de la remise. Aucun fichier produit, candidat, fichier transféré ou ancien WIP modifié. Nouveau commit : aucun, livraison par patch conformément au mandat courant.

## Défaut et correction

Le nouvel effet de `src/app/login/page.tsx` redirige sur la seule présence du user local. Un bearer encore frais mais refusé par GoTrue produit la décision login→dashboard alors que le middleware refuse dashboard→login. Le constat P2 et la différence avec998299f sont dans le dossier AUTH01 précédent, inchangé ; ils n'ont pas été rejoués ici. La boucle de navigation effective reste à mesurer dans un navigateur.

`AUTH01-R1.patch` modifie **un seul fichier**, `src/app/login/page.tsx` : avant la reprise automatique, GET explicite `/auth/v1/user`, bearer courant et clé anon publique, sans cookie, cache ni redirection HTTP. Seul un succès contenant l'identité attendue autorise la navigation. Réponse tardive après changement de bearer/user, déconnexion locale/SDK ou démontage ignorée ; AbortController et désabonnements nettoyés. Erreur HTTP/réseau/JSON : aucun renvoi automatique. Le patch ne modifie pas le formulaire, le mécanisme de refresh, les contrôles serveur, les routes métier ou NIYAMA/D1=C/D2=A/D4=A.

Pourquoi une vérification HTTP directe : le SDK installé auth-js2.112.2 (`GoTrueClient.ts`,3197–3260, SHA256 `02ea73ec42f9f0d95d20332b3d25a2d0c45ef1677985da3e0ddacdd4e2c6ff53`) peut appeler `_removeSession()` après `AuthSessionMissingError`, même via `getUser(jwt)` explicite. Une vérification A tardive sur le client partagé risque alors de supprimer une session B plus récente. Le correctif ne passe pas par cette méthode et n'ajoute aucun client Auth/gestionnaire de refresh. Ce motif est une lecture du SDK ; aucune reproduction supplémentaire de son comportement réel n'est revendiquée.

## Intrants et patch

- Worktree source : `/Users/matissdornier/purama/midas/.worktrees/midas-t1-integration-20261012`.
- HEAD de contexte : `998299f5281983dd3bdddce44a983eabb6bbf4c1`. **Les blobs AUTH01 sont le WIP T1 examiné, pas le contenu de ce commit.**
- Login de base git blob : `b9997e0ae1cef57017544562a4850a32b4a5fd6c` ; SHA256 `8245df71878793bf6648601ae3d1c19490924a5b9336da7d6ec2a4cd0692f3c1`.
- Login corrigé git blob : `6df438cffc0297c418b75511c747070a17bd2078` ; SHA256 `5956439937897e8b83ec196a2d9fd3243d8c32637e0a2ddf9c56daa43a584b4f`.
- Patch SHA256 : `5fa8edbe65b388c9dc4599a21cab6b7cf9c9c99c8c0d0b9fe383276a9f290973`.
- `base-manifest.json` contient aussi useAuth/client/logout ; les quatre fichiers étaient identiques au candidat au contrôle final.
- Dépendance : `subscribeToLocalLogout` et `isLocalLogoutRequested` sont les exports déjà présents dans le logout T1 capturé. Aucun ancien logout ou useAuth T2 à importer.

## Preuve légère

`acceptance.test.mjs` transpile le TSX exact base/corrigé, puis exécute LoginContent avec doubles hook/router/transport/événements synthétiques. Tout fetch extérieur au transport injecté est refusé. Les réponses retardées ignorent volontairement AbortSignal pour éprouver aussi le garde logique.

| Variante/contrôle | Résultat |
| --- | --- |
| Base inchangée | 12 cas : 11 échecs attendus, 1 succès, exit1 (`red.log`) |
| Copie corrigée | 12/12 PASS, 0SKIP, exit0 (`green.log`) |
| ESLint de la page corrigée via stdin | exit0 (`lint-page.log`, vide) |
| Syntaxe du test Node | exit0 (`syntax-test.log`, vide) |
| git apply --check puis application dans QA/apply-check | exit0 ; résultat identique octet à octet à la copie testée |

Scénarios : refus401 d'une session locale ; succès seulement après réponse et identité concordante ;403/500/JSON malformé/réseau indisponible ; identité distante B face à A ; réponses A200/A401 après connexion B ; rotation même user ; déconnexion locale avant événement SDK ; SIGNED_OUT ; démontage ; chargement/session ou user absent/indicateur logout ; filtrage du paramètre next.

Reproduction depuis le worktree T2 existant, dépendances existantes uniquement :

```sh
T2_AUTH01_VARIANT=base /private/tmp/midas-t1-node24-20261012.NRxe8k/node-v24.21.0-darwin-arm64/bin/node --test --test-timeout=15000 audits/midas-t2-20261012/auth01-r1-patch-20261014/acceptance.test.mjs
T2_AUTH01_VARIANT=patched /private/tmp/midas-t1-node24-20261012.NRxe8k/node-v24.21.0-darwin-arm64/bin/node --test --test-timeout=15000 audits/midas-t2-20261012/auth01-r1-patch-20261014/acceptance.test.mjs
```

Commandes/retours détaillés : `test-runs.json`, `checks.json`, `patch-apply-check.json`, `validation.json`. Impact GitNexus avant édition : LoginContent→LoginPage, un appelant, risque graphe LOW, zéro processus ; index83commits ancien, donc pas de certification exhaustive. Pas de réindexation ni gate lourde.

## Réception et limites

T1 vérifie d'abord les quatre empreintes de base et le patch. En cas de dérive, réconcilier le delta actuel ; ne pas appliquer aveuglément et ne pas importer les anciens lots/index/WIP. L'application du seul `AUTH01-R1.patch` depuis la racine du candidat relève de T1 après sa propre réception. `base/`, `patched/` et `apply-check/` sont uniquement des copies QA. Le test accompagne le patch ; il reste exécutable depuis son dossier de preuves et ne certifie pas par lui-même le candidat intégré.

Recette restante ciblée T1/T8 : typecheck/build de l'assemblage, navigateur sur bearer local révoqué avec GET401 (pas de rebond), reprise après succès distant, A→B/rotation/logout avec réponse A retardée, appels GoTrue autorisés par CORS/CSP existants et absence de refresh serveur. Aucune relaxation des protections pour passer. Tests doubles Node ≠ browser/multionglets, GoTrue réel, SQL ou preuve globale AUTH01. Aucun test lourd, fournisseur, clé réelle, déploiement ou ordre réel exécuté dans ce lot.

`preservation-check.json` : HEAD T2 inchangé `4bac75dde3c38eeee4ea67a348d7b0c4acc62fda`, aucun diff suivi ; trois anciens fichiers WIP et172fichiers QA précédents inchangés, ancien scellement préservé. Seuls ce nouveau dossier et la passation T2 ont été écrits. Le SHA du commit d'intégration reste à produire par T1.
