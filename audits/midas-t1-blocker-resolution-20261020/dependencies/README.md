# T1 — revue différentielle des livraisons réservées

20 octobre 2026. Cible T1 examinée :
`877371a4058aa26de3dcfba7595ebf5ddbebc97a`.
Sources propriétaires en lecture seule. Après revue, extension du mandat T1 :
import exact des trois fichiers Alertes seulement, sans modifier leur contenu.
Aucun test invariant rejoué, commit, fusion de branche, SSH, secret,
fournisseur ou ordre.

## Nouveautés et décision d'intégration

| Lot | État réel | Intégration proposée |
| --- | --- | --- |
| T07 Alertes, produit `b8135a7`, preuve `cdb87c2` | Nouveau depuis la revue précédente. Validation positive, accessibilité, texte honnête de simulation locale. Claim libéré, worktree propre | Trois fichiers indépendants reçus exactement dans T1 sur mandat d'intégration ; quatre tests affectés et lint PASS. Aucun append BATON/task_plan propriétaire importé |
| T07 Signaux, `c257d3d` | Ancienne livraison non intégrée ; nouveau défaut temporel reproduit dans son contrat pur | Demander la correction de fraîcheur avant qualification du lot Signaux ; le lot Alertes n'en dépend pas |
| T08 Clients, produit `a73dbb0`, preuve `02db0c1` | Aucun nouveau commit. Contrats checkout et ledger livrés localement ; nouveau défaut croisé SQL → handler → ledger reproduit | Ledger non qualifié tant que l'erreur SQL résolue peut devenir completed. Sous-lot checkout dissociable techniquement, à recevoir explicitement du propriétaire |
| FINAL16 T03 IAO/KARTA `3941b7e` | Inchangé, propre, non intégré au canon consommé | Aucun nouvel artefact consommable ; ne pas importer sa branche dans MIDAS |
| FINAL16 T04 SMARANA `3e495cd` | Inchangé, propre, non intégré au canon consommé | Réconciliation canonique/raccordement réservés T16/T03/T04 |

La liste exacte des 6 fichiers T07 et 14 fichiers T08, leurs Git blobs et
SHA-256 figure dans `integration-manifest.json`. **Les vingt chemins T1 sont
tous encore identiques à leur base commune `316a070`, ou absents pour les
ajouts.** Aucune collision de contenu constatée ; cela prouve la
compatibilité du delta, pas sa qualification métier ni son autorisation de
déploiement.

Les registres libèrent les écritures propriétaires et annoncent les livraisons
locales. Aucun nouvel ACK propriétaire de déploiement n'a été trouvé. T1 a
ensuite autorisé la réception exacte d'Alertes dans son propre worktree au
titre du mandat utilisateur d'intégration des livraisons validées. Cela
ne donne pas d'autorité sur les worktrees tiers ni sur la production.
Les notifications/demandes prêtes à transmettre sont dans
`OWNER-REQUESTS.md`. Les worktrees tiers restent intacts.

## Fichiers candidats

**T07 Alertes — indépendant, trois chemins :**

- `src/app/dashboard/alerts/page.tsx`
- `src/app/dashboard/alerts/CreateAlertModal.tsx`
- `src/app/dashboard/alerts/alerts-ui.test.tsx`

**T07 Signaux — correction temporelle à recevoir, trois chemins :**

- `src/app/dashboard/signals/page.tsx`
- `src/app/dashboard/signals/signal-contract.ts`
- `src/app/dashboard/signals/signals-ui.test.tsx`

**T08 Checkout — découpage possible, sept chemins :**

- `src/app/api/stripe/checkout/route.ts`
- `src/app/api/stripe/checkout/availability.test.tsx`
- `src/app/subscribe/SubscribeClient.tsx`
- `src/components/landing/Pricing.tsx`
- `src/components/shared/UpgradePrompt.tsx`
- `src/lib/stripe/checkout-idempotency.ts`
- `src/lib/stripe/checkout-idempotency.test.ts`

