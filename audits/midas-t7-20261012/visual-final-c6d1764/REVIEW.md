# T7 — préparation statique paper/register, 13 octobre 2026

Sujet audité : `c6d17641ab3a8680028c93d9e83613cfe9a3ca65` (produit antérieur `10f0b6f664e2b65575f493b0184bd85c9425f7ef`). Lectures produit exclusivement par `git show <SHA>:<path>`. T1 assemble actuellement ses correctifs : ce SHA n'est pas le futur candidat visuel. Aucun constat n'est attribué à son WIP.

Statut : **PRÉPARATION STATIQUE TERMINÉE ; VISUEL, CLAVIER, ZOOM ET RUNTIME NON TESTÉS**. Aucun serveur, navigateur, fenêtre privée, build, installation ou test produit lancé. Aucun créneau T7 réservé. T1 conserve `T1_CORRECTIONS_AUTH_READERS_FIXTURES_SERIAL_VALIDATION`; la libération T8 à00:34:20Z ne constitue pas une allocation T7.

Instructions relues : AGENTS racine et T7, politique commune (POLICY_OK), LOCKS ligne MIDAS, ownership et passations T1/T8/T7. Grille Impeccable appliquée à l'existant, sans refonte ni création de PRODUCT/DESIGN. GitNexus consulté pour la navigation : index T7 historique en retard, résultats partiels, aucune certification du candidat T1. Aucun symbole produit modifié.

## Constats exploitables pour T1

Les références ci-dessous désignent les blobs du SHA sujet, jamais des numéros de ligne du WIP. Aucun de ces constats n'est un résultat navigateur.

| ID / priorité | Preuve statique | Correction proposée au propriétaire T1 et contrôle à prévoir |
| --- | --- | --- |
| T7-S01 / P2 | `src/app/register/RegisterForm.tsx:106–113,138–145` : les deux boutons de visibilité ont seulement une icône, aucun texte, aria-label ou aria-labelledby. | Donner un nom français distinct pour afficher/masquer chacun des deux champs ; tester nom, activation Espace/Entrée et conservation du focus. |
| T7-S02 / P2 | `RegisterForm.tsx:154–194` : consentement rendu par un bouton sans nom ni état checked ; label voisin non associé. `data-testid=cgu-checkbox` ne lui donne aucune sémantique. | Réutiliser une case native nommée et associée au texte, ou un contrôle checkbox complet ; conserver les trois liens accessibles séparément. Vérifier lecture de l'état, Espace et erreur de consentement. |
| T7-S03 / P2 | `RegisterForm.tsx:51–148,193–194` : labels sans htmlFor/id ; nom accessible email fourni par le placeholder, mot de passe par ses consignes ; erreurs sans id, aria-describedby ni aria-invalid. `register/page.tsx:172–180` : erreur globale sans role/live ; validation49–70 sans déplacement de focus. | Relier labels, aides et erreurs aux champs, conserver le libellé visible dans le nom accessible ; annoncer le refus et orienter vers la première erreur ou un résumé. Vérifier au clavier et avec arbre d'accessibilité ; une capture seule ne prouve pas une annonce vocale. |
| T7-S04 / P2 | `src/app/layout.tsx:127–132` expose le lien `#contenu-principal`. `register/page.tsx:136–219` ne porte ni cette cible ni main ; aucun layout intermédiaire dans le dossier register committé. | Donner une cible de contenu pertinente sur register et vérifier le saut au clavier dans le vrai layout. Un banc isolant seulement RegisterForm ne couvre pas ce parcours. |

Risques à reproduire, **pas défauts visuels/runtime confirmés** :

