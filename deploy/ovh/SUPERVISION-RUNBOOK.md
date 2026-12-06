# MIDAS — exploitation de la supervision T06

## Périmètre et garanties

Le superviseur T06 est un observateur autonome en lecture seule. Il n'est pas raccordé au Compose partagé et
ne remplace ni le watchdog, ni le live-worker, ni l'analysis-worker. Il n'exécute aucune transaction, aucun
redémarrage et aucune restauration. Ses sorties imposent toujours `financialActions=forbidden` et
`automaticRestarts=forbidden`.

Responsabilités constatées sur la base `bf45e3f` :

| Composant | Responsabilité | Propriétaire / limite T06 |
|---|---|---|
| `app` | UI/API et état `/api/status` | T1 ; sonde GET uniquement |
| `valkey` | verrous et état éphémère privé | T1 ; aucune connexion ou mutation T06 |
| `watchdog` | sondes existantes et alertes GlitchTip/webhook | réservé ; fichier et processus non modifiés |
| `live-worker` | boucle de réconciliation live protégée | réservé ; fichier et processus non modifiés |
| `analysis-worker` | boucle éducative des analyses | réservé ; fichier et processus non modifiés |
| superviseur T06 | agrégation, diagnostic, rapports, alertes JSONL et recommandations | nouveau composant non déployé |

Les six agents canoniques sont exactement `technical`, `sentiment`, `onchain`, `pattern`, `calendar` et
`risk`. `risk` reste un contrôle indépendant et n'est jamais requalifié en agent directionnel. Un reçu absent,
dupliqué, périmé ou inconnu dégrade l'état ; aucun septième agent n'est inventé.

## Contrat d'entrée

Le producteur autorisé écrit atomiquement un fichier JSON local root-only. Le superviseur le lit, mais ne
l'écrit jamais. Champs acceptés :

- `agents[]`: `name`, `status`, `observedAt`, `latencyMs` ;
- `providers[]`: états distincts `configured`, `reachable`, `authenticated`, latence, `quoteObservedAt`,
  compteurs `quota.used/limit` et `cost.spentMicros/budgetMicros` ;
- `positions` et `orders`: état, fraîcheur, nombre agrégé et source opaque, sans identifiant ni montant ;
- `reconciliation`: état, fraîcheur de lecture et de dernière exécution, compteurs agrégés en attente/échec et
  source opaque ;
- `backups[]`: nom opaque, date, preuve de checksum et date du dernier test de restauration ;
- `dependencies[]`: nom, version attendue/observée et booléen `ok` ;
- `tasks[]`: uniquement les échecs non financiers avec identité stable et plafond de tentatives.

Tout nom de champ évoquant un secret, token, mot de passe, clé API, cookie ou autorisation fait échouer la
collecte. Les corps HTTP sont ignorés. Les sondes sont des GET avec timeout et redirections interdites ; HTTP
n'est accepté que vers loopback ou un nom Docker interne, sinon HTTPS est obligatoire.

Exemple de fichier d'état, à générer avec des dates fraîches :

```json
{
  "agents": [
    { "name": "technical", "status": "healthy", "observedAt": "<ISO-UTC>" },
    { "name": "sentiment", "status": "healthy", "observedAt": "<ISO-UTC>" },
    { "name": "onchain", "status": "healthy", "observedAt": "<ISO-UTC>" },
    { "name": "pattern", "status": "healthy", "observedAt": "<ISO-UTC>" },
    { "name": "calendar", "status": "degraded", "observedAt": "<ISO-UTC>" },
    { "name": "risk", "status": "healthy", "observedAt": "<ISO-UTC>" }
  ],
  "providers": [],
  "backups": [],
  "dependencies": [],
  "tasks": []
}
```

## Exécution isolée

Valider d'abord un cycle unique avec une copie locale de `supervision.example.json` adaptée par l'opérateur :

```bash
node deploy/ovh/supervision-runtime.mjs --config /chemin/absolu/supervision.json --once
```

Le mode continu retire `--once`. Chaque ligne est un objet JSON indépendant, compatible avec journald ou un
collecteur existant. Les événements `alert` sont émis seulement à l'ouverture, au changement et à la résolution
d'un incident. Le branchement externe reste celui du watchdog réservé ou un collecteur d'exploitation ; T06 ne
duplique aucun transport et ne lit aucun DSN.

