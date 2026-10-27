# Diagnostic WebKit — échec conservé

Candidat exact `760adaf0c8192256fbff002344f119253efcc7ef`, checkout propre.
Playwright 1.62.1, Chrome 151.0.7922.34 et WebKit 26.5, Node 24.22.0 Linux.
La commande E2E termine avec exit1 ; son rapport reste `passed:false`.

Chrome termine sans pageerror. WebKit consigne les 17 contrôles critiques,
7 contrôles de sécurité et 25 cas de faute paper, puis échoue au contrôle strict
sur deux erreurs `/127.0.0.1:4612/api/daily-gift due to access control checks.`
Aucune preuve broker ne résulte de ces tests à marché synthétique.

La reproduction `webkit-navigation-control.mjs` utilise seulement un serveur
HTTP loopback et une page vide, sans application, authentification, service
worker ni requête inter-origines. `webkit-navigation-control.json`, produit à
21:22:17 UTC, compare la navigation et son contrôle pour chaque navigateur :

| Contrôle | Chrome | WebKit |
|---|---|---|
| Fetch sans navigation | HTTP503 reçu, zéro pageerror | HTTP503 reçu, zéro pageerror |
| Fetch pendant navigation | Contexte détruit, zéro pageerror | TypeError catchée ; même pageerror « access control checks » |
| Rejet de promesse non géré | 0 | 0 |
| Requête API reçue pendant navigation | 0 | 0 |

Le code MIDAS du GET daily-gift possède déjà un try/catch. Le défaut de login
antérieur est corrigé et testé séparément. Aucun correctif spéculatif du modal,
filtre pageerror, assouplissement CORS ou désactivation de garde n’a été ajouté.

La reproduction prouve un mécanisme WebKit de signalement lors d’une annulation
de navigation. Le rapport E2E initial n’horodate pas chaque occurrence : il ne
permet pas d’établir cette corrélation individuellement pour les deux erreurs.
Un signalement primaire Playwright décrit le même comportement côté WebCore :
[issue 43120](https://github.com/microsoft/playwright/issues/43120).
Aucune version corrigée n’est établie par ce dossier ; aucun upgrade aveugle.

Prochaine action T05 : démontrer un correctif moteur applicable sur cette
reproduction minimale, puis rejouer le contrôle touché et qualifier l’artefact
OCI exact. T08 conserve le verdict FAIL tant que le contrôle strict ne passe pas.
Le smoke de l’image exacte et l’E2E du même SHA restent deux preuves distinctes.

SHA-256 du rapport E2E :
`a4b9b465d683b137781632df4d261cc5328b438138507755a35b9e23a02e4ef3`.
SHA-256 de son log :
`0a97e4bbd1d138e19db068aec2d2b17a52071730fa3540b72082640e7f4719ea`.
