-- T07: service-only, append-only observations. Real provider ingestion remains
-- closed in the application until a provider retention contract is authorized.
CREATE SCHEMA IF NOT EXISTS midas;

CREATE TABLE midas.osiris_history_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  pair text NOT NULL CHECK (pair = btrim(pair) AND char_length(pair) BETWEEN 1 AND 64),
  input_sha256 text NOT NULL CHECK (input_sha256 ~ '^[0-9a-f]{64}$'),
  market_as_of timestamptz NOT NULL,
  bridge_as_of timestamptz NOT NULL,
  observed_at timestamptz NOT NULL,
  bridge_contract text NOT NULL CHECK (bridge_contract = 'midas.osiris-history-bridge/1'),
  upstream_contract text NOT NULL CHECK (upstream_contract = 'osiris.world-history/1'),
  connection_state text NOT NULL CHECK (connection_state IN ('connected','degraded','unavailable')),
  error_code text CHECK (error_code IS NULL OR (error_code = btrim(error_code) AND char_length(error_code) BETWEEN 1 AND 128)),
  traces jsonb NOT NULL CHECK (jsonb_typeof(traces) = 'array'),
  exclusions jsonb NOT NULL CHECK (jsonb_typeof(exclusions) = 'array'),
  deduplication jsonb NOT NULL CHECK (
    jsonb_typeof(deduplication) = 'object'
    AND deduplication ?& ARRAY['receivedCount', 'uniqueCount', 'duplicateRecordIds']
    AND jsonb_typeof(deduplication->'receivedCount') = 'number'
    AND jsonb_typeof(deduplication->'uniqueCount') = 'number'
    AND jsonb_typeof(deduplication->'duplicateRecordIds') = 'array'
    AND (deduplication->>'receivedCount')::numeric >= 0
    AND (deduplication->>'uniqueCount')::numeric >= 0
    AND (deduplication->>'receivedCount')::numeric >= (deduplication->>'uniqueCount')::numeric
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (market_as_of <= bridge_as_of AND market_as_of <= observed_at),
  UNIQUE (owner_id, pair, input_sha256, market_as_of),
  UNIQUE (id, owner_id)
);

CREATE TABLE midas.mode_observations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL,
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider = btrim(provider) AND char_length(provider) BETWEEN 1 AND 128),
  model text NOT NULL CHECK (model = btrim(model) AND char_length(model) BETWEEN 1 AND 128),
  observed_at timestamptz NOT NULL,
  decision jsonb NOT NULL CHECK (
    jsonb_typeof(decision) = 'object'
    AND decision ?& ARRAY['action', 'approved_by_shield', 'position_size_pct']
    AND jsonb_typeof(decision->'action') = 'string'
    AND jsonb_typeof(decision->'approved_by_shield') = 'boolean'
    AND jsonb_typeof(decision->'position_size_pct') = 'number'
    AND decision @> '{"action":"hold","approved_by_shield":false,"position_size_pct":0}'::jsonb
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT mode_observations_owner_run_fk FOREIGN KEY (run_id, owner_id)
    REFERENCES midas.osiris_history_runs(id, owner_id) ON DELETE RESTRICT,
  UNIQUE (run_id, provider, model)
);

ALTER TABLE midas.osiris_history_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE midas.mode_observations ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON SCHEMA midas FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA midas TO service_role;
REVOKE ALL ON midas.osiris_history_runs, midas.mode_observations FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT ON midas.osiris_history_runs, midas.mode_observations TO service_role;
