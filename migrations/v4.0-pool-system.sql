-- MIDAS V4.0 — foundational pool ledger required by V4.1 Karma split.
-- This migration closes the historical gap between schema.sql and migrations/.

BEGIN;

CREATE TABLE IF NOT EXISTS midas.pool_balances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pool_type TEXT UNIQUE NOT NULL CHECK (pool_type IN ('reward', 'asso', 'partner')),
  balance DECIMAL(12,2) DEFAULT 0,
  total_in DECIMAL(12,2) DEFAULT 0,
  total_out DECIMAL(12,2) DEFAULT 0,
  updated_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE midas.pool_balances ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS pool_balances_read ON midas.pool_balances;
CREATE POLICY pool_balances_read ON midas.pool_balances
  FOR SELECT USING (true);

INSERT INTO midas.pool_balances (pool_type)
VALUES ('reward'), ('asso'), ('partner')
ON CONFLICT (pool_type) DO NOTHING;

CREATE TABLE IF NOT EXISTS midas.pool_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pool_type TEXT NOT NULL REFERENCES midas.pool_balances(pool_type),
  amount DECIMAL(12,2) NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
  reason TEXT NOT NULL,
  reference_id UUID,
  created_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE midas.pool_transactions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS pool_tx_read ON midas.pool_transactions;
CREATE POLICY pool_tx_read ON midas.pool_transactions
  FOR SELECT USING (true);

COMMIT;