Le processus peut fonctionner 24/7 sous l'orchestrateur choisi par l'opérateur, après autorisation de
déploiement. Aucun fichier Compose ou service actif n'est modifié par ce lot. Une panne du collecteur produit
`collector_failure` puis le cycle suivant reprend ; elle ne déclenche pas d'action financière.

## Diagnostic et modes dégradés

- `normal_observation`: toutes les preuves sont fraîches et saines ; aucune autorisation financière implicite.
- `degraded_observation`: latence, fraîcheur, quota, coût, ressource, backup ou dépendance dégradé/UNKNOWN.
- `hold_observation`: service/fournisseur critique indisponible ou disque au seuil critique ; observation
  seulement, sans redémarrage automatique.

Les causes restent distinctes : configuré, joignable et authentifié ne sont jamais fusionnés ; une cotation
périmée ne devient pas une erreur d'authentification. CPU, RAM, disque et compteurs réseau sont exposés sans
donnée métier. Les rapports d'indisponibilité comptent uniquement `healthy` comme disponible et publient aussi
un taux d'observabilité séparé pour ne pas transformer `UNKNOWN` en succès.

Une tâche non financière échouée peut recevoir une recommandation si elle possède une clé d'idempotence et un
budget de tentatives. Son exécution exige l'injection explicite d'un exécuteur ; les tâches financières et les
plans ambigus sont exclus. Une même clé d'idempotence n'est transmise qu'une fois par lot et le numéro de
tentative doit être un entier strictement positif. Le superviseur standard ne lance rien automatiquement.

## Sauvegarde et restauration

`backup-verifier.mjs` vérifie un répertoire existant sans le modifier : manifeste `SHA256SUMS`, chemins sans
traversée, fichiers réguliers, présence de `postgres.dump`, `roles.sql`, `graphql-bootstrap.sql` et
`configuration.tar`, puis SHA-256 de chaque entrée. `inspectPostgresArchive()` appelle uniquement
`pg_restore --list` ; il ne se connecte à aucune base.

```bash
node deploy/ovh/backup-verifier.mjs --verify /chemin/absolu/backup [--inspect-postgres]
```

`isolatedRestoreDrill()` exige quatre adaptateurs (`create`, `restore`, `verify`, `destroy`) et détruit toujours
le bac jetable en `finally`. Le câblage vers une base PostgreSQL jetable appartient à une recette opérateur
séparée ; restaurer une production ou écraser une donnée métier est hors périmètre.

## Procédure incident

1. Conserver la ligne JSON complète et son `issueFingerprint` ; ne pas relancer un service.
2. Distinguer panne de sonde, panne applicative, fournisseur, fraîcheur, ressources, dépendance ou backup.
3. Pour un fournisseur, vérifier dans l'ordre configuré → joignable → authentifié → latence → fraîcheur → quota/coût.
4. Pour le disque critique, stopper les nouvelles opérations lourdes et appliquer la politique anti-saturation ;
   ne supprimer ni sauvegarde, ni donnée métier, ni WIP.
5. Pour une sauvegarde, vérifier le manifeste et l'archive, puis tester une restauration uniquement dans un bac
   jetable approuvé.
6. Le retour `healthy` ferme l'alerte ; il ne vaut ni autorisation de trading, ni preuve de déploiement.

## Tests

```bash
node --test \
  deploy/ovh/supervision-core.test.mjs \
  deploy/ovh/supervision-runtime.test.mjs \
  deploy/ovh/supervision-load.test.mjs \
  deploy/ovh/backup-verifier.test.mjs \
  deploy/ovh/watchdog-alerts.test.mjs
```

La charge isolée construit 5 000 snapshots riches (24 services, 12 fournisseurs, six agents, 20 dépendances)
avec une limite de 8 secondes. Les pannes, reprises, alertes, fraîcheur, ressources, quotas/coûts, sauvegardes,
inspection de restauration, nettoyage du bac même sur échec et livraison bornée des alertes watchdog sont
couverts.
