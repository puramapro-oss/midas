-- Add Kraken read-only credentials while preserving legacy Binance rows for revocation.
-- New Binance credentials are rejected by the application and by store_broker_connection.
ALTER TABLE midas.broker_connections DROP CONSTRAINT IF EXISTS broker_connections_provider_check;
ALTER TABLE midas.broker_connections ADD CONSTRAINT broker_connections_provider_check
  CHECK (provider IN ('binance', 'metaapi', 'kraken'));

ALTER TABLE midas.broker_connections DROP CONSTRAINT IF EXISTS broker_connections_check;
ALTER TABLE midas.broker_connections ADD CONSTRAINT broker_connections_check CHECK (
  (provider = 'binance' AND environment IN ('testnet', 'mainnet_readonly') AND platform IS NULL AND region IS NULL)
  OR (provider = 'kraken' AND environment = 'mainnet_readonly' AND platform IS NULL AND region IS NULL)
  OR (provider = 'metaapi' AND environment = 'demo' AND platform IS NOT NULL AND region IS NOT NULL)
);

ALTER TABLE midas.broker_connection_audit DROP CONSTRAINT IF EXISTS broker_connection_audit_provider_check;
ALTER TABLE midas.broker_connection_audit ADD CONSTRAINT broker_connection_audit_provider_check
  CHECK (provider IN ('binance', 'metaapi', 'kraken'));

CREATE OR REPLACE FUNCTION midas.store_broker_connection(
  p_provider text, p_environment text, p_platform text, p_label text, p_region text,
  p_identifier_encrypted text, p_identifier_iv text, p_secret_encrypted text, p_secret_iv text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, midas AS $$
DECLARE v_user uuid := auth.uid(); v_id uuid;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'authentication required' USING ERRCODE='42501'; END IF;
  IF p_label IS NULL OR length(p_label) NOT BETWEEN 1 AND 50 OR
     p_identifier_encrypted IS NULL OR p_identifier_iv IS NULL OR p_secret_encrypted IS NULL OR p_secret_iv IS NULL OR
     NOT ((p_provider='kraken' AND p_environment='mainnet_readonly' AND p_platform IS NULL AND p_region IS NULL)
       OR (p_provider='metaapi' AND p_environment='demo' AND p_platform IN ('mt4','mt5') AND p_region ~ '^[a-z0-9-]{2,32}$'))
  THEN RAISE EXCEPTION 'invalid broker connection' USING ERRCODE='22023'; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(
    v_user::text || ':' || p_provider || ':' || p_environment || ':' || COALESCE(p_platform, ''), 0
  ));
  SELECT id INTO v_id FROM midas.broker_connections
   WHERE user_id=v_user AND provider=p_provider AND environment=p_environment AND COALESCE(platform,'')=COALESCE(p_platform,'') FOR UPDATE;
  IF v_id IS NULL THEN
    INSERT INTO midas.broker_connections(user_id,provider,environment,platform,label,region,identifier_encrypted,identifier_iv,secret_encrypted,secret_iv)
    VALUES(v_user,p_provider,p_environment,p_platform,p_label,p_region,p_identifier_encrypted,p_identifier_iv,p_secret_encrypted,p_secret_iv)
    RETURNING id INTO v_id;
  ELSE
    UPDATE midas.broker_connections SET label=p_label,region=p_region,identifier_encrypted=p_identifier_encrypted,
      identifier_iv=p_identifier_iv,secret_encrypted=p_secret_encrypted,secret_iv=p_secret_iv,
      validation_state='verified_read_only',permissions=ARRAY['read']::text[],last_validated_at=now(),updated_at=now()
    WHERE id=v_id AND user_id=v_user;
  END IF;
  INSERT INTO midas.broker_connection_audit(user_id,connection_id,provider,action,outcome)
    VALUES(v_user,v_id,p_provider,'validated','verified_read_only');
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION midas.record_broker_connection_failure(p_provider text, p_outcome text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, midas AS $$
DECLARE v_user uuid := auth.uid();
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'authentication required' USING ERRCODE='42501'; END IF;
  IF p_provider NOT IN ('kraken','metaapi') OR p_outcome <> 'not_verified' THEN
    RAISE EXCEPTION 'invalid audit event' USING ERRCODE='22023';
  END IF;
  INSERT INTO midas.broker_connection_audit(user_id,provider,action,outcome)
    VALUES(v_user,p_provider,'validation_failed',p_outcome);
END $$;
