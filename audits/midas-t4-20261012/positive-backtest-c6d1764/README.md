# T4 → T1 : préparation du backtest positif

Sujet immuable : **c6d17641ab3a8680028c93d9e83613cfe9a3ca65**. Branche T4 `codex/midas-t4-reports-20261012`, HEAD `fee8c02f6f265bea819c5b1cd5a96ba02ba47f56`. Aucun nouveau commit produit. Écritures limitées à ce dossier d'audit et au handoff T4. Aucun fichier produit/configuration partagé, assemblage T1, WIP T3/T7, type commun ou permission modifié.

**Prêt pour raccordement T1 ; E2E navigateur non exécuté par T4.** Les 37 fichiers produit/harnais recensés dans `source-manifest.json` viennent exclusivement de `git show c6d1764:chemin`, avec identité Git et SHA-256. Aucun fichier produit du worktree n'est évalué. Le probe utilise les dépendances locales existantes : Node 24.21.0, TypeScript 5.9.3, Zod 4.4.3, pdf-lib 1.17.1. Il simule les frontières Auth/DB/rate-limit/HTTP ; il n'établit pas leur intégration réelle.

## Livrables directement exploitables

- `fixture.json` : requête exacte, 180 bougies OHLC et leur représentation Binance à 12 colonnes, horloges, deux représentations alternatives de la même position paper.
- `prepare.py` / `expected.json` : oracle indépendant, fractions exactes et décimaux à 45 chiffres significatifs, transaction, 181 valorisations, ratios et textes attendus. Aucune importation de code produit ni lecture de ses résultats.
- `history-response.mjs` : adaptateur pur pour la frontière fetch serveur, sans socket ni installation automatique. Réponse uniquement pour la requête historique précise ; aucun fallback fournisseur.
- `assertions.mjs` : assertions de réponse, courbes, paper, rapport JSON, CSV, texte PDF et écran.
- `browser-recipe.mjs` : fonction pour la page déjà ouverte/authentifiée du harnais T1 ; **préparée, non exécutée**. Ne crée ni navigateur ni session.
- `blob-probe.mjs`, `probe-result.json`, `actual-*` : preuve locale bornée de calcul et de raccordement aux handlers committés. Le CSV provient du handler direct, sans middleware.
- `verify-packet.mjs`, `verification-result.json` : concordance des captures avec l'oracle, frontière GET stricte, vrais helpers committés de dates/formatage et parser paper ; syntaxe de la recette navigateur contrôlée, sans exécution navigateur.
- `actual-weekly.pdf`, `actual-weekly.txt`, `actual-weekly-page-1.png`, `pdf-verification.json` : PDF actif réellement généré, texte vérifié, unique page affichée et inspectée.
- `packet-manifest.json` : empreintes de ce paquet de préparation, hors manifeste lui-même. Ce sont des fichiers d'audit nouveaux, pas un nouveau SHA produit.

## Jeu positif et oracle

Fenêtre UTC `[2026-09-02T00:00:00.000Z, 2026-10-02T00:00:00.000Z)`, 180 bougies contiguës de 4 h. La clôture Binance est `open + 4 h - 1 ms`. Paire BTC/USDT, stratégie réelle DCA, capital 10 000 USDT, SL 3 %, TP 5 %, risque 2 %, frais 0,1 % par côté et slippage adverse 0,05 % par côté. Prix artificiels destinés à l'audit, sans prétention de représenter le marché BTC.

Bougies 0–50 : open 100, high 101, low 99, clôtures alternées 100/99,8. Au premier signal (51 bougies fermées disponibles), RSI 50, ATR 2, confiance 0,6 ; prix indicatif 100, SL indicatif 94, TP indicatif 108. Bougie 51 : ouverture **102**, différente de la dernière clôture 100. Bougies suivantes plates à 102,5 puis clôture 104 en 178 ; dernière bougie open 104/high 108/low 103,8/close 107. Les SL/TP de configuration s'appliquent à l'entrée exécutée.

| Quantité | Valeur indépendante |
|---|---:|
| Entrée (102 × 1,0005) | 102,051 USDT/BTC |
| Entrée UTC | 2026-09-10T12:00:00.000Z |
| SL / TP avant glissement de sortie | 98,98947 / 107,15355 USDT/BTC |
| Sortie TP (107,15355 × 0,9995) | 107,099973225 USDT/BTC |
| Sortie UTC / durée | 2026-10-02T00:00:00.000Z / 516 h |
| Notionnel (10 000 × 2 % ÷ 3 %) | 6 666,666666666667 USDT |
| Quantity = notionnel / entrée | 65,32681371732434 BTC |
| P&L brut = quantité × (sortie − entrée) | 329,8333333333333 USDT |
| Frais d'entrée / sortie | 6,666666666666667 / 6,9965 USDT |
| Frais totaux | 13,663166666666667 USDT |
| P&L net = brut − frais | **316,1701666666667 USDT** |
| Capital final | **10 316,170166666666 USDT** |
| Rendement capital / notionnel | 3,161701666667 % / 4,7425525 % |

