-- RLS defines self-only reads, while SQL privileges remain a separate gate.
-- Grant authenticated users read access only; all billing writes stay owned by
-- trusted service processes.

GRANT USAGE ON SCHEMA midas TO authenticated, service_role;

GRANT SELECT ON TABLE
  midas.subscriptions,
  midas.prime_tranches,
  midas.retractions
TO authenticated;

REVOKE INSERT, UPDATE, DELETE ON TABLE
  midas.subscriptions,
  midas.prime_tranches,
  midas.retractions
FROM authenticated;

GRANT ALL ON TABLE
  midas.subscriptions,
  midas.prime_tranches,
  midas.retractions
TO service_role;