Ce sous-lot rend obligatoire le UUID d'intention, le conserve dans les trois
interfaces et dérive une clé Stripe liée à l'identité serveur. Il dépend
toujours des routes, de l'authentification, des plans, du stockage de facturation
et de Stripe existants. La livraison ne prouve pas un paiement réel.

**T08 Ledger — blocage SQL à corriger, six chemins interdépendants :**

- `src/app/api/internal/stripe-fulfillment/route.ts`
- `src/app/api/stripe/webhook/route.ts`
- `src/lib/security/webhook-boundaries.test.ts`
- `src/lib/stripe/webhook-ledger.ts`
- `src/lib/stripe/webhook-ledger.test.ts`
- `supabase/migrations/20261020170000_stripe_webhook_ledger.sql`

`docs/CLIENTS-API.md` est le quatorzième chemin T08 : documentation de l'ensemble,
à actualiser si seul le sous-lot checkout est reçu. Ne pas annoncer un ledger
actif quand son code ou sa migration restent exclus.

## Deux défauts reproduits sans modifier les propriétaires

### T07 — observation future classée active

`parseSignalsPayload` vérifie seulement la date d'expiration contre `now` pour
classer l'état active. Il ne vérifie ni `created_at <= now`, ni
`created_at <= expires_at`.

Sur le vrai module du commit T07, transpilié en mémoire :

1. Création à `now + 60 s`, expiration à `now + 120 s` → `active`.
2. Création à `now + 120 s`, expiration à `now + 60 s` → `active`.

Attendu : rejet ou fraîcheur inconnue, jamais active. Preuve :
`T07-temporal-contract.json`, avec l'empreinte du fichier.
Il s'agit d'un contre-exemple du validateur UI ; aucune ligne de production
falsifiée, session ouverte ou requête API exécutée.

### T08 — erreur SQL silencieuse transformée en completed

Composition réelle des blobs T08 `withStripeWebhookClaim` et
`handleInvoicePaymentFailed`, transpiliés en mémoire. Fixtures : événement
`invoice.payment_failed`, abonnement fictif, écriture `profiles.update`
retournant `{data:null,error:{code:"42501"}}` sans rejeter sa Promise.

Résultat observé :

- le handler ignore `error` et se résout ;
- le ledger appelle `complete_stripe_webhook_event` ;
- résultat `processed`, sans appel de quarantaine.

Preuve : `T08-silent-sql-error.json`, empreintes des deux sources et ordre des
RPC fictives. Aucun appel réseau, SQL ou Stripe réel. Les tests T08 existants
traitent un handler qui lève une erreur ; ce contre-exemple vérifie une erreur
Supabase résolue normalement. Une projection d'abonnement non écrite ne doit
pas être présentée comme terminée ni rendue définitivement non rejouable.

La même revue révèle plusieurs autres mutations non vérifiées dans le handler
canonique. Elles sont à auditer par T08 ; seul le chemin
`invoice.payment_failed` décrit ci-dessus est reproduit ici.

### Retour arrière T08

La migration ajoute une table/RPC et ne nécessite pas de supprimer des données.
Cependant, revenir à un ancien binaire ne respectant pas le nouveau ledger peut
réappliquer des livraisons Stripe déjà marquées completed. **Le rollback de
schéma n'est pas une preuve de rollback métier.** Demander un plan préservant
les reçus, mettant les livraisons concernées en attente de manière coordonnée
et réconciliant les effets avant tout replay. Aucun changement de webhook ou
de service partagé n'a été exécuté.

## Preuves acquises, non répétées

Les rapports propriétaires ont été lus et leurs empreintes enregistrées dans
`evidence-and-receipts.json`. Les nombres suivants sont leurs résultats
documentés, pas de nouvelles exécutions T1 :

| Livraison | Preuves réutilisables | Limites maintenues |
| --- | --- | --- |
| T07 Alertes b8135a7 | UI 4/4, Vitest 360/360, TypeScript/lint, build 184 pages ; GitNexus moyen, deux flux UI | E2E Auth échoue avant navigation dans initdb/SysV ; aucun PASS navigateur |
| T07 Signaux c257d3d | UI 5/5, suite 356/356, tsc/lint ; sources inchangées | Nouveau contre-exemple temporel hors tests initiaux ; aucun PASS intégré |
| T08 a73dbb0 | Delta Node 15, clients Node 88 + Vitest 38, suite Vitest 351, paper 49, PostgreSQL jetable et build 184 rapportés PASS | Erreur SQL silencieuse non couverte ; Stripe réel, migration cible, VAJRA/IAO et visuel non qualifiés |

