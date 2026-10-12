-- ADDITIVE reconciliation of PR24 with the M3 admission contract. Local validation only.
-- Published 20261011153000 / 20261011194000 remain byte-for-byte unchanged.
-- No deployment/application status is inferred. No legacy PNL is backfilled.
BEGIN;
ALTER TABLE public.trades ADD COLUMN IF NOT EXISTS pnl_basis TEXT;
ALTER TABLE public.trades DROP CONSTRAINT IF EXISTS trades_pnl_basis_check;
ALTER TABLE public.trades ADD CONSTRAINT trades_pnl_basis_check CHECK (pnl_basis IN ('gross','net'));
-- Retire the obsolete service entry point; only the audited UUID RPC admits paper trades.
REVOKE ALL ON FUNCTION public.execute_paper_trade_atomic(JSONB) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.midas_execute_paper_trade(
  p_user_id UUID, p_operation_id UUID, p_decision JSONB,
  p_quote_amount NUMERIC DEFAULT NULL,
  p_daily_limit INTEGER DEFAULT 5, p_max_positions INTEGER DEFAULT 3
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_existing public.trade_execution_intents%ROWTYPE;
  v_account public.profiles%ROWTYPE;
  v_now TIMESTAMPTZ;
  v_expires TIMESTAMPTZ;
  v_used INTEGER;
  v_plan_daily INTEGER;
  v_plan_positions INTEGER;
  v_halted BOOLEAN;
  v_total_exposure NUMERIC;
  v_day_loss NUMERIC;
  v_week_loss NUMERIC;
  v_month_loss NUMERIC;
  v_equity NUMERIC;
  v_peak NUMERIC;
  v_day_start NUMERIC;
  v_week_start NUMERIC;
  v_history RECORD;
  v_settings public.trading_settings%ROWTYPE;
  v_request JSONB := jsonb_build_object('decision', p_decision, 'quote_amount', p_quote_amount);
  v_trade_id UUID := gen_random_uuid();
  v_receipt JSONB;
  v_capital NUMERIC;
  v_quote NUMERIC;
  v_price NUMERIC;
  v_quantity NUMERIC;
  v_fee NUMERIC;
  v_slippage NUMERIC;
  v_open INTEGER;
  v_daily INTEGER;
  v_exposure NUMERIC;
  v_reserved NUMERIC;
  v_realized NUMERIC;
  v_key TEXT;
  v_number NUMERIC;
BEGIN
  IF p_user_id IS NULL OR p_operation_id IS NULL THEN RAISE EXCEPTION 'Account and operation required'; END IF;
  -- Serialize openings for one account, not just duplicate operation IDs.
  SELECT * INTO v_account FROM public.profiles WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Paper account unavailable'; END IF;

  SELECT * INTO v_existing FROM public.trade_execution_intents WHERE idempotency_key = p_operation_id;
  IF FOUND THEN
    IF v_existing.user_id IS DISTINCT FROM p_user_id
       OR v_existing.execution_mode <> 'paper'
       OR v_existing.request_payload IS DISTINCT FROM v_request THEN
      RAISE EXCEPTION 'Operation identifier conflict';
    END IF;
    IF v_existing.status = 'confirmed' AND v_existing.exchange_response IS NOT NULL THEN
      RETURN v_existing.exchange_response; -- Includes the original timestamp and receipt.
    END IF;
    RAISE EXCEPTION 'Operation requires reconciliation';
  END IF;

  IF NOT COALESCE(jsonb_typeof(p_decision) = 'object'
     AND p_decision->>'action' IN ('buy', 'sell')
     AND p_decision->>'pair' ~ '^[A-Z0-9]{2,20}/USDT$'
     AND p_decision->>'pair' <> 'USDT/USDT'
     AND p_daily_limit BETWEEN 1 AND 1000000000
     AND p_max_positions BETWEEN 1 AND 1000000000, false) THEN
    RAISE EXCEPTION 'Invalid paper request';
  END IF;
  FOREACH v_key IN ARRAY ARRAY['entry_price', 'stop_loss', 'take_profit', 'position_size_pct', 'confidence', 'composite_score', 'risk_reward_ratio'] LOOP
    IF jsonb_typeof(p_decision->v_key) IS DISTINCT FROM 'number' THEN RAISE EXCEPTION 'Invalid numeric input'; END IF;
    v_number := (p_decision->>v_key)::NUMERIC;
    IF NOT (v_number > -1e12 AND v_number < 1e12) THEN RAISE EXCEPTION 'Non-finite or excessive input'; END IF;
  END LOOP;
  IF NOT ((p_decision->>'entry_price')::NUMERIC > 0 AND (p_decision->>'stop_loss')::NUMERIC > 0
     AND (p_decision->>'take_profit')::NUMERIC > 0 AND (p_decision->>'position_size_pct')::NUMERIC > 0
     AND (p_decision->>'position_size_pct')::NUMERIC <= 100
     AND (p_decision->>'confidence')::NUMERIC BETWEEN 0.5 AND 1
     AND (p_decision->>'composite_score')::NUMERIC BETWEEN -1 AND 1) THEN
    RAISE EXCEPTION 'Invalid paper prices or confidence';
  END IF;
  IF (p_decision->>'action' = 'buy' AND NOT ((p_decision->>'stop_loss')::NUMERIC < (p_decision->>'entry_price')::NUMERIC AND (p_decision->>'take_profit')::NUMERIC > (p_decision->>'entry_price')::NUMERIC))
     OR (p_decision->>'action' = 'sell' AND NOT ((p_decision->>'stop_loss')::NUMERIC > (p_decision->>'entry_price')::NUMERIC AND (p_decision->>'take_profit')::NUMERIC < (p_decision->>'entry_price')::NUMERIC)) THEN
    RAISE EXCEPTION 'Invalid paper stop or target';
  END IF;

  -- Clock and controls are sampled after waiting for the account mutex.
  v_now := clock_timestamp();
  SELECT trading_halted INTO v_halted FROM public.system_settings WHERE id = 1 FOR SHARE;
  IF v_halted IS DISTINCT FROM false THEN RAISE EXCEPTION 'Trading halted or kill-switch unavailable'; END IF;
  IF jsonb_typeof(p_decision->'created_at') IS DISTINCT FROM 'number'
      OR NOT ((p_decision->>'created_at')::NUMERIC BETWEEN extract(epoch FROM v_now) * 1000 - 10000 AND extract(epoch FROM v_now) * 1000) THEN
    RAISE EXCEPTION 'Invalid or stale paper decision';
  END IF;
  IF p_decision->>'price_source' IS DISTINCT FROM 'binance_aggTrades'
      OR jsonb_typeof(p_decision->'observed_at') IS DISTINCT FROM 'number'
      OR NOT ((p_decision->>'observed_at')::NUMERIC BETWEEN extract(epoch FROM v_now) * 1000 - 120000 AND extract(epoch FROM v_now) * 1000 + 5000) THEN
    RAISE EXCEPTION 'Invalid or stale paper price evidence';
  END IF;
  IF abs((p_decision->>'entry_price')::NUMERIC - (p_decision->>'stop_loss')::NUMERIC) / (p_decision->>'entry_price')::NUMERIC NOT BETWEEN 0.001 AND 0.15
      OR (p_decision->>'risk_reward_ratio')::NUMERIC < 1.5
      OR abs((p_decision->>'take_profit')::NUMERIC - (p_decision->>'entry_price')::NUMERIC) /
         abs((p_decision->>'entry_price')::NUMERIC - (p_decision->>'stop_loss')::NUMERIC) < 1.5 THEN
    RAISE EXCEPTION 'Paper stop distance or risk reward limit';
  END IF;
  SELECT * INTO STRICT v_settings FROM public.trading_settings WHERE user_id = p_user_id FOR SHARE;
  IF NOT COALESCE(v_settings.max_position_size_pct > 0 AND v_settings.max_position_size_pct <= 100
      AND v_settings.max_concurrent_positions > 0
      AND v_settings.daily_loss_limit_usd >= 0 AND v_settings.daily_loss_limit_usd < 1e12
      AND v_settings.weekly_loss_limit_usd >= 0 AND v_settings.weekly_loss_limit_usd < 1e12
      AND v_settings.monthly_loss_limit_usd >= 0 AND v_settings.monthly_loss_limit_usd < 1e12, false) THEN
    RAISE EXCEPTION 'Invalid paper risk settings';
  END IF;
  -- Preserve 010 plan authority and its rolling quota, including legacy expiry.
  CASE v_account.plan
    WHEN 'free' THEN v_plan_daily := 5; v_plan_positions := 3;
    WHEN 'pro' THEN v_plan_daily := 50; v_plan_positions := 10;
    WHEN 'ultra' THEN v_plan_daily := 999999; v_plan_positions := 999999;
    ELSE RAISE EXCEPTION 'Unknown plan';
  END CASE;
  v_used := COALESCE(v_account.daily_trades_used, 0);
  v_expires := v_account.daily_trades_reset_at;
  IF v_used < 0 THEN RAISE EXCEPTION 'Invalid trade counter'; END IF;
  IF v_expires IS NOT NULL AND v_expires <= v_now THEN
    v_used := 0; v_expires := v_now + INTERVAL '24 hours';
  ELSIF v_expires IS NULL THEN v_expires := v_now + INTERVAL '24 hours'; END IF;
  IF v_used >= LEAST(v_plan_daily, p_daily_limit) AND v_account.role <> 'super_admin' THEN
    RAISE EXCEPTION 'Paper daily limit reached';
  END IF;
  v_capital := v_settings.paper_capital;
  v_quote := COALESCE(p_quote_amount, v_capital * (p_decision->>'position_size_pct')::NUMERIC / 100);
  IF NOT COALESCE(v_capital > 0 AND v_capital < 1e12 AND v_quote > 0
      AND v_quote <= v_capital * LEAST(2, COALESCE(v_settings.max_position_size_pct, 2)) / 100, false) THEN
    RAISE EXCEPTION 'Paper allocation limit exceeded';
  END IF;
  IF EXISTS (SELECT 1 FROM public.trades WHERE user_id = p_user_id AND status = 'open'
      AND NOT COALESCE(pair ~ '^[A-Z0-9]{2,20}/USDT$' AND pair <> 'USDT/USDT'
        AND side IN ('buy','sell') AND entry_price > 0 AND entry_price < 1e12
        AND quantity > 0 AND quantity < 1e12 AND quote_amount > 0 AND quote_amount < 1e12
        AND fees >= 0 AND fees < 1e12 AND created_at <= v_now, false)) THEN
    RAISE EXCEPTION 'Paper open history contains invalid amounts';
  END IF;
  SELECT count(*), COALESCE(sum(quote_amount + fees) FILTER (WHERE is_paper_trade = true), 0),
      COALESCE(sum(quote_amount) FILTER (WHERE pair = p_decision->>'pair'), 0), COALESCE(sum(quote_amount), 0)
    INTO v_open, v_reserved, v_exposure, v_total_exposure FROM public.trades
    WHERE user_id = p_user_id AND status = 'open';
  IF EXISTS (SELECT 1 FROM public.trades WHERE user_id = p_user_id AND is_paper_trade = true AND status = 'closed'
      AND NOT COALESCE(pnl_basis IN ('gross','net') AND pnl > -1e12 AND pnl < 1e12 AND fees >= 0 AND fees < 1e12
        AND side IN ('buy','sell') AND entry_price > 0 AND entry_price < 1e12 AND exit_price > 0 AND exit_price < 1e12
        AND quantity > 0 AND quantity < 1e12 AND quote_amount > 0 AND quote_amount < 1e12
        AND closed_at >= created_at AND closed_at <= v_now AND pair ~ '^[A-Z0-9]{2,20}/USDT$' AND pair <> 'USDT/USDT', false)) THEN
    RAISE EXCEPTION 'Paper history contains invalid amounts or unknown PNL basis';
  END IF;
  -- No legacy backfill: both known representations normalize to net exactly once.
  SELECT COALESCE(sum(CASE pnl_basis WHEN 'gross' THEN pnl - fees ELSE pnl END), 0) INTO v_realized FROM public.trades
    WHERE user_id = p_user_id AND is_paper_trade = true AND status = 'closed';
  IF v_open >= LEAST(5, p_max_positions, v_plan_positions, v_settings.max_concurrent_positions)
      OR v_exposure + v_quote > v_capital * 0.20 THEN
    RAISE EXCEPTION 'Paper position or pair exposure limit reached';
  END IF;
  IF v_total_exposure + v_quote > v_capital * 0.60 THEN RAISE EXCEPTION 'Paper total exposure limit reached'; END IF;
  SELECT COALESCE(-sum(least(net, 0)) FILTER (WHERE closed_at >= v_now - INTERVAL '24 hours'), 0),
      COALESCE(-sum(least(net, 0)) FILTER (WHERE closed_at >= v_now - INTERVAL '7 days'), 0),
      COALESCE(-sum(least(net, 0)), 0)
    INTO v_day_loss, v_week_loss, v_month_loss FROM (
      SELECT closed_at, CASE pnl_basis WHEN 'gross' THEN pnl - fees ELSE pnl END AS net FROM public.trades
      WHERE user_id = p_user_id AND is_paper_trade = true AND status = 'closed' AND closed_at >= v_now - INTERVAL '30 days'
    ) history;
  IF (v_settings.daily_loss_limit_usd > 0 AND v_day_loss >= v_settings.daily_loss_limit_usd)
      OR (v_settings.weekly_loss_limit_usd > 0 AND v_week_loss >= v_settings.weekly_loss_limit_usd)
      OR (v_settings.monthly_loss_limit_usd > 0 AND v_month_loss >= v_settings.monthly_loss_limit_usd) THEN
    RAISE EXCEPTION 'Paper realized loss budget reached';
  END IF;
  IF (SELECT count(*) = 3 AND bool_and(net < 0) AND max(closed_at) > v_now - INTERVAL '30 minutes' FROM (
      SELECT closed_at, CASE pnl_basis WHEN 'gross' THEN pnl - fees ELSE pnl END AS net FROM public.trades
      WHERE user_id = p_user_id AND is_paper_trade = true AND status = 'closed'
      ORDER BY closed_at DESC, id DESC LIMIT 3
    ) latest) THEN RAISE EXCEPTION 'Paper consecutive-loss cooldown active'; END IF;
  -- L9 uses the existing 30-day realized equity sequence (15/3/7 percent).
  v_equity := v_capital; v_peak := v_capital;
  FOR v_history IN SELECT closed_at, CASE pnl_basis WHEN 'gross' THEN pnl - fees ELSE pnl END AS net FROM public.trades
      WHERE user_id = p_user_id AND is_paper_trade = true AND status = 'closed' AND closed_at >= v_now - INTERVAL '30 days'
      ORDER BY closed_at, id LOOP
    IF v_history.closed_at >= v_now - INTERVAL '24 hours' AND v_day_start IS NULL THEN v_day_start := v_equity; END IF;
    IF v_history.closed_at >= v_now - INTERVAL '7 days' AND v_week_start IS NULL THEN v_week_start := v_equity; END IF;
    v_equity := v_equity + v_history.net; v_peak := greatest(v_peak, v_equity);
  END LOOP;
  IF (v_peak - v_equity) / v_peak >= 0.15
      OR (v_day_start > 0 AND (v_day_start - v_equity) / v_day_start >= 0.03)
      OR (v_week_start > 0 AND (v_week_start - v_equity) / v_week_start >= 0.07) THEN
    RAISE EXCEPTION 'Paper drawdown limit reached';
  END IF;

  -- Explicit educational assumptions, not a measured spread or live fill.
  v_slippage := CASE WHEN upper(p_decision->>'pair') IN ('BTC/USDT', 'ETH/USDT', 'BNB/USDT', 'SOL/USDT') THEN 0.05 ELSE 0.10 END;
  v_price := round((p_decision->>'entry_price')::NUMERIC * (1 + v_slippage / 100 * CASE WHEN p_decision->>'action' = 'buy' THEN 1 ELSE -1 END), 8);
  IF v_price <= 0 OR v_price >= 1e12 THEN RAISE EXCEPTION 'Paper price outside storage precision'; END IF;
  v_quantity := trunc(v_quote / v_price, 8);
  IF v_quantity <= 0 OR v_quantity >= 1e12 THEN RAISE EXCEPTION 'Paper quantity outside storage precision'; END IF;
  v_quote := round(v_quantity * v_price, 8);
  v_fee := round(v_quote * 0.001, 8);
  IF v_quote <= 0 OR round((p_decision->>'stop_loss')::NUMERIC, 8) <= 0
      OR round((p_decision->>'take_profit')::NUMERIC, 8) <= 0
      OR (p_decision->>'action' = 'buy' AND NOT (round((p_decision->>'stop_loss')::NUMERIC,8) < v_price AND round((p_decision->>'take_profit')::NUMERIC,8) > v_price))
      OR (p_decision->>'action' = 'sell' AND NOT (round((p_decision->>'stop_loss')::NUMERIC,8) > v_price AND round((p_decision->>'take_profit')::NUMERIC,8) < v_price)) THEN
    RAISE EXCEPTION 'Paper amounts collapse at storage precision';
  END IF;
  IF NOT (v_reserved + v_quote + v_fee <= v_capital + v_realized) THEN RAISE EXCEPTION 'Insufficient paper capital'; END IF;

  v_receipt := jsonb_build_object('success', true, 'trade_id', v_trade_id,
    'order_id', 'PAPER-' || p_operation_id, 'operation_id', p_operation_id,
    'executed_price', v_price, 'executed_quantity', v_quantity, 'fees', v_fee,
    'slippage_pct', v_slippage, 'is_paper', true, 'error', NULL,
    'timestamp', floor(extract(epoch FROM clock_timestamp()) * 1000),
    'state', 'paper_executed', 'audit_status', 'recorded');

  INSERT INTO public.trades (id, user_id, exchange, pair, side, type, entry_price, quantity, quote_amount,
    stop_loss, take_profit, status, fees, slippage_pct, exchange_order_id, strategy, confidence,
    ai_reasoning, composite_score, risk_reward_ratio, agent_results, is_paper_trade, pnl_basis)
  VALUES (v_trade_id, p_user_id, 'paper', p_decision->>'pair', p_decision->>'action', 'market', v_price, v_quantity, v_quote,
    (p_decision->>'stop_loss')::NUMERIC, (p_decision->>'take_profit')::NUMERIC, 'open', v_fee, v_slippage,
    'PAPER-' || p_operation_id, p_decision->>'strategy', (p_decision->>'confidence')::NUMERIC,
    p_decision->>'reasoning', (p_decision->>'composite_score')::NUMERIC,
    abs((p_decision->>'take_profit')::NUMERIC - (p_decision->>'entry_price')::NUMERIC) /
      abs((p_decision->>'entry_price')::NUMERIC - (p_decision->>'stop_loss')::NUMERIC),
    p_decision->'agent_results', true, 'gross');

  INSERT INTO public.trade_audit_logs (user_id, action, symbol, side, confidence, entry_price, stop_loss,
    take_profit, position_size_pct, strategy, details)
  VALUES (p_user_id, 'paper_executed', p_decision->>'pair', p_decision->>'action',
    (p_decision->>'confidence')::NUMERIC, v_price, (p_decision->>'stop_loss')::NUMERIC,
    (p_decision->>'take_profit')::NUMERIC, v_quote / v_capital * 100, p_decision->>'strategy',
    jsonb_build_object('operation_id', p_operation_id, 'trade_id', v_trade_id, 'reasoning', p_decision->>'reasoning', 'simulated_slippage', true));

  INSERT INTO public.trade_execution_intents (user_id, trade_id, exchange_connection_id, idempotency_key,
    purpose, symbol, side, requested_quantity, exchange_order_id, status, exchange_response, execution_mode, request_payload)
  VALUES (p_user_id, v_trade_id, NULL, p_operation_id, 'open', p_decision->>'pair', p_decision->>'action',
    v_quantity, 'PAPER-' || p_operation_id, 'confirmed', v_receipt, 'paper', v_request);
  -- Updating the mutex makes stale REPEATABLE READ snapshots abort (40001).
  UPDATE public.profiles SET daily_trades_used = v_used + 1, daily_trades_reset_at = v_expires WHERE id = p_user_id;
  RETURN v_receipt;
END;
$$;
REVOKE ALL ON FUNCTION public.midas_execute_paper_trade(UUID, UUID, JSONB, NUMERIC, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.midas_execute_paper_trade(UUID, UUID, JSONB, NUMERIC, INTEGER, INTEGER) TO service_role;

CREATE OR REPLACE FUNCTION public.midas_apply_paper_observation(
  p_user_id UUID, p_trade_id UUID, p_price NUMERIC, p_observed_at TIMESTAMPTZ,
  p_manual_close BOOLEAN DEFAULT false
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_trade public.trades%ROWTYPE;
  v_reason TEXT;
  v_actions JSONB := '[]'::JSONB;
  v_old_stop NUMERIC;
  v_level NUMERIC;
  v_risk NUMERIC;
  v_profit NUMERIC;
  v_gross NUMERIC;
  v_exit_fee NUMERIC;
  v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
  IF p_user_id IS NULL OR p_trade_id IS NULL OR p_manual_close IS NULL THEN RAISE EXCEPTION 'Paper account and trade required'; END IF;
  -- Same lock order as paper openings: profile then position. Closing balances
  -- and new allocations cannot race under different locks.
  PERFORM 1 FROM public.profiles WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Paper account unavailable'; END IF;
  SELECT * INTO v_trade FROM public.trades WHERE id=p_trade_id AND user_id=p_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Paper position unavailable'; END IF;
  IF v_trade.is_paper_trade IS DISTINCT FROM true THEN RAISE EXCEPTION 'Live position mutation prohibited'; END IF;
  IF v_trade.status = 'closed' THEN
    IF NOT COALESCE(v_trade.pnl_basis IN ('gross','net') AND v_trade.pnl > -1e12 AND v_trade.pnl < 1e12
        AND v_trade.fees >= 0 AND v_trade.fees < 1e12 AND v_trade.exit_price > 0 AND v_trade.exit_price < 1e12
        AND v_trade.side IN ('buy','sell') AND v_trade.pair ~ '^[A-Z0-9]{2,20}/USDT$' AND v_trade.pair <> 'USDT/USDT'
        AND v_trade.entry_price > 0 AND v_trade.entry_price < 1e12 AND v_trade.quantity > 0 AND v_trade.quantity < 1e12
        AND v_trade.quote_amount > 0 AND v_trade.quote_amount < 1e12
        AND v_trade.closed_at >= v_trade.created_at AND v_trade.closed_at <= clock_timestamp(), false) THEN
      RAISE EXCEPTION 'Closed paper history is inconsistent';
    END IF;
    RETURN jsonb_build_object('trade', to_jsonb(v_trade), 'replayed', true, 'actions', v_actions);
  END IF;
  IF v_trade.status IS DISTINCT FROM 'open' THEN RAISE EXCEPTION 'Paper position is not open'; END IF;
  v_now := clock_timestamp(); -- Recheck freshness after any lock wait.
  IF NOT COALESCE(p_price > 0 AND p_price < 1e12 AND round(p_price, 8) > 0
      AND p_observed_at >= v_now - INTERVAL '120 seconds' AND p_observed_at <= v_now + INTERVAL '5 seconds', false) THEN
    RAISE EXCEPTION 'Invalid or stale paper observation';
  END IF;
  IF NOT COALESCE(v_trade.side IN ('buy','sell') AND v_trade.pair ~ '^[A-Z0-9]{2,20}/USDT$' AND v_trade.pair <> 'USDT/USDT'
      AND v_trade.quote_amount > 0 AND v_trade.quote_amount < 1e12 AND v_trade.entry_price > 0 AND v_trade.entry_price < 1e12
      AND v_trade.quantity > 0 AND v_trade.quantity < 1e12
      AND v_trade.created_at <= v_now AND v_trade.fees >= 0 AND v_trade.fees < 1e12, false) THEN RAISE EXCEPTION 'Invalid paper position amounts'; END IF;
  IF v_trade.price_observed_at IS NOT NULL THEN
    IF p_observed_at < v_trade.price_observed_at THEN RAISE EXCEPTION 'Out-of-order paper observation'; END IF;
    IF p_observed_at = v_trade.price_observed_at AND round(p_price, 8) IS DISTINCT FROM v_trade.current_price THEN
      RAISE EXCEPTION 'Conflicting paper observation';
    END IF;
    IF p_observed_at = v_trade.price_observed_at AND NOT p_manual_close THEN
      RETURN jsonb_build_object('trade', to_jsonb(v_trade), 'replayed', true, 'actions', v_actions);
    END IF;
  END IF;
  p_price := round(p_price, 8);
  IF NOT p_manual_close AND NOT COALESCE(v_trade.stop_loss > 0 AND v_trade.stop_loss < 1e12
      AND (v_trade.take_profit IS NULL OR (v_trade.take_profit > 0 AND v_trade.take_profit < 1e12
        AND ((v_trade.side='buy' AND v_trade.stop_loss < v_trade.take_profit) OR (v_trade.side='sell' AND v_trade.stop_loss > v_trade.take_profit))))
      AND (v_trade.trailing_stop_highest IS NULL OR (v_trade.trailing_stop_highest > 0 AND v_trade.trailing_stop_highest < 1e12))
      AND (v_trade.trailing_stop_lowest IS NULL OR (v_trade.trailing_stop_lowest > 0 AND v_trade.trailing_stop_lowest < 1e12)), false) THEN
    RAISE EXCEPTION 'Invalid paper risk levels';
  END IF;
  v_trade.paper_initial_stop_loss := COALESCE(v_trade.paper_initial_stop_loss, v_trade.stop_loss);
  v_old_stop := v_trade.stop_loss;

  IF p_manual_close THEN v_reason := 'manual';
  ELSIF (v_trade.side='buy' AND p_price <= v_trade.stop_loss) OR (v_trade.side='sell' AND p_price >= v_trade.stop_loss) THEN
    v_reason := CASE WHEN v_trade.trailing_stop_activated THEN 'trailing_stop' ELSE 'stop_loss' END;
  ELSIF (v_trade.side='buy' AND p_price >= v_trade.take_profit) OR (v_trade.side='sell' AND p_price <= v_trade.take_profit) THEN
    v_reason := 'take_profit';
  END IF;

  IF v_reason IS NULL AND v_trade.trailing_stop_pct IS NOT NULL THEN
    IF NOT (v_trade.trailing_stop_pct > 0 AND v_trade.trailing_stop_pct < 100) THEN RAISE EXCEPTION 'Invalid trailing percentage'; END IF;
    IF v_trade.side='buy' THEN
      v_trade.trailing_stop_highest := greatest(COALESCE(v_trade.trailing_stop_highest, v_trade.entry_price), p_price);
      v_level := v_trade.trailing_stop_highest * (1 - v_trade.trailing_stop_pct / 100);
      IF p_price <= v_level THEN v_reason := 'trailing_stop';
      ELSIF v_level > v_trade.stop_loss THEN v_trade.stop_loss := v_level; END IF;
    ELSE
      v_trade.trailing_stop_lowest := least(COALESCE(v_trade.trailing_stop_lowest, v_trade.entry_price), p_price);
      v_level := v_trade.trailing_stop_lowest * (1 + v_trade.trailing_stop_pct / 100);
      IF p_price >= v_level THEN v_reason := 'trailing_stop';
      ELSIF v_level < v_trade.stop_loss THEN v_trade.stop_loss := v_level; END IF;
    END IF;
    IF v_trade.stop_loss IS DISTINCT FROM v_old_stop THEN
      v_trade.trailing_stop := v_trade.stop_loss;
      v_trade.trailing_stop_activated := true;
      v_actions := v_actions || jsonb_build_array(jsonb_build_object('position_id', p_trade_id,
        'action', 'update_trailing', 'reason', 'Trailing level updated from a fresh observation',
        'new_stop_loss', v_trade.stop_loss, 'close_price', NULL));
    END IF;
  END IF;

  IF v_reason IS NULL AND NOT v_trade.breakeven_activated THEN
    v_risk := abs(v_trade.entry_price - v_trade.paper_initial_stop_loss);
    v_profit := (p_price - v_trade.entry_price) * CASE WHEN v_trade.side='buy' THEN 1 ELSE -1 END;
    IF v_risk > 0 AND v_profit >= v_risk * 1.5 THEN
      v_trade.breakeven_activated := true;
      -- Entry-level stop is a price breakeven, not a fee-free net breakeven.
      IF (v_trade.side='buy' AND v_trade.stop_loss < v_trade.entry_price)
         OR (v_trade.side='sell' AND v_trade.stop_loss > v_trade.entry_price) THEN
        v_trade.stop_loss := v_trade.entry_price;
        v_actions := v_actions || jsonb_build_array(jsonb_build_object('position_id', p_trade_id,
          'action', 'move_breakeven', 'reason', 'Stop moved to entry; fees still apply',
          'new_stop_loss', v_trade.stop_loss, 'close_price', NULL));
      END IF;
    END IF;
  END IF;

  IF v_reason IS NOT NULL THEN
    v_gross := round((p_price - v_trade.entry_price) * v_trade.quantity * CASE WHEN v_trade.side='buy' THEN 1 ELSE -1 END, 8);
    v_exit_fee := round(p_price * v_trade.quantity * 0.001, 8);
    v_trade.fees := v_trade.fees + v_exit_fee;
    IF NOT (v_gross > -1e12 AND v_gross < 1e12 AND v_trade.fees < 1e12) THEN RAISE EXCEPTION 'Paper result outside supported range'; END IF;
    v_trade.pnl := v_gross; v_trade.pnl_basis := 'gross';
    v_trade.pnl_pct := (v_gross - v_trade.fees) / (v_trade.entry_price * v_trade.quantity) * 100;
    v_trade.exit_price := p_price;
    v_trade.status := 'closed'; v_trade.closed_at := v_now; v_trade.close_reason := v_reason;
    v_trade.result := CASE WHEN v_gross - v_trade.fees > 0 THEN 'win' WHEN v_gross - v_trade.fees < 0 THEN 'loss' ELSE 'breakeven' END;
    v_actions := v_actions || jsonb_build_array(jsonb_build_object('position_id', p_trade_id,
      'action', CASE v_reason WHEN 'manual' THEN 'close_manual' WHEN 'stop_loss' THEN 'close_sl'
        WHEN 'take_profit' THEN 'close_tp' ELSE 'close_trailing' END,
      'reason', v_reason, 'new_stop_loss', NULL, 'close_price', p_price));
  END IF;

  UPDATE public.trades SET current_price=p_price, price_observed_at=p_observed_at,
    stop_loss=v_trade.stop_loss, trailing_stop=v_trade.trailing_stop,
    trailing_stop_activated=v_trade.trailing_stop_activated, trailing_stop_highest=v_trade.trailing_stop_highest,
    trailing_stop_lowest=v_trade.trailing_stop_lowest, breakeven_activated=v_trade.breakeven_activated,
    paper_initial_stop_loss=v_trade.paper_initial_stop_loss, fees=v_trade.fees, pnl=v_trade.pnl, pnl_basis=v_trade.pnl_basis,
    pnl_pct=v_trade.pnl_pct, exit_price=v_trade.exit_price, status=v_trade.status,
    closed_at=v_trade.closed_at, close_reason=v_trade.close_reason, result=v_trade.result, updated_at=v_now
    WHERE id=p_trade_id AND user_id=p_user_id RETURNING * INTO v_trade;
  -- Every new observation is an audited state change, even without a risk action.
  INSERT INTO public.trade_audit_logs(user_id, action, symbol, side, details)
    VALUES(p_user_id, CASE WHEN v_reason IS NOT NULL THEN 'paper_closed' WHEN jsonb_array_length(v_actions) > 0 THEN 'paper_monitor_updated' ELSE 'paper_observed' END,
      v_trade.pair, v_trade.side, jsonb_build_object('trade_id', p_trade_id, 'actions', v_actions,
        'observed_at', p_observed_at, 'price', p_price, 'price_source', 'binance_public_aggTrades', 'fee_rate_assumption', 0.001));
  -- All observations share the same changing account mutex as admissions.
  UPDATE public.profiles SET daily_trades_used = daily_trades_used WHERE id = p_user_id;
  RETURN jsonb_build_object('trade', to_jsonb(v_trade), 'replayed', false, 'actions', v_actions);
END;
$$;
REVOKE ALL ON FUNCTION public.midas_apply_paper_observation(UUID, UUID, NUMERIC, TIMESTAMPTZ, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.midas_apply_paper_observation(UUID, UUID, NUMERIC, TIMESTAMPTZ, BOOLEAN) TO service_role;

COMMIT;
