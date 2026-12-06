-- =============================================================================
-- Migration 009 : Claim atomique du cadeau quotidien (race condition — R1 red team)
-- BUG : src/app/api/daily-gift/route.ts POST faisait un check-then-act pur
--   (SELECT last_daily_gift -> comparaison JS -> ... -> UPDATE profiles) sans
--   aucune contrainte DB. Deux requêtes concurrentes (double-clic, 2 onglets,
--   replay) passaient toutes les deux le check et créditaient CHACUNE des
--   points/coupons/tickets de loterie réels (tables point_transactions,
--   user_coupons, lottery_tickets) — gain dupliqué à volonté.
-- FIX : colonne gift_date (jour calendaire du claim) + contrainte UNIQUE
--   (user_id, gift_date). La route doit désormais tenter l'INSERT dans
--   daily_gifts EN PREMIER (avant tout octroi de récompense) et traiter le
--   23505 comme "déjà réclamé aujourd'hui" — même pattern que
--   webhook-idempotency.ts (claim-first sur contrainte unique).
-- Idempotent : vérifie l'état avant d'agir.
-- =============================================================================

DO $$
BEGIN
  IF to_regclass('midas.daily_gifts') IS NULL THEN
    RAISE NOTICE 'daily_gifts absent: optional rewards schema not applied';
    RETURN;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'midas' AND table_name = 'daily_gifts' AND column_name = 'gift_date'
  ) THEN
    ALTER TABLE midas.daily_gifts ADD COLUMN gift_date DATE NOT NULL DEFAULT (now()::date);
  END IF;

  -- Backfill défensif (lignes déjà existantes avant l'ajout de la colonne) :
  -- déduit gift_date de opened_at pour ne pas fausser un futur claim.
  UPDATE midas.daily_gifts
  SET gift_date = opened_at::date
  WHERE gift_date IS DISTINCT FROM opened_at::date;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'daily_gifts_user_date_unique'
  ) THEN
    -- Si des doublons existent déjà (dus au bug), on ne garde que le premier
    -- claim du jour par user avant de poser la contrainte, pour ne pas
    -- échouer la migration sur des données historiques corrompues par le bug.
    DELETE FROM midas.daily_gifts a
    USING midas.daily_gifts b
    WHERE a.user_id = b.user_id
      AND a.gift_date = b.gift_date
      AND a.opened_at > b.opened_at;

    ALTER TABLE midas.daily_gifts
      ADD CONSTRAINT daily_gifts_user_date_unique UNIQUE (user_id, gift_date);
  END IF;
END $$;
