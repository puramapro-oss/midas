-- T1: additive correction demonstrated against real local Auth/PostgREST.
-- public.profiles and legacy midas.profiles do not share billing columns.
CREATE OR REPLACE FUNCTION public.protect_billing_columns()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
DECLARE field text;
BEGIN
  IF auth.uid() IS NOT NULL THEN
    FOREACH field IN ARRAY ARRAY['plan','plan_period','plan_expires_at',
      'stripe_customer_id','stripe_subscription_id','subscription_status','subscription_started_at']
    LOOP
      IF (to_jsonb(NEW) -> field) IS DISTINCT FROM (to_jsonb(OLD) -> field) THEN
        RAISE EXCEPTION 'Billing fields are service-owned' USING ERRCODE = '42501';
      END IF;
    END LOOP;
  END IF;
  RETURN NEW;
END;
$$;

-- Persistence only: @purama/entraide remains the transition authority.
-- Service-only, transactional CAS prevents stale participant lists overwriting
-- concurrent changes. Title, description and organizer are never rewritten.
CREATE OR REPLACE FUNCTION midas.persist_mission_transition(
  p_id uuid, p_expected jsonb, p_next jsonb
) RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, midas
AS $$
DECLARE current_mission midas.missions_collectives%ROWTYPE; members uuid[]; expected_members uuid[]; next_members uuid[];
BEGIN
  SELECT * INTO current_mission FROM midas.missions_collectives WHERE id=p_id FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  SELECT coalesce(array_agg(user_id ORDER BY user_id), ARRAY[]::uuid[]) INTO members
    FROM midas.missions_collectives_participants WHERE mission_id=p_id;
  SELECT coalesce(array_agg(value::uuid ORDER BY value::uuid), ARRAY[]::uuid[]) INTO expected_members
    FROM jsonb_array_elements_text(p_expected->'participantIds');
  IF current_mission.status IS DISTINCT FROM p_expected->>'status'
    OR current_mission.min_participants IS DISTINCT FROM (p_expected->>'minParticipants')::integer
    OR current_mission.max_participants IS DISTINCT FROM (p_expected->>'maxParticipants')::integer
    OR members IS DISTINCT FROM expected_members THEN RETURN false; END IF;
  SELECT coalesce(array_agg(value::uuid ORDER BY value::uuid), ARRAY[]::uuid[]) INTO next_members
    FROM jsonb_array_elements_text(p_next->'participantIds');
  DELETE FROM midas.missions_collectives_participants WHERE mission_id=p_id AND NOT (user_id=ANY(next_members));
  INSERT INTO midas.missions_collectives_participants(mission_id,user_id)
    SELECT p_id, unnest(next_members) ON CONFLICT DO NOTHING;
  UPDATE midas.missions_collectives SET status=p_next->>'status', updated_at=now() WHERE id=p_id;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION midas.persist_mission_transition(uuid,jsonb,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION midas.persist_mission_transition(uuid,jsonb,jsonb) TO service_role;

CREATE OR REPLACE FUNCTION midas.create_collective_mission(
  p_id uuid, p_organizer uuid, p_title text, p_description text, p_min integer, p_max integer
) RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, midas
AS $$
BEGIN
  INSERT INTO midas.missions_collectives(id,organizer_id,title,description,min_participants,max_participants,status)
    VALUES(p_id,p_organizer,p_title,p_description,p_min,p_max,'ouverte');
  INSERT INTO midas.missions_collectives_participants(mission_id,user_id) VALUES(p_id,p_organizer);
END;
$$;
REVOKE ALL ON FUNCTION midas.create_collective_mission(uuid,uuid,text,text,integer,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION midas.create_collective_mission(uuid,uuid,text,text,integer,integer) TO service_role;
