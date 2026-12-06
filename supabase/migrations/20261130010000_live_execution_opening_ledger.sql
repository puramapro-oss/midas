-- INERT CANDIDATE. No activation, provider wiring or financial authorization.
-- Account/policy/snapshot/fill producers are NOT implemented by this migration.
-- Only their future authenticated, reviewed server implementation may populate
-- producer tables as database owner. No browser/service/Jev generic table grant.
-- Independent of the future 20261130020000 identity migration and CANCEL tables.
BEGIN;

CREATE DOMAIN midas.opening_nonnegative AS numeric
  CHECK (VALUE >= 0 AND VALUE::text NOT IN ('NaN','Infinity','-Infinity'));

-- Canonical budget provisioned by the trusted snapshot producer. MIDAS and Jev
-- share this same portfolio id. Client requests never select a portfolio.
CREATE TABLE midas.capital_opening_portfolios (
  id uuid PRIMARY KEY,
  environment text NOT NULL CHECK (environment IN ('demo','live')),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  currency_digits integer NOT NULL CHECK (currency_digits BETWEEN 0 AND 8),
  snapshot_evidence text NOT NULL CHECK (length(snapshot_evidence) BETWEEN 1 AND 512),
  snapshot_revision bigint NOT NULL CHECK (snapshot_revision > 0),
  lock_revision bigint NOT NULL DEFAULT 1 CHECK (lock_revision > 0),
  utc_day date NOT NULL,
  observed_at timestamptz NOT NULL,
  valid_until timestamptz NOT NULL CHECK (valid_until > observed_at),
  current_net_credit midas.opening_nonnegative NOT NULL,
  midnight_net_credit midas.opening_nonnegative NOT NULL,
  adjusted_daily_loss midas.opening_nonnegative NOT NULL,
  broker_exposure midas.opening_nonnegative NOT NULL,
  all_authors_complete boolean NOT NULL CHECK (all_authors_complete),
  costs_bounded boolean NOT NULL CHECK (costs_bounded),
  blocked boolean NOT NULL DEFAULT true,
  UNIQUE(id,environment,currency,currency_digits)
);

CREATE TABLE midas.capital_opening_accounts (
  id uuid PRIMARY KEY,
  portfolio_id uuid NOT NULL,
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  provider text NOT NULL CHECK (provider='capital'),
  environment text NOT NULL CHECK (environment IN ('demo','live')),
  physical_account_id text NOT NULL CHECK (length(physical_account_id) BETWEEN 1 AND 128),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  currency_digits integer NOT NULL CHECK (currency_digits BETWEEN 0 AND 8),
  identity_evidence text NOT NULL CHECK (length(identity_evidence) BETWEEN 1 AND 512),
  policy_evidence text NOT NULL CHECK (length(policy_evidence) BETWEEN 1 AND 512),
  snapshot_evidence text NOT NULL CHECK (length(snapshot_evidence) BETWEEN 1 AND 512),
  policy_revision text NOT NULL CHECK (length(policy_revision) BETWEEN 1 AND 128),
  snapshot_revision bigint NOT NULL CHECK (snapshot_revision > 0),
  risk_revision bigint NOT NULL DEFAULT 1 CHECK (risk_revision > 0),
  fence uuid NOT NULL,
  utc_day date NOT NULL,
  observed_at timestamptz NOT NULL,
  valid_until timestamptz NOT NULL CHECK (valid_until > observed_at),
  current_net_credit midas.opening_nonnegative NOT NULL,
  midnight_net_credit midas.opening_nonnegative NOT NULL,
  adjusted_daily_loss midas.opening_nonnegative NOT NULL,
  -- All existing positions/orders, all authors, including uncertain effects.
  -- May overlap this ledger: conservative double counting is permitted. An
  -- unproved partition/subtraction of broker exposure is NOT permitted.
  broker_exposure midas.opening_nonnegative NOT NULL,
  all_authors_complete boolean NOT NULL CHECK (all_authors_complete),
  costs_bounded boolean NOT NULL CHECK (costs_bounded),
  aliases_resolved boolean NOT NULL CHECK (aliases_resolved),
  blocked boolean NOT NULL DEFAULT true,
  UNIQUE(provider,environment,physical_account_id),
  FOREIGN KEY(portfolio_id,environment,currency,currency_digits)
    REFERENCES midas.capital_opening_portfolios(id,environment,currency,currency_digits) ON DELETE RESTRICT
);
CREATE INDEX capital_opening_accounts_portfolio_idx ON midas.capital_opening_accounts(portfolio_id);

-- Authenticated sizing/stop/cost producer, not a client-supplied verified flag.
-- Fingerprint binds the complete canonical request, including proven net loss.
CREATE TABLE midas.capital_opening_intent_evidence (
  account_id uuid NOT NULL REFERENCES midas.capital_opening_accounts(id) ON DELETE RESTRICT,
  decision_id text NOT NULL,
  fingerprint text NOT NULL CHECK (fingerprint ~ '^[a-f0-9]{64}$'),
  cost_evidence_ref text NOT NULL CHECK (length(cost_evidence_ref) BETWEEN 1 AND 512),
  evidence_ref text NOT NULL CHECK (length(evidence_ref) BETWEEN 1 AND 512),
  observed_at timestamptz NOT NULL,
  valid_until timestamptz NOT NULL CHECK (valid_until>observed_at),
  PRIMARY KEY(account_id,decision_id)
);

