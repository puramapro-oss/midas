\set ON_ERROR_STOP on

BEGIN READ ONLY;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';
SET LOCAL idle_in_transaction_session_timeout = '30s';

SELECT current_database() AS database_name,
       current_user AS database_role,
       current_setting('server_version') AS server_version,
       pg_is_in_recovery() AS is_replica,
       current_setting('transaction_read_only') AS transaction_read_only;

SELECT n.nspname AS schema_name,
       c.relname AS relation_name,
       c.relkind,
       c.relrowsecurity AS rls_enabled,
       c.relforcerowsecurity AS rls_forced,
       pg_total_relation_size(c.oid) AS total_bytes
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'midas'
  AND c.relname IN (
    'live_execution_intents', 'live_execution_events', 'live_positions',
    'live_daily_risk', 'stripe_webhook_events'
  )
ORDER BY c.relname;

SELECT p.proname,
       pg_get_function_identity_arguments(p.oid) AS identity_arguments,
       p.prosecdef AS security_definer,
       p.proconfig AS function_config,
       md5(p.prosrc) AS body_md5,
       has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_role_execute,
       has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_execute,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_execute,
       EXISTS (
         SELECT 1
         FROM aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) acl
         WHERE acl.grantee = 0 AND acl.privilege_type = 'EXECUTE'
       ) AS public_execute
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'midas'
  AND p.proname IN (
    'approve_live_trading_authorization',
    'claim_stripe_webhook_event', 'complete_stripe_webhook_event',
    'quarantine_stripe_webhook_event',
    'prepare_live_execution_intent_guarded', 'mark_live_execution_intent',
    'apply_live_execution_fill'
  )
ORDER BY p.proname, identity_arguments;

SELECT a.pid,
       a.application_name,
       a.state,
       a.wait_event_type,
       a.wait_event,
       age(clock_timestamp(), a.xact_start) AS transaction_age
FROM pg_stat_activity a
WHERE a.datname = current_database()
  AND a.pid <> pg_backend_pid()
  AND (a.xact_start IS NOT NULL OR a.wait_event_type = 'Lock')
ORDER BY a.xact_start NULLS LAST;

SELECT l.locktype,
       l.mode,
       l.granted,
       n.nspname AS schema_name,
       c.relname AS relation_name,
       a.application_name,
       a.wait_event_type,
       a.wait_event
FROM pg_locks l
LEFT JOIN pg_class c ON c.oid = l.relation
LEFT JOIN pg_namespace n ON n.oid = c.relnamespace
LEFT JOIN pg_stat_activity a ON a.pid = l.pid
WHERE n.nspname = 'midas'
  AND c.relname IN (
    'live_execution_intents', 'live_execution_events', 'live_positions',
    'live_daily_risk', 'stripe_webhook_events'
  )
ORDER BY c.relname, l.granted, l.mode;

SELECT d.classid::regclass AS dependent_catalog,
       d.objid,
       d.deptype,
       pg_describe_object(d.classid, d.objid, d.objsubid) AS dependent_object,
       pg_describe_object(d.refclassid, d.refobjid, d.refobjsubid) AS referenced_object
FROM pg_depend d
WHERE d.refobjid IN (
  SELECT p.oid
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'midas'
    AND p.proname IN (
      'prepare_live_execution_intent_guarded',
      'mark_live_execution_intent',
      'apply_live_execution_fill'
    )
)
ORDER BY dependent_object;

ROLLBACK;
