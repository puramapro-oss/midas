-- Switch the authoritative paper evidence label from the retired Binance
-- adapter to Kraken public trades without weakening any admission rule.
BEGIN;

DO $migration$
DECLARE
  v_definition TEXT;
BEGIN
  SELECT pg_get_functiondef(
    'public.midas_execute_paper_trade(uuid,uuid,jsonb,numeric,integer,integer)'::regprocedure
  ) INTO v_definition;
  IF position('binance_aggTrades' IN v_definition) = 0 THEN
    RAISE EXCEPTION 'Expected legacy paper source contract is absent';
  END IF;
  EXECUTE replace(v_definition, 'binance_aggTrades', 'kraken_trades');

  SELECT pg_get_functiondef(
    'public.midas_apply_paper_observation(uuid,uuid,numeric,timestamp with time zone,boolean)'::regprocedure
  ) INTO v_definition;
  IF position('binance_public_aggTrades' IN v_definition) = 0 THEN
    RAISE EXCEPTION 'Expected legacy paper observation source is absent';
  END IF;
  EXECUTE replace(v_definition, 'binance_public_aggTrades', 'kraken_public_trades');
END
$migration$;

COMMIT;