CREATE TABLE midas.capital_opening_reservations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES midas.capital_opening_accounts(id) ON DELETE RESTRICT,
  decision_id text NOT NULL CHECK (length(decision_id) BETWEEN 8 AND 128),
  intent_id text NOT NULL CHECK (length(intent_id) BETWEEN 8 AND 128),
  idempotency_key text NOT NULL CHECK (length(idempotency_key) BETWEEN 8 AND 128),
  operation text NOT NULL CHECK (operation IN ('openPosition','placeWorkingOrder')),
  target text NOT NULL CHECK (length(target) BETWEEN 1 AND 256),
  quantity numeric NOT NULL CHECK (quantity > 0 AND quantity::text NOT IN ('NaN','Infinity','-Infinity')),
  initial_risk midas.opening_nonnegative NOT NULL CHECK (initial_risk > 0),
  reserved_risk midas.opening_nonnegative NOT NULL,
  exposure_risk midas.opening_nonnegative NOT NULL DEFAULT 0,
  cumulative_quantity midas.opening_nonnegative NOT NULL DEFAULT 0,
  fill_revision bigint NOT NULL DEFAULT 0,
  fingerprint text NOT NULL CHECK (fingerprint ~ '^[a-f0-9]{64}$'),
  request jsonb NOT NULL,
  snapshot_revision bigint NOT NULL,
  policy_revision text NOT NULL,
  account_fence uuid NOT NULL,
  dispatch_fence uuid NOT NULL DEFAULT gen_random_uuid(),
  state text NOT NULL DEFAULT 'reserved' CHECK (state IN ('reserved','unknown','reconciled','closed')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  released_on_snapshot bigint CHECK (released_on_snapshot > snapshot_revision),
  UNIQUE(account_id,decision_id), UNIQUE(account_id,intent_id),
  UNIQUE(account_id,idempotency_key), UNIQUE(dispatch_fence),
  CHECK (cumulative_quantity <= quantity),
  CHECK (state <> 'closed' OR reserved_risk+exposure_risk=0)
);
CREATE INDEX capital_opening_outstanding_idx
  ON midas.capital_opening_reservations(account_id,snapshot_revision) WHERE state<>'closed';

-- A reservation/fence is NOT an emission right. This immutable CAS receipt is
-- inserted once by consume, committed before a future transport may proceed.
CREATE TABLE midas.capital_opening_consumptions (
  reservation_id uuid PRIMARY KEY REFERENCES midas.capital_opening_reservations(id) ON DELETE RESTRICT,
  dispatch_fence uuid NOT NULL UNIQUE,
  fingerprint text NOT NULL,
  consumed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  transaction_id text NOT NULL
);

-- Producer-owned staging, never caller assertions. A closed proof MUST certify
-- no remaining order/position risk AND that current snapshot daily loss covers
-- its realized result. Filling these fields without authenticated evidence is
-- forbidden; no producer/writer implementation or table grant is supplied here.
CREATE TABLE midas.capital_opening_fill_evidence (
  account_id uuid NOT NULL REFERENCES midas.capital_opening_accounts(id) ON DELETE RESTRICT,
  event_id text NOT NULL CHECK (length(event_id) BETWEEN 1 AND 256),
  reservation_id uuid NOT NULL REFERENCES midas.capital_opening_reservations(id) ON DELETE RESTRICT,
  snapshot_revision bigint NOT NULL CHECK (snapshot_revision > 0),
  event_revision bigint NOT NULL CHECK (event_revision > 0),
  cumulative_quantity midas.opening_nonnegative NOT NULL,
  exposure_risk midas.opening_nonnegative NOT NULL,
  definitive_closed boolean NOT NULL DEFAULT false,
  evidence_ref text NOT NULL CHECK (length(evidence_ref) BETWEEN 1 AND 512),
  PRIMARY KEY(account_id,event_id), UNIQUE(reservation_id,event_revision)
);
CREATE TABLE midas.capital_opening_fill_receipts (
  account_id uuid NOT NULL,
  event_id text NOT NULL,
  reservation_id uuid NOT NULL REFERENCES midas.capital_opening_reservations(id) ON DELETE RESTRICT,
  outcome text NOT NULL CHECK (outcome IN ('applied','held','stale')),
  applied_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(account_id,event_id),
  FOREIGN KEY(account_id,event_id) REFERENCES midas.capital_opening_fill_evidence(account_id,event_id) ON DELETE RESTRICT
);

CREATE FUNCTION midas.capital_opening_immutable() RETURNS trigger LANGUAGE plpgsql
  SET search_path=pg_catalog,midas AS $$
