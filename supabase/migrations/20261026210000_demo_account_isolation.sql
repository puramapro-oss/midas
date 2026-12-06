-- Additive and demo-only. No existing live table, consent, halt or risk setting changes.
BEGIN;
CREATE TABLE midas.demo_execution_accounts (
  owner_id uuid NOT NULL REFERENCES auth.users(id),
  provider text NOT NULL CHECK (provider = 'metaapi'),
  account_id text NOT NULL CHECK (account_id ~ '^[A-Za-z0-9._-]{1,128}$'),
  environment text NOT NULL DEFAULT 'demo' CHECK (environment = 'demo'),
  emergency_stop boolean NOT NULL DEFAULT true,
  limits jsonb NOT NULL CHECK (jsonb_typeof(limits) = 'object'),
  ceilings jsonb NOT NULL CHECK (jsonb_typeof(ceilings) = 'object'),
  execution_authorization jsonb, -- Explicit, expiring, account-bound demo permission, provisioned server-side.
  opening_count integer NOT NULL DEFAULT 0 CHECK (opening_count >= 0),
  revision bigint NOT NULL DEFAULT 0 CHECK (revision >= 0),
  PRIMARY KEY (owner_id, provider, account_id)
);
CREATE TABLE midas.demo_execution_intents (
  owner_id uuid NOT NULL,
  provider text NOT NULL,
  account_id text NOT NULL,
  durable_key text NOT NULL,
  idempotency_key text NOT NULL,
  intent jsonb NOT NULL,
  multiplier double precision NOT NULL CHECK (multiplier > 0 AND multiplier < 'Infinity'::float8),
  state text NOT NULL CHECK (state IN ('prepared','submitted','unknown','confirmed','rejected','canceled')),
  receipt jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, provider, account_id, durable_key),
  UNIQUE (owner_id, provider, account_id, idempotency_key),
  FOREIGN KEY (owner_id, provider, account_id) REFERENCES midas.demo_execution_accounts
);
CREATE TABLE midas.demo_execution_positions (
  owner_id uuid NOT NULL,
  provider text NOT NULL,
  account_id text NOT NULL,
  symbol text NOT NULL,
  position_id text NOT NULL,
  quantity double precision NOT NULL CHECK (quantity <> 0 AND abs(quantity) < 'Infinity'::float8),
  entry_price double precision NOT NULL CHECK (entry_price > 0 AND entry_price < 'Infinity'::float8),
  multiplier double precision NOT NULL CHECK (multiplier > 0 AND multiplier < 'Infinity'::float8),
  PRIMARY KEY (owner_id, provider, account_id, symbol),
  FOREIGN KEY (owner_id, provider, account_id) REFERENCES midas.demo_execution_accounts
);
CREATE TABLE midas.demo_execution_losses (
  owner_id uuid NOT NULL, provider text NOT NULL, account_id text NOT NULL,
  risk_day date NOT NULL,
  loss double precision NOT NULL CHECK (loss >= 0 AND loss < 'Infinity'::float8),
  PRIMARY KEY (owner_id, provider, account_id, risk_day),
  FOREIGN KEY (owner_id, provider, account_id) REFERENCES midas.demo_execution_accounts
);
CREATE TABLE midas.demo_execution_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  owner_id uuid NOT NULL, provider text NOT NULL, account_id text NOT NULL,
  durable_key text NOT NULL, event jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (owner_id, provider, account_id) REFERENCES midas.demo_execution_accounts
);
CREATE TABLE midas.demo_execution_commands (
  owner_id uuid NOT NULL, provider text NOT NULL, account_id text NOT NULL, durable_key text NOT NULL,
  intent jsonb NOT NULL, state text NOT NULL CHECK (state IN ('prepared','unknown','confirmed')), result jsonb,
  PRIMARY KEY (owner_id,provider,account_id,durable_key),
  FOREIGN KEY (owner_id,provider,account_id) REFERENCES midas.demo_execution_accounts
);
ALTER TABLE midas.demo_execution_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE midas.demo_execution_intents ENABLE ROW LEVEL SECURITY;
ALTER TABLE midas.demo_execution_positions ENABLE ROW LEVEL SECURITY;
ALTER TABLE midas.demo_execution_losses ENABLE ROW LEVEL SECURITY;
ALTER TABLE midas.demo_execution_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE midas.demo_execution_commands ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON midas.demo_execution_accounts, midas.demo_execution_intents,
  midas.demo_execution_positions, midas.demo_execution_losses, midas.demo_execution_events, midas.demo_execution_commands FROM PUBLIC, anon, authenticated, service_role;
-- Supabase default privileges can pre-grant broader rights; reset before granting
-- the narrow runtime permissions, including the append-only journal sequence.
REVOKE ALL ON SEQUENCE midas.demo_execution_events_id_seq FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE ON midas.demo_execution_accounts, midas.demo_execution_intents,
  midas.demo_execution_positions, midas.demo_execution_losses, midas.demo_execution_commands TO service_role;
GRANT DELETE ON midas.demo_execution_positions TO service_role;
GRANT SELECT, INSERT ON midas.demo_execution_events TO service_role;
GRANT USAGE, SELECT ON SEQUENCE midas.demo_execution_events_id_seq TO service_role;
-- No account, approval, settings or execution enabled by this migration.
COMMIT;
