-- Repair production schema drift left by the legacy schema restore. Keep
-- legacy Binance rows revocable, while the existing store functions reject
-- new Binance credentials. No permission, consent or trading gate is relaxed.
ALTER TABLE midas.broker_connections DROP CONSTRAINT IF EXISTS broker_connections_provider_check;
ALTER TABLE midas.broker_connections ADD CONSTRAINT broker_connections_provider_check
  CHECK (provider IN ('binance', 'metaapi', 'kraken'));

ALTER TABLE midas.broker_connection_audit DROP CONSTRAINT IF EXISTS broker_connection_audit_provider_check;
ALTER TABLE midas.broker_connection_audit ADD CONSTRAINT broker_connection_audit_provider_check
  CHECK (provider IN ('binance', 'metaapi', 'kraken'));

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

REVOKE ALL ON FUNCTION midas.record_broker_connection_failure(text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION midas.record_broker_connection_failure(text,text) TO authenticated;