BEGIN RAISE EXCEPTION 'OPENING_RECEIPT_IMMUTABLE' USING ERRCODE='55000'; END $$;
CREATE TRIGGER capital_opening_consume_immutable BEFORE UPDATE OR DELETE ON midas.capital_opening_consumptions
  FOR EACH ROW EXECUTE FUNCTION midas.capital_opening_immutable();
CREATE TRIGGER capital_opening_consume_no_truncate BEFORE TRUNCATE ON midas.capital_opening_consumptions
  FOR EACH STATEMENT EXECUTE FUNCTION midas.capital_opening_immutable();
CREATE TRIGGER capital_opening_evidence_immutable BEFORE UPDATE OR DELETE ON midas.capital_opening_fill_evidence
  FOR EACH ROW EXECUTE FUNCTION midas.capital_opening_immutable();
CREATE TRIGGER capital_opening_evidence_no_truncate BEFORE TRUNCATE ON midas.capital_opening_fill_evidence
  FOR EACH STATEMENT EXECUTE FUNCTION midas.capital_opening_immutable();
CREATE TRIGGER capital_opening_receipt_immutable BEFORE UPDATE OR DELETE ON midas.capital_opening_fill_receipts
  FOR EACH ROW EXECUTE FUNCTION midas.capital_opening_immutable();
CREATE TRIGGER capital_opening_receipt_no_truncate BEFORE TRUNCATE ON midas.capital_opening_fill_receipts
  FOR EACH STATEMENT EXECUTE FUNCTION midas.capital_opening_immutable();
CREATE TRIGGER capital_opening_intent_evidence_immutable BEFORE UPDATE OR DELETE ON midas.capital_opening_intent_evidence
  FOR EACH ROW EXECUTE FUNCTION midas.capital_opening_immutable();
CREATE TRIGGER capital_opening_intent_evidence_no_truncate BEFORE TRUNCATE ON midas.capital_opening_intent_evidence
  FOR EACH STATEMENT EXECUTE FUNCTION midas.capital_opening_immutable();

CREATE FUNCTION midas.capital_opening_reservation_guard() RETURNS trigger LANGUAGE plpgsql
  SET search_path=pg_catalog,midas AS $$
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'OPENING_RESERVATION_PERMANENT'; END IF;
  IF (NEW.id,NEW.account_id,NEW.decision_id,NEW.intent_id,NEW.idempotency_key,NEW.operation,NEW.target,
      NEW.quantity,NEW.initial_risk,NEW.fingerprint,NEW.request,NEW.snapshot_revision,NEW.policy_revision,
      NEW.account_fence,NEW.dispatch_fence,NEW.created_at)
    IS DISTINCT FROM
     (OLD.id,OLD.account_id,OLD.decision_id,OLD.intent_id,OLD.idempotency_key,OLD.operation,OLD.target,
      OLD.quantity,OLD.initial_risk,OLD.fingerprint,OLD.request,OLD.snapshot_revision,OLD.policy_revision,
      OLD.account_fence,OLD.dispatch_fence,OLD.created_at)
    OR (NEW.released_on_snapshot IS NOT NULL AND (OLD.state<>'reserved' OR NEW.state<>'closed'
      OR NEW.cumulative_quantity<>0 OR NEW.fill_revision<>0
      OR NOT EXISTS(SELECT 1 FROM midas.capital_opening_accounts a
        WHERE a.id=OLD.account_id AND a.snapshot_revision=NEW.released_on_snapshot)
      OR EXISTS(SELECT 1 FROM midas.capital_opening_consumptions c WHERE c.reservation_id=OLD.id)))
    OR (OLD.state='reserved' AND NEW.state='closed' AND NEW.released_on_snapshot IS NULL)
    OR OLD.state='closed' OR (OLD.state<>'reserved' AND NEW.state='reserved')
    OR NEW.cumulative_quantity<OLD.cumulative_quantity OR NEW.fill_revision<OLD.fill_revision
    OR (NEW.state<>'closed' AND NEW.reserved_risk+NEW.exposure_risk<OLD.reserved_risk+OLD.exposure_risk) THEN
    RAISE EXCEPTION 'OPENING_RESERVATION_BINDING_OR_COVERAGE' USING ERRCODE='55000';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER capital_opening_reservation_guard BEFORE UPDATE OR DELETE ON midas.capital_opening_reservations
  FOR EACH ROW EXECUTE FUNCTION midas.capital_opening_reservation_guard();
CREATE TRIGGER capital_opening_reservation_no_truncate BEFORE TRUNCATE ON midas.capital_opening_reservations
  FOR EACH STATEMENT EXECUTE FUNCTION midas.capital_opening_immutable();

-- Every snapshot update shares the account -> portfolio -> reservation lock order.
-- Producers must never reset risk revision, change physical identity, or publish
-- an older snapshot. They must include ALL authors, not just their own client.
CREATE FUNCTION midas.capital_opening_account_guard() RETURNS trigger LANGUAGE plpgsql
  SET search_path=pg_catalog,midas AS $$
