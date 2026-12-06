# Connexion — correction de disponibilité du formulaire

Base produit : f6d3c37e00dd9fc3da1f4f09fbb593782f4299c5.
Le delta produit est limité à src/app/login/page.tsx ; son test est page.test.tsx.
Aucune modification de session, droits, moteur, limite, consentement ou arrêt.

Le diagnostic passif WebKit a échoué à la 12e saisie : le champ email passe de
18 caractères en capture à 0 après le dispatch React. Aucun appel Auth n'est
émis et le formulaire présente « Adresse email invalide ». Le HTML serveur
rendait les contrôles déjà utilisables avant la fin de l'hydratation.

Correction : useSyncExternalStore fournit false au serveur et pendant
l'hydratation, puis true côté client. Les deux champs, le bouton de visibilité,
la préférence de session, la connexion et Google restent désactivés jusque-là.
Le même mécanisme est déjà utilisé par PaperOpenForm dans le candidat.

Preuves :
- e2e-webkit-passive-login.json/log : reproduction rouge sur f6 inchangé.
- login-targeted-gates.json : Vitest 1/1, TypeScript et ESLint exit 0 ; hashes
  des deux fichiers testés. Node local v26 : résultat local uniquement.
- e2e-login-hydration.json/log : build production Linux Node24.22.0 PASS,
  Chrome et WebKit PASS ; 13 scripts retenus, 6 contrôles désactivés avant
  chargement puis activés ; 40 saisies retenues par navigateur, vraie connexion,
  vraie déconnexion et navigation publique. Source f6 avec delta déclaré dirty,
  empreintes exactes enregistrées ; aucune prétention de commit propre à ce stade.
- login-hydration-hook.mjs : adaptation bornée du harnais vérifiée par SHA-256,
  aucun espion React, délai artificiel avant saisie, retry ou clic forcé.

Le premier échec unitaire venait de l'objet localStorage natif Node26 non
configuré, qui masquait le stockage DOM du test. Le test fournit maintenant deux
stockages synthétiques séparés. Le produit n'a pas été modifié pour cet échec.
Les journaux ESLint ciblés sont sans erreur (exit0). L'erreur EPERM venait du
cache npm de GitNexus ; après autorisation, l'outil révèle son incompatibilité
43/42. Impact LoginContent et detect-changes ont été tentés, graphe UNKNOWN.
La revue manuelle limite la portée à la disponibilité de six contrôles login.

Qualification complémentaire sur SHA commité et image exacte enregistrée dans
REPORT.md et release-candidate.json. Les preuves f6 et les échecs restent intacts.
Références techniques :
https://playwright.dev/docs/next/navigations#hydration
https://react.dev/reference/react-dom/client/hydrateRoot
