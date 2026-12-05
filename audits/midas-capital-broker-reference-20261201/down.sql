BEGIN;

LOCK TABLE midas.capital_opening_broker_references IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM midas.capital_opening_broker_references) THEN
    RAISE EXCEPTION 'CAPITAL_BROKER_REFERENCE_ROLLBACK_WOULD_LOSE_DATA' USING ERRCODE = '55000';
  END IF;
END;
$$;

DROP FUNCTION midas.bind_capital_broker_reference(uuid, uuid, uuid, text, uuid, text);
DROP FUNCTION midas.read_capital_broker_reference(uuid, uuid, uuid, text);
DROP TABLE midas.capital_opening_broker_references;

COMMIT;
