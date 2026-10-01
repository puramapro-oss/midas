-- Local migration only. Apply before the application change: an absent RPC fails closed.
-- Plan values mirror src/lib/utils/constants.ts and are checked by the local SQL suite.
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS daily_trades_used integer DEFAULT 0;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS daily_trades_reset_at timestamptz;

-- Quota state and the historical administrator exemption are service-owned.
CREATE OR REPLACE FUNCTION public.protect_trade_quota_columns()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND (
    NEW.plan IS DISTINCT FROM OLD.plan OR
    NEW.daily_trades_used IS DISTINCT FROM OLD.daily_trades_used OR
    NEW.daily_trades_reset_at IS DISTINCT FROM OLD.daily_trades_reset_at OR
    to_jsonb(NEW)->'role' IS DISTINCT FROM to_jsonb(OLD)->'role'
  ) THEN
    RAISE EXCEPTION 'Trade quota fields are service-owned' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS protect_trade_quota_columns ON public.profiles;
CREATE TRIGGER protect_trade_quota_columns BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_trade_quota_columns();

-- Profiles are provisioned by the auth trigger and deleted by the server account
-- lifecycle. Deleting/recreating a profile must not reset admission history.
DROP POLICY IF EXISTS profiles_server_insert_only ON public.profiles;
CREATE POLICY profiles_server_insert_only ON public.profiles AS RESTRICTIVE
  FOR INSERT TO authenticated WITH CHECK (false);
DROP POLICY IF EXISTS profiles_server_delete_only ON public.profiles;
CREATE POLICY profiles_server_delete_only ON public.profiles AS RESTRICTIVE
  FOR DELETE TO authenticated USING (false);

-- Browser clients cannot bypass the server's Shield and atomic entry point.
DROP POLICY IF EXISTS trades_server_insert_only ON public.trades;
CREATE POLICY trades_server_insert_only ON public.trades AS RESTRICTIVE
  FOR INSERT TO authenticated WITH CHECK (false);

-- An existing position cannot be moved to another account or reopened to avoid admission.
CREATE OR REPLACE FUNCTION public.protect_trade_admission()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF NEW.user_id IS DISTINCT FROM OLD.user_id OR
     (NEW.status = 'open' AND OLD.status IS DISTINCT FROM 'open') THEN
    RAISE EXCEPTION 'A position cannot change owner or reopen' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS protect_trade_admission ON public.trades;
CREATE TRIGGER protect_trade_admission BEFORE UPDATE ON public.trades
  FOR EACH ROW EXECUTE FUNCTION public.protect_trade_admission();

CREATE OR REPLACE FUNCTION public.execute_paper_trade_atomic(p_trade jsonb)
RETURNS TABLE(id uuid)
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public AS $$
DECLARE
  account public.profiles%ROWTYPE;
  settings public.trading_settings%ROWTYPE;
  candidate public.trades%ROWTYPE;
  daily_limit integer;
  position_limit integer;
  used integer;
  expires timestamptz;
  admitted_at timestamptz;
  new_id uuid;
