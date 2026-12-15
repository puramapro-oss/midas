-- A durable key may only replay against the originally bound broker account.
-- CREATE OR REPLACE preserves the grants of the guarded journal path.
BEGIN;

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
    IF p_connection_id IS NOT NULL THEN
      -- Serialize the first reservation with credential replacement.
      PERFORM 1 FROM midas.broker_connections WHERE id=p_connection_id
        AND user_id=p_user_id AND provider=p_provider FOR SHARE;
      IF NOT FOUND THEN RAISE EXCEPTION 'LIVE_BROKER_CONNECTION_MISMATCH' USING ERRCODE='42501'; END IF;
    END IF;
    INSERT INTO midas.live_execution_intents(durable_key,user_id,provider,broker_connection_id,idempotency_key,intent)
    VALUES(p_durable_key,p_user_id,p_provider,p_connection_id,p_idempotency_key,p_intent)
    RETURNING * INTO v_row;
    INSERT INTO midas.live_execution_events(durable_key,user_id,event_type,state)
    VALUES(p_durable_key,p_user_id,'prepared','prepared');
    v_inserted := true;
  ELSIF v_row.user_id<>p_user_id OR v_row.provider<>p_provider OR
        v_row.idempotency_key<>p_idempotency_key OR v_row.intent<>p_intent OR
        v_row.broker_connection_id IS DISTINCT FROM p_connection_id THEN
    RAISE EXCEPTION 'idempotency key payload mismatch' USING ERRCODE='23505';
  END IF;
  RETURN jsonb_build_object('inserted',v_inserted,'record',jsonb_build_object(
    'intent',v_row.intent,'state',v_row.state,'providerOrderId',v_row.provider_order_id,
    'receipt',v_row.receipt,'updatedAt',(extract(epoch from v_row.updated_at)*1000)::bigint));
END $$;

-- Preserve eligibility until the pending mandate has been recorded.
CREATE OR REPLACE FUNCTION midas.request_live_trading_authorization(
  p_provider text,p_connection_id uuid,p_consent_version text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,midas AS $$
DECLARE v_user uuid:=auth.uid(); v_id uuid;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'authentication required' USING ERRCODE='42501'; END IF;
  IF p_provider NOT IN ('kraken','metaapi') OR length(p_consent_version) NOT BETWEEN 1 AND 64 THEN
    RAISE EXCEPTION 'live connection not eligible' USING ERRCODE='42501';
  END IF;
  PERFORM 1 FROM midas.broker_connections WHERE id=p_connection_id AND user_id=v_user AND provider=p_provider
    AND validation_state='verified_live' AND permissions=ARRAY['read','trade']::text[] FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'live connection not eligible' USING ERRCODE='42501'; END IF;
  INSERT INTO midas.live_trading_authorizations(user_id,provider,broker_connection_id,credential_source,status,consent_version,consented_at,updated_at)
  VALUES(v_user,p_provider,p_connection_id,'user','pending',p_consent_version,now(),now())
  ON CONFLICT(user_id,provider) DO UPDATE SET broker_connection_id=excluded.broker_connection_id,credential_source='user',status='pending',
    consent_version=excluded.consent_version,consented_at=now(),approved_at=NULL,approval_ref=NULL,revoked_at=NULL,updated_at=now()
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION midas.approve_live_trading_authorization(
  p_user_id uuid, p_provider text, p_connection_id uuid, p_credential_source text,
  p_consent_version text, p_consented_at timestamptz, p_approval_ref text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,midas AS $$
DECLARE
  v_consent midas.live_trading_authorizations%ROWTYPE;
  v_connection midas.broker_connections%ROWTYPE;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'service role required' USING ERRCODE='42501';
  END IF;
  IF p_user_id IS NULL OR p_provider IS NULL OR p_provider NOT IN ('kraken','metaapi') OR
     p_credential_source IS NULL OR p_credential_source NOT IN ('system','user') OR
     p_consent_version IS NULL OR length(p_consent_version) NOT BETWEEN 1 AND 64 OR
     p_consented_at IS NULL OR p_consented_at>now() OR p_consented_at<now()-interval '30 days' OR
     p_approval_ref IS NULL OR p_approval_ref !~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{7,127}$' THEN
    RAISE EXCEPTION 'invalid live authorization' USING ERRCODE='22023';
  END IF;

  -- Lock connection before consent, in the same order as the request RPC.
  IF p_credential_source='user' THEN
    SELECT * INTO v_connection FROM midas.broker_connections
      WHERE id=p_connection_id AND user_id=p_user_id AND provider=p_provider FOR UPDATE;
    IF NOT FOUND OR v_connection.validation_state IS DISTINCT FROM 'verified_live' OR
       v_connection.permissions IS DISTINCT FROM ARRAY['read','trade']::text[] THEN
      RAISE EXCEPTION 'live broker connection not verified' USING ERRCODE='42501';
    END IF;
  ELSIF p_connection_id IS NOT NULL THEN
    RAISE EXCEPTION 'system credentials cannot name a client connection' USING ERRCODE='22023';
  END IF;

  -- Serialize with revocation: never resurrect or manufacture a consent.
  SELECT * INTO v_consent FROM midas.live_trading_authorizations
    WHERE user_id=p_user_id AND provider=p_provider FOR UPDATE;
  IF NOT FOUND OR v_consent.status IS DISTINCT FROM 'pending' OR v_consent.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'existing pending consent required' USING ERRCODE='42501';
  END IF;
  IF v_consent.broker_connection_id IS DISTINCT FROM p_connection_id OR
     v_consent.credential_source IS DISTINCT FROM p_credential_source OR
     v_consent.consent_version IS DISTINCT FROM p_consent_version OR
     v_consent.consented_at IS DISTINCT FROM p_consented_at THEN
    RAISE EXCEPTION 'consent changed since review' USING ERRCODE='42501';
  END IF;
  UPDATE midas.live_trading_authorizations SET status='approved',approved_at=now(),
    approval_ref=p_approval_ref,updated_at=now() WHERE id=v_consent.id;
  RETURN v_consent.id;
END $$;

-- A Kraken mandate, open position or unresolved order pins the credentials.
-- This covers both verification RPCs and keeps previous account identity intact.
CREATE FUNCTION midas.guard_kraken_connection_replacement() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,midas AS $$
BEGIN
  IF OLD.provider='kraken' AND
      (NEW.identifier_encrypted,NEW.identifier_iv,NEW.secret_encrypted,NEW.secret_iv)
      IS DISTINCT FROM (OLD.identifier_encrypted,OLD.identifier_iv,OLD.secret_encrypted,OLD.secret_iv)
      AND (EXISTS (SELECT 1 FROM midas.live_execution_intents
        WHERE broker_connection_id=OLD.id AND state IN ('prepared','submitted','unknown'))
      OR EXISTS (SELECT 1 FROM midas.live_positions WHERE user_id=OLD.user_id AND provider='kraken')
      OR EXISTS (SELECT 1 FROM midas.live_trading_authorizations
        WHERE broker_connection_id=OLD.id AND status IN ('pending','approved'))) THEN
    RAISE EXCEPTION 'KRAKEN_CONNECTION_PINNED' USING ERRCODE='55000';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guard_kraken_connection_replacement
  BEFORE UPDATE OF identifier_encrypted,identifier_iv,secret_encrypted,secret_iv ON midas.broker_connections
  FOR EACH ROW EXECUTE FUNCTION midas.guard_kraken_connection_replacement();
REVOKE ALL ON FUNCTION midas.guard_kraken_connection_replacement() FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
