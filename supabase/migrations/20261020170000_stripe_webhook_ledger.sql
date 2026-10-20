-- Durable, service-only Stripe event claims. A failed or stale claim is never
-- replayed automatically: financial side effects require manual reconciliation.
CREATE TABLE IF NOT EXISTS midas.stripe_webhook_events (
  event_id text PRIMARY KEY,
  event_type text NOT NULL,
  object_id text NOT NULL,
  payload_sha256 text NOT NULL CHECK (payload_sha256 ~ '^[0-9a-f]{64}$'),
  status text NOT NULL CHECK (status IN ('processing','completed','manual_review')),
  claim_token uuid NOT NULL,
  claimed_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  error_code text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE midas.stripe_webhook_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE midas.stripe_webhook_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE midas.stripe_webhook_events TO service_role, postgres;

CREATE OR REPLACE FUNCTION midas.claim_stripe_webhook_event(
  p_event_id text, p_event_type text, p_object_id text,
  p_payload_sha256 text, p_claim_token uuid
) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v_event midas.stripe_webhook_events%ROWTYPE;
BEGIN
  IF p_event_id IS NULL OR p_event_id = '' OR p_event_type IS NULL OR p_event_type = ''
     OR p_object_id IS NULL OR p_object_id = ''
     OR p_payload_sha256 !~ '^[0-9a-f]{64}$' OR p_claim_token IS NULL THEN
    RETURN 'conflict';
  END IF;

  INSERT INTO midas.stripe_webhook_events
    (event_id,event_type,object_id,payload_sha256,status,claim_token)
  VALUES (p_event_id,p_event_type,p_object_id,p_payload_sha256,'processing',p_claim_token)
  ON CONFLICT (event_id) DO NOTHING;
  IF FOUND THEN RETURN 'claimed'; END IF;

  SELECT * INTO v_event FROM midas.stripe_webhook_events
    WHERE event_id=p_event_id FOR UPDATE;
  IF v_event.event_type <> p_event_type OR v_event.object_id <> p_object_id
     OR v_event.payload_sha256 <> p_payload_sha256 THEN
    RETURN 'conflict';
  END IF;
  IF v_event.status = 'completed' THEN RETURN 'completed'; END IF;
  IF v_event.status = 'manual_review' THEN RETURN 'manual_review'; END IF;
  IF v_event.claimed_at < now() - interval '15 minutes' THEN
    UPDATE midas.stripe_webhook_events SET status='manual_review',
      error_code='STALE_PROCESSING', updated_at=now() WHERE event_id=p_event_id;
    RETURN 'manual_review';
  END IF;
  RETURN 'processing';
END;
$$;

CREATE OR REPLACE FUNCTION midas.complete_stripe_webhook_event(
  p_event_id text, p_claim_token uuid
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  UPDATE midas.stripe_webhook_events SET status='completed', completed_at=now(),
    error_code=NULL, updated_at=now()
  WHERE event_id=p_event_id AND claim_token=p_claim_token AND status='processing';
  RETURN FOUND;
END;
$$;

CREATE OR REPLACE FUNCTION midas.quarantine_stripe_webhook_event(
  p_event_id text, p_claim_token uuid, p_error_code text
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  UPDATE midas.stripe_webhook_events SET status='manual_review',
    error_code=left(coalesce(nullif(p_error_code,''),'HANDLER_FAILED'),80), updated_at=now()
  WHERE event_id=p_event_id AND claim_token=p_claim_token AND status='processing';
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION midas.claim_stripe_webhook_event(text,text,text,text,uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION midas.complete_stripe_webhook_event(text,uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION midas.quarantine_stripe_webhook_event(text,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION midas.claim_stripe_webhook_event(text,text,text,text,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION midas.complete_stripe_webhook_event(text,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION midas.quarantine_stripe_webhook_event(text,uuid,text) TO service_role;