Le dimensionnement par risque reste inférieur au plafond de capital frais inclus. `result.trades[0].pnl` et `summary.total_pnl` sont déjà nets : leur retirer encore `fees` donnerait le faux résultat 302,507 USDT.

Courbe : 181 points, dont le point d'ouverture ; 180 rendements par bougie. Avant entrée, capital constant ; position ouverte valorisée `capital - fraisEntrée + quantity × (close - entrée)` ; dernier point remplacé par le capital liquidé. Courbe croissante, drawdown nul. Un seul mois réalisé, **2026-10**, car attribution par sortie UTC ; aucun mois de septembre rempli artificiellement. Une seule transaction gagnante, win rate 100 %, profit factor/Sortino/Calmar/recovery `null`, pas zéro ni Infinity. Sharpe indépendant ≈ 5,04011173, écart-type échantillonnal, 2 190 périodes/an. L'annualisation arithmétique ≈ 46,04108477 % extrapole 30 jours ; ce n'est ni un rendement futur ni une validation statistique.

## Résultats effectivement obtenus

`blob-probe.mjs` : **9 groupes d'assertions PASS**, et non neuf tests E2E. Le vrai client → handler → transport/parser historique → stratégie DCA → moteur/statistiques concorde avec l'oracle (tolérance absolue 1e-8 pour montants/courbes, 1e-7 pour résumé). Une réponse historique synthétique, aucune requête réseau réelle.

- Variante liquidation finale : dernier high 106,5 et close 106, sans TP ; sortie `timeout` à 105,947, net 240,92541964311962, frais 13,587846599576029, capital final 10 240,92541964312.
- Historique manquant, doublon, OHLC impossible, close-time incorrect et erreur transport : chacun **503 / HISTORY_INCOMPLETE**, sans `result`.
- Causalité observée sans remplacer DCA : préfixe identique de 51 bougies, bougies reçues gelées, premier signal identique malgré remplacement de tous les OHLC/volumes futurs. Entrée toujours au point 51, mais prix 110,055 quand son open devient 110. Le signal ne peut donc utiliser ces valeurs futures dans ce cas. Ce constat borné ne certifie pas toutes les stratégies. Le gap initial est exécuté au prochain open ; l'ordre intrabougie reste l'hypothèse explicite `stop_before_target`.
- Même position rapprochée dans GET paper, JSON, CSV pour deux représentations **alternatives** (`pnl_basis: net` et `gross`). Net, brut, frais, quantité de base, notionnel et dates concordent. Ne jamais charger les deux alternatives ensemble : elles représentent la même position, avec le même ID.
- CSV : 18 colonnes, CRLF, guillemets et nouvelle ligne conservés, formules `=SUM(...)` et `+audit` neutralisées. Tous les chiffres gardent leur précision numérique, pas celle du PDF.
- Erreur DB : **503 / HISTORY_UNAVAILABLE**, absence de statistiques valides. Les frontières Auth/DB sont simulées ; aucune mutation ou requête DB réelle.
- PDF réel actif : net 316.17, brut 329.83, frais 13.66 **USDT** ; accents, caractère hors police conservé sous `\u{1f9ea}`, nom long replié jusqu'au marqueur final. Texte extrait contrôlé, page affichée sans coupure ni chevauchement. Une seule page dans ce cas ; pas de nouvelle preuve multipage. Le contrôle initial « NaN » avait pris le mot « Gagnantes » pour un nombre invalide ; l'assertion d'audit utilise maintenant un token entier, sans modification produit.

Les montants écran attendus sont `+316,17016667 USDT`, `+3,16170167 %`, frais `13,66316667 USDT`, Sharpe `5,04011173`, win rate `100,00 %`, durée `516h 0m`, profit factor `Indéfini`. Ils sont préparés d'après les blobs React/formatters committés ; **aucun écran n'a été exécuté ou validé par T4**.

## Raccordement dans l'assemblage T1

