-- ISOLATED EMPTY-SCHEMA rollback ONLY. Application rollback must stay disarmed
-- and preserve all fences/reservations/evidence. Never rearm an old image.
BEGIN;
LOCK TABLE midas.capital_opening_accounts,midas.capital_opening_portfolios,midas.capital_opening_intent_evidence,
  midas.capital_opening_reservations,midas.capital_opening_consumptions,
  midas.capital_opening_fill_evidence,midas.capital_opening_fill_receipts IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM midas.capital_opening_portfolios)
    OR EXISTS(SELECT 1 FROM midas.capital_opening_accounts)
    OR EXISTS(SELECT 1 FROM midas.capital_opening_intent_evidence)
    OR EXISTS(SELECT 1 FROM midas.capital_opening_reservations)
    OR EXISTS(SELECT 1 FROM midas.capital_opening_consumptions)
    OR EXISTS(SELECT 1 FROM midas.capital_opening_fill_evidence)
    OR EXISTS(SELECT 1 FROM midas.capital_opening_fill_receipts) THEN
    RAISE EXCEPTION 'OPENING_ROLLBACK_DEPENDENT_DATA_REFUSED' USING ERRCODE='55000';
  END IF;
END $$;
DROP FUNCTION midas.reserve_capital_opening(uuid,uuid,jsonb,text);
DROP FUNCTION midas.consume_capital_opening(uuid,uuid,uuid,text,bigint,uuid);
DROP FUNCTION midas.reconcile_capital_opening(uuid,uuid,text);
DROP FUNCTION midas.capital_opening_check(uuid,uuid,bigint);
DROP TABLE midas.capital_opening_fill_receipts;
DROP TABLE midas.capital_opening_fill_evidence;
DROP TABLE midas.capital_opening_consumptions;
DROP TABLE midas.capital_opening_reservations;
DROP TABLE midas.capital_opening_intent_evidence;
DROP TABLE midas.capital_opening_accounts;
DROP FUNCTION midas.capital_opening_touch_portfolio();
DROP FUNCTION midas.capital_opening_release_superseded();
DROP FUNCTION midas.capital_opening_lock_portfolio(uuid);
DROP FUNCTION midas.capital_opening_available(midas.capital_opening_portfolios);
DROP TABLE midas.capital_opening_portfolios;
DROP FUNCTION midas.capital_opening_portfolio_guard();
DROP FUNCTION midas.capital_opening_immutable();
DROP FUNCTION midas.capital_opening_account_guard();
DROP FUNCTION midas.capital_opening_reservation_guard();
DROP DOMAIN midas.opening_nonnegative;
-- No CASCADE, historical tables/functions/ACL untouched; compare schema/ACL in QA.
COMMIT;
