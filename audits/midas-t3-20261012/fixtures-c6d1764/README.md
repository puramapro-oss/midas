# T3 → T1 — fixtures paper du candidat c6d1764

Statut : **PREPARED_NOT_EXECUTED**. Source exclusive : `c6d17641ab3a8680028c93d9e83613cfe9a3ca65`. Cette mission distincte produit des données et assertions à intégrer par T1, auteur actuel de l'assemblage. Aucun correctif produit, test runtime, migration, session, service ou ordre lancé ici. Les anciens résultats T3 ne sont pas rejoués ni additionnés.

Livrables : [fixtures numériques](fixtures.json), [assertions SQL en lecture seule](assertions.sql), [empreintes des blobs](source-manifest.json), [état initial des 63 entrées WIP](wip-before.json). Les montants attendus sont des chaînes décimales pour éviter leur altération par un oracle flottant ; les entrées HTTP et les objets `PaperQuote` doivent contenir des nombres JSON.

## Mise en place à fournir par T1

- Réutiliser son banc autorisé et son créneau. Pour la suite paper, conserver les protections existantes : `TEST_DATABASE_URL` exclusivement `postgresql://matissdornier@127.0.0.1:5643/midas_ci` (ou localhost), sans mot de passe, query ou fragment ; `MIDAS_TEST_DATABASE_IS_DISPOSABLE=true`. Aucun environnement de production réutilisé. Ce dossier n'est pas un runner.
- Une fixture indépendante commence avec un utilisateur local connu, profil `free` / `user`, compteur 0, expiration NULL, capital paper 10000, max position 2 %, max concurrence 5, budgets 100/500/2000, kill-switch false, aucune position ouverte ni historique paper clôturé. Ce sont des valeurs de fixture, pas des changements de règle métier. Passer `p_daily_limit=5`, `p_max_positions=3` aux RPC SQL.
- Le banc SQL synthétique `tests/paper/schema.mjs` et le backend authentifié ne sont pas équivalents. Dans le premier, identités locales synthétiques possibles ; pour HTTP, réutiliser les vrais utilisateurs Auth locaux A/B et leurs sessions déjà disponibles. Ne pas inventer un jeton ou une troisième session. Le dataset A=120/B=2 de `history-fixture.mjs` n'est **pas** cette base vide : préserver ses preuves et utiliser un delta explicite ou une réinitialisation exclusivement décidée par T1 sur son banc jetable. Ne pas appliquer des assertions de compte absolu sur cet historique.
- Chaîne SQL pertinente : 001 (tables), 007, 010, 011, `20261011153000_atomic_paper_execution.sql`, `20261011194000_atomic_paper_observation.sql`, puis `20261012010000_paper_admission_guards.sql`. La dernière redéfinit les deux RPC. Le banc Auth de T1 ajoute ses migrations Auth/RLS. Ne pas appliquer uniquement les deux migrations PR24 et appeler cela c6d1764.
- Aucune base interrogée ni migration appliquée pendant cette mission. Statut d'application réel : non vérifié ici. Aucun fichier de migration préparé/modifié par ce lot ; seulement le contrat de validation. Conserver les migrations publiées intactes.
- Capturer `T0_MS = floor(extract(epoch FROM clock_timestamp())*1000)` juste avant chaque nouvelle admission SQL. Remplacer les placeholders par des **nombres**. `created_at` doit rester dans les 10 secondes passées, jamais dans le futur ; `observed_at` dans [-120 s,+5 s]. Après attente de verrou, SQL vérifie de nouveau l'horloge. Ne pas figer PostgreSQL ni envoyer une date historique constante. Dans les tests unitaires avec horloge contrôlée, T0 peut être constant. Les observations successives utilisent un timestamp strictement croissant encore frais ; une séquence courte peut rester dans la tolérance +5 s, sans sommeil.

## Contrat exact des quotes et des bougies

Source : `binance-public.ts:108–123`, `paper-manual.ts:44–65`, `paper-position.ts:31–44` au SHA source.

```ts
type PaperQuote = {
  pair: string;                 // exemple exact : BTC/USDT
  price: number;                // fini, 0 < price < 1e12 chez le producteur
  observed_at: number;          // millisecondes entières sûres : timestamp T de l'échange
  source: 'binance_aggTrades';
};
```

