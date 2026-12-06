// API POST /api/entraide/missions/[id]/actions — transitions d'état mission
// Actions: join, leave, start, complete, cancel (MOULE-ENTRAIDE.md §3)

import { NextRequest, NextResponse } from 'next/server';
import { createClient, createServiceClient } from '@/lib/supabase/server';
import {
  joinMission,
  leaveMission,
  startMission,
  completeMission,
  cancelMission,
  type MissionCollective,
} from '@purama/entraide';
import { z } from 'zod';

const actionSchema = z.object({
  action: z.enum(['join', 'leave', 'start', 'complete', 'cancel']),
}).strict();

const respond = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const client = await createClient();
    const {
      data: { user },
      error: authError,
    } = await client.auth.getUser();

    if (authError || !user) {
      return respond({ error: 'Non authentifié' }, 401);
    }

    const { id } = await params;
    if (!z.string().uuid().safeParse(id).success) return respond({ error: 'Identifiant invalide' }, 400);
    const { action } = actionSchema.parse(await req.json().catch(() => null));
    const supabase = createServiceClient().schema('midas');

    // 1. Charger mission actuelle
    const { data: missionData, error: missionError } = await supabase
      .from('missions_collectives')
      .select('id, organizer_id, min_participants, max_participants, status')
      .eq('id', id)
      .maybeSingle();

    if (missionError) throw missionError;
    if (!missionData) return respond({ error: 'Mission introuvable' }, 404);

    // 2. Charger participants
    const { data: participants, error: participantsError } = await supabase
      .from('missions_collectives_participants')
      .select('user_id')
      .eq('mission_id', id);
    if (participantsError || !participants) throw new Error('Participants unavailable');

    // Reconstituer MissionCollective (format lib)
    const currentMission: MissionCollective = {
      id: missionData.id,
      minParticipants: missionData.min_participants,
      maxParticipants: missionData.max_participants,
      participantIds: (participants || []).map((p) => p.user_id),
      status: missionData.status as MissionCollective['status'],
    };

    // 2. Appliquer action (fonction pure)
    let result;
    switch (action) {
      case 'join':
        result = joinMission(currentMission, user.id);
        break;
      case 'leave':
        result = leaveMission(currentMission, user.id);
        break;
      case 'start':
        // Seul l'organisateur peut démarrer
        if (missionData.organizer_id !== user.id) {
          return respond({ error: 'Seul l\'organisateur peut démarrer la mission' }, 403);
        }
        result = startMission(currentMission);
        break;
      case 'complete':
        // Seul l'organisateur peut terminer
        if (missionData.organizer_id !== user.id) {
          return respond({ error: 'Seul l\'organisateur peut terminer la mission' }, 403);
        }
        result = completeMission(currentMission);
        break;
      case 'cancel':
        // Seul l'organisateur peut annuler
        if (missionData.organizer_id !== user.id) {
          return respond({ error: 'Seul l\'organisateur peut annuler la mission' }, 403);
        }
        result = cancelMission(currentMission);
        break;
    }

    if (!result.ok) {
      return respond({ error: result.reason }, 400);
    }

    const { data: persisted, error: persistError } = await supabase.rpc('persist_mission_transition', {
      p_id: id, p_expected: currentMission, p_next: result.mission,
    });
    if (persistError) throw persistError;
    if (persisted !== true) return respond({ error: 'Mission modifiée, rechargez avant de réessayer' }, 409);
    return respond({ mission: result.mission });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return respond({ error: 'Données invalides' }, 400);
    }
    return respond({ error: 'Erreur lors de l\'action sur la mission' }, 500);
  }
}
