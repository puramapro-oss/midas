-- PREPARED_NOT_EXECUTED — source c6d17641ab3a8680028c93d9e83613cfe9a3ca65.
-- Read-only prepared-query recipes, NOT a psql script/runner/migration.
-- Execute each labelled query separately with its stated parameters in T1's
-- guarded local disposable midas_ci. Every boolean must be true (not NULL).
-- For a clean F01 account only; use snapshots/deltas for existing Auth A/B.

-- S01 / complete rollback and replay snapshot. $1=user UUID.
-- Capture this JSON before and after. Reject missing profile/settings.
SELECT jsonb_build_object(
  'profile', (SELECT to_jsonb(p) FROM public.profiles p WHERE id=$1::uuid),
  'settings', (SELECT to_jsonb(s) FROM public.trading_settings s WHERE user_id=$1::uuid),
  'trades', (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.id),'[]'::jsonb)
             FROM public.trades t WHERE user_id=$1::uuid),
  'audits', (SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY a.id),'[]'::jsonb)
             FROM public.trade_audit_logs a WHERE user_id=$1::uuid),
  'intents', (SELECT coalesce(jsonb_agg(to_jsonb(i) ORDER BY i.idempotency_key),'[]'::jsonb)
              FROM public.trade_execution_intents i WHERE user_id=$1::uuid)
) AS snapshot;

-- S02 / immediately after F01 admission.
-- $1=user UUID, $2=operation UUID, $3=actual RPC receipt JSONB,
-- $4=EXACT decision JSONB sent to RPC (including timestamps), $5=100.05.
-- Harness additionally asserts receipt timestamp lies within recorded RPC
-- start/end wall-clock bounds, and trade_id is a UUID. SQL has no replayed key.
WITH expected AS (
  SELECT $3::jsonb AS r, ($3::jsonb->>'trade_id')::uuid AS trade_id
), state AS (
  SELECT t.*, i.exchange_response AS receipt, i.request_payload,
    i.status AS intent_status, i.execution_mode, i.purpose,
    i.idempotency_key, i.exchange_connection_id AS intent_connection,
    i.exchange_order_id AS intent_order, i.requested_quantity,
    p.daily_trades_used, p.daily_trades_reset_at
  FROM expected e
  JOIN public.trades t ON t.id=e.trade_id AND t.user_id=$1::uuid
  JOIN public.trade_execution_intents i ON i.trade_id=t.id AND i.user_id=t.user_id
  JOIN public.profiles p ON p.id=t.user_id
  WHERE i.idempotency_key=$2::uuid
)
SELECT
  (SELECT count(*)=1 FROM state) AS exactly_one_linked_row,
  coalesce((SELECT exchange='paper' AND pair='BTC/USDT' AND side='buy'
    AND type='market' AND strategy='manual' AND status='open'
    AND is_paper_trade IS TRUE AND entry_price=100.05 AND quantity=1
    AND quote_amount=100.05 AND fees=.10005 AND slippage_pct=.05
    AND stop_loss=98 AND take_profit=104 AND pnl_basis='gross'
    AND current_price IS NULL AND price_observed_at IS NULL
    AND exit_price IS NULL AND closed_at IS NULL AND pnl IS NULL
    AND exchange_connection_id IS NULL
    AND exchange_order_id='PAPER-'||$2::uuid::text
    FROM state),false) AS trade_matches,
  coalesce((SELECT receipt=$3::jsonb
    AND request_payload=jsonb_build_object('decision',$4::jsonb,'quote_amount',$5::numeric)
    AND execution_mode='paper' AND purpose='open' AND intent_status='confirmed'
    AND intent_connection IS NULL AND requested_quantity=1
    AND intent_order='PAPER-'||$2::uuid::text FROM state),false) AS durable_receipt_matches,
  (SELECT r - 'trade_id' - 'timestamp' = jsonb_build_object(
    'success',true,'order_id','PAPER-'||$2::uuid::text,'operation_id',$2::uuid,
    'executed_price',100.05,'executed_quantity',1,'fees',.10005,
    'slippage_pct',.05,'is_paper',true,'error',NULL,
    'state','paper_executed','audit_status','recorded') FROM expected) AS receipt_fields_match,
  (SELECT count(*)=1 FROM public.trades WHERE user_id=$1::uuid) AS one_trade,
  (SELECT count(*)=1 FROM public.trade_execution_intents WHERE user_id=$1::uuid) AS one_intent,
  (SELECT count(*)=1 FROM public.trade_audit_logs WHERE user_id=$1::uuid) AS one_audit,
  (SELECT count(*)=1 FROM public.trade_audit_logs a, expected e
    WHERE a.user_id=$1::uuid AND a.action='paper_executed'
      AND a.symbol='BTC/USDT' AND a.side='buy' AND a.entry_price=100.05
      AND a.details->>'trade_id'=e.trade_id::text
      AND a.details->>'operation_id'=$2::uuid::text
      AND a.details->'simulated_slippage'='true'::jsonb) AS linked_audit,
  coalesce((SELECT daily_trades_used=1 AND daily_trades_reset_at>clock_timestamp()
    FROM state),false) AS one_quota_debit;