BEGIN
  candidate := jsonb_populate_record(NULL::public.trades, p_trade);
  IF candidate.user_id IS NULL OR candidate.is_paper_trade IS DISTINCT FROM true OR
     candidate.status IS DISTINCT FROM 'open' OR candidate.exchange IS DISTINCT FROM 'paper' OR
     candidate.side NOT IN ('buy', 'sell') THEN
    RAISE EXCEPTION 'Invalid educational trade' USING ERRCODE = '22023';
  END IF;
  -- This row is the per-account mutex. Every admission updates it, so concurrent
  -- REPEATABLE READ / SERIALIZABLE snapshots abort instead of using stale counts.
  SELECT * INTO STRICT account FROM public.profiles p WHERE p.id = candidate.user_id FOR UPDATE;
  admitted_at := clock_timestamp();
  CASE account.plan
    WHEN 'free' THEN daily_limit := 5; position_limit := 3;
    WHEN 'pro' THEN daily_limit := 50; position_limit := 10;
    WHEN 'ultra' THEN daily_limit := 999999; position_limit := 999999;
    ELSE RAISE EXCEPTION 'Unknown plan' USING ERRCODE = '22023';
  END CASE;
  SELECT * INTO STRICT settings FROM public.trading_settings s
    WHERE s.user_id = candidate.user_id FOR SHARE;
  IF settings.max_concurrent_positions IS NULL OR settings.max_concurrent_positions <= 0 THEN
    RAISE EXCEPTION 'Invalid position limit' USING ERRCODE = '22023';
  END IF;
  position_limit := LEAST(position_limit, settings.max_concurrent_positions);
  IF (SELECT count(*) FROM public.trades t WHERE t.user_id = candidate.user_id AND t.status = 'open') >= position_limit THEN
    RAISE EXCEPTION 'Maximum open positions reached' USING ERRCODE = 'P0001';
  END IF;

  used := COALESCE(account.daily_trades_used, 0);
  expires := account.daily_trades_reset_at;
  IF used < 0 THEN RAISE EXCEPTION 'Invalid trade counter' USING ERRCODE = '22023'; END IF;
  IF expires IS NOT NULL AND expires <= admitted_at THEN
    used := 0;
    expires := admitted_at + interval '24 hours';
  ELSIF expires IS NULL THEN
    -- Legacy unknown expiry does not grant an extra daily allowance.
    expires := admitted_at + interval '24 hours';
  END IF;
  IF used >= daily_limit AND COALESCE(to_jsonb(account)->>'role', '') <> 'super_admin' THEN
    RAISE EXCEPTION 'Daily trade quota reached' USING ERRCODE = 'P0001';
  END IF;

  IF candidate.quote_amount IS NULL OR candidate.entry_price IS NULL OR candidate.quantity IS NULL OR
     candidate.quote_amount::text IN ('NaN', 'Infinity', '-Infinity') OR
     candidate.entry_price::text IN ('NaN', 'Infinity', '-Infinity') OR
     candidate.quantity::text IN ('NaN', 'Infinity', '-Infinity') OR
     candidate.quote_amount <= 0 OR candidate.entry_price <= 0 OR candidate.quantity <= 0 OR
     settings.paper_capital IS NULL OR settings.paper_capital::text IN ('NaN', 'Infinity', '-Infinity') OR
     settings.paper_capital <= 0 OR settings.max_position_size_pct IS NULL OR
     settings.max_position_size_pct::text IN ('NaN', 'Infinity', '-Infinity') OR
     settings.max_position_size_pct <= 0 OR
     candidate.quote_amount > settings.paper_capital * settings.max_position_size_pct / 100 THEN
    RAISE EXCEPTION 'Invalid or oversized paper position' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.trades (
    user_id, exchange, pair, side, type, entry_price, quantity, quote_amount,
    stop_loss, take_profit, status, fees, slippage_pct, exchange_order_id, strategy,
    confidence, ai_reasoning, composite_score, risk_reward_ratio, agent_results, is_paper_trade
  ) VALUES (
    candidate.user_id, 'paper', candidate.pair, candidate.side, 'market', candidate.entry_price,
    candidate.quantity, candidate.quote_amount, candidate.stop_loss, candidate.take_profit,
    'open', candidate.fees, candidate.slippage_pct, candidate.exchange_order_id, candidate.strategy,
    candidate.confidence, candidate.ai_reasoning, candidate.composite_score, candidate.risk_reward_ratio,
    candidate.agent_results, true
  ) RETURNING trades.id INTO new_id;
  UPDATE public.profiles p SET daily_trades_used = used + 1, daily_trades_reset_at = expires
    WHERE p.id = candidate.user_id;
  RETURN QUERY SELECT new_id;
END;
$$;
REVOKE ALL ON FUNCTION public.execute_paper_trade_atomic(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.execute_paper_trade_atomic(jsonb) TO service_role;
