-- Durcissement SECURITY DEFINER : midas.handle_new_user() (schema.sql)
-- est SECURITY DEFINER sans SET search_path — classe CVE search_path hijack.
-- Continuation T5-BACKEND-HISTORIQUE-SECDEF-20261006 / T9-SECDEF-HANDLE-NEW-USER-BATCH.
-- Additive, 0 comportement changé.
ALTER FUNCTION midas.handle_new_user() SET search_path = midas, public;