-- S03 / F01 manual close, no intermediate observation.
-- $1=user UUID, $2=trade UUID, $3=original OPEN receipt JSONB,
-- $4=close observed timestamp TIMESTAMPTZ, $5=actual CLOSE receipt JSONB.
WITH target AS (
  SELECT * FROM public.trades WHERE id=$2::uuid AND user_id=$1::uuid
)
SELECT
  (SELECT count(*)=1 FROM target) AS one_trade,
  coalesce((SELECT status='closed' AND is_paper_trade IS TRUE
    AND entry_price=100.05 AND quantity=1 AND quote_amount=100.05
    AND current_price=110 AND exit_price=110 AND price_observed_at=$4::timestamptz
    AND close_reason='manual' AND pnl_basis='gross' AND pnl=9.95
    AND fees=.21005 AND pnl-fees=9.73995 AND result='win'
    AND pnl_pct=(pnl-fees)/(entry_price*quantity)*100
    AND closed_at>=created_at AND closed_at<=clock_timestamp()
    FROM target),false) AS close_amounts_match,
  coalesce((SELECT $5::jsonb->'trade'=to_jsonb(t) FROM target t),false) AS returned_trade_is_persisted,
  ($5::jsonb->'replayed'='false'::jsonb) AS first_close_not_replayed,
  ($5::jsonb->'actions'=jsonb_build_array(jsonb_build_object(
    'position_id',$2::uuid,'action','close_manual','reason','manual',
    'new_stop_loss',NULL,'close_price',110))) AS single_close_action,
  (SELECT count(*)=1 FROM public.trade_execution_intents
    WHERE user_id=$1::uuid AND trade_id=$2::uuid AND exchange_response=$3::jsonb
      AND exchange_response->'fees'='0.10005'::jsonb AND status='confirmed') AS original_open_receipt_preserved,
  (SELECT count(*)=2 FROM public.trade_audit_logs WHERE user_id=$1::uuid) AS two_audits,
  (SELECT count(*)=1 FROM public.trade_audit_logs
    WHERE user_id=$1::uuid AND action='paper_closed'
      AND details->>'trade_id'=$2::uuid::text
      AND details->'price'='110'::jsonb
      AND (details->>'observed_at')::timestamptz=$4::timestamptz
      AND details->>'price_source'='binance_public_aggTrades'
      AND details->'fee_rate_assumption'='0.001'::jsonb
      AND details->'actions'=$5::jsonb->'actions') AS linked_close_audit,
  coalesce((SELECT daily_trades_used=1 FROM public.profiles WHERE id=$1::uuid),false) AS no_extra_quota;

-- S04 / reconciliation of closed F01.
-- $1=first close receipt JSONB, $2=replayed close receipt JSONB.
-- Compare S01 before/after as well; first close actions are NOT replayed.
SELECT coalesce($2::jsonb->'trade'=$1::jsonb->'trade',false) AS identical_trade,
  coalesce($2::jsonb->'replayed'='true'::jsonb,false) AS replayed,
  coalesce($2::jsonb->'actions'='[]'::jsonb,false) AS no_new_actions;

-- S05 / F01 clean-account capital oracle. $1=user UUID.
-- Opening: capital=10000, realized=0, reserved=100.15005, available=9899.84995.
-- Closed:  capital=10000, realized=9.73995, reserved=0, available=10009.73995.
-- Invalid history must FAIL its validation fixture; never coalesce bad PNL to 0.
WITH amounts AS (
  SELECT coalesce(sum(quote_amount+fees) FILTER (WHERE status='open'),0) AS reserved,
    coalesce(sum(CASE pnl_basis WHEN 'gross' THEN pnl-fees WHEN 'net' THEN pnl END)
      FILTER (WHERE status='closed'),0) AS realized
  FROM public.trades WHERE user_id=$1::uuid AND is_paper_trade IS TRUE
)
SELECT s.paper_capital AS capital, a.realized, a.reserved,
  s.paper_capital+a.realized-a.reserved AS available
FROM public.trading_settings s CROSS JOIN amounts a WHERE user_id=$1::uuid;

-- S06 / observation-only and failure assertions use S01 equality and explicit
-- receipts: for R09 first call {replayed:false,actions:[]}, second true/[];
-- for R10 errors P0001 with exact conflict/out-of-order message, S01 unchanged.
-- Audit rollback: S01 before === S01 after ROLLBACK TO SAVEPOINT. This checks
-- profile expiry/counter, fees, trailing, current mark, timestamps and ledger.

-- S07 / account-lock evidence from independent observer connection.
-- $1=contending connection backend PID. Must be observed BEFORE A commits.
SELECT pid, wait_event_type, wait_event, state
FROM pg_stat_activity WHERE pid=$1::integer;
-- Harness asserts exactly one row, wait_event_type='Lock'; after settlement
-- assert receipts/errors AND complete persisted counts/state. No PGlite claim.

-- S08 / T2 permission review inputs; one row per role, fresh DB fixture only.
SELECT role,
  has_function_privilege(role,
    'public.midas_execute_paper_trade(uuid,uuid,jsonb,numeric,integer,integer)', 'EXECUTE') AS admission,
  has_function_privilege(role,
    'public.midas_apply_paper_observation(uuid,uuid,numeric,timestamptz,boolean)', 'EXECUTE') AS observation,
  has_function_privilege(role,'public.execute_paper_trade_atomic(jsonb)','EXECUTE') AS obsolete
FROM unnest(ARRAY['anon','authenticated','service_role']) AS roles(role);
-- Expected anon/authenticated: false,false,false. service_role: true,true,false.
-- ACL inspection alone is not runtime Auth/RLS proof; preserve T2's scope.