Les comptes ne s'additionnent pas : plusieurs suites se recouvrent.
Les échecs historiques sentiment cités par T07/T08 sont corrigés dans T1 par
le lot précédent ; cela ne valide pas les autres contrats propriétaires.
La présente sous-tâche ajoute **trois contre-exemples isolés**, aucune suite
historique ni test fournisseur. Après import du delta Alertes, les quatre
tests affectés ont été exécutés dans T1 : **4/4 PASS**, sans ajout à une suite
historique cumulée.

## Réception exacte du delta Alertes

Les deux fichiers existants correspondaient octet pour octet au parent du
commit propriétaire ; le test était absent. Vérification dans
`alerts-base-check.json`. Import de blobs exclusivement depuis `b8135a7`,
empreintes vérifiées après copie dans `alerts-import.json`.

GitNexus avant modification : `CreateAlertModal` LOW, un appelant direct
`AlertsPage`, flux UI `Cn`/`UseModalA11y`. `AlertsPage` et `handleCreate` :
UNKNOWN faute d'appelants résolus ; route Sidebar, rendu JSX et référence E2E
confirmés directement. Aucun HIGH/CRITICAL obtenu, aucun index reconstruit.
Preuves : `alerts-impact.json`, `alerts-handleCreate-impact.json`.

Skill `vercel:react-best-practices` retrouvé et lu dans le cache `.codex`
(chemin `/private/tmp` du catalogue absent). Revue bornée : composants clients
existants, état local et mises à jour fonctionnelles, données dérivées sans
effet supplémentaire, aucun fetch/action serveur ajouté, validation numérique
dans le bouton et son gestionnaire, libellés/ARIA et focus du hook existant.
Le delta ne crée pas de dépendance ni de waterfall réseau. Il ne certifie pas
les interactions navigateur encore bloquées dans le banc propriétaire.

Node 24 : `alerts-tests.log` **4/4 PASS** ; `alerts-lint.log` PASS, zéro
diagnostic. Aucun build lancé : gate finale laissée au lot T1 commun.
Signaux, Stripe et tous les worktrees propriétaires restent non modifiés.

## IAO/SMARANA — état précis

`iao-smarana-current.json` confirme :

- IAO canonique `1082917`, 17 chemins non committés conservés ;
- SMARANA canonique `ee62f1b`, 7 chemins non committés conservés ;
- T03 `3941b7e` et T04 `3e495cd`, propres et inchangés ;
- paquet consommé SHA-256
  `7753de5ffba994ee028a4a077c8c42950b041774a10dd9726e58d2ec63c1cfec` ;
- aucun nouveau reçu propriétaire T03/T04 depuis `877371a`.

L'ancien paquet ne fournit toujours pas dans `ask` la preuve de consentement/
révocation mémoire, l'annulation amont et la preuve de fin nécessaires à MIDAS.
Les autres modules AKASHA de l'archive ne prouvent pas leur raccordement à ce
point d'entrée. Aucun moteur alternatif ni modèle payant ajouté.

## Bilan

- **PASS** : comparaison des 20 chemins, absence de collision Git, actualité
  des commits, lecture des preuves, sous-lot Alertes reçu exactement et quatre
  tests affectés PASS.
- **FAIL** : T07 fraîcheur future/inversée ; T08 erreur SQL marquée completed.
- **BLOCKED** : correction/réception des lots concernés, contrats IAO/SMARANA,
  migration et qualification Stripe, E2E Auth/SysV, fenêtre FINAL16.
- Aucun composant réservé déclaré terminé en production. Les demandes sont
  préparées, pas envoyées par cette sous-tâche.

## Complément — découpage autonome T08 Checkout