Le producteur attend le chemin `/api/v3/aggTrades?symbol=BTCUSDT&limit=1`, un `ReadResult.state='confirmed'`, HTTP 200 et un tableau d'exactement un objet `{p:'100', T:T0_MS}`. `p` et `T` peuvent être nombres ou chaînes numériques non vides au transport ; la sortie les convertit en nombres. Le nom de paire vient de la requête normalisée, pas d'un champ du payload. Une fixture doit donc router par **symbol**, jamais retourner aveuglément la quote BTC à une requête ETH. Le transport simulé doit répondre à ce chemin ; `/ticker/price` ou un nombre nu ne satisfont pas le contrat.

Le POST public accepte `BASE/USDT`, BASE de 2 à 15 caractères `[A-Z0-9]`, majuscules, sauf `USDT/USDT`. Le producteur générique accepte 1 à 15 caractères pour chaque composant, le moteur interne 2 à 20 pour BASE ; utiliser l'intersection publique dans les parcours. Une quote manquante, d'une autre paire, sans paire, source différente, prix nul/non fini, timestamp fractionnaire, antérieur à T0−120001 ou postérieur à T0+5001 est refusée. Les bornes exactes −120000/+5000 sont inclusives sous horloge figée ; préférer une marge pour les tests DB/HTTP.

Pour traverser `executeTrade → simulate`, la quote seule ne suffit pas : il faut également des bougies BTC continues récentes. Fixture transport recommandée : `E=floor(now/60000)*60000`, 61 lignes, `t_i=E−(61−i)*60000`, i=0..60 ; chaque ligne `[t_i,'100','101','99','100','1',t_i+59999]`. Route `/api/v3/klines?symbol=BTCUSDT&interval=1m&limit=61&endTime=E-1`, état confirmé/200. Les timestamps sont les **ouvertures** de minutes clôturées, dernière E−60000 ; premier échantillon couvre plus de 58 minutes. OHLC cohérents, volume positif, aucun trou et aucun crash. Au niveau module, fournir les objets Candle correspondants. Ne pas stubber une seule bougie ou réutiliser le timestamp du dernier aggTrade comme bougie. `hasUsableCrashHistory` impose 120 s au dernier point malgré la garde générique `checkPriceStaleness` à 5 minutes.

Les lectures de profil/settings/historique doivent retourner leurs comptes exacts (`count === data.length`), pas un historique tronqué. Redis/rate limiter doivent être les adapters locaux déjà attribués par T1, disponibles et sans verrou résiduel pour une nouvelle opération. Aucun fallback permissif à ajouter.

Trois notions à garder distinctes : `quote.price=100` est la dernière transaction observée ; `executed_price=100.05` est une hypothèse de remplissage paper BUY ; aucun des deux ne prouve un bid/ask, une profondeur ni un prix réellement exécutable. À la clôture, SQL arrondit le prix observé à 8 décimales, sans ajouter le slippage d'entrée. Le journal d'observation écrit littéralement `price_source='binance_public_aggTrades'`, différent de l'enum d'entrée `binance_aggTrades` : les assertions doivent respecter ces deux valeurs existantes.

## Dix fixtures monétaires indépendantes

Dans chaque cas : quote initiale 100, stop 2 %, target 4 %, position_size_pct 1, confidence 1, stratégie manual, RR 2. Les UUID stables, décisions SQL et montants complets sont dans `fixtures.json`. La décision SQL de fixture a son propre reasoning ; pour un parcours HTTP, capturer le `request_payload` réellement construit par le helper, avec `manual_intent`, au lieu d'exiger l'égalité avec cette décision SQL directe.

Corps HTTP : `{ operation_id: fixture.operation_id, ...fixture.input }`. Appel SQL direct : paramètres `[userId, fixture.operation_id, decisionAvecTempsNumeriques, fixture.input.quoteAmount, 5, 3]`. À la reprise, conserver cet objet décision exact au lieu de recalculer son temps. La référence d'utilisateur est injectée par le banc et n'apparaît jamais dans le corps public. Les dix fixtures sont indépendantes ; ne pas les enchaîner sur un compte free sans remise à zéro autorisée, sous peine d'activer quota/cooldown et verrous advisory.

