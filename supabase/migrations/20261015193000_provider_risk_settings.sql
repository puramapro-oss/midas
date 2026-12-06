-- Per-owner, per-provider risk preferences. The live kernel still clamps these
-- values to mandatory server ceilings and all execution authority stays off.
CREATE TABLE IF NOT EXISTS midas.user_risk_settings (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('kraken', 'metaapi')),
  max_order_notional numeric(20,8) NOT NULL CHECK (max_order_notional > 0),
  max_exposure numeric(20,8) NOT NULL CHECK (max_exposure > 0),
  max_daily_loss numeric(20,8) NOT NULL CHECK (max_daily_loss > 0),
  max_open_positions integer NOT NULL CHECK (max_open_positions > 0),
  max_leverage numeric(12,4) NOT NULL CHECK (max_leverage > 0),
  max_data_age_ms integer NOT NULL CHECK (max_data_age_ms > 0),
  max_spread_bps numeric(12,4) NOT NULL CHECK (max_spread_bps > 0),
  max_slippage_bps numeric(12,4) NOT NULL CHECK (max_slippage_bps > 0),
  emergency_stop boolean NOT NULL DEFAULT true,
  version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, provider),
  CHECK (max_order_notional <= max_exposure)
);

CREATE TABLE IF NOT EXISTS midas.user_risk_settings_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('kraken', 'metaapi')),
  version bigint NOT NULL,
  settings jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE midas.user_risk_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE midas.user_risk_settings_audit ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS user_risk_settings_owner_read ON midas.user_risk_settings;
CREATE POLICY user_risk_settings_owner_read ON midas.user_risk_settings FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS user_risk_settings_audit_owner_read ON midas.user_risk_settings_audit;
CREATE POLICY user_risk_settings_audit_owner_read ON midas.user_risk_settings_audit FOR SELECT TO authenticated USING (auth.uid() = user_id);
GRANT SELECT ON midas.user_risk_settings, midas.user_risk_settings_audit TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON midas.user_risk_settings, midas.user_risk_settings_audit FROM anon, authenticated;

CREATE OR REPLACE FUNCTION midas.save_user_risk_settings(
  p_user_id uuid, p_provider text, p_expected_version bigint,
  p_max_order_notional numeric, p_max_exposure numeric, p_max_daily_loss numeric,
  p_max_open_positions integer, p_max_leverage numeric, p_max_data_age_ms integer,
  p_max_spread_bps numeric, p_max_slippage_bps numeric, p_emergency_stop boolean,
  p_ceiling_max_order_notional numeric, p_ceiling_max_exposure numeric, p_ceiling_max_daily_loss numeric,
  p_ceiling_max_open_positions integer, p_ceiling_max_leverage numeric, p_ceiling_max_data_age_ms integer,
  p_ceiling_max_spread_bps numeric, p_ceiling_max_slippage_bps numeric
) RETURNS midas.user_risk_settings
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, midas AS $$
DECLARE v_current midas.user_risk_settings%ROWTYPE; v_saved midas.user_risk_settings%ROWTYPE;
BEGIN
  IF p_user_id IS NULL OR p_provider NOT IN ('kraken','metaapi') OR p_expected_version < 0 OR
     p_max_order_notional <= 0 OR p_max_exposure <= 0 OR p_max_daily_loss <= 0 OR
     p_max_open_positions <= 0 OR p_max_leverage <= 0 OR p_max_data_age_ms <= 0 OR
     p_max_spread_bps <= 0 OR p_max_slippage_bps <= 0 OR p_max_order_notional > p_max_exposure OR
     p_max_order_notional > p_ceiling_max_order_notional OR p_max_exposure > p_ceiling_max_exposure OR
     p_max_daily_loss > p_ceiling_max_daily_loss OR p_max_open_positions > p_ceiling_max_open_positions OR
     p_max_leverage > p_ceiling_max_leverage OR p_max_data_age_ms > p_ceiling_max_data_age_ms OR
     p_max_spread_bps > p_ceiling_max_spread_bps OR p_max_slippage_bps > p_ceiling_max_slippage_bps
  THEN RAISE EXCEPTION 'invalid or unsafe risk settings' USING ERRCODE='22023'; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text || ':' || p_provider, 0));
  SELECT * INTO v_current FROM midas.user_risk_settings WHERE user_id=p_user_id AND provider=p_provider FOR UPDATE;
  IF FOUND AND v_current.version <> p_expected_version THEN
    RAISE EXCEPTION 'risk settings version conflict' USING ERRCODE='40001';
  ELSIF NOT FOUND AND p_expected_version <> 0 THEN
    RAISE EXCEPTION 'risk settings version conflict' USING ERRCODE='40001';
  END IF;

  INSERT INTO midas.user_risk_settings(user_id,provider,max_order_notional,max_exposure,max_daily_loss,max_open_positions,
    max_leverage,max_data_age_ms,max_spread_bps,max_slippage_bps,emergency_stop,version,updated_at)
  VALUES(p_user_id,p_provider,p_max_order_notional,p_max_exposure,p_max_daily_loss,p_max_open_positions,
    p_max_leverage,p_max_data_age_ms,p_max_spread_bps,p_max_slippage_bps,p_emergency_stop,p_expected_version+1,now())
  ON CONFLICT(user_id,provider) DO UPDATE SET max_order_notional=excluded.max_order_notional,
    max_exposure=excluded.max_exposure,max_daily_loss=excluded.max_daily_loss,max_open_positions=excluded.max_open_positions,
    max_leverage=excluded.max_leverage,max_data_age_ms=excluded.max_data_age_ms,max_spread_bps=excluded.max_spread_bps,
    max_slippage_bps=excluded.max_slippage_bps,emergency_stop=excluded.emergency_stop,
    version=excluded.version,updated_at=now()
  RETURNING * INTO v_saved;
  INSERT INTO midas.user_risk_settings_audit(user_id,provider,version,settings)
  VALUES(p_user_id,p_provider,v_saved.version,to_jsonb(v_saved)-'user_id'-'created_at'-'updated_at');
  RETURN v_saved;
END $$;

REVOKE ALL ON FUNCTION midas.save_user_risk_settings(uuid,text,bigint,numeric,numeric,numeric,integer,numeric,integer,numeric,numeric,boolean,numeric,numeric,numeric,integer,numeric,integer,numeric,numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION midas.save_user_risk_settings(uuid,text,bigint,numeric,numeric,numeric,integer,numeric,integer,numeric,numeric,boolean,numeric,numeric,numeric,integer,numeric,integer,numeric,numeric) TO service_role;
