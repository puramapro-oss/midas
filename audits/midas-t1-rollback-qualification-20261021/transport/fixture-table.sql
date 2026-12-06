-- Only the disposable T1 database qualification, before its synthetic dump.
-- Deliberately no event_id uniqueness: duplicate dispatch must be observable.
CREATE TABLE IF NOT EXISTS midas.t1_transport_effects (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_id text NOT NULL,
  event_type text NOT NULL,
  transport text NOT NULL,
  release text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now()
);