| ID | Sens / paire / quote demandée | Exécution / quantité | Clôture | PNL brut | Frais cumulés | PNL net |
|---|---|---|---|---:|---:|---:|
| F01 | buy BTC / 100.05 | 100.05 / 1 | manual 110 | 9.95 | 0.21005 | 9.73995 |
| F02 | sell BTC / 99.95 | 99.95 / 1 | manual 90 | 9.95 | 0.18995 | 9.76005 |
| F03 | buy BTC / 100.05 | 100.05 / 1 | TP 104 | 3.95 | 0.20405 | 3.74595 |
| F04 | buy BTC / 100.05 | 100.05 / 1 | SL observé 97 | −3.05 | 0.19705 | −3.24705 |
| F05 | sell BTC / 99.95 | 99.95 / 1 | TP 96 | 3.95 | 0.19595 | 3.75405 |
| F06 | sell BTC / 99.95 | 99.95 / 1 | SL observé 103 | −3.05 | 0.20295 | −3.25295 |
| F07 | buy BTC / 100.05 | 100.05 / 1 | stop à l'entrée 100.05 | 0 | 0.20010 | −0.20010 |
| F08 | buy BTC / 100.05 | 100.05 / 1 | trailing observé 100 | −0.05 | 0.20005 | −0.25005 |
| F09 | buy XRP / 100.1 | 100.1 / 1 | manual 110 | 9.9 | 0.2101 | 9.6899 |
| F10 | buy BTC / 100 | 100.05 / 0.99950024 | manual 110 | 9.94502739 | 0.20994503 | 9.73508236 |

Formules SQL : `entry=round(observed*(1±slippage/100),8)` ; `quantity=trunc(requested/entry,8)` ; `quote_amount=round(quantity*entry,8)` ; frais d'entrée `round(quote_amount*0.001,8)` ; frais de sortie `round(exit*quantity*0.001,8)` ; brut `round((exit-entry)*quantity*direction,8)`. `pnl_basis='gross'`, net=`pnl-fees` une seule fois ; `pnl_pct=(pnl-fees)/(entry_price*quantity)*100`. Comparer le pourcentage à la formule NUMERIC SQL, pas à un arrondi UI à deux décimales. Pour F10, le quote débité est 99.99999901, pas 100.

- F07 : observer 103.5 (false) → `move_breakeven`, stop=100.05, breakeven_activated=true, puis 100.05 (false) → `close_sl`, result=loss. Le prix d'équilibre ne couvre pas les frais. Le seuil 1.5R utilise l'entrée simulée : `100.05 + 1.5*(100.05−98)=103.125`.
- F08 : uniquement dans la fixture SQL jetable, configurer la position avec trailing_stop_pct=2 après l'ouverture ; observer 103 → plus haut 103, stop 100.94, action `update_trailing` ; observer 102 → stop inchangé, actions=[], journal `paper_observed` ; observer 100 → `close_trailing`. Aucune route de configuration nouvelle n'est autorisée par ce scénario.
- F09 caractérise une différence existante : `estimateSlippage(XRP)=0.05`, mais SQL simule 0.10 (liste SQL : BTC/ETH/BNB/SOL seulement). Les mid-caps sont estimées 0.15 et les autres 0.5 en TS, contre 0.10 SQL. **Ne pas égaler l'estimation et le reçu** ni corriger les seuils dans ce lot.
- À l'ouverture, current_price et price_observed_at ne sont pas écrits par la RPC ; ne pas inventer une marque courante 100/100.05 ni un timestamp observé dans la ligne. La preuve de quote reste dans `request_payload.decision`. Chaque nouvelle observation écrit current_price/price_observed_at et son audit, même sans action de risque.
- Après F01 : capital de référence toujours 10000, réservé 0, réalisé net 9.73995, disponible 10009.73995 ; après ouverture seule : réservé 100.15005, disponible 9899.84995. Le moteur ne remplace pas paper_capital par l'equity. Le reçu d'ouverture durable conserve fees=0.10005 même après une clôture à fees=0.21005.

## Reprises, doublons et erreurs : assertions nécessaires

