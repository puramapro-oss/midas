BEGIN;

-- One immutable acknowledgement per consumption of the existing risk ledger.
CREATE TABLE midas.capital_opening_broker_references (
  reservation_id uuid PRIMARY KEY REFERENCES midas.capital_opening_consumptions(reservation_id) ON DELETE RESTRICT,
  account_id uuid NOT NULL REFERENCES midas.capital_opening_accounts(id) ON DELETE RESTRICT,
  broker_reference text NOT NULL CHECK (broker_reference COLLATE "C" ~ '^[A-Za-z0-9_-]{1,128}$'),
  acknowledged_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (account_id, broker_reference)
);

ALTER TABLE midas.capital_opening_broker_references ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON midas.capital_opening_broker_references FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER capital_opening_reference_immutable
  BEFORE UPDATE OR DELETE ON midas.capital_opening_broker_references
  FOR EACH ROW EXECUTE FUNCTION midas.capital_opening_immutable();
CREATE TRIGGER capital_opening_reference_no_truncate
  BEFORE TRUNCATE ON midas.capital_opening_broker_references
  FOR EACH STATEMENT EXECUTE FUNCTION midas.capital_opening_immutable();

CREATE FUNCTION midas.bind_capital_broker_reference(
  p_owner uuid, p_account uuid, p_reservation uuid, p_fingerprint text,
  p_dispatch_fence uuid, p_reference text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
SET synchronous_commit = 'on'
AS $$
DECLARE
  stored_reference text;
BEGIN
  IF p_reference IS NULL OR p_reference COLLATE "C" !~ '^[A-Za-z0-9_-]{1,128}$' THEN
    RAISE EXCEPTION 'CAPITAL_BROKER_REFERENCE_INVALID' USING ERRCODE = '22023';
  END IF;

  -- Serialize writers for the same winning consumption. A reference records
  -- the acknowledgement only and cannot release risk or grant a new dispatch.
  PERFORM 1
    FROM midas.capital_opening_consumptions c
    JOIN midas.capital_opening_reservations r ON r.id = c.reservation_id
    JOIN midas.capital_opening_accounts a ON a.id = r.account_id
    WHERE a.owner_id = p_owner AND a.id = p_account AND r.id = p_reservation
      AND c.fingerprint = p_fingerprint AND r.fingerprint = p_fingerprint
      AND c.dispatch_fence = p_dispatch_fence AND r.dispatch_fence = p_dispatch_fence
    FOR NO KEY UPDATE OF c;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'CAPITAL_BROKER_CONSUMPTION_NOT_BOUND' USING ERRCODE = '55000';
  END IF;

  INSERT INTO midas.capital_opening_broker_references (reservation_id, account_id, broker_reference)
    VALUES (p_reservation, p_account, p_reference)
    ON CONFLICT DO NOTHING;

  SELECT b.broker_reference INTO stored_reference
    FROM midas.capital_opening_broker_references b
    WHERE b.reservation_id = p_reservation AND b.account_id = p_account;
  IF stored_reference IS DISTINCT FROM p_reference THEN
    RAISE EXCEPTION 'CAPITAL_BROKER_REFERENCE_CONFLICT' USING ERRCODE = '55000';
  END IF;

  RETURN jsonb_build_object('reservationId', p_reservation, 'fingerprint', p_fingerprint,
    'reference', stored_reference, 'transactionId', txid_current()::text);
END;
$$;

CREATE FUNCTION midas.read_capital_broker_reference(
  p_owner uuid, p_account uuid, p_reservation uuid, p_fingerprint text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  stored_reference text;
BEGIN
  SELECT b.broker_reference INTO stored_reference
    FROM midas.capital_opening_broker_references b
    JOIN midas.capital_opening_consumptions c ON c.reservation_id = b.reservation_id
    JOIN midas.capital_opening_reservations r ON r.id = c.reservation_id AND r.account_id = b.account_id
    JOIN midas.capital_opening_accounts a ON a.id = r.account_id
    WHERE a.owner_id = p_owner AND a.id = p_account AND r.id = p_reservation
      AND c.fingerprint = p_fingerprint AND r.fingerprint = p_fingerprint;

  RETURN jsonb_build_object('reservationId', p_reservation, 'fingerprint', p_fingerprint,
    'reference', stored_reference, 'transactionId', txid_current()::text);
END;
$$;

-- Grant only to the independently provisioned and scoped MIDAS login.
REVOKE ALL ON FUNCTION midas.bind_capital_broker_reference(uuid, uuid, uuid, text, uuid, text),
  midas.read_capital_broker_reference(uuid, uuid, uuid, text) FROM PUBLIC, anon, authenticated, service_role;

COMMIT;
