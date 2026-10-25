# T04 — garde de machine d'etats de l'execution MIDAS

Date : 2026-10-25

Base : `e020582db6a4157cef0d1320df4e2401bcd36199`

Branche : `codex/midas-t04-execution-engine-20261025`

Verdict local : `BLOCKED_NATIVE_POSTGRESQL`

## Perimetre et absence d'effet financier

Ce lot ajoute uniquement une contrainte SQL sur les transitions du registre durable
`midas.live_execution_intents`. Il n'active pas le trading reel, ne change aucun
consentement, plafond, arret d'urgence, droit, secret, adaptateur fournisseur ou
chemin de soumission.

- ordres financiers emis : `0`
- requetes fournisseur : `0`
- environnement de production modifie : `false`
- migration distante executee : `false`
- deploiement : `false`

## Defaut reproduit et correction

La migration precedente `20261020190000_live_execution_identity_guards.sql`
interdisait la sortie d'un etat terminal, mais ne refusait pas les regressions
`submitted -> prepared` et `unknown -> prepared`. La RPC pouvait donc perdre la
preuve qu'une soumission avait peut-etre atteint le fournisseur. Une mise a jour
directe de la table pouvait produire la meme regression.

`20261025120000_live_execution_state_machine.sql` installe un trigger `BEFORE
UPDATE OF state` au niveau du ledger. Le graphe autorise est explicite :

- `prepared -> submitted | unknown | confirmed | rejected | canceled`
- `submitted -> unknown | confirmed | rejected | canceled`
- `unknown -> submitted | confirmed | rejected | canceled`
- `confirmed`, `rejected` et `canceled` sont terminaux
- une ecriture sans changement d'etat reste autorisee

Toute autre transition echoue avec `INVALID_LIVE_EXECUTION_STATE_TRANSITION`
(`SQLSTATE 55000`). La fonction est `SECURITY INVOKER`, son `search_path` est fixe
et son execution est revoquee aux roles API. Le trigger couvre aussi une ecriture
directe et ne remplace pas les controles RLS/RPC existants.

## Audit du cycle et des garde-fous existants

Revue ciblee sans modification de ces modules :

- preparation durable et idempotence scopee compte/fournisseur ;
- verrou consultatif par compte et unicite de la cle durable ;
- envoi unique, etat `unknown` apres resultat reseau ambigu, sans resoumission ;
- accuse fournisseur, rejets, remplissages cumulatifs/partiels, expiration,
  annulation et reconciliation periodique d'observation ;
- simulation par defaut et activation reelle distincte, conditionnee par
  `LIVE_TRADING_ENABLED`, decision D2, NIYAMA et reference d'approbation ;
- refus ferme sur arret global/d'urgence, donnees ou commutateur obsoletes,
  solde libre MetaApi insuffisant, montant/exposition/perte journaliere/levier/
  positions/spread/slippage/protection hors limites et incoherence de proprietaire.

Kraken ne dispose pas encore d'une protection atomique qualifiee pour une ouverture
reelle : le chemin demeure volontairement bloque. Ce lot ne contourne ni VAJRA, ni
NIYAMA, ni les permissions existantes.

## Preuves fraiches

| Gate | Resultat |
| --- | --- |
| Contrat executable de la migration | `3/3 PASS` |
| Tests Vitest `src/lib/live-execution` | `18 fichiers, 306/306 PASS` |
| Suite Vitest complete | `46 fichiers, 510/510 PASS` |
| TypeScript | `PASS` |
| ESLint du nouveau test JS | `PASS` |
| Build production Node 24 / Next 16.4.1 | `PASS`, 184 pages |
| Decision NIYAMA | `D1=C D2=A: PASS` |
| `git diff --check` | `PASS` |
| PostgreSQL natif du nouveau trigger | `NOT_RUN`, blocage hote decrit ci-dessous |

Commandes principales :

```text
node --test audits/midas-t04-execution-engine-20261025/state-machine-contract.test.mjs
npm test -- --run src/lib/live-execution
npm test
npm run typecheck
npx eslint audits/midas-t04-execution-engine-20261025/state-machine-contract.test.mjs
node scripts/check-niyama-decisions.mjs
npm run build
git diff --check
```

Le lint global conserve exactement trois erreurs `max-lines` dans les harnais T1
historiques `sql-qualification-green-v1.mjs`, `sql-qualification-numeric-red.mjs`
et `sql-qualification.mjs`, plus 93 avertissements. Aucun fichier de ce lot n'est
en erreur. `npm audit --omit=dev --audit-level=high` signale six vulnerabilites
heritees (une moderee, cinq elevees) dans `undici` via `ccxt` et `zod` via les SDK
Anthropic/OpenAI/SMARANA ; npm ne propose pas de correctif compatible.

GitNexus 1.6.12 ne peut pas executer `detect-changes` : l'index `purama-master`
est au format 43 et le moteur disponible au format 42. Le resultat est donc
`UNKNOWN`, sans sortie partielle exploitee et sans alerte HIGH/CRITICAL. Aucun
`analyze --force` transversal n'a ete lance sur l'index partage. La revue Git
borne le delta a une nouvelle fonction/trigger SQL, deux harnais et la
documentation T04.

## Blocage PostgreSQL et qualification attendue

Le harnais `state-machine-qualification.py` cree un cluster PostgreSQL temporaire,
sur socket Unix prive, charge les migrations du ledger puis teste les regressions,
les etats terminaux, le contournement par ecriture directe et un chemin valide.
Il ne contacte ni fournisseur ni environnement partage.

Sur cet hote, PostgreSQL s'arrete avant le chargement SQL avec :

```text
FATAL: could not create shared memory segment: No space left on device
shmget(..., size=56, ...)
```

Il s'agit de l'epuisement des segments SysV de l'hote, pas de l'espace disque. Le
cluster temporaire est retire (`CLEANUP_PASS`). La preuve PostgreSQL 15.8 T1
anterieure (`audits/midas-t1-postgresql-package-20261021/README.md`, 10/10 PASS)
qualifie le ledger parent et la concurrence, mais pas ce nouveau trigger.

Responsables de levee : administrateur de l'hote pour liberer/augmenter les
ressources SysV, puis T01/FINAL16 pour executer le harnais sur un PostgreSQL 15
jetable et integrer la migration apres ACK. Tant que cette execution manque, le
lot reste `BLOCKED_NATIVE_POSTGRESQL` et ne doit pas etre presente comme qualifie
en production.

## Integration et retour arriere

T01 doit appliquer le commit produit exact, rejouer le harnais PostgreSQL puis les
gates affectees sur son candidat. Aucune migration production n'est autorisee par
ce rapport. Le retour arriere applicatif reste compatible avec le trigger ; ne pas
le supprimer automatiquement, car cela rouvrirait les transitions regressives.
Toute suppression eventuelle exige une migration explicite, une sauvegarde et une
revue du ledger par T01/FINAL16.