BEGIN
  IF (NEW.id,NEW.portfolio_id,NEW.owner_id,NEW.provider,NEW.environment,NEW.physical_account_id,NEW.currency,NEW.currency_digits)
      IS DISTINCT FROM (OLD.id,OLD.portfolio_id,OLD.owner_id,OLD.provider,OLD.environment,OLD.physical_account_id,OLD.currency,OLD.currency_digits)
      OR NEW.risk_revision <> OLD.risk_revision+1 OR NEW.snapshot_revision < OLD.snapshot_revision THEN
    RAISE EXCEPTION 'OPENING_ACCOUNT_REVISION_OR_IDENTITY' USING ERRCODE='55000';
  END IF;
  IF NEW.snapshot_revision=OLD.snapshot_revision AND
      (NEW.policy_revision,NEW.fence,NEW.utc_day,NEW.observed_at,NEW.valid_until,NEW.current_net_credit,
       NEW.midnight_net_credit,NEW.adjusted_daily_loss,NEW.broker_exposure,NEW.identity_evidence,
       NEW.policy_evidence,NEW.snapshot_evidence)
      IS DISTINCT FROM
      (OLD.policy_revision,OLD.fence,OLD.utc_day,OLD.observed_at,OLD.valid_until,OLD.current_net_credit,
       OLD.midnight_net_credit,OLD.adjusted_daily_loss,OLD.broker_exposure,OLD.identity_evidence,
       OLD.policy_evidence,OLD.snapshot_evidence) THEN
    RAISE EXCEPTION 'OPENING_SNAPSHOT_REVISION_REQUIRED' USING ERRCODE='55000';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER capital_opening_account_guard BEFORE UPDATE ON midas.capital_opening_accounts
  FOR EACH ROW EXECUTE FUNCTION midas.capital_opening_account_guard();

CREATE FUNCTION midas.capital_opening_portfolio_guard() RETURNS trigger LANGUAGE plpgsql
  SET search_path=pg_catalog,midas AS $$
BEGIN
  IF (NEW.id,NEW.environment,NEW.currency,NEW.currency_digits)
      IS DISTINCT FROM (OLD.id,OLD.environment,OLD.currency,OLD.currency_digits)
    OR NEW.lock_revision<>OLD.lock_revision+1 OR NEW.snapshot_revision<OLD.snapshot_revision
    OR (NEW.snapshot_revision=OLD.snapshot_revision AND
      (NEW.snapshot_evidence,NEW.utc_day,NEW.observed_at,NEW.valid_until,NEW.current_net_credit,
       NEW.midnight_net_credit,NEW.adjusted_daily_loss,NEW.broker_exposure,NEW.blocked)
        IS DISTINCT FROM
      (OLD.snapshot_evidence,OLD.utc_day,OLD.observed_at,OLD.valid_until,OLD.current_net_credit,
       OLD.midnight_net_credit,OLD.adjusted_daily_loss,OLD.broker_exposure,OLD.blocked)) THEN
    RAISE EXCEPTION 'OPENING_PORTFOLIO_REVISION_OR_IDENTITY' USING ERRCODE='55000';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER capital_opening_portfolio_guard BEFORE UPDATE ON midas.capital_opening_portfolios
  FOR EACH ROW EXECUTE FUNCTION midas.capital_opening_portfolio_guard();

-- A write to the shared row after every change, including membership or
-- snapshots, forces an older REPEATABLE READ transaction to fail its row lock.
CREATE FUNCTION midas.capital_opening_touch_portfolio() RETURNS trigger LANGUAGE plpgsql
  SET search_path=pg_catalog,midas AS $$
BEGIN
  UPDATE midas.capital_opening_portfolios SET lock_revision=lock_revision+1 WHERE id=NEW.portfolio_id;
  RETURN NEW;
END $$;
CREATE TRIGGER capital_opening_touch_portfolio BEFORE INSERT OR UPDATE ON midas.capital_opening_accounts
  FOR EACH ROW EXECUTE FUNCTION midas.capital_opening_touch_portfolio();

-- The account and portfolio rows are already locked. Keep the reservation as
-- a permanent idempotency record, and never release an uncertain dispatch.
CREATE FUNCTION midas.capital_opening_release_superseded() RETURNS trigger LANGUAGE plpgsql
  SET search_path=pg_catalog,midas AS $$
BEGIN
  PERFORM set_config('synchronous_commit','on',true);
  UPDATE midas.capital_opening_reservations r
    SET reserved_risk=0, exposure_risk=0, state='closed', released_on_snapshot=NEW.snapshot_revision
    WHERE r.account_id=NEW.id AND r.state='reserved' AND r.snapshot_revision<NEW.snapshot_revision
      AND NOT EXISTS(SELECT 1 FROM midas.capital_opening_consumptions c WHERE c.reservation_id=r.id);
  RETURN NEW;
END $$;
CREATE TRIGGER capital_opening_release_superseded AFTER UPDATE ON midas.capital_opening_accounts
  FOR EACH ROW WHEN(NEW.snapshot_revision>OLD.snapshot_revision)
  EXECUTE FUNCTION midas.capital_opening_release_superseded();

