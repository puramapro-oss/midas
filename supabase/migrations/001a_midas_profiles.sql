-- Legacy MIDAS compatibility schema required by migration 002 and the
-- explicitly schema-qualified application routes. This migration deliberately
-- contains no production seed or identity.
CREATE SCHEMA IF NOT EXISTS midas;

CREATE TABLE IF NOT EXISTS midas.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  full_name TEXT,
  avatar_url TEXT,
  role TEXT DEFAULT 'user' CHECK (role IN ('user', 'admin', 'super_admin', 'influencer')),
  plan TEXT DEFAULT 'free' CHECK (plan IN ('free', 'pro', 'ultra')),
  billing_period TEXT DEFAULT 'monthly' CHECK (billing_period IN ('monthly', 'yearly')),
  subscription_status TEXT DEFAULT 'inactive' CHECK (subscription_status IN ('active', 'inactive', 'past_due', 'cancelled')),
  stripe_customer_id TEXT,
  stripe_subscription_id TEXT,
  daily_questions_used INT DEFAULT 0,
  daily_questions_limit INT DEFAULT 5,
  daily_trades_used INT DEFAULT 0,
  referral_code TEXT UNIQUE,
  wallet_balance DECIMAL(12,2) DEFAULT 0,
  xp INT DEFAULT 0,
  level INT DEFAULT 1,
  streak INT DEFAULT 0,
  theme TEXT DEFAULT 'dark',
  paper_trading_until TIMESTAMPTZ,
  onboarding_completed BOOLEAN DEFAULT false,
  metadata JSONB DEFAULT '{}',
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_profiles_email ON midas.profiles(email);
CREATE INDEX IF NOT EXISTS idx_profiles_referral_code ON midas.profiles(referral_code);
CREATE INDEX IF NOT EXISTS idx_profiles_stripe_customer ON midas.profiles(stripe_customer_id);

CREATE OR REPLACE FUNCTION midas.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, midas
AS $$
BEGIN
  INSERT INTO midas.profiles (id, email, full_name, referral_code, paper_trading_until)
  VALUES (
    NEW.id,
    NEW.email,
    NEW.raw_user_meta_data->>'full_name',
    'MIDAS-' || substr(md5(random()::text), 1, 8),
    now() + interval '7 days'
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created_midas ON auth.users;
CREATE TRIGGER on_auth_user_created_midas
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION midas.handle_new_user();

CREATE OR REPLACE FUNCTION midas.update_profile_timestamp()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, midas
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS profiles_updated ON midas.profiles;
CREATE TRIGGER profiles_updated
  BEFORE UPDATE ON midas.profiles
  FOR EACH ROW EXECUTE FUNCTION midas.update_profile_timestamp();

CREATE OR REPLACE FUNCTION midas.protect_profile_privileged_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, midas
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND (
    NEW.role IS DISTINCT FROM OLD.role OR
    NEW.plan IS DISTINCT FROM OLD.plan OR
    NEW.billing_period IS DISTINCT FROM OLD.billing_period OR
    NEW.subscription_status IS DISTINCT FROM OLD.subscription_status OR
    NEW.stripe_customer_id IS DISTINCT FROM OLD.stripe_customer_id OR
    NEW.stripe_subscription_id IS DISTINCT FROM OLD.stripe_subscription_id OR
    NEW.daily_questions_used IS DISTINCT FROM OLD.daily_questions_used OR
    NEW.daily_questions_limit IS DISTINCT FROM OLD.daily_questions_limit OR
    NEW.daily_trades_used IS DISTINCT FROM OLD.daily_trades_used OR
    NEW.wallet_balance IS DISTINCT FROM OLD.wallet_balance OR
    NEW.paper_trading_until IS DISTINCT FROM OLD.paper_trading_until OR
    NEW.referral_code IS DISTINCT FROM OLD.referral_code
  ) THEN
    RAISE EXCEPTION 'MIDAS profile authority fields are service-owned' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS protect_profile_privileged_columns ON midas.profiles;
CREATE TRIGGER protect_profile_privileged_columns
  BEFORE UPDATE ON midas.profiles
  FOR EACH ROW EXECUTE FUNCTION midas.protect_profile_privileged_columns();

ALTER TABLE midas.profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS profiles_user_select ON midas.profiles;
CREATE POLICY profiles_user_select ON midas.profiles
  FOR SELECT TO authenticated USING (auth.uid() = id);

DROP POLICY IF EXISTS profiles_user_update ON midas.profiles;
CREATE POLICY profiles_user_update ON midas.profiles
  FOR UPDATE TO authenticated USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

GRANT USAGE ON SCHEMA midas TO authenticated, service_role;
GRANT SELECT, UPDATE ON midas.profiles TO authenticated;
GRANT ALL ON midas.profiles TO service_role;
