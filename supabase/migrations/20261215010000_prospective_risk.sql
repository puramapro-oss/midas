-- Inert Capital ledger only. No transport, entitlement or producer grant.
-- Both reservation and consumption call this helper under the portfolio lock.
-- Unknown dispatches keep their coverage and block other accounts until proven.
BEGIN;

CREATE OR REPLACE FUNCTION midas.capital_opening_available(p midas.capital_opening_portfolios)
RETURNS numeric LANGUAGE plpgsql SET search_path=pg_catalog,midas AS $$
DECLARE
  now_at timestamptz := clock_timestamp();
  day_at date := (now_at AT TIME ZONE 'UTC')::date;
  used numeric; account_capital numeric; account_loss numeric; account_exposure numeric; incomplete boolean;
BEGIN
  IF p.blocked OR p.utc_day<>day_at OR p.observed_at>now_at OR p.valid_until<=now_at
      OR p.current_net_credit<=0 OR p.midnight_net_credit<=0 THEN
    RAISE EXCEPTION 'OPENING_PORTFOLIO_UNPROVEN_OR_STALE' USING ERRCODE='55000';
  END IF;
  SELECT sum(least(a.current_net_credit,a.midnight_net_credit)),
    sum(a.adjusted_daily_loss),sum(a.broker_exposure),
    bool_or(a.blocked OR a.utc_day<>day_at OR a.observed_at>now_at OR a.valid_until<=now_at)
    INTO account_capital,account_loss,account_exposure,incomplete
    FROM midas.capital_opening_accounts a WHERE a.portfolio_id=p.id;
  IF incomplete IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'OPENING_PORTFOLIO_UNPROVEN_OR_STALE' USING ERRCODE='55000';
  END IF;
  SELECT coalesce(sum(r.reserved_risk+r.exposure_risk),0),
    bool_or(r.state='unknown' OR r.reserved_risk+r.exposure_risk<r.initial_risk)
    INTO used,incomplete
    FROM midas.capital_opening_reservations r JOIN midas.capital_opening_accounts a ON a.id=r.account_id
    WHERE a.portfolio_id=p.id AND r.state<>'closed';
  IF incomplete THEN
    RAISE EXCEPTION 'OPENING_PORTFOLIO_RISK_UNPROVEN' USING ERRCODE='55000';
  END IF;
  -- Keep the stricter account observations when portfolio evidence lags.
  RETURN least(p.current_net_credit,p.midnight_net_credit,account_capital)*0.01
    - greatest(p.adjusted_daily_loss,account_loss) - greatest(p.broker_exposure,account_exposure) - used;
END $$;

-- Updating a snapshot cannot raise or reset its UTC start-of-day reference.
CREATE FUNCTION midas.capital_opening_guard_day_reference() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,midas AS $$
BEGIN
  IF (NEW.utc_day=OLD.utc_day AND NEW.midnight_net_credit<>OLD.midnight_net_credit)
      OR NEW.utc_day<OLD.utc_day
      OR NEW.utc_day>(clock_timestamp() AT TIME ZONE 'UTC')::date THEN
    RAISE EXCEPTION 'OPENING_DAY_REFERENCE_IMMUTABLE' USING ERRCODE='55000';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER capital_opening_guard_day_reference
  BEFORE UPDATE OF utc_day,midnight_net_credit ON midas.capital_opening_accounts
  FOR EACH ROW EXECUTE FUNCTION midas.capital_opening_guard_day_reference();
CREATE TRIGGER capital_opening_guard_day_reference
  BEFORE UPDATE OF utc_day,midnight_net_credit ON midas.capital_opening_portfolios
  FOR EACH ROW EXECUTE FUNCTION midas.capital_opening_guard_day_reference();
REVOKE ALL ON FUNCTION midas.capital_opening_guard_day_reference(),
  midas.capital_opening_available(midas.capital_opening_portfolios)
  FROM PUBLIC,anon,authenticated,service_role;

COMMIT;
