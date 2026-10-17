-- Stripe uses canceled (one l), trialing, unpaid and incomplete_expired.
-- Preserve the legacy cancelled value; no existing subscription is changed.
BEGIN;
ALTER TABLE midas.subscriptions DROP CONSTRAINT subscriptions_status_check;
ALTER TABLE midas.subscriptions ADD CONSTRAINT subscriptions_status_check CHECK (
  status IN ('active','trialing','past_due','unpaid','incomplete','incomplete_expired','paused','canceled','cancelled')
);
NOTIFY pgrst, 'reload schema';
COMMIT;
