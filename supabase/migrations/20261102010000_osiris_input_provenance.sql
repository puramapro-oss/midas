-- T07 PROPOSAL: additive provenance. Existing rows remain unknown, never relabelled as real.
-- Apply only through T04-reviewed migration and T05 isolated runtime admission.
ALTER TABLE midas.osiris_history_runs
  ADD COLUMN input_kind text NOT NULL DEFAULT 'unknown'
  CHECK (input_kind IN ('unknown', 'synthetic'));
COMMENT ON COLUMN midas.osiris_history_runs.input_kind IS
  'Server provenance; provider/model identity is not provenance. Real ingestion remains unqualified.';