| ID | Action / précondition | Attendu du code c6d1764 |
|---|---|---|
| R01 | F01 confirmé ; même UUID + même décision JSON persistée + même quote ; quota ensuite épuisé ou quote devenue périmée | RPC = JSON original complet, timestamp/trade_id inchangés, aucune nouvelle ligne ni compteur ; SQL n'ajoute pas replayed. Le helper/HTTP ajoute replayed=true et HTTP 200. |
| R02 | Même UUID, changer montant, paire, sens, stop/target ou un champ de décision SQL | SQL `Operation identifier conflict`, snapshot identique. HTTP même intent brut modifié → 409 not_executed. Ne pas recréer created_at lors du rejeu SQL. |
| R03 | Même UUID sur utilisateur B | Aucun reçu de A divulgué ; SQL conflict. Snapshot A/B identique. |
| R04 | Ledger paper pending existant avec payload identique | SQL `Operation requires reconciliation` ; helper state=reconciliation_required, success=false, audit_status=unknown ; aucun second ordre. |
| R05 | Réponse RPC perdue après COMMIT | Première réponse application incertaine, jamais succès inféré ; conserver UUID et intent ; rapprochement puis reçu confirmé d'origine. Le helper consulte le ledger avant quote/Redis/simulation. |
| R06 | Connexion interrompue avant COMMIT | Rien de cette transaction persiste. La même identité peut récupérer une fois ; un nouvel id de trade est normal si le premier n'a jamais été committé. |
| R07 | RPC erreur, timeout ou reçu mal formé | executePaperTrade → reconciliation_required/unknown même si le client ne sait pas si SQL a committé ; pas de nouveau UUID automatique. |
| R08 | F01 clos ; reclôture avec quote absente ou prix différent | closePaperPosition appelle la branche SQL closed avec sentinel 0/NULL ; trade identique, replayed=true, actions=[], un seul paper_closed, frais inchangés. Clé de reprise de clôture = trade_id, pas nouvel operation_id. |
| R09 | Observer 101 à T1 puis même prix/T1, manual=false | Première observation audit paper_observed/actions=[] ; seconde replayed=true/actions=[], même ligne complète, aucun audit ajouté. |
| R10 | Après R09 : 102 à T1, ou 101 à T1−1ms encore frais | Erreur `Conflicting paper observation` / `Out-of-order paper observation` ; snapshot identique. |
| R11 | Après R09 : 101 à T1, manual=true | Clôture autorisée malgré même timestamp/prix : manual prend priorité, une seule nouvelle commission de sortie et un audit. Ne pas traiter toute observation identique comme un rejeu lorsqu'elle demande la clôture. |
| R12 | Closed history corrompu : pnl_basis NULL, exit nul, fees invalide ou closed_at<created_at | Rejeu de clôture rejeté `Closed paper history is inconsistent`, aucune mutation ; admission avec historique corrompu également refusée. Pas de faux succès de récupération. |

Le SQL d'observation ne reçoit pas la paire/source en argument : liaison quote/paire imposée par le helper serveur, autorité de la RPC service_role uniquement. Le test SQL seul ne prouve donc pas la provenance marché ; inclure les tests du helper refusant une quote ETH pour un trade BTC. Le payload public d'ouverture est strict et ne permet pas au client de fournir son propre prix/source/user_id.

## Refus et précision

- HTTP POST `/api/paper/trades` : sans auth 401 ; schéma invalide 400 ; succès neuf 201 ; rejeu confirmé 200 ; refus métier confirmé 409 ; état inconnu 503 ; rate limit 429 avec même operation_id à conserver. Clôture POST `/api/paper/trades/{trade_id}/close` : 200 et `{trade,replayed,actions,is_paper:true,price_basis:'public_observation_simulation'}` ; problème quote/persistence/lecture → 503 `RECONCILIATION_REQUIRED`. Les routes `/api/trade/*` restent interdites par D2=A.
- Prix nul, négatif, Infinity/NaN, quote <=0, paire USD/USDT inversée ou USDT/USDT, stop/target du mauvais côté, RR<1.5 : rejets à leur couche, zéro mutation métier. JSON ne représente pas NaN/Infinity : cas JS à injecter au niveau helper ; JSON null/string au niveau RPC. Ne pas prétendre envoyer un NaN JSON valide.
- BTC à 100, quote `0.0000001` → quantité tronquée à zéro, SQL `Paper quantity outside storage precision`. À cette entrée, quote `0.00000101` produit quantité 0.00000001, quote stocké 0.00000100, frais arrondis 0 ; accepté par la RPC si le reste est valide. Aucun minimum notionnel Binance/LOT_SIZE n'est consulté dans ce chemin paper. C'est un constat à qualifier en simulation, pas une autorisation d'ordre réel ni l'ajout d'un seuil métier.
- Prix initial `0.00000001`, stop `0.0000000098`, target `0.0000000104`, quote 1 : niveaux arrondis confondus avec l'entrée, SQL `Paper amounts collapse at storage precision` sans mutation. Montant 200.01 sur capital 10000/max 2 % → `Paper allocation limit exceeded` (comparaison avant arrondi du quote).
- Quote absente/périmée/refusée avant executeTrade : aucune admission. Si **simulate** refuse après acquisition des gardes, le code ajoute un audit `blocked_by_simulation` ; ne pas attendre zéro audit dans ce cas. Les snapshots inchangés ci-dessus concernent les RPC atomiques rejetées et les rejets avant cette étape.

