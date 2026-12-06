-- Durable, fail-closed foundation for owner-scoped live execution.
-- This migration never enables live trading and grants no client write access.

ALTER TABLE midas.broker_connections DROP CONSTRAINT IF EXISTS broker_connections_validation_state_check;
ALTER TABLE midas.broker_connections ADD CONSTRAINT broker_connections_validation_state_check
  CHECK (validation_state IN ('verified_read_only','verified_live'));
ALTER TABLE midas.broker_connections DROP CONSTRAINT IF EXISTS broker_connections_permissions_check;
ALTER TABLE midas.broker_connections ADD CONSTRAINT broker_connections_permissions_check
  CHECK (permissions=ARRAY['read']::text[] OR permissions=ARRAY['read','trade']::text[]);

CREATE TABLE IF NOT EXISTS midas.live_trading_authorizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('kraken','metaapi')),
  broker_connection_id uuid REFERENCES midas.broker_connections(id) ON DELETE RESTRICT,
  credential_source text NOT NULL CHECK (credential_source IN ('system','user')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','revoked')),
  consent_version text NOT NULL CHECK (length(consent_version) BETWEEN 1 AND 64),
  consented_at timestamptz NOT NULL,
  approved_at timestamptz,
  approval_ref text,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((credential_source='system' AND broker_connection_id IS NULL)
      OR (credential_source='user' AND broker_connection_id IS NOT NULL)),
  CHECK ((status='approved' AND approved_at IS NOT NULL AND approval_ref IS NOT NULL)
      OR status<>'approved'),
  UNIQUE(user_id,provider)
);

CREATE TABLE IF NOT EXISTS midas.live_execution_intents (
  durable_key text PRIMARY KEY CHECK (length(durable_key) BETWEEN 8 AND 512),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  provider text NOT NULL CHECK (provider IN ('kraken','metaapi')),
  broker_connection_id uuid REFERENCES midas.broker_connections(id) ON DELETE RESTRICT,
  idempotency_key text NOT NULL CHECK (length(idempotency_key) BETWEEN 8 AND 128),
  intent jsonb NOT NULL CHECK (jsonb_typeof(intent)='object'),
  state text NOT NULL DEFAULT 'prepared' CHECK (state IN ('prepared','submitted','unknown','confirmed','rejected','canceled')),
  provider_order_id text,
  receipt jsonb CHECK (receipt IS NULL OR jsonb_typeof(receipt)='object'),
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  last_error_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  finalized_at timestamptz,
  fill_applied boolean NOT NULL DEFAULT false,
  UNIQUE(user_id,provider,idempotency_key)
);

CREATE TABLE IF NOT EXISTS midas.live_positions (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  provider text NOT NULL CHECK (provider IN ('kraken','metaapi')),
  symbol text NOT NULL,
  signed_quantity numeric(30,12) NOT NULL,
  average_entry numeric(30,12) NOT NULL CHECK (average_entry>0),
  provider_position_id text,
  realized_pnl_today numeric(30,12) NOT NULL DEFAULT 0,
  fees_today numeric(30,12) NOT NULL DEFAULT 0 CHECK (fees_today>=0),
  pnl_day date NOT NULL DEFAULT (now() AT TIME ZONE 'UTC')::date,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(user_id,provider,symbol),
  CHECK (signed_quantity<>0)
);

