CREATE TEMP TABLE live_trading_authorizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL, provider text NOT NULL, broker_connection_id uuid,
  credential_source text, status text, consent_version text, consented_at timestamptz,
  approved_at timestamptz, approval_ref text, revoked_at timestamptz, updated_at timestamptz,
  UNIQUE(user_id,provider)
);
CREATE TEMP TABLE broker_connections (
  id uuid PRIMARY KEY, user_id uuid, provider text, validation_state text, permissions text[]
);
CREATE TEMP TABLE test_results (label text PRIMARY KEY, status text);

CREATE FUNCTION pg_temp.reset_fixture() RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM pg_temp.live_trading_authorizations;
  DELETE FROM pg_temp.broker_connections;
  PERFORM set_config('request.jwt.claim.role','service_role',true);
  INSERT INTO pg_temp.live_trading_authorizations
    (user_id,provider,credential_source,status,consent_version,consented_at)
    VALUES('11111111-1111-4111-8111-111111111111','metaapi','system','pending','fixture-v1',now()-interval '1 hour');
END $$;

CREATE FUNCTION pg_temp.expect_denied(
  label text,
  uid uuid DEFAULT '11111111-1111-4111-8111-111111111111',
  provider text DEFAULT 'metaapi',
  connection uuid DEFAULT NULL,
  source text DEFAULT 'system',
  version text DEFAULT 'fixture-v1',
  consent_time timestamptz DEFAULT now()-interval '1 hour',
  reference text DEFAULT 'fixture-only:decision'
) RETURNS void LANGUAGE plpgsql AS $$
DECLARE before_rows jsonb; after_rows jsonb; denied boolean=false;
BEGIN
  SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY id),'[]'::jsonb) INTO before_rows
    FROM pg_temp.live_trading_authorizations t;
  BEGIN
    PERFORM pg_temp.approve_live_trading_authorization(uid,provider,connection,source,version,consent_time,reference);
  EXCEPTION WHEN insufficient_privilege OR invalid_parameter_value THEN denied=true;
  END;
  SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY id),'[]'::jsonb) INTO after_rows
    FROM pg_temp.live_trading_authorizations t;
  IF NOT denied OR before_rows IS DISTINCT FROM after_rows THEN
    RAISE EXCEPTION 'ISOLATED_TEST_FAILED:%',label;
  END IF;
  INSERT INTO pg_temp.test_results VALUES(label,'PASS');
END $$;
