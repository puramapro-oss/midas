-- Enforce the live-execution state graph at the durable ledger boundary.
-- This migration enables nothing: it only rejects regressions and terminal rewrites.

CREATE FUNCTION midas.enforce_live_execution_state_transition()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path=pg_catalog,midas
AS $$
BEGIN
  IF (OLD.state = 'prepared' AND NEW.state IN ('submitted','unknown','confirmed','rejected','canceled'))
      OR (OLD.state IN ('submitted','unknown') AND NEW.state IN ('submitted','unknown','confirmed','rejected','canceled')) THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'INVALID_LIVE_EXECUTION_STATE_TRANSITION: % -> %', OLD.state, NEW.state
    USING ERRCODE='55000';
END
$$;

REVOKE ALL ON FUNCTION midas.enforce_live_execution_state_transition() FROM PUBLIC,anon,authenticated,service_role;

DROP TRIGGER IF EXISTS enforce_live_execution_state_transition ON midas.live_execution_intents;
CREATE TRIGGER enforce_live_execution_state_transition
BEFORE UPDATE OF state ON midas.live_execution_intents
FOR EACH ROW
WHEN (OLD.state IS DISTINCT FROM NEW.state)
EXECUTE FUNCTION midas.enforce_live_execution_state_transition();

NOTIFY pgrst, 'reload schema';
