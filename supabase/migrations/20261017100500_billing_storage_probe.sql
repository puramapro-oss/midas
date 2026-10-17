-- Read-only prerequisite for the legacy MIDAS billing paths. No wallet/table is
-- created here: the central financial contract belongs to its existing owner.
CREATE OR REPLACE FUNCTION midas.billing_storage_available()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT to_regclass('midas.payments') IS NOT NULL
    AND to_regclass('midas.prime_tranches') IS NOT NULL
    AND EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname='midas' AND p.proname='increment_wallet_balance'
        AND p.proargnames @> ARRAY['uid','delta']::text[]);
$$;
REVOKE ALL ON FUNCTION midas.billing_storage_available() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION midas.billing_storage_available() TO service_role;