Sur demande T1 avant figement, les sept chemins Checkout listés plus haut ont
été revus ensemble : **cinq fichiers produit et deux fichiers de tests**.
Le sous-lot est techniquement dissociable du ledger non qualifié. Aucun
import vers `webhook-ledger`, aucun handler de fulfillment, aucune migration
ou mutation de droits n'est ajouté par ces sept fichiers. La recherche des
appels `/api/stripe/checkout` retrouve trois consommateurs UI, tous inclus
(hors simple référence middleware).

La route continue d'authentifier via `auth.getUser()` et de sélectionner le
profil selon l'identité serveur. Le corps utilisateur ne fournit pas
l'identité faisant autorité. Le nouveau helper dérive la clé Stripe avec
`user.id`, plan, période et UUID d'intention ; la même intention est stable,
et deux utilisateurs ne partagent pas leur clé d'idempotence. Les interfaces
gardent le UUID dans un ref tant que le composant reste monté ; il ne s'agit
pas d'une persistance après rechargement.

Aucun import ou réponse de ce delta ne sélectionne les clés Kraken/MetaApi,
`MIDAS_PERSONAL_OWNER_ID` ou le coffre du propriétaire. Le prérequis de stockage
de facturation existant reste fail-closed, avant création du client Stripe ou
de la session. Le sous-lot ne donne donc aucun accès aux secrets financiers
personnels et ne dépend pas de la table `stripe_webhook_events`.

**Périmètre minimal proposé à T1 :** les cinq produits et deux tests Checkout,
sans `docs/CLIENTS-API.md` pris intégralement puisqu'il annoncerait aussi le
ledger exclu. Documenter seulement le changement de contrat concerné :
`idempotencyKey` UUID devient obligatoire. Les trois clients internes sont
mis à jour ensemble ; un client externe ancien sans ce champ reçoit 400.

**Impact relu :** GitNexus upstream sur `POST` checkout, `SubscribeClient`,
`Pricing`, `UpgradePrompt` retourne UNKNOWN, zéro appelant résolu. Les
appelants HTTP/JSX sont corroborés par lecture directe ; aucune conclusion
LOW ou absence d'effet n'est inférée du graphe. La zone touchée est le
démarrage de souscription et sa gestion d'erreur, pas les courtiers.

**Gates affectées si T1 reçoit ce sous-lot :** les deux cas du helper
(stabilité et séparation utilisateur/plan/période), les deux cas de route
existants (401 anonyme, 503 avant tout effet), lint/TypeScript communs.
Ajouter une composition de route entièrement fictive vérifiant le succès,
le retry et l'identité serveur, plutôt que rejouer toute la suite T08.
La revue présente n'a rejoué aucun test ni modifié de code Checkout.

**Conclusion : intégration locale possible sans attendre le correctif ledger**,
sous réception ciblée et gates affectées. Elle ne certifie pas les paiements,
les webhooks, la projection d'abonnement ou le parcours clients réel. Les
blocages T08 SQL/rollback documentés ci-dessus restent attachés au lot ledger
et à la qualification globale, pas à ce sous-lot indépendant.

## Qualification du sous-lot Checkout et exclusion du candidat

Cette qualification complète et **remplace la proposition d'intégration**
ci-dessus. Les sept blobs ont été reçus exactement dans T1, après contrôle
des bases (`checkout-base-check.json`, `checkout-import.json`), puis retirés
du candidat sur décision T1 après démonstration d'un défaut de continuité
au rollback. Aucun autre changement intermédiaire n'existait sur ces chemins :
leurs SHA correspondaient encore aux blobs reçus avant restauration au HEAD.
Les deux fichiers nouveaux ont été préservés avant leur retrait du produit.
`checkout-exclusion.json` fournit les sept chemins, SHA et copies exactes
sous `pending-checkout/`, suffixées `.txt` pour ne pas entrer dans le build.

Impacts supplémentaires : `Pricing.handleCheckout` LOW, un appelant `onClick`
dans `getCtaProps`, aucun processus résolu. Les autres symboles sont UNKNOWN
dans l'index en retard de deux commits ; les trois appels HTTP et leurs
connexions JSX ont été revus directement. Aucun reindex concurrent lancé.