CREATE FUNCTION midas.capital_opening_lock_portfolio(p_portfolio uuid)
RETURNS midas.capital_opening_portfolios LANGUAGE plpgsql SET search_path=pg_catalog,midas AS $$
DECLARE p midas.capital_opening_portfolios%ROWTYPE;
BEGIN
  SELECT * INTO STRICT p FROM midas.capital_opening_portfolios WHERE id=p_portfolio FOR NO KEY UPDATE;
  RETURN p;
END $$;

CREATE FUNCTION midas.capital_opening_available(p midas.capital_opening_portfolios)
RETURNS numeric LANGUAGE plpgsql SET search_path=pg_catalog,midas AS $$
DECLARE
  now_at timestamptz := clock_timestamp();
  day_at date := (now_at AT TIME ZONE 'UTC')::date;
  used numeric; account_loss numeric; account_exposure numeric; incomplete boolean;
BEGIN
  IF p.blocked OR p.utc_day<>day_at OR p.observed_at>now_at OR p.valid_until<=now_at
      OR p.current_net_credit<=0 OR p.midnight_net_credit<=0 THEN
    RAISE EXCEPTION 'OPENING_PORTFOLIO_UNPROVEN_OR_STALE' USING ERRCODE='55000';
  END IF;
  SELECT sum(a.adjusted_daily_loss),sum(a.broker_exposure),
    bool_or(a.blocked OR a.utc_day<>day_at OR a.observed_at>now_at OR a.valid_until<=now_at)
    INTO account_loss,account_exposure,incomplete
    FROM midas.capital_opening_accounts a WHERE a.portfolio_id=p.id;
  IF incomplete IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'OPENING_PORTFOLIO_UNPROVEN_OR_STALE' USING ERRCODE='55000';
  END IF;
  SELECT coalesce(sum(r.reserved_risk+r.exposure_risk),0) INTO used
    FROM midas.capital_opening_reservations r JOIN midas.capital_opening_accounts a ON a.id=r.account_id
    WHERE a.portfolio_id=p.id AND r.state<>'closed';
  -- Keep the stricter account observations when portfolio evidence lags.
  RETURN least(p.current_net_credit,p.midnight_net_credit)*0.01
    - greatest(p.adjusted_daily_loss,account_loss) - greatest(p.broker_exposure,account_exposure) - used;
END $$;

-- Private helper. Exact numeric arithmetic, no FX or credit subtraction guessed.
CREATE FUNCTION midas.capital_opening_check(p_account uuid,p_owner uuid,p_revision bigint)
RETURNS midas.capital_opening_accounts LANGUAGE plpgsql SET search_path=pg_catalog,midas AS $$
DECLARE a midas.capital_opening_accounts%ROWTYPE;
BEGIN
  SELECT * INTO a FROM midas.capital_opening_accounts WHERE id=p_account FOR UPDATE;
  IF NOT FOUND OR a.owner_id IS DISTINCT FROM p_owner OR a.blocked OR NOT a.all_authors_complete
      OR NOT a.costs_bounded OR NOT a.aliases_resolved OR a.risk_revision IS DISTINCT FROM p_revision
      OR a.utc_day IS DISTINCT FROM (clock_timestamp() AT TIME ZONE 'UTC')::date
      OR a.observed_at > clock_timestamp() OR a.valid_until <= clock_timestamp()
      OR a.current_net_credit <= 0 OR a.midnight_net_credit <= 0 THEN
    RAISE EXCEPTION 'OPENING_ACCOUNT_UNPROVEN_OR_STALE' USING ERRCODE='55000';
  END IF;
  RETURN a;
END $$;

