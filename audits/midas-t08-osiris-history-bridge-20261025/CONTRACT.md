# T08 — contrat OSIRIS historique vers MIDAS

Date : 2026-10-25
Branche : `codex/midas-t08-osiris-history-bridge-20261025`
Parent : `4b2cede4d7922a48d2068f28720a0e3db1aad37e`

## Frontière

Le pont pur `adaptOsirisHistoryForMidas()` accepte uniquement le contrat amont
`osiris.world-history/1` et retourne `midas.osiris-history-bridge/1`. Il ne lit
aucun fournisseur, fichier, réseau, compte, caméra ou secret. Il ne persiste rien
et ne dispose d'aucun port d'ordre.

Les seules sensibilités admises sont `public_economic`, `public_aggregate` et
`public_event`. Les URL doivent être HTTPS, sans credentials et ne peuvent pas
viser localhost, les suffixes locaux/internes ou les plages IP privées usuelles.
Cette validation syntaxique ne remplace pas une résolution DNS autorisée ni une
vérification juridique de la source.

## Entrée et traçabilité

- Chaque source déclare identifiant, URL, licence, règle de redistribution,
  droits, statut SATYA/PRAMANA et sensibilité publique.
- Chaque signal contient le record structurel OSIRIS T03, un digest
  `sha256:<64 hex>`, `availableAt`, `freshUntil`, sa classe et sa projection
  descriptive MIDAS.
- Toutes les dates exigent RFC 3339 avec `Z` ou décalage numérique explicite.
  La sortie d'évidence MIDAS est normalisée UTC ; la trace conserve aussi les
  chaînes amont originales.
- Chaque record doit référencer au moins une source connue. Les hypothèses,
  prédictions et simulations doivent déclarer leurs hypothèses.
- La version de signal lie contrat, identifiant, révision et digest. Le digest
  est validé structurellement ; son recalcul appartient à l'ingestion qui possède
  les octets du payload.

## Anti-fuite temporelle et révisions

Le cutoff `asOf` est injecté par l'appelant. Un record est consommable seulement
si `validTime <= asOf`, `publishedAt <= asOf` et `availableAt <= asOf`. Une
révision publiée ou disponible plus tard est exclue du backtest. Parmi les
révisions visibles d'une même série et d'un même instant normalisé, seule la plus
récente est retenue. Une chaîne de révision cassée est refusée.

Les doublons strictement identiques par ID sont dédupliqués et tracés. Une
réutilisation conflictuelle d'ID échoue. Les trous (`partial`/`unavailable`),
l'absence de `freshUntil`, l'expiration, les droits non vérifiés ou la
vérification en attente imposent `HOLD`.

## Classes de preuve et autorité

| OSIRIS | Pont MIDAS | Traitement |
| --- | --- | --- |
| `fact` | `observed_fact` | observation candidate si complète et fraîche |
| `hypothesis` | `reconstruction` | synthétique, hypothèses requises, `HOLD` |
| `prediction` | `prediction` | synthétique, hypothèses requises, `HOLD` |
| `simulation` | `simulation` | synthétique, hypothèses requises, `HOLD` |

La décision du pont est uniquement `REVIEW` ou `HOLD`, avec
`orderIntentCount: 0` et `executable: false`. Le compilateur mondial MIDAS
revalide indépendamment les droits, la fraîcheur, les champs manquants et le
caractère synthétique.

## Intégration T01

T01 peut importer `adaptOsirisHistoryForMidas` depuis
`src/lib/intelligence/world/world-intelligence.ts`, fournir `asOf` depuis
l'horloge du backtest et transmettre uniquement `result.evidence` au compilateur
mondial. `result.traces`, `result.exclusions` et `result.deduplication` doivent
être conservés avec le résultat d'analyse pour l'audit. Une erreur de contrat
doit fermer le parcours ; elle ne doit pas être convertie en signal implicite.
