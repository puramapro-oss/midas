\set ON_ERROR_STOP on

\if :{?FINAL16_APPROVED}
\else
  \echo 'FINAL16_APPROVED is required; refusing migration.'
  \quit 40
\endif
\if :FINAL16_APPROVED
\else
  \echo 'FINAL16_APPROVED must be a psql true value; refusing migration.'
  \quit 41
\endif
\if :{?POSTGRES_OWNER_APPROVED}
\else
  \echo 'POSTGRES_OWNER_APPROVED is required; refusing migration.'
  \quit 42
\endif
\if :POSTGRES_OWNER_APPROVED
\else
  \echo 'POSTGRES_OWNER_APPROVED must be a psql true value; refusing migration.'
  \quit 43
\endif

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';
SET LOCAL idle_in_transaction_session_timeout = '60s';
SELECT pg_advisory_xact_lock(hashtextextended('midas:final16:migrations:20261020170000-20261020190000', 0));

DO $preconditions$
DECLARE
  v_md5 text;
BEGIN
  SELECT md5(p.prosrc) INTO v_md5
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'midas'
    AND p.oid = to_regprocedure(
      'midas.approve_live_trading_authorization(uuid,text,uuid,text,text,timestamptz,text)'
    );
  IF v_md5 IS DISTINCT FROM '8bd4f9cabc4cfbd96e4035914abe119a' THEN
    RAISE EXCEPTION 'PRECONDITION_140000_NOT_EXACT';
  END IF;

  IF to_regclass('midas.stripe_webhook_events') IS NOT NULL OR EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'midas' AND p.proname IN (
      'claim_stripe_webhook_event', 'complete_stripe_webhook_event',
      'quarantine_stripe_webhook_event'
    )
  ) THEN
    RAISE EXCEPTION 'PRECONDITION_170000_NOT_EXACTLY_MISSING';
  END IF;

  SELECT md5(p.prosrc) INTO v_md5
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'midas' AND p.oid = to_regprocedure(
    'midas.prepare_live_execution_intent_guarded(text,uuid,text,uuid,text,jsonb,text)'
  );
  IF v_md5 IS DISTINCT FROM '7fd15c92dfc96c0f3eef59a98b426fd4' THEN
    RAISE EXCEPTION 'PRECONDITION_190000_PREPARE_DRIFT';
  END IF;
  SELECT md5(p.prosrc) INTO v_md5
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'midas' AND p.oid = to_regprocedure(
    'midas.mark_live_execution_intent(text,text,jsonb,text)'
  );
  IF v_md5 IS DISTINCT FROM '1aa3bae42ec389b0a838be644a73e413' THEN
    RAISE EXCEPTION 'PRECONDITION_190000_MARK_DRIFT';
  END IF;
  SELECT md5(p.prosrc) INTO v_md5
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'midas' AND p.oid = to_regprocedure(
    'midas.apply_live_execution_fill(text)'
  );
  IF v_md5 IS DISTINCT FROM 'de13df9c312c1368576a973fea8f1677' THEN
    RAISE EXCEPTION 'PRECONDITION_190000_APPLY_DRIFT';
  END IF;

  IF (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='midas' AND c.relname IN (
        'live_execution_intents','live_execution_events','live_positions','live_daily_risk'
      ) AND c.relkind='r' AND c.relrowsecurity) <> 4 THEN
    RAISE EXCEPTION 'PRECONDITION_LIVE_TABLES_OR_RLS_MISSING';
  END IF;
END
$preconditions$;

CREATE TEMP TABLE final16_row_counts(relation_name text PRIMARY KEY, row_count bigint) ON COMMIT DROP;
INSERT INTO final16_row_counts VALUES
  ('live_execution_intents', (SELECT count(*) FROM midas.live_execution_intents)),
  ('live_execution_events', (SELECT count(*) FROM midas.live_execution_events)),
  ('live_positions', (SELECT count(*) FROM midas.live_positions)),
  ('live_daily_risk', (SELECT count(*) FROM midas.live_daily_risk));

\ir ../../supabase/migrations/20261020170000_stripe_webhook_ledger.sql
\ir ../../supabase/migrations/20261020190000_live_execution_identity_guards.sql

DO $postconditions$
DECLARE
  v_md5 text;
BEGIN
  IF to_regclass('midas.stripe_webhook_events') IS NULL OR NOT (
    SELECT c.relrowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='midas' AND c.relname='stripe_webhook_events'
  ) THEN
    RAISE EXCEPTION 'POSTCONDITION_170000_TABLE_OR_RLS_MISSING';
  END IF;
  IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname='midas' AND p.proname IN (
        'claim_stripe_webhook_event','complete_stripe_webhook_event','quarantine_stripe_webhook_event'
      ) AND p.prosecdef) <> 3 THEN
    RAISE EXCEPTION 'POSTCONDITION_170000_FUNCTIONS_MISSING';
  END IF;

  SELECT md5(p.prosrc) INTO v_md5 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='midas' AND p.oid=to_regprocedure(
    'midas.prepare_live_execution_intent_guarded(text,uuid,text,uuid,text,jsonb,text)'
  );
  IF v_md5 IS DISTINCT FROM '8ff1b15985252e53133a278d4c4db2ce' THEN
    RAISE EXCEPTION 'POSTCONDITION_190000_PREPARE_NOT_EXACT';
  END IF;
  SELECT md5(p.prosrc) INTO v_md5 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='midas' AND p.oid=to_regprocedure(
    'midas.mark_live_execution_intent(text,text,jsonb,text)'
  );
  IF v_md5 IS DISTINCT FROM 'cb642a10371939b7a47e9c6cf42490f8' THEN
    RAISE EXCEPTION 'POSTCONDITION_190000_MARK_NOT_EXACT';
  END IF;
  SELECT md5(p.prosrc) INTO v_md5 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='midas' AND p.oid=to_regprocedure(
    'midas.apply_live_execution_fill(text)'
  );
  IF v_md5 IS DISTINCT FROM 'b89b61641cba152018284b8a69ffcd6b' THEN
    RAISE EXCEPTION 'POSTCONDITION_190000_APPLY_NOT_EXACT';
  END IF;

  IF has_function_privilege('service_role','midas.apply_live_execution_fill(text)','EXECUTE')
     OR EXISTS (
       SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace,
         LATERAL aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) acl
       WHERE n.nspname='midas' AND p.proname='apply_live_execution_fill'
         AND acl.grantee=0 AND acl.privilege_type='EXECUTE'
     )
     OR has_function_privilege('anon','midas.apply_live_execution_fill(text)','EXECUTE')
     OR has_function_privilege('authenticated','midas.apply_live_execution_fill(text)','EXECUTE') THEN
    RAISE EXCEPTION 'POSTCONDITION_APPLY_PRIVILEGE_TOO_WIDE';
  END IF;

  IF EXISTS (
    SELECT 1 FROM final16_row_counts s
    WHERE s.row_count IS DISTINCT FROM CASE s.relation_name
      WHEN 'live_execution_intents' THEN (SELECT count(*) FROM midas.live_execution_intents)
      WHEN 'live_execution_events' THEN (SELECT count(*) FROM midas.live_execution_events)
      WHEN 'live_positions' THEN (SELECT count(*) FROM midas.live_positions)
      WHEN 'live_daily_risk' THEN (SELECT count(*) FROM midas.live_daily_risk)
    END
  ) THEN
    RAISE EXCEPTION 'POSTCONDITION_LIVE_ROW_COUNT_CHANGED';
  END IF;
END
$postconditions$;

COMMIT;
