-- T09: server-owned validation/version/time/status, not a change to legal terms.
-- All existing application writes use getLegalServiceClient after authentication.
-- Do not apply on a shared environment without the database owner's review.
BEGIN;

REVOKE INSERT, UPDATE, DELETE ON midas.legal_acceptances,
  midas.cookie_consents, midas.account_deletion_requests FROM PUBLIC, anon, authenticated;

-- RLS owner-select policies remain in force; service_role writes are unchanged.
GRANT SELECT ON midas.legal_acceptances, midas.cookie_consents,
  midas.account_deletion_requests TO authenticated;

-- Preserve the existing 30-day policy; an executing/completed deletion cannot
-- be reset by a new request racing the cron. No existing request is rewritten.
CREATE OR REPLACE FUNCTION midas.schedule_account_deletion(p_user_id uuid, p_reason text DEFAULT NULL)
RETURNS timestamptz LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog
AS $$
DECLARE v_scheduled timestamptz;
BEGIN
  IF p_user_id IS NULL OR length(p_reason) > 500 THEN
    RAISE EXCEPTION 'Invalid deletion request' USING ERRCODE = '22023';
  END IF;
  INSERT INTO midas.account_deletion_requests(user_id, scheduled_for, reason, status)
    VALUES(p_user_id, now() + interval '30 days', p_reason, 'scheduled')
  ON CONFLICT(user_id) DO UPDATE SET scheduled_for = EXCLUDED.scheduled_for,
    reason = EXCLUDED.reason, status = 'scheduled', cancelled_at = NULL, completed_at = NULL
  WHERE midas.account_deletion_requests.status IN ('scheduled', 'cancelled')
  RETURNING scheduled_for INTO v_scheduled;
  RETURN v_scheduled;
END;
$$;
REVOKE ALL ON FUNCTION midas.schedule_account_deletion(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION midas.schedule_account_deletion(uuid, text) TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