- **T7-R01**, double parcours d'inscription : `register/page.tsx:49–118,121–130` ne possède pas de garde synchrone d'opération en cours. Le bouton email dépend uniquement de `loading`, Google uniquement de `googleLoading` (`RegisterOAuth.tsx:25`). Prévoir promesse suspendue, double activation/Entrée et activation de l'autre méthode ; attendre une seule intention, aucun départ OAuth pendant inscription en cours. Ne pas changer le contrat Auth sur cette seule lecture.
- **T7-R02**, chaînes longues : parrainage interpolé sans règle de coupure (`register/page.tsx:165–169`) et erreur serveur sans coupure (`172–180`), conteneur global overflow-hidden (`136`). Essayer 256 caractères sans espaces à320/390 et zoom200 ; clipping/débordement à mesurer, non présumé. Ne pas masquer davantage le document pour faire passer le contrôle.
- **T7-R03**, réduction des animations register : règles CSS globales présentes (`globals.css:334–351`) mais aucune prise en compte Framer `MotionConfig/useReducedMotion` dans register ou son layout. Les entrées, hover/tap et largeur de force du mot de passe sont animées en JS. Dashboard possède déjà son MotionConfig. Vérifier register sous préférence reduce et conserver RAF/timers natifs ; ne pas déclarer la préférence honorée depuis le seul CSS.

T1 conserve exclusivement la correction **T8-AUTH-02 / PaperTradesTable** et **T8-AUTH-01 / navigation RSC register**. T7 ne touche ni table ni formulaires ni styles partagés. Le débordement390→1002 et les quatre pageerrors sont des preuves T8 reçues par T1, pas des affichages effectués par cette reprise T7. La matrice prévoit leur retest sur le futur SHA sans filtrage de console ni suppression de colonnes/noms accessibles.

## Paper : éléments conservés et contrôles préparés

- `paper/page.tsx:43–76,126` invalide le snapshot en chargement/erreur et traite HTTP avant parsing ; montant indisponible représenté par un tiret, pas un faux zéro. Guards de génération/abort et clé d'utilisateur présents. Ces lectures ne remplacent pas la recette T8 Auth/API.
- `page.tsx:128,148–150` masque le formulaire sans le démonter et rend le focus au bouton d'ouverture lors de sa fermeture interne. `PaperOpenForm.tsx:49–97` conserve UUID/intention en résultat incertain, garde synchrone inFlight et confirmation issue du reçu. Vérifier les états exacts, sans nouveau POST réel.
- Actions corrigées empilées sous640 et espacées, message break-words (`PaperOpenForm.tsx:152–163`) : **présence source constatée, rendu après patch NON TESTÉ**.
- `paper-view.ts:7–48,61–79` fixe devise USDT, scope vérifié, P&L réalisé net fourni par serveur, frais séparés, très petites valeurs non arrondies à zéro et dates UTC. Tester les limites sans inventer d'agrégat financier ni modifier le contrat T4/T6.
- `Select.tsx` contient rôle combobox, nom, état, navigation flèches/Home/End/saisie, Escape et retour de focus. Table : région nommée/tabIndex, caption/headers et action nommée. Leur comportement navigateur reste NON TESTÉ dans cette reprise.

## Livraison et limites

`MATRIX.md` contient les cas, jeux synthétiques et preuves attendues. `BROWSER-METHOD.md` décrit la voie Playwright dédiée, disponible par présence/API uniquement. `source-manifest.json` fige les blobs et les références de coordination ; `browser-capability.json` conserve le probe sans lancement. Validation documentaire uniquement dans `validation.json`.

Le vieux banc `visual-followup/run.mjs` reste historique27b9e5a, patch déjà intégré, CSS T1 mutable et iframe transformée : **ne pas l'exécuter tel quel**. Avant exécution future : allocation explicite T1 après corrections/retest T8, SHA complet réconcilié, copie QA autorisée avec manifestes et CSS du même build. Ne pas importer ce dossier de préparation comme preuve d'un candidat ultérieur.

Handoff publié dans la boîte T7 pour T1/T8. Aucun ACK de réception/final inventé. T7 ne retient aucun port ni réservation ; aucun processus créé, donc aucun processus à arrêter. La demande de préparation est livrée ; la recette visuelle attend l'allocation, sans attente active indéfinie.