**PASS en isolation : 14 tests**, tous sans réseau ni paiement :

- 2 tests Node du helper exact livré par T08 ;
- 2 tests Vitest de disponibilité livrés par T08 ;
- 10 tests de composition des routes ancienne/nouvelle : authentification,
  quatre payloads refusés, retry, isolation de deux sessions, choix
  serveur des prix, erreur fournisseur et contre-exemple de rollback.

Les 10 tests vérifient les réponses des véritables fonctions `POST` dans un
banc où Stripe, Supabase et les cookies sont fictifs ; `fetch` interdit tout
réseau. L'idempotence Stripe est représentée par une table en mémoire.
Elle ne constitue pas une preuve de paiement réel, de session navigateur,
de fulfillment ou de garantie du fournisseur.

`checkout-route-tests.log` : **12/12 PASS**, 231 ms.
`checkout-helper-tests.log` : **2/2 PASS**, 90 ms.
`checkout-lint.log` : sept blobs source analysés via stdin avec leur nom
d'origine, plus les trois fichiers du banc, **zéro diagnostic**.
Les sources exactes ont été préservées ; seul le banc transpose leur format
pour les charger depuis des fichiers de preuve. Le premier essai du loader
Node ne couvrait pas `audits/`, et le premier loader Vite supposait esbuild
disponible : ces défauts du banc ont été corrigés avec le loader borné et
TypeScript déjà installés, sans ajouter de dépendance ni modifier le produit.

**FAIL de qualification rollback**, preuve
`checkout-rollback-reproduction.json` :

1. La route candidate traite le UUID fictif
   `0fca7502-bb33-4a30-a29f-c75148dbad1b` avec la clé dérivée
   `midas-checkout-0e6584e6632cad527db03f15f7cdc97cadddf5abe16f18a8785c7c3e8f27ab2f`.
2. La route du HEAD reçoit ensuite le même UUID, utilisateur et payload.
   Elle transmet le UUID brut comme clé Stripe.
3. Les deux routes renvoient 200, mais le fournisseur fictif enregistre
   `session-1` puis `session-2`. Zéro appel réseau.

Le gate existant `assertBillingStorageAvailable` interroge uniquement
`billing_storage_available`. La migration
`20261017100500_billing_storage_probe.sql` vérifie la présence de deux tables
et d'une RPC ; elle ne fournit aucune pause Checkout ni réconciliation
des intentions en cours. Aucun protocole de rollback compatible n'est donc
prouvé avec la configuration existante. Supprimer une table, modifier un
secret, couper un proxy partagé ou prétendre qu'un ancien binaire comprend
la nouvelle clé ne serait pas une procédure recevable.

**Contrat à qualifier par T08 avant réception :**
`idempotencyKey` devient un UUID obligatoire. Les trois clients internes
sont livrés ensemble ; l'ancien client sans UUID reçoit 400, donc aucun
nouvel effet. Les intentions survivent seulement au montage du composant,
pas au rechargement. La requête d'un nouveau client est syntaxiquement
acceptée par l'ancien serveur, mais sa continuité d'idempotence n'est pas
préservée. Il faut un rollback compatible avec la clé dérivée et/ou un
protocole de pause et réconciliation testé, en conservant l'isolation des
utilisateurs. Ne pas reprendre automatiquement une intention incertaine
pendant la transition.

**État final :** Alertes reste le seul sous-lot produit reçu par cette
sous-tâche. Checkout est préparé et testé, **BLOCKED pour déploiement** par
la transition/rollback à corriger chez T08, indépendamment du défaut de
ledger. Aucun besoin de clé nouvelle ou d'approbation financière pour ce
correctif technique. Les sept chemins produit Checkout sont revenus au
HEAD ; aucun build, commit, migration ni déploiement n'a été exécuté.

Reproduction avec Node 24 déjà installé :

