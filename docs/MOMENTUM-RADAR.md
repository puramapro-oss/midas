# Radar momentum comparatif MIDAS

Statut : calcul local indépendant, désactivé par défaut, analyse uniquement. Ce
module n'est ni une intégration de MomentumRadar.fr, ni un signal d'achat ou de
vente, ni une mesure directe des flux de capitaux ou d'une probabilité de gain.

## Existant réutilisé

- `src/lib/trading/strategies/momentum.ts` conserve la stratégie EMA/RSI/volume
  et ATR existante. Elle n'est pas dupliquée et n'est pas appelée par ce radar.
- `src/lib/analysis/indicators/momentum.ts` conserve RSI, MACD, stochastique,
  CCI, Williams %R, MFI et le signal composite par actif.
- `src/lib/trading/market-regime.ts` conserve les régimes de marché.
- `src/lib/intelligence/world/**` fournit les types OSIRIS de droits et de
  redistribution. Le pont déjà intégré sous `94ef3fd` reste observationnel,
  historique et non exécutable.
- `src/lib/cache/single-flight.ts` déduplique les chargements simultanés.
- Le correctif T05 libéré `4adf7c5` est reçu dans le candidat sous `fb6de95` ;
  il refuse les preuves de corrélation insuffisantes et les trades bruts
  invalides. Le commit T05 ultérieur `598822c` n'est pas reçu faute de
  libération centrale vérifiée.

## Méthode indépendante et versionnée

Contrat : `midas.momentum-radar/1`. Méthode :
`relative-log-return-v1`.

Pour chaque actif et chaque fenêtre de `n` séances :

```text
P_base(t) = adjusted_total_return_price(t) * fx_to_base(t)
R_rel(n) = 100 * ln(
  (P_base_actif(t) / P_base_actif(t-n)) /
  (P_base_indice(t) / P_base_indice(t-n))
)
score = somme(weight(n) * R_rel(n))
```

Les fenêtres et poids sont explicites et leur somme doit valoir 1. Le
comparateur est fourni par `benchmarkId`; aucun indice implicite n'est choisi.
Les prix doivent être ajustés dividendes/splits (`adjusted_total_return`) et
chaque point expose son facteur de conversion dans la devise de base. Les
calendriers de l'actif et du comparateur doivent être alignés sur toute la plus
grande fenêtre. Une égalité dans la tolérance configurée reçoit le même rang,
avec ordre technique stable par identifiant.

Les agrégats pays, secteur et industrie sont des moyennes équipondérées des
scores d'actifs admissibles, avec nombre minimal de membres explicite. Les clés
secteur et industrie incluent leurs parents pour éviter de fusionner deux
classifications homonymes. `previousRanks` ne calcule qu'un changement de rang
(`up`, `down`, `unchanged`, `new`).

## Refus fermés

Le radar retourne `unavailable` et aucune valeur de remplacement lorsque :

- la fonction n'est pas explicitement activée ;
- l'autorisation serveur du principal sur le scope de données est refusée ;
- droits, licence, URL HTTPS, couverture, fraîcheur ou prix ajusté manquent ;
- l'historique est court, non fini, dupliqué, troué ou non aligné ;
- le benchmark, la conversion ou les horodatages zonés manquent ;
- une observation n'était pas publiée et disponible au cutoff ;
- le cache, le chargeur ou le budget de chargements simultanés échoue.

La clé de cache contient le scope autorisé, le dataset, le cutoff, la méthode et
les rangs antérieurs. Les filtres et watchlists sont appliqués après le cache
partagé et ne sont jamais stockés dans le rapport commun. L'adaptateur appelant
doit appliquer ses quotas distribués et l'authentification serveur avant de
fournir les données. Aucun secret n'est accepté par ce contrat.

## Fournisseur et interface

Aucun adaptateur MomentumRadar.fr n'existe. Aucune API documentée, licence
d'intégration ou autorisation écrite couvrant extraction et redistribution n'a
été établie. Scraping, endpoint inventé, paramètre d'accès et abonnement sont
interdits. Ce blocage fournisseur n'empêche pas le calcul générique sur un jeu
de données actions déjà autorisé.

Le module fournit les filtres purs pays/secteur/industrie/watchlist, mais aucun
écran n'est monté dans le dashboard tant qu'un propriétaire n'a pas fourni un
flux actions autorisé couvrant classification point-in-time, prix ajustés,
devises, calendriers, fraîcheur et biais de survivance. L'état attendu dans ce
cas est « indisponible », jamais une donnée fabriquée. MetaApi/Vantage et Kraken
ne sont pas présumés fournir cette couverture.

## Autorité

Toute sortie porte `analysis_only`, `orderIntentCount: 0` et
`executable: false`. Le module n'importe aucun moteur d'ordre. Une utilisation
future dans une stratégie exigerait un mapping séparé vers un instrument
négociable, toutes les protections de risque existantes et une qualification
distincte ; elle n'est pas autorisée par ce lot.
