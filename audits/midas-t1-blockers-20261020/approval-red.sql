BEGIN;
SET LOCAL statement_timeout='20s';
SET LOCAL lock_timeout='2s';
SELECT json_build_object('deployed_rpc_matches_foundation',
 md5(prosrc)='5476f99ef5e31ae42844e34a3bd610d8')
 FROM pg_proc WHERE oid='midas.approve_live_trading_authorization(uuid,text,uuid,text,text,timestamptz,text)'::regprocedure;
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
CREATE OR REPLACE FUNCTION pg_temp.approve_live_trading_authorization(
  p_user_id uuid, p_provider text, p_connection_id uuid, p_credential_source text,
  p_consent_version text, p_consented_at timestamptz, p_approval_ref text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE v_id uuid; v_connection pg_temp.broker_connections%ROWTYPE;
BEGIN
  IF p_user_id IS NULL OR p_provider NOT IN ('kraken','metaapi') OR
     p_credential_source NOT IN ('system','user') OR length(p_consent_version) NOT BETWEEN 1 AND 64 OR
     p_consented_at IS NULL OR p_consented_at>now() OR p_consented_at<now()-interval '30 days' OR
     p_approval_ref IS NULL OR p_approval_ref !~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{7,127}$' THEN
    RAISE EXCEPTION 'invalid live authorization' USING ERRCODE='22023';
  END IF;
  IF p_credential_source='user' THEN
    SELECT * INTO v_connection FROM pg_temp.broker_connections
      WHERE id=p_connection_id AND user_id=p_user_id AND provider=p_provider FOR UPDATE;
    IF NOT FOUND OR v_connection.validation_state<>'verified_live' OR
       v_connection.permissions<>ARRAY['read','trade']::text[] THEN
      RAISE EXCEPTION 'live broker connection not verified' USING ERRCODE='42501';
    END IF;
  ELSIF p_connection_id IS NOT NULL THEN
    RAISE EXCEPTION 'system credentials cannot name a client connection' USING ERRCODE='22023';
  END IF;
  INSERT INTO pg_temp.live_trading_authorizations(user_id,provider,broker_connection_id,credential_source,status,
    consent_version,consented_at,approved_at,approval_ref,updated_at)
  VALUES(p_user_id,p_provider,p_connection_id,p_credential_source,'approved',p_consent_version,p_consented_at,now(),p_approval_ref,now())
  ON CONFLICT(user_id,provider) DO UPDATE SET broker_connection_id=excluded.broker_connection_id,
    credential_source=excluded.credential_source,status='approved',consent_version=excluded.consent_version,
    consented_at=excluded.consented_at,approved_at=now(),approval_ref=excluded.approval_ref,revoked_at=NULL,updated_at=now()
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

SELECT pg_temp.reset_fixture();
UPDATE pg_temp.live_trading_authorizations SET status='revoked',revoked_at=now();
SELECT pg_temp.approve_live_trading_authorization(
 '11111111-1111-4111-8111-111111111111','metaapi',NULL,'system','fixture-v1',
 now()-interval '1 hour','fixture-only:legacy');
SELECT json_build_object('legacy_revocation_erased',
 (SELECT status='approved' AND revoked_at IS NULL FROM pg_temp.live_trading_authorizations),
 'real_consent_writes',0);

ROLLBACK;
