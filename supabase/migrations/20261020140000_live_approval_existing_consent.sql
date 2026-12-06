-- Preparation only: approval must consume the exact existing consent.
-- A service credential is not a human financial mandate; the documented
-- decision remains mandatory. No consent or financial setting is changed here.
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
  UPDATE midas.live_trading_authorizations SET status='approved',approved_at=now(),
    approval_ref=p_approval_ref,updated_at=now() WHERE id=v_consent.id;
  RETURN v_consent.id;
END $$;

REVOKE ALL ON FUNCTION midas.approve_live_trading_authorization(uuid,text,uuid,text,text,timestamptz,text)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION midas.approve_live_trading_authorization(uuid,text,uuid,text,text,timestamptz,text)
  TO service_role;
