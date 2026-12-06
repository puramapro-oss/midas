BEGIN;

CREATE TABLE IF NOT EXISTS midas.ai_memory (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pattern_type TEXT NOT NULL,
  market_condition TEXT,
  strategy_used TEXT,
  outcome TEXT CHECK (outcome IN ('win', 'loss')),
  confidence_delta INTEGER DEFAULT 0,
  lessons TEXT,
  data JSONB DEFAULT '{}'::jsonb,
  trade_id UUID,
  predicted_confidence DOUBLE PRECISION,
  actual_outcome TEXT,
  profit_pct DOUBLE PRECISION,
  strategy TEXT,
  pair TEXT,
  market_regime TEXT,
  indicators_snapshot JSONB DEFAULT '{}'::jsonb,
  lesson TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_memory_trade ON midas.ai_memory(trade_id);
CREATE INDEX IF NOT EXISTS idx_ai_memory_pair ON midas.ai_memory(pair);
CREATE INDEX IF NOT EXISTS idx_ai_memory_regime ON midas.ai_memory(market_regime);

ALTER TABLE midas.ai_memory ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON midas.ai_memory FROM PUBLIC, anon, authenticated;
GRANT ALL ON midas.ai_memory TO service_role, postgres;

DROP POLICY IF EXISTS ai_memory_service_all ON midas.ai_memory;
CREATE POLICY ai_memory_service_all ON midas.ai_memory
  FOR ALL TO service_role
  USING (true)
  WITH CHECK (true);

COMMIT;
