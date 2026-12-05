BEGIN;

-- The 15.8 receipt 20261205T042833Z showed EXECUTE is unusable without USAGE.
-- This does not grant table rights, CREATE, or financial authority.
-- midas_broker_ref stays NOLOGIN unless an operator already provisioned it.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'midas_broker_ref') THEN
    CREATE ROLE midas_broker_ref NOLOGIN;
  END IF;
END
$$;

REVOKE ALL ON SCHEMA midas FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA midas TO service_role, midas_broker_ref;
GRANT EXECUTE ON FUNCTION midas.bind_capital_broker_reference(uuid, uuid, uuid, text, uuid, text),
  midas.read_capital_broker_reference(uuid, uuid, uuid, text) TO midas_broker_ref;

COMMIT;
