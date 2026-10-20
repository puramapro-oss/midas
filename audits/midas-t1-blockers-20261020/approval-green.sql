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
-- Preparation only: approval must consume the exact existing consent.
-- A service credential is not a human financial mandate; the documented
-- decision remains mandatory. No consent or financial setting is changed here.
CREATE OR REPLACE FUNCTION pg_temp.approve_live_trading_authorization(
  p_user_id uuid, p_provider text, p_connection_id uuid, p_credential_source text,
  p_consent_version text, p_consented_at timestamptz, p_approval_ref text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  v_consent pg_temp.live_trading_authorizations%ROWTYPE;
  v_connection pg_temp.broker_connections%ROWTYPE;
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
  SELECT * INTO v_consent FROM pg_temp.live_trading_authorizations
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
    SELECT * INTO v_connection FROM pg_temp.broker_connections
      WHERE id=p_connection_id AND user_id=p_user_id AND provider=p_provider FOR UPDATE;
    IF NOT FOUND OR v_connection.validation_state IS DISTINCT FROM 'verified_live' OR
       v_connection.permissions IS DISTINCT FROM ARRAY['read','trade']::text[] THEN
      RAISE EXCEPTION 'live broker connection not verified' USING ERRCODE='42501';
    END IF;
  ELSIF p_connection_id IS NOT NULL THEN
    RAISE EXCEPTION 'system credentials cannot name a client connection' USING ERRCODE='22023';
  END IF;
  UPDATE pg_temp.live_trading_authorizations SET status='approved',approved_at=now(),
    approval_ref=p_approval_ref,updated_at=now() WHERE id=v_consent.id;
  RETURN v_consent.id;
END $$;

REVOKE ALL ON FUNCTION pg_temp.approve_live_trading_authorization(uuid,text,uuid,text,text,timestamptz,text)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION pg_temp.approve_live_trading_authorization(uuid,text,uuid,text,text,timestamptz,text)
  TO service_role;

SELECT pg_temp.reset_fixture();
SELECT pg_temp.expect_denied('absent-consent',uid=>'22222222-2222-4222-8222-222222222222');
UPDATE pg_temp.live_trading_authorizations SET status='revoked',revoked_at=now();
SELECT pg_temp.expect_denied('revocation-preserved');
SELECT pg_temp.reset_fixture();
UPDATE pg_temp.live_trading_authorizations SET status='pending',revoked_at=now();
SELECT pg_temp.expect_denied('pending-with-revocation');
SELECT pg_temp.reset_fixture();
SELECT pg_temp.expect_denied('reviewed-version-changed',version=>'fixture-v2');
SELECT pg_temp.expect_denied('reviewed-timestamp-changed',consent_time=>now()-interval '2 hours');
SELECT pg_temp.expect_denied('reviewed-source-changed',source=>'user');
SELECT pg_temp.expect_denied('reviewed-connection-changed',connection=>'33333333-3333-4333-8333-333333333333');
SELECT pg_temp.expect_denied('future-consent',consent_time=>now()+interval '1 second');
SELECT pg_temp.expect_denied('expired-consent',consent_time=>now()-interval '31 days');
SELECT pg_temp.expect_denied('invalid-reference',reference=>'bad');
SELECT pg_temp.expect_denied('null-version',version=>NULL);
SELECT pg_temp.expect_denied('null-source',source=>NULL);
SELECT pg_temp.expect_denied('null-provider',provider=>NULL);
SELECT set_config('request.jwt.claim.role','authenticated',true);
SELECT pg_temp.expect_denied('authenticated-forbidden');
SELECT set_config('request.jwt.claim.role','anon',true);
SELECT pg_temp.expect_denied('anon-forbidden');
SELECT pg_temp.reset_fixture();
DO $$
DECLARE old_row pg_temp.live_trading_authorizations%ROWTYPE;
        new_row pg_temp.live_trading_authorizations%ROWTYPE;
        returned_id uuid;
BEGIN
  SELECT * INTO old_row FROM pg_temp.live_trading_authorizations;
  returned_id=pg_temp.approve_live_trading_authorization(old_row.user_id,old_row.provider,NULL,
    old_row.credential_source,old_row.consent_version,old_row.consented_at,'fixture-only:decision');
  SELECT * INTO new_row FROM pg_temp.live_trading_authorizations;
  IF returned_id IS DISTINCT FROM old_row.id OR new_row.status IS DISTINCT FROM 'approved' OR
     new_row.approved_at IS NULL OR new_row.revoked_at IS NOT NULL OR
     new_row.consented_at IS DISTINCT FROM old_row.consented_at OR
     new_row.consent_version IS DISTINCT FROM old_row.consent_version OR
     new_row.user_id IS DISTINCT FROM old_row.user_id OR new_row.provider IS DISTINCT FROM old_row.provider OR
     new_row.approval_ref IS DISTINCT FROM 'fixture-only:decision' THEN
    RAISE EXCEPTION 'ISOLATED_TEST_FAILED:exact-existing-consent';
  END IF;
  INSERT INTO pg_temp.test_results VALUES('exact-existing-consent','PASS');
END $$;
SELECT pg_temp.expect_denied('already-approved-not-replaced',reference=>'fixture-only:other-decision');
SELECT pg_temp.reset_fixture();
UPDATE pg_temp.live_trading_authorizations SET credential_source='user',
  broker_connection_id='33333333-3333-4333-8333-333333333333';
INSERT INTO pg_temp.broker_connections VALUES('33333333-3333-4333-8333-333333333333',
  '22222222-2222-4222-8222-222222222222','metaapi','verified_live',ARRAY['read','trade']);
SELECT pg_temp.expect_denied('foreign-user-connection',source=>'user',
  connection=>'33333333-3333-4333-8333-333333333333');
UPDATE pg_temp.broker_connections SET user_id='11111111-1111-4111-8111-111111111111',permissions=ARRAY['read'];
SELECT pg_temp.expect_denied('reader-connection',source=>'user',
  connection=>'33333333-3333-4333-8333-333333333333');
UPDATE pg_temp.broker_connections SET permissions=NULL;
SELECT pg_temp.expect_denied('unknown-connection-permissions',source=>'user',
  connection=>'33333333-3333-4333-8333-333333333333');
UPDATE pg_temp.broker_connections SET permissions=ARRAY['read','trade'];
SELECT pg_temp.approve_live_trading_authorization(
  '11111111-1111-4111-8111-111111111111','metaapi','33333333-3333-4333-8333-333333333333',
  'user','fixture-v1',now()-interval '1 hour','fixture-only:user-decision');
DO $$ BEGIN
  IF (SELECT count(*) FROM pg_temp.live_trading_authorizations WHERE status='approved')<>1 THEN
    RAISE EXCEPTION 'ISOLATED_TEST_FAILED:verified-client-connection';
  END IF;
  INSERT INTO pg_temp.test_results VALUES('verified-client-connection','PASS');
END $$;
SELECT pg_temp.reset_fixture();
UPDATE pg_temp.live_trading_authorizations SET provider='kraken';
SELECT pg_temp.approve_live_trading_authorization(
  '11111111-1111-4111-8111-111111111111','kraken',NULL,'system','fixture-v1',
  now()-interval '1 hour','fixture-only:kraken-decision');
DO $$ BEGIN
  IF (SELECT count(*) FROM pg_temp.live_trading_authorizations WHERE status='approved' AND provider='kraken')<>1 THEN
    RAISE EXCEPTION 'ISOLATED_TEST_FAILED:kraken-existing-consent';
  END IF;
  INSERT INTO pg_temp.test_results VALUES('kraken-existing-consent','PASS');
END $$;
SELECT json_build_object('status','PASS_ISOLATED_SQL','tests',count(*),
  'results',json_agg(t ORDER BY label),'real_consent_writes',0,'committed_schema_changes',0)
  FROM pg_temp.test_results t;

ROLLBACK;
