# T08 — déblocage MIDAS, runtime démo et PostgreSQL

Contrôle frais : `2026-10-27T10:05:21Z`.

Verdict : **BLOCKED**, avec préparation locale et staging source exact **PASS**.
Ce verdict ne vaut ni déploiement, ni ACK PostgreSQL, ni qualification E2E ou
broker.

## Périmètre et candidat

- candidat T01 : `ce8939ed5e9d3425b142cf6076ff8e34b5c73e2b` ;
- arbre : `17e522fd635dd8faba4fefa1d50c580c2d8eb8bf` ;
- worktree T08 isolé, sans modification de fichier produit ;
- migration additive démo uniquement :
  `20261026210000_demo_account_isolation.sql`, SHA-256
  `22c99a6689ec839758aeca93b6036f26fc78fd172d3cf35d61d17455551504a4` ;
- aucune migration historique rejouée, aucune base production écrite.

GitNexus a été demandé avant travail. L'appel a échoué avant analyse sur
`EPERM mkdir /Users/matissdornier/.npm/_cacache`; le rayon d'impact reste donc
`UNKNOWN`. Aucun symbole applicatif n'a été édité : ce commit ajoute uniquement
ce dossier d'audit.

## PASS — source exacte et préparation E2E

La cible dédiée était absente avant écriture. L'archive Git exacte a été déposée
sous :

`/srv/purama-data/midas-e2e-runner/ce8939ed5e9d3425b142cf6076ff8e34b5c73e2b/source/`

- archive : `55 629 989` octets ;
- SHA-256 local et distant :
  `156c603eb7f7fd07beb414619fff8127468b2313f2859741a442a3ba84d4394f` ;
- reçu distant : `receipts/staging-summary.json`, SHA-256
  `23867c6cfe1dac34c06eb6a49685853bca79d467bd899a2a9b9352c427a13ef5` ;
- OCI Auth/Valkey/Playwright/PG déjà validés réutilisés par référence au reçu
  immuable du staging `29cc62e...`, SHA-256
  `17e5c499103f164d8bf2526546d53c7270feca33d9031cb2e18a33cf5c319af4` ;
- aucune copie des `2 216 553 256` octets OCI, aucun build, daemon, conteneur,
  service ou volume existant touché ;
- après staging : `/srv` libre `491 370 758 144` octets, `/` libre
  `8 712 663 040` octets.

## PASS — PostgreSQL isolé réutilisé, contrats et protections

La preuve native fraîche du même SQL est réutilisable, car le hash du fichier
est identique au reçu du `2026-10-26T21:57:46Z`. Elle a exécuté PostgreSQL 15.8
en IPC privé, réseau `none`, tmpfs privé, sans volume et sans écriture
production : **8/8 PASS**. Elle couvre six tables, droits/RLS et audit
append-only, état inconnu/idempotence, crash immédiat et rejeu WAL, restauration
logique séparée, arrêt global et stop personnel, puis vérifie qu'un rejeu de la
migration échoue sans altérer les données. Elle ne qualifie ni panne hôte, ni
restauration d'un backup production.

Tests frais sur le SHA exact :

- `vitest` : **98/98 PASS** — portée compte, marché démo et composition runtime ;
- `node --test` : **10/10 PASS** — vérificateur backup, préflight chiffrement,
  readiness/rollback et plafonds staging ;
- quatre services MIDAS observés `healthy`, restart `0`, image commune
  `sha256:b9c754fb5c5fbe1ca6217967f33a5285f69512d48c9704be60a208a216165ab3` ;
- `LIVE_TRADING_ENABLED=false` sur les quatre ; aucune variable, limite,
  consentement, arrêt, image ou service modifié ; zéro requête d'ordre.

Une image de rollback historique demeure localement disponible, notamment
`purama-midas:5cad239...` / `sha256:3226cb...`; cette présence et les tests de
contrat ne constituent pas un rollback exécuté. Aucun déploiement n'a eu lieu.

## BLOCKED — éléments non exécutables dans l'autorité courante

1. **E2E conteneurisé** — `podman`, `rootlesskit`, `nerdctl` et `slirp4netns`
   sont absents. `runc` seul ne fournit pas le contrat réseau/runtime rootless
   approuvé. Le Docker partagé et containerd restent interdits. Responsable :
   propriétaire infrastructure/FINAL16, qui doit fournir un exécuteur isolé ou
   une autorisation exacte distincte. État : `NOT_RUN`.
2. **Backup frais hors OVH + restauration** — destination canonique
   `/Users/matissdornier/.local/share/midas/recovery` présente, propriétaire
   attendu, mode `0700`, mais non inscriptible par ce runtime. La chaîne reste
   indivisible ; aucune sauvegarde partielle créée. Responsable : propriétaire
   de cette destination, pour exécuter la chaîne existante ou accorder cette
   seule écriture et retourner les trois reçus expurgés. État : `NOT_RUN`.
3. **Adoption production du schéma et droits** — aucun ACK courant d'un
   propriétaire PostgreSQL distinct n'a été trouvé dans les registres. La
   migration additive est qualifiée en jetable, mais pas appliquée. Responsable :
   propriétaire PostgreSQL/FINAL16, puis T01 pour l'admission du reçu exact.
4. **Broker MT5 démo** — le catalogue GET-only antérieur a envoyé zéro requête
   trade mais n'a qualifié aucun instrument. T01 peut reprendre les tests broker
   seulement après qualification d'un instrument démo et disponibilité de
   l'E2E isolé ; arrêt global et trading réel doivent rester désactivés.

## Handoff T01

T01 peut consommer immédiatement le SHA de cette livraison d'audit, le reçu de
staging `ce8939e`, les **98 + 10** tests frais et la preuve PostgreSQL **8/8**
liée au hash SQL. Il ne doit pas convertir ces résultats en PASS E2E, backup,
restauration production, adoption SQL ou broker. La séquence contrôlée demeure :
backup frais chiffré -> copie hors site vérifiée -> restauration isolée -> ACK
PostgreSQL -> exécuteur E2E isolé -> tests broker démo GET-only. Tout échec
arrête la séquence ; aucun ordre réel.
