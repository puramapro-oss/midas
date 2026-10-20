-- Restrictive journal identity guards; no rows, consents, risk settings or grants widened.
-- Signatures and return shapes remain compatible with the existing live ledger.
-- No order discovery/adoption or protection modification is introduced.
-- Apply atomically, retain this migration for an application rollback.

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
  -- Legacy intents may omit operation (the existing fill contract defaults to open).
  -- Explicit null or a new operation is never an implicit close.
  IF p_intent ? 'operation' AND (jsonb_typeof(p_intent->'operation') IS DISTINCT FROM 'string'
      OR p_intent->>'operation' NOT IN ('open','close')) THEN
    RAISE EXCEPTION 'UNSUPPORTED_LIVE_OPERATION' USING ERRCODE='22023';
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
    -- The ledger is keyed by account/provider/symbol, not by MT4 ticket.
    -- Never reserve a second MT4 ticket that this schema cannot represent.
    IF p_provider='metaapi' AND COALESCE(p_intent->>'operation','open')='open' AND EXISTS (
      SELECT 1 FROM midas.live_positions WHERE user_id=p_user_id AND provider=p_provider
        AND symbol=p_intent->>'symbol' AND signed_quantity<>0
    ) THEN
      RAISE EXCEPTION 'METAAPI_POSITION_ALREADY_EXISTS' USING ERRCODE='55000';
    END IF;
    IF p_provider='metaapi' AND p_intent->>'operation'='close' AND (
      NULLIF(p_intent->>'providerPositionId','') IS NULL OR NOT EXISTS (
        SELECT 1 FROM midas.live_positions WHERE user_id=p_user_id AND provider=p_provider
          AND symbol=p_intent->>'symbol' AND provider_position_id=p_intent->>'providerPositionId'
      )
    ) THEN
      RAISE EXCEPTION 'METAAPI_CLOSE_POSITION_MISMATCH' USING ERRCODE='55000';
    END IF;
  END IF;
  RETURN midas.prepare_live_execution_intent(p_durable_key,p_user_id,p_provider,p_connection_id,p_idempotency_key,p_intent);
END $$;