CREATE FUNCTION midas.reserve_capital_opening(p_owner uuid,p_account uuid,p_request jsonb,p_fingerprint text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,midas AS $$
DECLARE
  a midas.capital_opening_accounts%ROWTYPE;
  p midas.capital_opening_portfolios%ROWTYPE;
  r midas.capital_opening_reservations%ROWTYPE;
  field text; payload text := ''; digest text; total numeric; loss numeric; qty numeric;
  fields text[] := ARRAY['version','ownerId','accountId','environment','currency','currencyDigits',
    'decisionId','intentId','idempotencyKey','operation','target','orderFingerprint','quantity','netRisk',
    'snapshotRevision','riskRevision','policyRevision','accountFence','costEvidenceRef'];
BEGIN
  IF p_request IS NULL OR jsonb_typeof(p_request)<>'object' OR p_fingerprint IS NULL
      OR p_fingerprint !~ '^[a-f0-9]{64}$' OR p_owner IS NULL OR p_account IS NULL THEN
    RAISE EXCEPTION 'OPENING_REQUEST_INVALID' USING ERRCODE='22023';
  END IF;
  FOREACH field IN ARRAY fields LOOP
    IF jsonb_typeof(p_request->field) IS DISTINCT FROM 'string' OR length(p_request->>field) NOT BETWEEN 1 AND 512 THEN
      RAISE EXCEPTION 'OPENING_REQUEST_FIELD_INVALID' USING ERRCODE='22023';
    END IF;
    payload := payload||octet_length(convert_to(p_request->>field,'UTF8'))::text||':'||(p_request->>field);
  END LOOP;
  IF (SELECT count(*) FROM jsonb_object_keys(p_request)) <> cardinality(fields)
      OR p_request->>'version'<>'opening-v1'
      OR p_request->>'ownerId' IS DISTINCT FROM p_owner::text
      OR p_request->>'accountId' IS DISTINCT FROM p_account::text
      OR p_request->>'orderFingerprint' !~ '^[a-f0-9]{64}$'
      OR p_request->>'quantity' !~ '^(0|[1-9][0-9]{0,29})(\.[0-9]{0,17}[1-9])?$'
      OR p_request->>'netRisk' !~ '^(0|[1-9][0-9]{0,29})(\.[0-9]{0,17}[1-9])?$'
      OR p_request->>'snapshotRevision' !~ '^[1-9][0-9]{0,17}$'
      OR p_request->>'riskRevision' !~ '^[1-9][0-9]{0,17}$' THEN
    RAISE EXCEPTION 'OPENING_CANONICAL_REQUEST_REQUIRED' USING ERRCODE='22023';
  END IF;
  digest := encode(sha256(convert_to(payload,'UTF8')),'hex');
  IF digest<>p_fingerprint THEN RAISE EXCEPTION 'OPENING_FINGERPRINT_MISMATCH' USING ERRCODE='22023'; END IF;
  -- Lock database-bound account, then its shared portfolio, then its reservation.
  SELECT * INTO a FROM midas.capital_opening_accounts WHERE id=p_account FOR UPDATE;
  IF NOT FOUND OR a.owner_id IS DISTINCT FROM p_owner THEN
    RAISE EXCEPTION 'OPENING_ACCOUNT_IDENTITY' USING ERRCODE='55000';
  END IF;
  p := midas.capital_opening_lock_portfolio(a.portfolio_id);
  SELECT * INTO r FROM midas.capital_opening_reservations
    WHERE account_id=p_account AND (decision_id=p_request->>'decisionId'
      OR intent_id=p_request->>'intentId' OR idempotency_key=p_request->>'idempotencyKey') FOR UPDATE;
  IF FOUND THEN
    IF r.fingerprint IS DISTINCT FROM digest OR r.request IS DISTINCT FROM p_request THEN
      RAISE EXCEPTION 'OPENING_IDEMPOTENCY_CONFLICT' USING ERRCODE='22023';
    END IF;
    RETURN jsonb_build_object('created',false,'reservationId',r.id,'fingerprint',r.fingerprint,
      'state',r.state,'riskRevision',a.risk_revision::text,'transactionId',txid_current()::text);
  END IF;
  a := midas.capital_opening_check(p_account,p_owner,(p_request->>'riskRevision')::bigint);
  IF NOT EXISTS(SELECT 1 FROM midas.capital_opening_intent_evidence e WHERE e.account_id=p_account
      AND e.decision_id=p_request->>'decisionId' AND e.fingerprint=digest
      AND e.cost_evidence_ref=p_request->>'costEvidenceRef'
      AND e.observed_at<=clock_timestamp() AND e.valid_until>clock_timestamp()) THEN
    RAISE EXCEPTION 'OPENING_AUTHENTICATED_INTENT_REQUIRED' USING ERRCODE='55000';
  END IF;
  IF a.environment IS DISTINCT FROM p_request->>'environment' OR a.currency IS DISTINCT FROM p_request->>'currency'
      OR a.currency_digits::text IS DISTINCT FROM p_request->>'currencyDigits'
      OR a.snapshot_revision::text IS DISTINCT FROM p_request->>'snapshotRevision'
      OR a.policy_revision IS DISTINCT FROM p_request->>'policyRevision'
      OR a.fence::text IS DISTINCT FROM p_request->>'accountFence' THEN
    RAISE EXCEPTION 'OPENING_SNAPSHOT_BINDING' USING ERRCODE='55000';
  END IF;
  loss := (p_request->>'netRisk')::numeric; qty := (p_request->>'quantity')::numeric;
  SELECT COALESCE(sum(reserved_risk+exposure_risk),0) INTO total
    FROM midas.capital_opening_reservations WHERE account_id=p_account;
  IF loss<=0 OR qty<=0 OR loss>least(a.current_net_credit,p.current_net_credit)*0.01
      OR loss>midas.capital_opening_available(p)
      OR a.adjusted_daily_loss+a.broker_exposure+total+loss > least(a.current_net_credit,a.midnight_net_credit)*0.01 THEN
    RAISE EXCEPTION 'OPENING_RISK_LIMIT' USING ERRCODE='55000';
  END IF;
  PERFORM set_config('synchronous_commit','on',true);
  INSERT INTO midas.capital_opening_reservations(account_id,decision_id,intent_id,idempotency_key,operation,target,
    quantity,initial_risk,reserved_risk,fingerprint,request,snapshot_revision,policy_revision,account_fence)
    VALUES(p_account,p_request->>'decisionId',p_request->>'intentId',p_request->>'idempotencyKey',
      p_request->>'operation',p_request->>'target',qty,loss,loss,digest,p_request,
      a.snapshot_revision,a.policy_revision,a.fence) RETURNING * INTO r;
  UPDATE midas.capital_opening_accounts SET risk_revision=risk_revision+1 WHERE id=p_account RETURNING * INTO a;
  RETURN jsonb_build_object('created',true,'reservationId',r.id,'fingerprint',digest,'state',r.state,
    'riskRevision',a.risk_revision::text,'transactionId',txid_current()::text);
END $$;

CREATE FUNCTION midas.consume_capital_opening(p_owner uuid,p_account uuid,p_reservation uuid,
  p_fingerprint text,p_expected_revision bigint,p_account_fence uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,midas AS $$
DECLARE a midas.capital_opening_accounts%ROWTYPE; r midas.capital_opening_reservations%ROWTYPE; total numeric;
  p midas.capital_opening_portfolios%ROWTYPE;
BEGIN
  SELECT * INTO a FROM midas.capital_opening_accounts WHERE id=p_account FOR UPDATE;
  IF NOT FOUND OR a.owner_id IS DISTINCT FROM p_owner THEN RAISE EXCEPTION 'OPENING_ACCOUNT_IDENTITY'; END IF;
  p := midas.capital_opening_lock_portfolio(a.portfolio_id);
  SELECT * INTO r FROM midas.capital_opening_reservations WHERE id=p_reservation AND account_id=p_account FOR UPDATE;
  IF NOT FOUND OR r.fingerprint IS DISTINCT FROM p_fingerprint THEN RAISE EXCEPTION 'OPENING_RESERVATION_BINDING'; END IF;
  -- Readback is never a new winner, including after a lost RPC response/restart.
  IF EXISTS(SELECT 1 FROM midas.capital_opening_consumptions WHERE reservation_id=r.id) THEN
    RETURN jsonb_build_object('winner',false,'reservationId',r.id,'fingerprint',r.fingerprint,
      'state',r.state,'transactionId',txid_current()::text);
  END IF;
  a := midas.capital_opening_check(p_account,p_owner,p_expected_revision);
  IF NOT EXISTS(SELECT 1 FROM midas.capital_opening_intent_evidence e WHERE e.account_id=p_account
      AND e.decision_id=r.decision_id AND e.fingerprint=r.fingerprint
      AND e.observed_at<=clock_timestamp() AND e.valid_until>clock_timestamp()) THEN
    RAISE EXCEPTION 'OPENING_INTENT_EVIDENCE_EXPIRED' USING ERRCODE='55000';
  END IF;
  SELECT COALESCE(sum(reserved_risk+exposure_risk),0) INTO total
    FROM midas.capital_opening_reservations WHERE account_id=p_account;
  IF r.state<>'reserved' OR a.fence IS DISTINCT FROM p_account_fence OR r.account_fence IS DISTINCT FROM a.fence
      OR r.snapshot_revision<>a.snapshot_revision OR r.policy_revision<>a.policy_revision
      OR r.initial_risk>least(a.current_net_credit,p.current_net_credit)*0.01
      OR midas.capital_opening_available(p)<0
      OR a.adjusted_daily_loss+a.broker_exposure+total>least(a.current_net_credit,a.midnight_net_credit)*0.01 THEN
    RAISE EXCEPTION 'OPENING_DISPATCH_REVALIDATION' USING ERRCODE='55000';
  END IF;
  PERFORM set_config('synchronous_commit','on',true);
  INSERT INTO midas.capital_opening_consumptions(reservation_id,dispatch_fence,fingerprint,transaction_id)
    VALUES(r.id,r.dispatch_fence,r.fingerprint,txid_current()::text);
  -- UNKNOWN before any external effect. No automatic path back to reserved.
  UPDATE midas.capital_opening_reservations SET state='unknown' WHERE id=r.id;
  UPDATE midas.capital_opening_accounts SET risk_revision=risk_revision+1 WHERE id=p_account;
  RETURN jsonb_build_object('winner',true,'reservationId',r.id,'fingerprint',r.fingerprint,
    'dispatchFence',r.dispatch_fence,'state','unknown','transactionId',txid_current()::text);
END $$;

CREATE FUNCTION midas.reconcile_capital_opening(p_owner uuid,p_account uuid,p_event_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,midas AS $$
DECLARE a midas.capital_opening_accounts%ROWTYPE; r midas.capital_opening_reservations%ROWTYPE;
  e midas.capital_opening_fill_evidence%ROWTYPE; outcome text; transfer numeric;
BEGIN
  SELECT * INTO a FROM midas.capital_opening_accounts WHERE id=p_account FOR UPDATE;
  IF NOT FOUND OR a.owner_id IS DISTINCT FROM p_owner THEN RAISE EXCEPTION 'OPENING_ACCOUNT_IDENTITY'; END IF;
  PERFORM midas.capital_opening_lock_portfolio(a.portfolio_id);
  SELECT * INTO e FROM midas.capital_opening_fill_evidence WHERE account_id=p_account AND event_id=p_event_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'OPENING_AUTHENTICATED_FILL_REQUIRED'; END IF;
  SELECT * INTO r FROM midas.capital_opening_reservations WHERE id=e.reservation_id AND account_id=p_account FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'OPENING_FILL_ACCOUNT_MISMATCH'; END IF;
  SELECT f.outcome INTO outcome FROM midas.capital_opening_fill_receipts f WHERE f.account_id=p_account AND f.event_id=p_event_id;
  IF FOUND THEN RETURN jsonb_build_object('applied',false,'outcome',outcome,'transactionId',txid_current()::text); END IF;
  IF NOT EXISTS(SELECT 1 FROM midas.capital_opening_consumptions WHERE reservation_id=r.id)
      OR e.snapshot_revision<>a.snapshot_revision OR e.event_revision<=r.fill_revision
      OR e.cumulative_quantity<r.cumulative_quantity OR r.state='closed' THEN
    outcome := 'stale'; -- no reserve/exposure release or adoption
  ELSIF e.cumulative_quantity>r.quantity OR e.exposure_risk>r.reserved_risk+r.exposure_risk OR (NOT e.definitive_closed AND
      (e.exposure_risk<r.exposure_risk OR (e.cumulative_quantity=r.cumulative_quantity AND e.exposure_risk<>r.exposure_risk))) THEN
    outcome := 'held';
    UPDATE midas.capital_opening_accounts SET blocked=true,risk_revision=risk_revision+1 WHERE id=p_account;
    -- Conflicting observations never shrink coverage; retain all old reserve.
    UPDATE midas.capital_opening_reservations SET exposure_risk=greatest(exposure_risk,e.exposure_risk),state='unknown' WHERE id=r.id;
  ELSIF e.definitive_closed THEN
    IF e.exposure_risk<>0 OR a.observed_at>clock_timestamp() OR a.valid_until<=clock_timestamp()
        OR a.utc_day<>(clock_timestamp() AT TIME ZONE 'UTC')::date THEN
      RAISE EXCEPTION 'OPENING_DEFINITIVE_CLOSE_UNPROVEN';
    END IF;
    outcome := 'applied';
    UPDATE midas.capital_opening_reservations SET reserved_risk=0,exposure_risk=0,state='closed',
      cumulative_quantity=e.cumulative_quantity,fill_revision=e.event_revision WHERE id=r.id;
    UPDATE midas.capital_opening_accounts SET risk_revision=risk_revision+1 WHERE id=p_account;
  ELSE
    outcome := 'applied';
    transfer := e.exposure_risk-r.exposure_risk;
    -- Exact monetary transfer, not quantity-ratio division/rounding. Outstanding
    -- unused coverage is retained until definitive proof, even on full fill.
    UPDATE midas.capital_opening_reservations SET reserved_risk=greatest(r.reserved_risk-transfer,0),
      exposure_risk=e.exposure_risk,cumulative_quantity=e.cumulative_quantity,fill_revision=e.event_revision,
      state='reconciled' WHERE id=r.id;
    UPDATE midas.capital_opening_accounts SET risk_revision=risk_revision+1,
      blocked=blocked OR transfer>r.reserved_risk WHERE id=p_account;
  END IF;
  PERFORM set_config('synchronous_commit','on',true);
  INSERT INTO midas.capital_opening_fill_receipts(account_id,event_id,reservation_id,outcome)
    VALUES(p_account,p_event_id,r.id,outcome);
  RETURN jsonb_build_object('applied',outcome='applied','outcome',outcome,'transactionId',txid_current()::text);
END $$;

ALTER TABLE midas.capital_opening_portfolios ENABLE ROW LEVEL SECURITY;
ALTER TABLE midas.capital_opening_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE midas.capital_opening_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE midas.capital_opening_intent_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE midas.capital_opening_consumptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE midas.capital_opening_fill_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE midas.capital_opening_fill_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE midas.capital_opening_portfolios,midas.capital_opening_accounts,midas.capital_opening_intent_evidence,midas.capital_opening_reservations,
  midas.capital_opening_consumptions,midas.capital_opening_fill_evidence,midas.capital_opening_fill_receipts
  FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION midas.capital_opening_immutable(),midas.capital_opening_account_guard(),midas.capital_opening_reservation_guard(),
  midas.capital_opening_portfolio_guard(),midas.capital_opening_touch_portfolio(),midas.capital_opening_release_superseded(),
  midas.capital_opening_lock_portfolio(uuid),midas.capital_opening_available(midas.capital_opening_portfolios),
  midas.capital_opening_check(uuid,uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION midas.reserve_capital_opening(uuid,uuid,jsonb,text),
  midas.consume_capital_opening(uuid,uuid,uuid,text,bigint,uuid),
  midas.reconcile_capital_opening(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION midas.reserve_capital_opening(uuid,uuid,jsonb,text),
  midas.consume_capital_opening(uuid,uuid,uuid,text,bigint,uuid),
  midas.reconcile_capital_opening(uuid,uuid,text) TO service_role;
-- service_role is a future server-only boundary, never a Jev/browser credential.
-- SQL transactionId/synchronous_commit are NOT proof of PostgREST commit-before-
-- response. That deployment contract and actual durability require separate QA.
COMMIT;
