# Qualification transport candidat ↔ repli — T1

**PASS : 1 contrôle sources, 17 contrôles natifs seed et 3 contrôles natifs
après restauration**, après les deux GO explicites du parent. Résultats
autonomes : `check-sources-results.json`, `seed-results.json`,
`replay-results.json` et leurs journaux. Les 147 appels SSH de seed et
84 appels de replay ciblent exclusivement le conteneur privé T1.
Zéro appel réseau fournisseur, paiement ou ordre. Le sémaphore partagé a été
acquis séparément avant chaque phase et libéré à sa fin par son détenteur.
Le parent est informé de la fin des tests ; aucun accès distant supplémentaire.
Il a ensuite confirmé le teardown du seul banc T1 et la préservation des
autres conteneurs/volumes ; cette vérification opérationnelle reste dans
ses preuves, sans nouvelle commande distante par cette sous-tâche.

## Sources et périmètre

- Candidat exact : `ec8f1526d9c0a4673dc6836bd8135b24aa3348c3`.
- Repli déjà figé par FINAL16 : `5cad23907f92c1321b2aedb5781a5c4fb79f830f`.
- Arbre du repli : `d7f78a5c79d415a764471bb22f1794a4382d8fe4`.
- Produit, worktrees tiers, secrets et données de production inchangés.
- Aucun autre commit de repli, image, build, reindex ou installation.

`native-transport-qualification.mjs` charge les blobs via `git show`, les
compile en VM et conserve leurs SHA-256. Les deux routes webhook, le ledger
et l'attribution MIDAS sont les vrais modules. Les effets métier sont remplacés
par une insertion fictive dans `midas.t1_transport_effects`. Cette table ne
possède aucune unicité sur `event_id`, afin de révéler un double dispatch.
La signature Stripe HMAC est calculée et vérifiée réellement avec des
valeurs exclusivement fictives. Aucun SDK fournisseur réseau n'est appelé.

Les nouveaux helpers sont préfixés `t1Rollback`. Les impacts sont UNKNOWN
car ces symboles d'audit n'existent pas dans l'index ; aucun symbole produit
ni helper d'un ancien rapport n'est modifié. Leurs appelants sont limités
au présent banc. Les anciens rapports sont préservés.

## Interface PostgreSQL autorisée

Après GO du parent uniquement, les appels SSH ciblent `purama-ovh` avec
BatchMode, StrictHostKeyChecking et ConnectTimeout. La commande distante
est limitée au conteneur privé T1 :

```text
docker exec -i --user postgres midas-t1-ledger-native-20261021 psql -X -qAt -v ON_ERROR_STOP=1 -h /tmp -U postgres -d qualification
```

La phase `replay` remplace uniquement `qualification` par `restored`.
Le SQL passe par stdin, sans DSN. Le RPC utilise `SET ROLE service_role` ;
les lectures et la table d'effets fictifs utilisent le rôle postgres du
banc jetable. Les erreurs sont réduites au code `NATIVE_SQL_ERROR` dans les
preuves. Un HTTP 500 seul ne suffit pas : les états RPC attendus sont vérifiés.

Le parent possède l'initialisation du conteneur, la migration exacte, les
tests natifs de concurrence/crash et le dump/restauration. La création de
la seule table fictive se fait par le script `seed`, après son GO. Les
ressources T08, conteneurs partagés et bases de production restent exclus.

## Séquence et contrôles

1. `check-sources` : chargement des quatre combinaisons version/transport,
   égalité des migrations et modules concernés ; aucun SSH possible.
2. GO parent puis `seed` : 17 contrôles natifs. Douze types d'événements sont
   traités une fois puis rejoués par les quatre combinaisons ; `processing`,
   `manual_review` et collision sont refusés. Un effet durable suivi d'un
   échec est mis en quarantaine et jamais répété. Signatures et secret interne
   invalides échouent avant claim. Attendu : 13 effets fictifs, dont un incertain.
3. Le parent effectue le dump de `qualification` et le restore vers `restored`,
   y compris la table fictive et le ledger. Aucun nettoyage de namespace
   automatique : un seed déjà présent est refusé pour préserver les preuves.
4. GO parent puis `replay` : 3 contrôles, 64 rejeux candidat/repli sur les deux
   routes. Les 13 effets doivent rester identiques. Une ligne processing âgée
   de plus de quinze minutes peut passer en manual_review, jamais être retraitée.

Commande locale de préparation :

```sh
/private/tmp/midas-t1-node24-20261012.NRxe8k/node-v24.21.0-darwin-arm64/bin/node audits/midas-t1-rollback-qualification-20261021/transport/native-transport-qualification.mjs --phase check-sources
```

Après leurs GO respectifs, même commande avec `--phase seed --ssh-target purama-ovh`
puis `--phase replay --ssh-target purama-ovh`.

## Limites

Ce banc qualifie les routes chargées depuis les commits et le ledger sur
PostgreSQL natif ; il ne qualifie pas un serveur Next exécuté dans l'image,
un paiement Stripe, une opération de trading ou les véritables handlers
financiers. Les preuves de concurrence, crash, dump/restauration appartiennent
au banc du parent. Une image de repli et sa promotion demandent leurs gates
propres ; aucun PASS de ce banc ne vaut autorisation de production.

## Résultats et reprise

- Douze types supportés : un seul dispatch métier fictif par événement,
  suivi de quatre rejeux croisés candidat/repli/public/interne sans nouvel effet.
- `processing`, `manual_review` et conflit : refus 500 avec état RPC exact
  vérifié. Aucun faux PASS obtenu par une simple panne de connexion SQL.
- Effet durable fictif puis échec du handler : une seule ligne, quarantaine,
  aucun rejeu automatique par les quatre combinaisons.
- HMAC invalide ou secret interne invalide : refus avant claim et effet.
- Après `pg_dump`/`pg_restore` natifs du parent : 48 rejeux d'événements completed
  et 16 rejeux d'états incertains/conflits. Aucun nouvel effet. Les 13 lignes
  projetées sur `(event_id,event_type,transport,release)` restent identiques.
  La comparaison intégrale des lignes, des ACL et des fonctions au moment de
  la restauration relève des six contrôles du parent, référencés ci-dessous.
- ESLint et diff-check PASS. Les trois jeux de résultats gardent les SHA
  des blobs Git ; `SHA256SUMS` scelle les fichiers de ce dossier.

Preuve parent relue, non rejouée : `../native-restore.json`, **6/6 PASS** ;
dump de 13 568 octets, SHA-256
`e38313e660199df986f3d67109a88e00c1b9eaaa3cd16f69cc6323d0e2b7c4ef`.
Ses snapshots source/restauré incluent les effets natifs réservés au parent,
le journal, les 13 effets du présent banc, les ACL et les trois fonctions.
Les tests natifs concurrence/crash/WAL/perte connexion du parent sont
référencés dans `../native-tests.json` ; ils ne sont pas comptés parmi nos
20 contrôles de transport. `parent-proof-links.json` fixe leurs empreintes.

Éléments transmis à T1/FINAL16 pour la coordination T08 : nouvelles preuves
natives du couple `ec8f152`/`5cad239` et maintien du ledger à la restauration.
L'interdiction de retour au binaire pré-ledger après traitement d'événements
reste impérative. Le parent a confirmé avoir retrouvé les ACK T08/FINAL16 ;
leur interprétation opérationnelle lui appartient. Aucun travail ou accès
aux ressources T08 n'a été repris ici. La qualification d'image et la fenêtre
de promotion restent distinctes des tests de sources présentés dans ce dossier.
