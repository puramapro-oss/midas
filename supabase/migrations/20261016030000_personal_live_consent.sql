-- Record personal consent without exposing system credentials to the browser.
-- Approval remains a separate service-role action and live trading remains gated.
CREATE OR REPLACE FUNCTION midas.request_system_live_trading_authorization(
  p_user_id uuid, p_provider text, p_consent_version text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,midas AS $$
DECLARE v_id uuid;
BEGIN
  IF p_user_id IS NULL OR p_provider NOT IN ('kraken','metaapi') OR
     length(p_consent_version) NOT BETWEEN 1 AND 64 OR
     NOT EXISTS (SELECT 1 FROM auth.users WHERE id=p_user_id) THEN
    RAISE EXCEPTION 'invalid system authorization request' USING ERRCODE='22023';
  END IF;
  INSERT INTO midas.live_trading_authorizations(user_id,provider,broker_connection_id,credential_source,status,
    consent_version,consented_at,approved_at,approval_ref,revoked_at,updated_at)
  VALUES(p_user_id,p_provider,NULL,'system','pending',p_consent_version,now(),NULL,NULL,NULL,now())
  ON CONFLICT(user_id,provider) DO UPDATE SET broker_connection_id=NULL,credential_source='system',status='pending',
    consent_version=excluded.consent_version,consented_at=now(),approved_at=NULL,approval_ref=NULL,revoked_at=NULL,updated_at=now()
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

REVOKE ALL ON FUNCTION midas.request_system_live_trading_authorization(uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION midas.request_system_live_trading_authorization(uuid,text,text) TO service_role;