## Échecs injectés et vraies concurrences — préparation pour T1

`assertions.sql` contient un snapshot complet profil/settings/trades/audits/ledger. Prendre before/after et exiger égalité exacte sur un échec SQL. Ne pas se limiter à trade.status : contrôler frais, current_price, stop, timestamps, compteur, expiry, reçu et absence de ligne orpheline.

Recette SQL pour injection locale, **non exécutée ici** : dans une transaction de fixture isolée, créer une fonction/trigger temporaire nommé pour ce lot, ciblé par user_id et action ; poser un SAVEPOINT **après** l'installation ; faire lever `RAISE EXCEPTION 'T3 injected audit failure'` sur `paper_executed`, puis, dans des cas séparés, sur `paper_closed`, `paper_observed` et `paper_monitor_updated`. Appeler la RPC, exiger SQLSTATE P0001 et ce message, `ROLLBACK TO SAVEPOINT`, comparer le snapshot. `ROLLBACK` final retire également l'injection. Répéter sur INSERT du ledger pour prouver que l'échec du reçu annule le trade, le journal et le compteur. Une transaction avortée doit être rétablie avant le SELECT d'assertion. Ne jamais installer un trigger global inconditionnel sur le banc d'un autre propriétaire.

Extrait précis à utiliser dans **la même connexion SQL** pour l'injection (placeholders bindés par le harnais ; ce n'est pas un script autonome). Le nom de fonction/trigger doit être libre, sinon arrêter sans supprimer l'objet existant. L'ouverture initiale d'un test de clôture est committée avant ce bloc.

```sql
BEGIN;
-- Le runner doit déjà avoir validé URL, port, base et opt-in jetable.
SELECT set_config('midas_t3_fixture.user_id', $1::uuid::text, true),
       set_config('midas_t3_fixture.audit_action', $2::text, true);
CREATE FUNCTION public.t3_c6d1764_reject_audit() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.user_id::text = current_setting('midas_t3_fixture.user_id', true)
     AND NEW.action = current_setting('midas_t3_fixture.audit_action', true) THEN
    RAISE EXCEPTION 'T3 injected audit failure';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER t3_c6d1764_reject_audit BEFORE INSERT ON public.trade_audit_logs
FOR EACH ROW EXECUTE FUNCTION public.t3_c6d1764_reject_audit();
-- S01 => before ; SAVEPOINT précède la RPC qui doit échouer.
SAVEPOINT operation_attempt;
-- RPC avec ses paramètres propres ; vérifier l'erreur dans le harnais.
ROLLBACK TO SAVEPOINT operation_attempt;
-- S01 => after ; assert.deepEqual(after, before).
ROLLBACK; -- annule aussi la fonction et le trigger de ce bloc.
```

Pour l'échec du reçu, même protocole avec une fonction dédiée sur `trade_execution_intents`, condition `NEW.user_id` identique, `NEW.execution_mode='paper'`, message `T3 injected receipt failure` ; le ledger est inséré après trade + audit, donc le snapshot doit annuler ces deux effets. Pour une observation sans action, ouvrir F01 puis injecter `paper_observed` et observer 101 : stop et frais doivent rester ceux d'avant, current_price/price_observed_at restent NULL. Pour `paper_monitor_updated`, observer 103.5 : rollback de breakeven et du stop à l'entrée.

