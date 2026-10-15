-- Every authenticated MIDAS account needs a fail-closed paper-risk profile.
-- Keep creation in the same auth.users transaction as the public profile so a
-- newly registered user can use paper trading without a privileged UI write.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name, referral_code)
  VALUES (
    NEW.id,
    NEW.raw_user_meta_data->>'full_name',
    'MIDAS-' || upper(substr(md5(random()::text), 1, 5))
  )
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.trading_settings (user_id)
  VALUES (NEW.id)
  ON CONFLICT (user_id) DO NOTHING;

  RETURN NEW;
END;
$$;

-- Idempotent repair for accounts created after trading_settings was added but
-- before the signup trigger initialized it. Column defaults remain canonical.
INSERT INTO public.trading_settings (user_id)
SELECT users.id
FROM auth.users AS users
LEFT JOIN public.trading_settings AS settings ON settings.user_id = users.id
WHERE settings.user_id IS NULL
ON CONFLICT (user_id) DO NOTHING;
