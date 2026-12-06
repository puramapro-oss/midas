-- =============================================================================
-- Migration 011 : MIDAS M3 — Risk Engine + Sécurité (fail-closed)
-- Complète renfort/r4-midas-trade-quota-race (non mergée à ce jour) sans la
-- dupliquer : cette migration est autonome, idempotente, et sans effet si
-- 010_paper_trade_atomic_quota.sql atterrit avant ou après elle.
-- Audit de départ : aucune route applicative n'écrit directement `trades`,
-- `trading_settings` ou `trade_audit_logs` via un client authentifié (grep
-- exhaustif) — toutes les écritures passent par `createServiceClient()`.
-- Les politiques RLS permissives héritées de 001/007 ne sont donc utilisées
-- par aucun flux légitime ; elles ne sont qu'une surface d'attaque PostgREST
-- directe. Fermées ici sans rien casser côté application.
-- Idempotent : chaque bloc vérifie l'état avant d'agir (DROP POLICY IF EXISTS
-- avant CREATE, pattern établi par 005/007/008).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 0. profiles.role — colonne absente malgré des checks déjà écrits ailleurs
--    (`profile?.role === 'super_admin'` dans text-to-speech/route.ts, et dans
--    la RPC quota de 010) : ces checks sont dormants (toujours faux) sans
--    cette colonne. Nécessaire ici pour que la RPC kill-switch (§4) ait un
--    gate super_admin réel.
-- ---------------------------------------------------------------------------
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'super_admin'));

UPDATE public.profiles p
SET role = 'super_admin'
FROM auth.users u
WHERE u.id = p.id
  AND u.email = 'matiss.frasne@gmail.com'
  AND p.role <> 'super_admin';

-- role est service-owned : un JWT utilisateur ne peut jamais se l'attribuer
-- (même logique que protect_billing_columns, migration 008).
CREATE OR REPLACE FUNCTION public.protect_profile_role()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NEW.role IS DISTINCT FROM OLD.role THEN
    RAISE EXCEPTION 'role is service-owned' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_protect_profile_role ON public.profiles;
CREATE TRIGGER trg_protect_profile_role
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_profile_role();

-- Compte self-delete via `FOR ALL` (001) : la suppression de compte réelle
-- passe par /api/account/delete (délai de grâce RGPD 30j, `account_deletion_requests`),
-- jamais par un DELETE direct authenticated. Fermer DELETE ne casse rien et
-- empêche un contournement du délai de grâce + de l'historique de trades
-- (profiles.id est FK ON DELETE CASCADE de trades.user_id).
DROP POLICY IF EXISTS "profiles_authenticated_no_delete" ON public.profiles;
CREATE POLICY "profiles_authenticated_no_delete" ON public.profiles AS RESTRICTIVE
  FOR DELETE TO authenticated USING (false);

-- ---------------------------------------------------------------------------
-- 1. trades — fermer INSERT/UPDATE/DELETE authenticated directs (RESTRICTIVE
--    s'ANDe avec la policy permissive "Users own trades" de 001, donc deny
--    quel que soit l'ordre d'application des migrations).
--    Pourquoi DELETE : un utilisateur qui efface ses trades clôturés en
--    perte fausse le calcul des limites de pertes jour/semaine/mois
--    (level7CheckUserLimits lit `public.trades`) — c'est un trou fail-closed,
--    pas juste un trou de données.
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "trades_server_insert_only" ON public.trades;
CREATE POLICY "trades_server_insert_only" ON public.trades AS RESTRICTIVE
  FOR INSERT TO authenticated WITH CHECK (false);

DROP POLICY IF EXISTS "trades_server_update_only" ON public.trades;
CREATE POLICY "trades_server_update_only" ON public.trades AS RESTRICTIVE
  FOR UPDATE TO authenticated USING (false);

DROP POLICY IF EXISTS "trades_server_delete_only" ON public.trades;
CREATE POLICY "trades_server_delete_only" ON public.trades AS RESTRICTIVE
  FOR DELETE TO authenticated USING (false);

-- ---------------------------------------------------------------------------
-- 2. trading_settings — aucune route n'écrit cette table (grep confirmé :
--    seule /api/legal/my-data la LIT). FOR ALL → SELECT only.
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "trading_settings_user_all" ON public.trading_settings;
DROP POLICY IF EXISTS "trading_settings_user_select" ON public.trading_settings;
CREATE POLICY "trading_settings_user_select" ON public.trading_settings
  FOR SELECT USING (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- 3. trade_audit_logs — immuabilité réelle (UPDATE uniquement). La policy
--    RLS existante bloque déjà authenticated/anon en écriture ; ce trigger
--    bloque en plus une édition par service_role (qui bypass RLS par
--    défaut), pour que "pas d'édition" soit une garantie moteur.
--    DELETE n'est PAS bloqué ici : trade_audit_logs.user_id référence
--    auth.users ON DELETE CASCADE (migration 007) — la suppression RGPD
--    d'un compte (/api/cron/account-deletion → auth.admin.deleteUser) fait
--    cascader un DELETE réel sur cette table, et un trigger bloquant DELETE
--    sans condition ferait échouer l'Art.17 RGPD pour tout utilisateur ayant
--    au moins un trade (quasi tous). La menace réelle visée ("un utilisateur
--    efface son propre historique") est déjà couverte par la RLS SELECT-only
--    ci-dessus, qui ne donne aucun droit DELETE à authenticated/anon.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.protect_trade_audit_immutability()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  RAISE EXCEPTION 'trade_audit_logs is an immutable ledger — UPDATE forbidden' USING ERRCODE = '42501';
END;
$$;
DROP TRIGGER IF EXISTS trg_protect_trade_audit_immutability ON public.trade_audit_logs;
CREATE TRIGGER trg_protect_trade_audit_immutability
  BEFORE UPDATE ON public.trade_audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.protect_trade_audit_immutability();

-- ---------------------------------------------------------------------------
-- 4. Kill-switch global — lecture fail-closed depuis simulate() (pre-trade-
--    simulation.ts), écriture réservée super_admin via RPC SECURITY DEFINER.
--    Ligne singleton (id=1) : jamais plus d'une ligne, jamais supprimée.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.system_settings (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  trading_halted BOOLEAN NOT NULL DEFAULT false,
  halted_reason TEXT,
  halted_at TIMESTAMPTZ,
  halted_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO public.system_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "system_settings_read_authenticated" ON public.system_settings;
CREATE POLICY "system_settings_read_authenticated" ON public.system_settings
  FOR SELECT TO authenticated USING (true);
-- Aucune policy INSERT/UPDATE/DELETE pour authenticated/anon : deny par
-- défaut. Seule la RPC ci-dessous (SECURITY DEFINER) ou service_role écrit.

CREATE OR REPLACE FUNCTION public.set_kill_switch(p_halted boolean, p_reason text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF (SELECT role FROM public.profiles WHERE id = auth.uid()) IS DISTINCT FROM 'super_admin' THEN
    RAISE EXCEPTION 'Reserved to super_admin' USING ERRCODE = '42501';
  END IF;
  UPDATE public.system_settings
  SET trading_halted = p_halted,
      halted_reason = p_reason,
      halted_at = CASE WHEN p_halted THEN now() ELSE NULL END,
      halted_by = CASE WHEN p_halted THEN auth.uid() ELSE NULL END,
      updated_at = now()
  WHERE id = 1;
END;
$$;
REVOKE ALL ON FUNCTION public.set_kill_switch(boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_kill_switch(boolean, text) TO authenticated;
