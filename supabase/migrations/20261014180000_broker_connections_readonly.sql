-- User-owned, read-only provider credentials. This never enables broker orders.
CREATE TABLE midas.broker_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('binance', 'metaapi')),
  environment text NOT NULL CHECK (environment IN ('testnet', 'mainnet_readonly', 'demo')),
  platform text CHECK (platform IN ('mt4', 'mt5')),
  label text NOT NULL CHECK (length(label) BETWEEN 1 AND 50),
  region text CHECK (region ~ '^[a-z0-9-]{2,32}$'),
  identifier_encrypted text NOT NULL,
  identifier_iv text NOT NULL,
  secret_encrypted text NOT NULL,
  secret_iv text NOT NULL,
  validation_state text NOT NULL DEFAULT 'verified_read_only' CHECK (validation_state = 'verified_read_only'),
  permissions text[] NOT NULL DEFAULT ARRAY['read']::text[] CHECK (permissions = ARRAY['read']::text[]),
  last_validated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((provider = 'binance' AND environment IN ('testnet', 'mainnet_readonly') AND platform IS NULL AND region IS NULL)
      OR (provider = 'metaapi' AND environment = 'demo' AND platform IS NOT NULL AND region IS NOT NULL))
);

CREATE UNIQUE INDEX broker_connections_owner_slot
  ON midas.broker_connections(user_id, provider, environment, COALESCE(platform, ''));

CREATE TABLE midas.broker_connection_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  connection_id uuid,
  provider text NOT NULL CHECK (provider IN ('binance', 'metaapi')),
  action text NOT NULL CHECK (action IN ('validated', 'revoked', 'validation_failed')),
  outcome text NOT NULL CHECK (length(outcome) BETWEEN 1 AND 64),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metadata) = 'object'),
  occurred_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE midas.broker_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE midas.broker_connection_audit ENABLE ROW LEVEL SECURITY;
CREATE POLICY broker_connections_owner_read ON midas.broker_connections FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY broker_connection_audit_owner_read ON midas.broker_connection_audit FOR SELECT TO authenticated USING (user_id = auth.uid());

REVOKE ALL ON midas.broker_connections, midas.broker_connection_audit FROM PUBLIC, anon, authenticated;
GRANT SELECT (id,user_id,provider,environment,platform,label,validation_state,permissions,last_validated_at,created_at)
  ON midas.broker_connections TO authenticated;
GRANT SELECT ON midas.broker_connection_audit TO authenticated;
GRANT ALL ON midas.broker_connections, midas.broker_connection_audit TO service_role;

CREATE OR REPLACE FUNCTION midas.store_broker_connection(
  p_provider text, p_environment text, p_platform text, p_label text, p_region text,
  p_identifier_encrypted text, p_identifier_iv text, p_secret_encrypted text, p_secret_iv text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, midas AS $$
DECLARE v_user uuid := auth.uid(); v_id uuid;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'authentication required' USING ERRCODE='42501'; END IF;
  IF p_label IS NULL OR length(p_label) NOT BETWEEN 1 AND 50 OR
     p_identifier_encrypted IS NULL OR p_identifier_iv IS NULL OR p_secret_encrypted IS NULL OR p_secret_iv IS NULL OR
     NOT ((p_provider='binance' AND p_environment IN ('testnet','mainnet_readonly') AND p_platform IS NULL AND p_region IS NULL)
       OR (p_provider='metaapi' AND p_environment='demo' AND p_platform IN ('mt4','mt5') AND p_region ~ '^[a-z0-9-]{2,32}$'))
  THEN RAISE EXCEPTION 'invalid broker connection' USING ERRCODE='22023'; END IF;

  -- Serialize a user's provider slot so concurrent validations cannot race the
  -- unique index or create an unaudited winner.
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

CREATE OR REPLACE FUNCTION midas.revoke_broker_connection(p_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, midas AS $$
DECLARE v_user uuid := auth.uid(); v_provider text;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'authentication required' USING ERRCODE='42501'; END IF;
  SELECT provider INTO v_provider FROM midas.broker_connections WHERE id=p_id AND user_id=v_user FOR UPDATE;
  IF v_provider IS NULL THEN RETURN false; END IF;
  INSERT INTO midas.broker_connection_audit(user_id,connection_id,provider,action,outcome)
    VALUES(v_user,p_id,v_provider,'revoked','local_credentials_deleted');
  DELETE FROM midas.broker_connections WHERE id=p_id AND user_id=v_user;
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION midas.record_broker_connection_failure(p_provider text, p_outcome text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, midas AS $$
DECLARE v_user uuid := auth.uid();
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'authentication required' USING ERRCODE='42501'; END IF;
  IF p_provider NOT IN ('binance','metaapi') OR p_outcome <> 'not_verified' THEN
    RAISE EXCEPTION 'invalid audit event' USING ERRCODE='22023';
  END IF;
  INSERT INTO midas.broker_connection_audit(user_id,provider,action,outcome)
    VALUES(v_user,p_provider,'validation_failed',p_outcome);
END $$;

REVOKE ALL ON FUNCTION midas.store_broker_connection(text,text,text,text,text,text,text,text,text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION midas.revoke_broker_connection(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION midas.record_broker_connection_failure(text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION midas.store_broker_connection(text,text,text,text,text,text,text,text,text),
  midas.revoke_broker_connection(uuid), midas.record_broker_connection_failure(text,text) TO authenticated;