CREATE OR REPLACE FUNCTION midas.mark_live_execution_intent(
  p_durable_key text,p_state text,p_receipt jsonb DEFAULT NULL,p_error_code text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,midas AS $$
DECLARE v_row midas.live_execution_intents%ROWTYPE; v_event text;
  v_order_id text; v_position_id text;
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
  -- NULL receipt records uncertainty while preserving the last trusted identity.
  IF p_receipt IS NOT NULL THEN
    -- PostgreSQL numeric accepts text NaN; provider receipts must contain JSON
    -- numbers, never numeric-looking strings or explicit nulls.
    IF (p_receipt ? 'filledQuantity' AND jsonb_typeof(p_receipt->'filledQuantity') IS DISTINCT FROM 'number')
        OR (p_receipt ? 'averagePrice' AND jsonb_typeof(p_receipt->'averagePrice') IS DISTINCT FROM 'number')
        OR (p_receipt ? 'fees' AND jsonb_typeof(p_receipt->'fees') IS DISTINCT FROM 'number') THEN
      RAISE EXCEPTION 'INVALID_PROVIDER_NUMERIC_FIELD' USING ERRCODE='22023';
    END IF;
    v_order_id := COALESCE(NULLIF(v_row.provider_order_id,''),NULLIF(v_row.receipt->>'providerOrderId',''));
    v_position_id := NULLIF(v_row.receipt->>'providerPositionId','');
    IF p_receipt ? 'providerOrderId' AND (jsonb_typeof(p_receipt->'providerOrderId') IS DISTINCT FROM 'string'
        OR NULLIF(p_receipt->>'providerOrderId','') IS NULL) THEN
      RAISE EXCEPTION 'INVALID_PROVIDER_ORDER_ID' USING ERRCODE='22023';
    END IF;
    IF v_order_id IS NOT NULL AND p_receipt->>'providerOrderId' IS DISTINCT FROM v_order_id THEN
      RAISE EXCEPTION 'PROVIDER_ORDER_MISMATCH' USING ERRCODE='22023';
    END IF;
    -- Prepared/submitted may receive their first acknowledgement. An unknown
    -- submission with no identity requires a separate qualified adoption contract.
    IF v_row.state='unknown' AND v_order_id IS NULL AND NULLIF(p_receipt->>'providerOrderId','') IS NOT NULL THEN
      RAISE EXCEPTION 'UNKNOWN_ORDER_ADOPTION_NOT_AUTHORIZED' USING ERRCODE='55000';
    END IF;
    IF v_row.provider='metaapi' AND v_position_id IS NOT NULL AND
        p_receipt->>'providerPositionId' IS DISTINCT FROM v_position_id THEN
      RAISE EXCEPTION 'PROVIDER_POSITION_MISMATCH' USING ERRCODE='22023';
    END IF;
    IF p_receipt ? 'filledQuantity' AND (p_receipt->>'filledQuantity')::numeric>0 THEN
      IF NULLIF(p_receipt->>'providerOrderId','') IS NULL THEN
        RAISE EXCEPTION 'PROVIDER_ORDER_REQUIRED_FOR_FILL' USING ERRCODE='22023';
      END IF;
      IF v_row.provider='metaapi' AND (jsonb_typeof(p_receipt->'providerPositionId') IS DISTINCT FROM 'string'
          OR NULLIF(p_receipt->>'providerPositionId','') IS NULL) THEN
        RAISE EXCEPTION 'METAAPI_POSITION_REQUIRED_FOR_FILL' USING ERRCODE='22023';
      END IF;
      IF v_row.provider='metaapi' AND v_row.intent->>'operation'='close' AND
          p_receipt->>'providerPositionId' IS DISTINCT FROM v_row.intent->>'providerPositionId' THEN
        RAISE EXCEPTION 'METAAPI_CLOSE_POSITION_MISMATCH' USING ERRCODE='22023';
      END IF;
    END IF;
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

CREATE OR REPLACE FUNCTION midas.apply_live_execution_fill(p_durable_key text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,midas AS $$
DECLARE v_intent midas.live_execution_intents%ROWTYPE; v_position midas.live_positions%ROWTYPE;
  v_total_qty numeric; v_total_notional numeric; v_total_fees numeric; v_requested_qty numeric;
  v_delta_qty numeric; v_delta_notional numeric; v_delta_price numeric; v_delta_fees numeric;
  v_signed numeric; v_operation text; v_day date; v_new_qty numeric; v_realized numeric := 0;
BEGIN
  SELECT * INTO v_intent FROM midas.live_execution_intents WHERE durable_key=p_durable_key FOR UPDATE;
  IF NOT FOUND OR v_intent.receipt IS NULL OR NOT (v_intent.receipt ? 'filledQuantity') THEN RETURN false; END IF;
  IF v_intent.intent ? 'operation' AND (jsonb_typeof(v_intent.intent->'operation') IS DISTINCT FROM 'string'
      OR v_intent.intent->>'operation' NOT IN ('open','close')) THEN
    RAISE EXCEPTION 'UNSUPPORTED_LIVE_OPERATION' USING ERRCODE='22023';
  END IF;
  IF jsonb_typeof(v_intent.receipt->'filledQuantity') IS DISTINCT FROM 'number'
      OR (v_intent.receipt ? 'averagePrice' AND jsonb_typeof(v_intent.receipt->'averagePrice') IS DISTINCT FROM 'number')
      OR (v_intent.receipt ? 'fees' AND jsonb_typeof(v_intent.receipt->'fees') IS DISTINCT FROM 'number') THEN
    RAISE EXCEPTION 'INVALID_PROVIDER_NUMERIC_FIELD' USING ERRCODE='22023';
  END IF;
  v_total_qty := (v_intent.receipt->>'filledQuantity')::numeric;
  v_requested_qty := (v_intent.intent->>'quantity')::numeric;
  IF v_total_qty=0 THEN RETURN false; END IF;
  IF v_total_qty<0 OR v_requested_qty<=0 OR v_total_qty>v_requested_qty OR
     NOT (v_intent.receipt ? 'averagePrice') OR (v_intent.receipt->>'averagePrice')::numeric<=0 THEN
    RAISE EXCEPTION 'invalid cumulative fill' USING ERRCODE='22023';
  END IF;
  IF v_intent.provider='metaapi' AND (jsonb_typeof(v_intent.receipt->'providerPositionId') IS DISTINCT FROM 'string'
      OR NULLIF(v_intent.receipt->>'providerPositionId','') IS NULL) THEN
    RAISE EXCEPTION 'METAAPI_POSITION_REQUIRED_FOR_FILL' USING ERRCODE='22023';
  END IF;
  v_total_notional := v_total_qty*(v_intent.receipt->>'averagePrice')::numeric;
  v_total_fees := COALESCE((v_intent.receipt->>'fees')::numeric,0);
  IF v_total_fees<0 OR v_total_qty<v_intent.applied_filled_quantity OR
     v_total_notional<v_intent.applied_fill_notional OR v_total_fees<v_intent.applied_fees THEN
    RAISE EXCEPTION 'cumulative fill regressed' USING ERRCODE='22023';
  END IF;
  v_delta_qty := v_total_qty-v_intent.applied_filled_quantity;
  v_delta_notional := v_total_notional-v_intent.applied_fill_notional;
  v_delta_fees := v_total_fees-v_intent.applied_fees;
  IF v_delta_qty=0 AND v_delta_fees=0 THEN RETURN false; END IF;
  IF v_delta_qty=0 AND v_delta_notional<>0 THEN
    RAISE EXCEPTION 'fill notional changed without quantity' USING ERRCODE='22023';
  END IF;
  v_operation := COALESCE(v_intent.intent->>'operation','open');
  v_day := (now() AT TIME ZONE 'UTC')::date;
  IF v_delta_qty>0 THEN
    v_delta_price := v_delta_notional/v_delta_qty;
    v_signed := CASE WHEN v_intent.intent->>'side'='buy' THEN v_delta_qty ELSE -v_delta_qty END;
    SELECT * INTO v_position FROM midas.live_positions WHERE user_id=v_intent.user_id AND provider=v_intent.provider
      AND symbol=v_intent.intent->>'symbol' FOR UPDATE;
    IF v_intent.provider='metaapi' THEN
      IF v_operation='open' THEN
        -- Subsequent deltas of this same intent may extend only its own ticket.
        IF FOUND AND (v_intent.applied_filled_quantity=0 OR
            v_position.provider_position_id IS DISTINCT FROM v_intent.receipt->>'providerPositionId') THEN
          RAISE EXCEPTION 'METAAPI_POSITION_ALREADY_EXISTS' USING ERRCODE='55000';
        END IF;
        IF NOT FOUND AND v_intent.applied_filled_quantity>0 THEN
          RAISE EXCEPTION 'METAAPI_PARTIAL_POSITION_MISSING' USING ERRCODE='55000';
        END IF;
      ELSIF NOT FOUND OR NULLIF(v_intent.intent->>'providerPositionId','') IS NULL OR
          v_position.provider_position_id IS DISTINCT FROM v_intent.intent->>'providerPositionId' OR
          v_intent.receipt->>'providerPositionId' IS DISTINCT FROM v_position.provider_position_id THEN
        RAISE EXCEPTION 'METAAPI_CLOSE_POSITION_MISMATCH' USING ERRCODE='55000';
      END IF;
    END IF;
    IF v_operation='open' THEN
      IF FOUND AND sign(v_position.signed_quantity)<>sign(v_signed) THEN
        RAISE EXCEPTION 'opposite open requires explicit close' USING ERRCODE='22023';
      END IF;
      IF FOUND THEN
        v_new_qty := v_position.signed_quantity+v_signed;
        UPDATE midas.live_positions SET
          average_entry=(abs(signed_quantity)*average_entry+v_delta_qty*v_delta_price)/abs(v_new_qty),
          signed_quantity=v_new_qty,fees_today=CASE WHEN pnl_day=v_day THEN fees_today ELSE 0 END+v_delta_fees,
          realized_pnl_today=CASE WHEN pnl_day=v_day THEN realized_pnl_today ELSE 0 END,pnl_day=v_day,
          provider_position_id=COALESCE(v_intent.receipt->>'providerPositionId',v_intent.receipt->>'providerOrderId',provider_position_id),updated_at=now()
        WHERE user_id=v_intent.user_id AND provider=v_intent.provider AND symbol=v_intent.intent->>'symbol';
      ELSE
        INSERT INTO midas.live_positions(user_id,provider,symbol,signed_quantity,average_entry,provider_position_id,fees_today,pnl_day)
        VALUES(v_intent.user_id,v_intent.provider,v_intent.intent->>'symbol',v_signed,v_delta_price,
          COALESCE(v_intent.receipt->>'providerPositionId',v_intent.receipt->>'providerOrderId'),v_delta_fees,v_day);
      END IF;
    ELSE
      IF NOT FOUND OR sign(v_position.signed_quantity)=sign(v_signed) OR v_delta_qty>abs(v_position.signed_quantity) THEN
        RAISE EXCEPTION 'close exceeds owned position' USING ERRCODE='22023';
      END IF;
      v_realized := CASE WHEN v_position.signed_quantity>0 THEN (v_delta_price-v_position.average_entry)*v_delta_qty
        ELSE (v_position.average_entry-v_delta_price)*v_delta_qty END;
      v_new_qty := v_position.signed_quantity+v_signed;
      IF v_new_qty=0 THEN
        DELETE FROM midas.live_positions WHERE user_id=v_intent.user_id AND provider=v_intent.provider
          AND symbol=v_intent.intent->>'symbol';
      ELSE
        UPDATE midas.live_positions SET signed_quantity=v_new_qty,
          realized_pnl_today=CASE WHEN pnl_day=v_day THEN realized_pnl_today ELSE 0 END+v_realized,
          fees_today=CASE WHEN pnl_day=v_day THEN fees_today ELSE 0 END+v_delta_fees,pnl_day=v_day,updated_at=now()
        WHERE user_id=v_intent.user_id AND provider=v_intent.provider AND symbol=v_intent.intent->>'symbol';
      END IF;
    END IF;
  END IF;
  INSERT INTO midas.live_daily_risk(user_id,provider,risk_day,realized_pnl,fees)
  VALUES(v_intent.user_id,v_intent.provider,v_day,v_realized,v_delta_fees)
  ON CONFLICT(user_id,provider,risk_day) DO UPDATE SET
    realized_pnl=midas.live_daily_risk.realized_pnl+excluded.realized_pnl,
    fees=midas.live_daily_risk.fees+excluded.fees,updated_at=now();
  UPDATE midas.live_execution_intents SET applied_filled_quantity=v_total_qty,
    applied_fill_notional=v_total_notional,applied_fees=v_total_fees,
    fill_applied=(v_total_qty=v_requested_qty),updated_at=now() WHERE durable_key=p_durable_key;
  RETURN true;
END $$;

-- Internal accounting remains callable only through the security-definer journal.
REVOKE ALL ON FUNCTION midas.prepare_live_execution_intent_guarded(text,uuid,text,uuid,text,jsonb,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION midas.prepare_live_execution_intent_guarded(text,uuid,text,uuid,text,jsonb,text) TO service_role;
REVOKE ALL ON FUNCTION midas.mark_live_execution_intent(text,text,jsonb,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION midas.mark_live_execution_intent(text,text,jsonb,text) TO service_role;
REVOKE ALL ON FUNCTION midas.apply_live_execution_fill(text) FROM PUBLIC,anon,authenticated,service_role;
NOTIFY pgrst, 'reload schema';
