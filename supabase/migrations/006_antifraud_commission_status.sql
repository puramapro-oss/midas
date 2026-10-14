-- =============================================================================
-- Migration 006: Add pending_review status for anti-fraud flagged commissions
-- Pour @purama/antifraud — MOULE-ANTIFRAUDE.md layer 3 (collusion detection)
-- =============================================================================

-- Ajouter 'pending_review' au CHECK constraint du statut commission lorsque le
-- module Partenariats est installé. Une base fraîche MIDAS ne doit pas échouer
-- si ce module optionnel (sql/partnership-tables.sql) n'est pas présent, et la
-- migration ne doit pas fabriquer une table métier incomplète pour le masquer.
DO $$
BEGIN
  IF to_regclass('public.partner_commissions') IS NULL THEN
    RAISE NOTICE 'partner_commissions absent: optional partnership migration not applied';
    RETURN;
  END IF;

  ALTER TABLE public.partner_commissions
    DROP CONSTRAINT IF EXISTS partner_commissions_status_check;

  ALTER TABLE public.partner_commissions
    ADD CONSTRAINT partner_commissions_status_check
    CHECK (status IN ('pending', 'pending_review', 'approved', 'paid', 'rejected'));

  COMMENT ON COLUMN public.partner_commissions.status IS 'pending = en attente approbation normale | pending_review = flaggé anti-fraude (collusion) → revue humaine requise avant payout | approved = approuvé pour payout | paid = payé | rejected = rejeté définitif';
END;
$$;