CREATE TABLE IF NOT EXISTS midas.live_daily_risk (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  provider text NOT NULL CHECK (provider IN ('kraken','metaapi')),
  risk_day date NOT NULL,
  realized_pnl numeric(30,12) NOT NULL DEFAULT 0,
  fees numeric(30,12) NOT NULL DEFAULT 0 CHECK (fees>=0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(user_id,provider,risk_day)
);

CREATE INDEX IF NOT EXISTS live_execution_reconcile_idx
  ON midas.live_execution_intents(updated_at)
  WHERE state IN ('prepared','submitted','unknown');

CREATE TABLE IF NOT EXISTS midas.live_execution_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  durable_key text NOT NULL REFERENCES midas.live_execution_intents(durable_key) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  event_type text NOT NULL CHECK (event_type IN ('prepared','submitted','observed','rejected','confirmed','canceled','unknown')),
  state text NOT NULL CHECK (state IN ('prepared','submitted','unknown','confirmed','rejected','canceled')),
  receipt jsonb,
  error_code text,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE midas.live_trading_authorizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE midas.live_execution_intents ENABLE ROW LEVEL SECURITY;
ALTER TABLE midas.live_execution_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE midas.live_positions ENABLE ROW LEVEL SECURITY;
ALTER TABLE midas.live_daily_risk ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS live_authorizations_owner_read ON midas.live_trading_authorizations;
CREATE POLICY live_authorizations_owner_read ON midas.live_trading_authorizations
  FOR SELECT TO authenticated USING (auth.uid()=user_id);
DROP POLICY IF EXISTS live_intents_owner_read ON midas.live_execution_intents;
CREATE POLICY live_intents_owner_read ON midas.live_execution_intents
  FOR SELECT TO authenticated USING (auth.uid()=user_id);
DROP POLICY IF EXISTS live_events_owner_read ON midas.live_execution_events;
CREATE POLICY live_events_owner_read ON midas.live_execution_events
  FOR SELECT TO authenticated USING (auth.uid()=user_id);
DROP POLICY IF EXISTS live_positions_owner_read ON midas.live_positions;
CREATE POLICY live_positions_owner_read ON midas.live_positions
  FOR SELECT TO authenticated USING (auth.uid()=user_id);
DROP POLICY IF EXISTS live_daily_risk_owner_read ON midas.live_daily_risk;
CREATE POLICY live_daily_risk_owner_read ON midas.live_daily_risk
  FOR SELECT TO authenticated USING (auth.uid()=user_id);

GRANT SELECT ON midas.live_trading_authorizations, midas.live_execution_intents, midas.live_execution_events TO authenticated;
GRANT SELECT ON midas.live_positions TO authenticated;
GRANT SELECT ON midas.live_daily_risk TO authenticated;
REVOKE INSERT,UPDATE,DELETE ON midas.live_trading_authorizations, midas.live_execution_intents, midas.live_execution_events FROM anon,authenticated;
GRANT ALL ON midas.live_trading_authorizations, midas.live_execution_intents, midas.live_execution_events TO service_role;
GRANT ALL ON midas.live_positions TO service_role;
GRANT ALL ON midas.live_daily_risk TO service_role;
GRANT USAGE,SELECT ON SEQUENCE midas.live_execution_events_id_seq TO service_role;

CREATE OR REPLACE FUNCTION midas.store_live_broker_connection(
  p_user_id uuid,p_provider text,p_environment text,p_platform text,p_label text,p_region text,
  p_identifier_encrypted text,p_identifier_iv text,p_secret_encrypted text,p_secret_iv text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,midas AS $$
DECLARE v_id uuid;
BEGIN
  IF p_user_id IS NULL OR p_provider<>'kraken' OR p_environment<>'mainnet_readonly' OR p_platform IS NOT NULL OR p_region IS NOT NULL OR
     p_label IS NULL OR length(p_label) NOT BETWEEN 1 AND 50 OR p_identifier_encrypted IS NULL OR p_identifier_iv IS NULL OR
     p_secret_encrypted IS NULL OR p_secret_iv IS NULL THEN RAISE EXCEPTION 'invalid live broker connection' USING ERRCODE='22023'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text||':kraken:live',0));
  SELECT id INTO v_id FROM midas.broker_connections WHERE user_id=p_user_id AND provider='kraken' FOR UPDATE;
  IF v_id IS NULL THEN
    INSERT INTO midas.broker_connections(user_id,provider,environment,platform,label,region,identifier_encrypted,identifier_iv,
      secret_encrypted,secret_iv,validation_state,permissions,last_validated_at)
    VALUES(p_user_id,'kraken','mainnet_readonly',NULL,p_label,NULL,p_identifier_encrypted,p_identifier_iv,p_secret_encrypted,p_secret_iv,
      'verified_live',ARRAY['read','trade']::text[],now()) RETURNING id INTO v_id;
  ELSE
    UPDATE midas.broker_connections SET label=p_label,identifier_encrypted=p_identifier_encrypted,identifier_iv=p_identifier_iv,
      secret_encrypted=p_secret_encrypted,secret_iv=p_secret_iv,validation_state='verified_live',
      permissions=ARRAY['read','trade']::text[],last_validated_at=now(),updated_at=now() WHERE id=v_id AND user_id=p_user_id;
  END IF;
  INSERT INTO midas.broker_connection_audit(user_id,connection_id,provider,action,outcome)
    VALUES(p_user_id,v_id,'kraken','validated','verified_live_no_funding_no_withdrawal_ip_restricted');
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION midas.request_live_trading_authorization(
  p_provider text,p_connection_id uuid,p_consent_version text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,midas AS $$
DECLARE v_user uuid:=auth.uid(); v_id uuid;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'authentication required' USING ERRCODE='42501'; END IF;
  IF p_provider NOT IN ('kraken','metaapi') OR length(p_consent_version) NOT BETWEEN 1 AND 64 OR NOT EXISTS(
    SELECT 1 FROM midas.broker_connections WHERE id=p_connection_id AND user_id=v_user AND provider=p_provider
      AND validation_state='verified_live' AND permissions=ARRAY['read','trade']::text[]
  ) THEN RAISE EXCEPTION 'live connection not eligible' USING ERRCODE='42501'; END IF;
  INSERT INTO midas.live_trading_authorizations(user_id,provider,broker_connection_id,credential_source,status,consent_version,consented_at,updated_at)
  VALUES(v_user,p_provider,p_connection_id,'user','pending',p_consent_version,now(),now())
  ON CONFLICT(user_id,provider) DO UPDATE SET broker_connection_id=excluded.broker_connection_id,credential_source='user',status='pending',
    consent_version=excluded.consent_version,consented_at=now(),approved_at=NULL,approval_ref=NULL,revoked_at=NULL,updated_at=now()
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

REVOKE ALL ON FUNCTION midas.store_live_broker_connection(uuid,text,text,text,text,text,text,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION midas.store_live_broker_connection(uuid,text,text,text,text,text,text,text,text,text) TO service_role;
REVOKE ALL ON FUNCTION midas.request_live_trading_authorization(text,uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION midas.request_live_trading_authorization(text,uuid,text) TO authenticated;

CREATE OR REPLACE FUNCTION midas.approve_live_trading_authorization(
  p_user_id uuid, p_provider text, p_connection_id uuid, p_credential_source text,
  p_consent_version text, p_consented_at timestamptz, p_approval_ref text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,midas AS $$
DECLARE v_id uuid; v_connection midas.broker_connections%ROWTYPE;
BEGIN
  IF p_user_id IS NULL OR p_provider NOT IN ('kraken','metaapi') OR
     p_credential_source NOT IN ('system','user') OR length(p_consent_version) NOT BETWEEN 1 AND 64 OR
     p_consented_at IS NULL OR p_consented_at>now() OR p_consented_at<now()-interval '30 days' OR
     p_approval_ref IS NULL OR p_approval_ref !~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{7,127}$' THEN
    RAISE EXCEPTION 'invalid live authorization' USING ERRCODE='22023';
  END IF;
  IF p_credential_source='user' THEN
    SELECT * INTO v_connection FROM midas.broker_connections
      WHERE id=p_connection_id AND user_id=p_user_id AND provider=p_provider FOR UPDATE;
    IF NOT FOUND OR v_connection.validation_state<>'verified_live' OR
       v_connection.permissions<>ARRAY['read','trade']::text[] THEN
      RAISE EXCEPTION 'live broker connection not verified' USING ERRCODE='42501';
    END IF;
  ELSIF p_connection_id IS NOT NULL THEN
    RAISE EXCEPTION 'system credentials cannot name a client connection' USING ERRCODE='22023';
  END IF;
  INSERT INTO midas.live_trading_authorizations(user_id,provider,broker_connection_id,credential_source,status,
    consent_version,consented_at,approved_at,approval_ref,updated_at)
  VALUES(p_user_id,p_provider,p_connection_id,p_credential_source,'approved',p_consent_version,p_consented_at,now(),p_approval_ref,now())
  ON CONFLICT(user_id,provider) DO UPDATE SET broker_connection_id=excluded.broker_connection_id,
    credential_source=excluded.credential_source,status='approved',consent_version=excluded.consent_version,
    consented_at=excluded.consented_at,approved_at=now(),approval_ref=excluded.approval_ref,revoked_at=NULL,updated_at=now()
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION midas.revoke_live_trading_authorization(p_user_id uuid,p_provider text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,midas AS $$
BEGIN
  UPDATE midas.live_trading_authorizations SET status='revoked',revoked_at=now(),updated_at=now()
    WHERE user_id=p_user_id AND provider=p_provider AND status<>'revoked';
  RETURN FOUND;
END $$;

REVOKE ALL ON FUNCTION midas.approve_live_trading_authorization(uuid,text,uuid,text,text,timestamptz,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION midas.revoke_live_trading_authorization(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION midas.approve_live_trading_authorization(uuid,text,uuid,text,text,timestamptz,text) TO service_role;
GRANT EXECUTE ON FUNCTION midas.revoke_live_trading_authorization(uuid,text) TO service_role;

CREATE OR REPLACE FUNCTION midas.protect_live_execution_events()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,midas AS $$
BEGIN
  RAISE EXCEPTION 'live execution events are immutable' USING ERRCODE='42501';
END $$;
DROP TRIGGER IF EXISTS protect_live_execution_events_update ON midas.live_execution_events;
CREATE TRIGGER protect_live_execution_events_update BEFORE UPDATE OR DELETE ON midas.live_execution_events
FOR EACH ROW EXECUTE FUNCTION midas.protect_live_execution_events();

CREATE OR REPLACE FUNCTION midas.prepare_live_execution_intent(
  p_durable_key text, p_user_id uuid, p_provider text, p_connection_id uuid,
  p_idempotency_key text, p_intent jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,midas AS $$
DECLARE v_row midas.live_execution_intents%ROWTYPE; v_inserted boolean := false;
BEGIN
  IF p_user_id IS NULL OR p_provider NOT IN ('kraken','metaapi') OR
     length(p_durable_key) NOT BETWEEN 8 AND 512 OR length(p_idempotency_key) NOT BETWEEN 8 AND 128 OR
     jsonb_typeof(p_intent) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'invalid live intent' USING ERRCODE='22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_durable_key,0));
  SELECT * INTO v_row FROM midas.live_execution_intents WHERE durable_key=p_durable_key FOR UPDATE;
  IF NOT FOUND THEN
    INSERT INTO midas.live_execution_intents(durable_key,user_id,provider,broker_connection_id,idempotency_key,intent)
    VALUES(p_durable_key,p_user_id,p_provider,p_connection_id,p_idempotency_key,p_intent)
    RETURNING * INTO v_row;
    INSERT INTO midas.live_execution_events(durable_key,user_id,event_type,state)
    VALUES(p_durable_key,p_user_id,'prepared','prepared');
    v_inserted := true;
  ELSIF v_row.user_id<>p_user_id OR v_row.provider<>p_provider OR
        v_row.idempotency_key<>p_idempotency_key OR v_row.intent<>p_intent THEN
    RAISE EXCEPTION 'idempotency key payload mismatch' USING ERRCODE='23505';
  END IF;
  RETURN jsonb_build_object('inserted',v_inserted,'record',jsonb_build_object(
    'intent',v_row.intent,'state',v_row.state,'providerOrderId',v_row.provider_order_id,
    'receipt',v_row.receipt,'updatedAt',(extract(epoch from v_row.updated_at)*1000)::bigint));
END $$;

CREATE OR REPLACE FUNCTION midas.mark_live_execution_intent(
  p_durable_key text, p_state text, p_receipt jsonb DEFAULT NULL, p_error_code text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,midas AS $$
DECLARE v_row midas.live_execution_intents%ROWTYPE; v_event text;
BEGIN
  IF p_state NOT IN ('prepared','submitted','unknown','confirmed','rejected','canceled') OR
     (p_receipt IS NOT NULL AND jsonb_typeof(p_receipt)<>'object') THEN
    RAISE EXCEPTION 'invalid live execution transition' USING ERRCODE='22023';
  END IF;
  SELECT * INTO v_row FROM midas.live_execution_intents WHERE durable_key=p_durable_key FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'live intent not found' USING ERRCODE='P0002'; END IF;
  IF v_row.state IN ('confirmed','rejected','canceled') AND v_row.state<>p_state THEN
    RAISE EXCEPTION 'final live intent cannot transition' USING ERRCODE='55000';
  END IF;
  UPDATE midas.live_execution_intents SET state=p_state,receipt=COALESCE(p_receipt,receipt),
    provider_order_id=COALESCE(p_receipt->>'providerOrderId',provider_order_id),
    attempt_count=attempt_count+1,last_error_code=p_error_code,updated_at=now(),
    finalized_at=CASE WHEN p_state IN ('confirmed','rejected','canceled') THEN now() ELSE NULL END
  WHERE durable_key=p_durable_key RETURNING * INTO v_row;
  v_event := CASE p_state WHEN 'submitted' THEN 'submitted' WHEN 'confirmed' THEN 'confirmed'
    WHEN 'rejected' THEN 'rejected' WHEN 'canceled' THEN 'canceled' WHEN 'unknown' THEN 'unknown' ELSE 'observed' END;
  INSERT INTO midas.live_execution_events(durable_key,user_id,event_type,state,receipt,error_code)
  VALUES(p_durable_key,v_row.user_id,v_event,p_state,p_receipt,p_error_code);
  IF p_state='confirmed' THEN PERFORM midas.apply_live_execution_fill(p_durable_key); END IF;
  RETURN jsonb_build_object('intent',v_row.intent,'state',v_row.state,'providerOrderId',v_row.provider_order_id,
    'receipt',v_row.receipt,'updatedAt',(extract(epoch from v_row.updated_at)*1000)::bigint);
END $$;

CREATE OR REPLACE FUNCTION midas.apply_live_execution_fill(p_durable_key text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,midas AS $$
DECLARE v_intent midas.live_execution_intents%ROWTYPE; v_position midas.live_positions%ROWTYPE;
  v_qty numeric; v_price numeric; v_fees numeric; v_signed numeric; v_operation text; v_day date;
  v_new_qty numeric; v_realized numeric := 0;
BEGIN
  SELECT * INTO v_intent FROM midas.live_execution_intents WHERE durable_key=p_durable_key FOR UPDATE;
  IF NOT FOUND OR v_intent.state<>'confirmed' OR v_intent.fill_applied THEN RETURN false; END IF;
  v_qty := (v_intent.receipt->>'filledQuantity')::numeric;
  v_price := (v_intent.receipt->>'averagePrice')::numeric;
  v_fees := (v_intent.receipt->>'fees')::numeric;
  v_operation := COALESCE(v_intent.intent->>'operation','open');
  v_signed := CASE WHEN v_intent.intent->>'side'='buy' THEN v_qty ELSE -v_qty END;
  IF v_qty<=0 OR v_price<=0 OR v_fees<0 THEN RAISE EXCEPTION 'invalid confirmed fill' USING ERRCODE='22023'; END IF;
  v_day := (now() AT TIME ZONE 'UTC')::date;
  SELECT * INTO v_position FROM midas.live_positions WHERE user_id=v_intent.user_id AND provider=v_intent.provider
    AND symbol=v_intent.intent->>'symbol' FOR UPDATE;
  IF v_operation='open' THEN
    IF FOUND AND sign(v_position.signed_quantity)<>sign(v_signed) THEN
      RAISE EXCEPTION 'opposite open requires explicit close' USING ERRCODE='22023';
    END IF;
    IF FOUND THEN
      v_new_qty := v_position.signed_quantity+v_signed;
      UPDATE midas.live_positions SET average_entry=(abs(signed_quantity)*average_entry+v_qty*v_price)/abs(v_new_qty),
        signed_quantity=v_new_qty,fees_today=CASE WHEN pnl_day=v_day THEN fees_today ELSE 0 END+v_fees,
        realized_pnl_today=CASE WHEN pnl_day=v_day THEN realized_pnl_today ELSE 0 END,pnl_day=v_day,
        provider_position_id=COALESCE(v_intent.receipt->>'providerOrderId',provider_position_id),updated_at=now()
      WHERE user_id=v_intent.user_id AND provider=v_intent.provider AND symbol=v_intent.intent->>'symbol';
    ELSE
      INSERT INTO midas.live_positions(user_id,provider,symbol,signed_quantity,average_entry,provider_position_id,fees_today,pnl_day)
      VALUES(v_intent.user_id,v_intent.provider,v_intent.intent->>'symbol',v_signed,v_price,
        v_intent.receipt->>'providerOrderId',v_fees,v_day);
    END IF;
  ELSE
    IF NOT FOUND OR sign(v_position.signed_quantity)=sign(v_signed) OR v_qty>abs(v_position.signed_quantity) THEN
      RAISE EXCEPTION 'close exceeds owned position' USING ERRCODE='22023';
    END IF;
    v_realized := CASE WHEN v_position.signed_quantity>0 THEN (v_price-v_position.average_entry)*v_qty
      ELSE (v_position.average_entry-v_price)*v_qty END;
    v_new_qty := v_position.signed_quantity+v_signed;
    IF v_new_qty=0 THEN
      DELETE FROM midas.live_positions WHERE user_id=v_intent.user_id AND provider=v_intent.provider
        AND symbol=v_intent.intent->>'symbol';
    ELSE
      UPDATE midas.live_positions SET signed_quantity=v_new_qty,
        realized_pnl_today=CASE WHEN pnl_day=v_day THEN realized_pnl_today ELSE 0 END+v_realized,
        fees_today=CASE WHEN pnl_day=v_day THEN fees_today ELSE 0 END+v_fees,pnl_day=v_day,updated_at=now()
      WHERE user_id=v_intent.user_id AND provider=v_intent.provider AND symbol=v_intent.intent->>'symbol';
    END IF;
  END IF;
  INSERT INTO midas.live_daily_risk(user_id,provider,risk_day,realized_pnl,fees)
  VALUES(v_intent.user_id,v_intent.provider,v_day,v_realized,v_fees)
  ON CONFLICT(user_id,provider,risk_day) DO UPDATE SET
    realized_pnl=midas.live_daily_risk.realized_pnl+excluded.realized_pnl,
    fees=midas.live_daily_risk.fees+excluded.fees,updated_at=now();
  UPDATE midas.live_execution_intents SET fill_applied=true,updated_at=now() WHERE durable_key=p_durable_key;
  RETURN true;
END $$;

REVOKE ALL ON FUNCTION midas.prepare_live_execution_intent(text,uuid,text,uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION midas.mark_live_execution_intent(text,text,jsonb,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION midas.apply_live_execution_fill(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION midas.prepare_live_execution_intent(text,uuid,text,uuid,text,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION midas.mark_live_execution_intent(text,text,jsonb,text) TO service_role;
GRANT EXECUTE ON FUNCTION midas.apply_live_execution_fill(text) TO service_role;

NOTIFY pgrst, 'reload schema';
