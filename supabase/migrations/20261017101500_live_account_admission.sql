-- Serialize reservations and observations per account/provider. No financial
-- authority is granted here. An uncertain order blocks another new submission.
CREATE OR REPLACE FUNCTION midas.live_execution_revision(p_user_id uuid,p_provider text)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,midas AS $$
  SELECT COALESCE(max(e.id),0)::text FROM midas.live_execution_events e
    JOIN midas.live_execution_intents i ON i.durable_key=e.durable_key
    WHERE i.user_id=p_user_id AND i.provider=p_provider;
$$;

CREATE OR REPLACE FUNCTION midas.prepare_live_execution_intent_guarded(
  p_durable_key text,p_user_id uuid,p_provider text,p_connection_id uuid,
  p_idempotency_key text,p_intent jsonb,p_expected_revision text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,midas AS $$
BEGIN
  IF p_user_id IS NULL OR p_provider NOT IN ('kraken','metaapi') OR
     p_intent->>'ownerId' IS DISTINCT FROM p_user_id::text OR
     p_intent->>'credentialOwnerId' IS DISTINCT FROM p_user_id::text OR
     p_intent->>'provider' IS DISTINCT FROM p_provider THEN
    RAISE EXCEPTION 'invalid live account scope' USING ERRCODE='22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('midas:live:'||p_user_id::text||':'||p_provider,0));
  -- An existing key is replayed/reconciled, never submitted again. The original
  -- function checks immutable payload ownership before returning that record.
  IF NOT EXISTS (SELECT 1 FROM midas.live_execution_intents WHERE durable_key=p_durable_key) THEN
    IF p_expected_revision IS NULL OR p_expected_revision !~ '^[0-9]+$' OR
       p_expected_revision<>midas.live_execution_revision(p_user_id,p_provider) THEN
      RAISE EXCEPTION 'RISK_SNAPSHOT_STALE' USING ERRCODE='55000';
    END IF;
    IF EXISTS (SELECT 1 FROM midas.live_execution_intents WHERE user_id=p_user_id AND provider=p_provider
      AND state IN ('prepared','submitted','unknown')) THEN
      RAISE EXCEPTION 'LIVE_ACCOUNT_UNRESOLVED' USING ERRCODE='55000';
    END IF;
  END IF;
  RETURN midas.prepare_live_execution_intent(p_durable_key,p_user_id,p_provider,p_connection_id,p_idempotency_key,p_intent);
END $$;

CREATE OR REPLACE FUNCTION midas.mark_live_execution_intent(
  p_durable_key text,p_state text,p_receipt jsonb DEFAULT NULL,p_error_code text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,midas AS $$
DECLARE v_row midas.live_execution_intents%ROWTYPE; v_event text;
BEGIN
  IF p_state NOT IN ('prepared','submitted','unknown','confirmed','rejected','canceled') OR
     (p_receipt IS NOT NULL AND jsonb_typeof(p_receipt)<>'object') THEN
    RAISE EXCEPTION 'invalid live execution transition' USING ERRCODE='22023';
  END IF;
  SELECT * INTO v_row FROM midas.live_execution_intents WHERE durable_key=p_durable_key;
  IF NOT FOUND THEN RAISE EXCEPTION 'live intent not found' USING ERRCODE='P0002'; END IF;
  -- Match prepare's lock order: account first, then the individual durable row.
  PERFORM pg_advisory_xact_lock(hashtextextended('midas:live:'||v_row.user_id::text||':'||v_row.provider,0));
  SELECT * INTO v_row FROM midas.live_execution_intents WHERE durable_key=p_durable_key FOR UPDATE;
  IF v_row.state IN ('confirmed','rejected','canceled') AND v_row.state<>p_state THEN
    RAISE EXCEPTION 'final live intent cannot transition' USING ERRCODE='55000';
  END IF;
  UPDATE midas.live_execution_intents SET state=p_state,receipt=COALESCE(p_receipt,receipt),
    provider_order_id=COALESCE(p_receipt->>'providerOrderId',provider_order_id),
    attempt_count=attempt_count+1,last_error_code=p_error_code,updated_at=now(),
    finalized_at=CASE WHEN p_state IN ('confirmed','rejected','canceled') THEN now() ELSE NULL END
  WHERE durable_key=p_durable_key RETURNING * INTO v_row;
  v_event := CASE p_state WHEN 'submitted' THEN 'submitted' WHEN 'confirmed' THEN 'confirmed'
    WHEN 'rejected' THEN 'rejected' WHEN 'canceled' THEN 'canceled' WHEN 'unknown' THEN 'unknown' ELSE 'observed' END;
  INSERT INTO midas.live_execution_events(durable_key,user_id,event_type,state,receipt,error_code)
  VALUES(p_durable_key,v_row.user_id,v_event,p_state,p_receipt,p_error_code);
  IF p_state<>'unknown' AND p_receipt IS NOT NULL AND p_receipt ? 'filledQuantity' THEN
    PERFORM midas.apply_live_execution_fill(p_durable_key);
  END IF;
  RETURN jsonb_build_object('intent',v_row.intent,'state',v_row.state,'providerOrderId',v_row.provider_order_id,
    'receipt',v_row.receipt,'updatedAt',(extract(epoch from v_row.updated_at)*1000)::bigint);
END $$;

REVOKE ALL ON FUNCTION midas.live_execution_revision(uuid,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION midas.prepare_live_execution_intent_guarded(text,uuid,text,uuid,text,jsonb,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION midas.live_execution_revision(uuid,text) TO service_role;
GRANT EXECUTE ON FUNCTION midas.prepare_live_execution_intent_guarded(text,uuid,text,uuid,text,jsonb,text) TO service_role;
-- These internal primitives can only be invoked by their SECURITY DEFINER wrappers.
REVOKE ALL ON FUNCTION midas.prepare_live_execution_intent(text,uuid,text,uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION midas.apply_live_execution_fill(text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION midas.mark_live_execution_intent(text,text,jsonb,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION midas.mark_live_execution_intent(text,text,jsonb,text) TO service_role;
NOTIFY pgrst, 'reload schema';
