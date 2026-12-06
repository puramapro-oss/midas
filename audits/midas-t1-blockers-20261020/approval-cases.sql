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