Pour HTTP et une réponse perdue, ne pas simuler seulement un rejet avant SQL : laisser le COMMIT se terminer, supprimer la réponse au transport dans le harnais, puis relire le ledger via le service local et réessayer avec la même intention. Capturer séparément l'état UI/API incertain et la preuve SQL de confirmation.

Scénarios PostgreSQL à deux connexions pour le créneau T1 (PGlite/Promise.all seul ne suffit pas) :

| ID | Préparation locale / ordre contrôlé | Assertions |
|---|---|---|
| C01 | A BEGIN + F01 sans COMMIT ; B même UUID/payload | Observer B `wait_event_type='Lock'` ; A COMMIT ; B reçu identique ; counts=1/1/1, compteur=1. |
| C02 | Même compétition, deux UUID, p_daily_limit=1 | Un reçu seulement ; B `Paper daily limit reached` ; aucune ligne d'échec partielle. |
| C03 | Capital 10000 ; historique net −9900 daté de 31 jours (hors drawdown 30j) ; deux demandes de quote 50 | Premier quote réellement 49.99999951 + fees 0.05 = 50.04999951 ; disponible 100 ; second `Insufficient paper capital`. Pas de modification du capital métier. |
| C04 | Position historique fixture BTC quote=quantity*entry=1900, fees=1.9, état open cohérent ; deux ouvertures F01 | La première atteint 2000.05 **et doit déjà être rejetée** : pour tester le dernier budget, utiliser quote demandée 100 (F10), première exposition 1999.99999901 ; seconde refusée. Ne pas mélanger F01 et le seuil exact 2000. |
| C05 | F01 ouvert ; budget quotidien fixture=1 ; A clôture à 97, B ouvre pendant le verrou | Après COMMIT A, B `Paper realized loss budget reached` ; perte nette 3.24705 ; seul le trade initial clos + son audit. |
| C06 | A clôture F01 à 110 ; B clôture la même position à 120 pendant le verrou | Une clôture, exit=110, fees=.21005, brut=9.95 ; B trade identique/replayed=true/actions=[]. |
| C07 | F08 ; A observe 103 à T+2 ; B attend avec 102 à T+1 | B refuse Out-of-order ; stop=100.94/current_price=103 ; aucun recul de stop ou timestamp. |
| C08 | Verrou profil détenu ; B created_at=T−9000ms ou observed_at=T−119000ms ; libération après expiration | Revalidation après attente : décision/prix périmé, zéro insertion. Exécuter plus tard dans le créneau, pas ici. |
| C09 | A admission non committée puis déconnexion ; B même UUID/payload attend | Annulation A ; B admet exactement une opération ; identifiant de trade avorté absent. |
| C10 | B REPEATABLE READ établit snapshot ; A admet et COMMIT ; B admet | Erreur 40001, aucun succès issu de l'ancien budget. Rapprocher avant toute reprise. |

L'oracle de C03 utilise quantité `trunc(50/100.05,8)=0.49975012`, puis arrondit son propre notionnel ; ne pas diviser le quote déjà arrondi de F10 par deux. Seed historique SQL possible : buy ETH/USDT, entry=100, exit=1, quantity=100, quote_amount=10000, pnl_basis=gross, pnl=−9900, fees=0, status=closed, is_paper_trade=true, created_at=T−32 jours, closed_at=T−31 jours. Il s'agit d'un état historique synthétique injecté, pas d'une ouverture autorisée par les limites actuelles. Capturer l'attente réelle du backend PostgreSQL et les résultats post-COMMIT. Une fixture préparée n'est pas une preuve de verrou.

Le cron de cinq minutes constitue une observation périodique. Aucun scénario ci-dessus n'atteste une protection continue, un remplissage garanti au niveau stop, une connexion exchange, ni une exécution réelle.

## Remise / suites propriétaires

T1 peut intégrer ces données et assertions dans ses tests de l'assemblage, en conservant les adaptations Auth/temps et le SHA effectivement testé. T2 : revue de permissions/RLS, fonctions service-only et branche de rejeu inter-comptes. T4/T7 : afficher brut/net/frais et prix observé/simulation distincts ; conserver UUID et état inconnu. T6 : même identité durable et pas de nouveau trade sur réponse perdue. Aucun fichier de ces propriétaires modifié par T3. Les résultats du candidat suivant devront porter son nouveau SHA, pas celui de ce dossier.