1. Conserver le SHA de cette référence. Avant réemploi sur un nouveau commit T1, comparer les 37 identités de `source-manifest.json` aux blobs du nouveau commit et requalifier les fichiers changés. Ne pas qualifier un WIP T1 avec le SHA c6d1764.
2. Réutiliser le harnais Auth/serveur déjà attribué à T1, son utilisateur Pro de test et ses frontières réseau. La requête serveur exacte est `GET https://api.binance.com/api/v3/klines?symbol=BTCUSDT&interval=4h&limit=180&endTime=1790899199999&startTime=1788307200000`. Dans son assemblage, T1 peut appeler `historicalFixtureResponse(input, init, fixture)` **avant** le refus fetch de son garde. Pour un résultat `null`, déléguer uniquement au garde existant, jamais directement au fetch natif. Toute requête Binance différente doit échouer. Conserver la trace de cet appel et la provenance synthétique. L'adaptateur ne change aucun fichier partagé par lui-même.
3. Une interception Playwright de `/api/backtest/run` ou la substitution de `runBacktest` ne prouve pas ce chemin. `page.route` ne voit pas le fetch Binance côté serveur. Laisser le vrai handler et le vrai moteur produire la réponse ; capturer cette réponse après le clic réel.
4. Sur la page déjà connectée `/dashboard/backtesting`, appeler `runPositiveBacktestOnExistingPage(page, expect, fixture, expected)`. Le helper fixe Date à `2026-10-02T00:00:00.000Z` après l'authentification (timers actifs), choisit BTC/USDT, 1 mois, DCA, SL 3 %, TP 5 %, capital 10 000, clique et contrôle requête/réponse/texte. T1 garde puis restaure sa propre horloge ; le serveur peut conserver sa date courante. Capturer et **afficher** les écrans pour une preuve visuelle, sans ouvrir une nouvelle session T4.
5. **Pas de pipeline backtest → paper/export au SHA sujet.** `paper_net` est la traduction explicite indépendante de la même clôture, avec `pnl_basis=net`, quantité BTC, notionnel USDT, frais deux côtés. Pour la recette DB T1, mapper uniquement `user_id` à son utilisateur local de test et préserver les autres champs ; ne pas superposer ce cas aux 120 positions historiques déjà prouvées. Le contrôle T4 en mémoire utilise exactement cette ligne, sans insertion. Ne pas créer de persistance produit pour faire passer le test.
6. Les rapports sélectionnent les **clôtures** dans `[from,to)`. La sortie du backtest tombe exactement sur son `endDate` : réutiliser cette valeur comme `to` exclurait légitimement l'unique trade. Utiliser `from=2026-09-25T04:00:00.000Z&to=2026-10-02T04:00:00.000Z` (fenêtre hebdomadaire), ou `to=2026-10-02` pour inclure la journée UTC. `from=2026-10-02T00:00:00.000Z` inclut la clôture. Ces trois bornes sont prouvées localement.
7. `/api/export/report` est le JSON actif. Le handler CSV `/api/export/trades` est rapproché directement ici mais **NIYAMA bloque encore son accès HTTP (403)** au SHA sujet. Garder ce refus ; aucun élargissement de permissions demandé. Le générateur actif PDF est `generateWeeklyReportPdf` dans `src/lib/reports/weekly-pdf.ts`, appelé par le cron hebdomadaire. Pour la preuve locale, appeler seulement le générateur, avec `asOf=1790913600000` et `weekly_period` de la fixture ; ne pas appeler le cron ou envoyer d'email.

## Reproduction légère, seulement si un intrant change

Depuis le worktree T4, dépendances déjà présentes, aucun serveur :

```sh
python3 audits/midas-t4-20261012/positive-backtest-c6d1764/prepare.py
env -i PATH=/private/tmp/midas-t1-node24-20261012.NRxe8k/node-v24.21.0-darwin-arm64/bin:/opt/homebrew/bin:/usr/bin:/bin node audits/midas-t4-20261012/positive-backtest-c6d1764/blob-probe.mjs
pdftotext -layout audits/midas-t4-20261012/positive-backtest-c6d1764/actual-weekly.pdf audits/midas-t4-20261012/positive-backtest-c6d1764/actual-weekly.txt
pdftoppm -scale-to 1100 -png audits/midas-t4-20261012/positive-backtest-c6d1764/actual-weekly.pdf audits/midas-t4-20261012/positive-backtest-c6d1764/actual-weekly-page
env -i PATH=/private/tmp/midas-t1-node24-20261012.NRxe8k/node-v24.21.0-darwin-arm64/bin:/opt/homebrew/bin:/usr/bin:/bin node audits/midas-t4-20261012/positive-backtest-c6d1764/verify-packet.mjs
```

Le marqueur du skill `pdf:pdf` a précédé la première création du PDF. Les avertissements locaux `git confstr` et cache Fontconfig inscriptible ont été conservés dans le relevé d'exécution ; les commandes terminent à zéro et le PNG a été affiché. Le PDF porte la date de génération technique du 13 octobre ; la fenêtre financière et la lecture du rapport restent explicitement celles de la fixture. Ses octets ne sont donc pas un oracle déterministe, contrairement aux valeurs attendues.

Limites maintenues : source de marché entièrement synthétique bien que le contrat porte `market_data_source: binance` ; absence de snapshot DB atomique ; aucun navigateur/DB réelle/provider/email/ordre/exécution distante, build ou gate lourde ; pas de nouvelle preuve des plus de 100 positions (déjà livrée dans le lot antérieur) ; pas de nouveau PASS global, de rendement futur garanti ou de validation scientifique globale. T1 seul raccorde et exécute sa recette intégrée sous son propre SHA.