```sh
node --import ./audits/midas-t1-blocker-resolution-20261020/dependencies/checkout-test-loader.mjs --test audits/midas-t1-blocker-resolution-20261020/dependencies/pending-checkout/src/lib/stripe/checkout-idempotency.test.ts.txt
node node_modules/vitest/vitest.mjs run --config audits/midas-t1-blocker-resolution-20261020/dependencies/checkout-vitest.config.mjs
```

## Réception de la correction Signaux T07 — après T1 `2abbc0e`

Nouvelle livraison propriétaire vérifiée :
`cfa43dd7f16a397549bf2f961fd98b8bebfab9d3` (produit) et
`69a04381adc1a1152aa421ce3a6ea4a77d6b912e` (preuves).
Le claim `MIDAS-T07-SIGNALS-TEMPORAL-20261020` est `RELEASED` depuis
18:33:40Z ; LOCKS et handoff T7 concordent. Le worktree propriétaire est
propre et n'a reçu aucune écriture de T1.

Réception cumulative de **trois fichiers seulement**, depuis l'arbre
`cfa43dd` : `src/app/dashboard/signals/page.tsx` (livré initialement dans
`c257d3d`, inchangé depuis), `signal-contract.ts` et `signals-ui.test.tsx`.
Le fichier existant correspondait à la base T07 ; le contrat et son test
étaient absents de T1. Aucune collision avec le HEAD T1
`2abbc0ea4f9114cdc9ffe43aff53754eece505c8`.
`signals-base-check.json` conserve les bases, ownership et SHA ;
`signals-import.json` confirme les trois copies exactes.

GitNexus a été interrogé avant copie, sans reindex : `formatDate` et
`formatTime` LOW, un appelant direct `SignalsPage`, aucun processus affecté.
`SignalsPage` et `filtered` UNKNOWN ; les parseurs sont nouveaux dans T1
et absents de l'index. La revue directe vérifie le trajet unique
`loadSignals` → parseur pur → affichage, ainsi que le GET `/api/signals`
déjà authentifié. Aucun risque HIGH/CRITICAL obtenu. Les imports UI existent
dans T1 et les six noms d'agents publics concordent avec le bus T1.

Le composant gère explicitement erreurs HTTP, payload illisible, réponse
vide et observations rejetées. L'AbortController et la garde de requête
empêchent les lectures UI concurrentes et l'application d'une réponse après
démontage. React échappe les textes reçus ; aucune interprétation HTML,
action financière, génération d'ordre ou exposition de mémoire privée n'est
ajoutée. La lecture demeure manuelle et son heure de réception est affichée ;
elle ne certifie pas un flux en continu.

**PASS après import : 10 tests ciblés** :

- `signals-ui-tests.log` : **7/7**, 874 ms ;
- `signals-temporal-tests.log` : **3/3**, 179 ms ;
- `signals-lint.log` : trois fichiers reçus et nouveau banc, zéro diagnostic ;
- diff-check et exactitude des blobs vérifiés.

Les deux contre-exemples exacts de `T07-temporal-contract.json` sont rejoués
contre le contrat réellement reçu : création future et intervalle inversé
passent désormais de `active` à `unknown`, sans changer les dates sources.
Un intervalle cohérent actif reste actif, témoin positif contre un rejet
indifférencié. Résultats dans `signals-temporal-regression.json`, avec le
SHA du code exercé. L'ancien rapport FAIL et son empreinte sont conservés ;
la nouvelle preuve résout ce défaut, elle ne réécrit pas l'historique.

Les preuves propriétaire TypeScript, build et suite globale n'ont pas été
rejouées ici. Son compte rendu signale 1037 tests Node PASS, deux FAIL hors
delta et un SKIP ; ces échecs ne sont pas masqués ni attribués au correctif
Signaux. Les gates communes T1 sont laissées au parent sur le candidat final.

**État actualisé :** Alertes et Signaux sont reçus localement ; Checkout et
ledger T08 restent exclus. Le défaut temporel T07 est **PASS corrigé**.
L'E2E authentifié Chrome/WebKit reste **BLOCKED_ENVIRONMENT** dans la preuve
propriétaire (IPC SysV PostgreSQL avant navigation). Aucun déploiement,
ordre, secret, consentement ou fichier de travail tiers n'a été modifié.
