# T5 — garde Whale Alert, patch isolé pour T1

BASE: `998299f5281983dd3bdddce44a983eabb6bbf4c1`.
LOT_ID: T5-WHALE-GUARD-998299F.
TRANSFERT_T1=YES (patch + preuves seulement).
WRITES_STOPPED=YES à la remise ; fichiers produit transférés inchangés.

Deux chemins dans `whale-guard.patch` :
- `src/lib/data/whale-alert.ts` : garde au point de lecture des identifiants, avant accès à process.env/HTTP. Refus `ProviderReadError`, message `Provider read failed: contract_not_requalified`, state=failed, status=0, phases=[failed]. Aucun retrait V1 affirmé ; contrat non requalifié seulement. Les helpers legacy restent inactifs derrière la garde ; interfaces exportées et analyse locale inchangées.
- `src/lib/data/legacy-readers-boundary.test.ts` : Whale retiré de la liste des lecteurs actifs ; refus explicite avec clé absente/placeholder/synthétique et seuil défaut/zéro/personnalisé ; analyse locale conservée et contrôlée sur doublons/conflit/montant invalide/péremption. Aucun autre lecteur produit modifié.

## Preuves locales

`source-manifest.json` : base, blobs Git, SHA-256 avant/après et patch. Avant préparation ET avant remise : fichiers Whale/test identiques entre HEAD998299f, index T1 et WIP T1. Correctif donc non déjà appliqué à ces instants. `pre-handoff-check.json` conserve le second contrôle et les empreintes d'autorité. Réservation explicite T1 du 13 octobre23:36UTC lue.

`run-proof.mjs` extrait les blobs committés vers un répertoire temporaire isolé, applique le patch seulement à cette copie puis vérifie les hashes. Rien n'est appliqué au candidat ou à la source T5. Aucun .env/master lu ; environnement enfant vide hors PATH ; clés exclusivement synthétiques créées par les tests.

- RED : code original sur réponse HTTP simulée accepte [] et lit une clé synthétique/appelle fetch une fois. L'oracle exigeant zéro appel échoue comme attendu. Aucune requête réelle.
- GREEN : 12 lectures (absente/vide/placeholder/synthétique × défaut/zéro/personnalisé) +32 lectures concurrentes refusées. Compteurs VM : zéro accès aux identifiants, zéro fetch. Erreur typée/état/message/phases vérifiés. Trois seuils invalides conservent le refus de validation.
- Régression adjacente complète :14 tests PASS,0FAIL,0SKIP sous HTTP/cache mockés, transport et validateurs réels issus du SHA. Durée dans `targeted-test.tap`. Cela ne requalifie pas les autres fournisseurs.
- TypeScript5.9.3 ciblé :0diagnostic ; ESLint des deux fichiers avec configuration committée :0erreur/0warning. Le harnais utilise un stub cache générique jamais exécuté (mock explicite du test). Ce contrôle n'est pas un typecheck global.
- Node24.21.0, darwin/arm64 ; manifests des dépendances et toutes sources copiées hachés dans `proof.json`. Provenance immuable de l'intégralité des paquets non certifiée.

Commande reproductible depuis le worktree T5 existant :

```sh
env -i PATH=/usr/bin:/bin /private/tmp/midas-t1-node24-20261012.NRxe8k/node-v24.21.0-darwin-arm64/bin/node audits/midas-t5-20261012/whale-guard-998299f/run-proof.mjs
```

Initialisations du harnais corrigées avant le résultat final : global VM structuredClone manquant ; accès package.json bloqué par exports ; stub cache non générique et lib TS insuffisante. Le dernier échec du harnais est conservé dans `proof-harness-failure.json`. Aucun de ces essais n'a modifié le patch produit. Message ESLint d'environnement : répertoire Pages absent de la copie réduite ; aucune règle désactivée et zéro diagnostic lint sur les cibles. Git env vide affiche un avertissement de répertoire temporaire, puis réussit.

## Réception T1

1. Vérifier les SHA-256 des deux cibles contre `source-manifest.json` et du patch ; si les cibles ont changé, réconcilier au lieu d'appliquer aveuglément.
2. T1 seul peut exécuter `git apply --check <chemin absolu vers whale-guard.patch>` puis l'appliquer dans son candidat. Importer uniquement les deux chemins nommés ; ne pas importer le HEAD/WIP T5.
3. Rejouer la régression affectée avec le lanceur T1 sur son assemblage, ses gates d'intégration et GitNexus avant son commit. Le patch n'est ni intégré ni committé par T5 ; ACK T1 non présumé.

Limites : GitNexus impact tenté mais alias T1 absent du registre (EXIT1), donc UNKNOWN ; pas de refresh lourd ni d'index d'une autre branche utilisé comme preuve. Recherche directe sur les sources committées : unique appelant extérieur au module dans le test adjacent. Pas de build, navigateur, base, appel fournisseur, authentification, secret, achat ou ordre réel. Cette garde maintient l'indisponibilité explicite ; elle ne migre pas l'API et ne valide aucun contrat fournisseur.
