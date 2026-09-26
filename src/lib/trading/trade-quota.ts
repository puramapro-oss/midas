/**
 * trade-quota.ts — garde d'application des quotas de plan (trades/jour, positions ouvertes
 * max) sur `POST /api/trade/execute`, extraite pour être testable sans réseau.
 *
 * R4 : les deux quotas étaient du check-then-act pur, sans aucune garde de concurrence :
 *
 *   - `daily_trades_used` : lu une fois en tête de requête, comparé à la limite, puis
 *     réécrit à la fin via `daily_trades_used + 1` calculé côté client — un lost update
 *     classique. N requêtes concurrentes lisent toutes le même compteur, passent toutes le
 *     check, et n'écrivent (dernier gagnant) qu'UN SEUL incrément au lieu de N : la limite
 *     quotidienne du plan est contournable par pur parallélisme.
 *
 *   - `max_positions` : un COUNT(status='open') est comparé à la limite AVANT d'exécuter le
 *     trade (qui insère une nouvelle ligne `trades` sans aucune contrainte liée à ce
 *     compte) — même trou : N exécutions concurrentes voient toutes le même compte encore
 *     sous la limite et ouvrent toutes leur position, dépassant `max_positions`.
 *
 * Fix (deux mesures indépendantes, pas de DDL nouvelle) :
 *   1. `claimDailyTradeUse` : CAS bornée sur `daily_trades_used` (même patron que
 *      garbha/yana cette campagne) — le trade n'est même pas exécuté si le claim échoue.
 *   2. `enforceMaxPositions` : le trade est exécuté de façon optimiste, PUIS un recomptage
 *      post-insert décide si la position doit être annulée (DELETE) parce que la limite a
 *      été dépassée par une course. Ne peut JAMAIS laisser passer plus que `maxPositions`
 *      positions ouvertes simultanées (peut occasionnellement annuler une position qui
 *      aurait eu sa place si le recomptage voit un pic transitoire — trade-off assumé,
 *      jamais un dépassement silencieux de quota).
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ServiceLike = { from: (table: string) => any }

export type ClaimDailyTradeResult =
  | { statut: 'autorise'; used: number }
  | { statut: 'limite_atteinte'; used: number; limit: number }
  | { statut: 'erreur'; message: string }

const CAS_MAX_ATTEMPTS = 10

export async function claimDailyTradeUse(
  supabase: ServiceLike,
  params: { userId: string; limit: number },
): Promise<ClaimDailyTradeResult> {
  for (let attempt = 0; attempt < CAS_MAX_ATTEMPTS; attempt++) {
    const { data: profile, error: readError } = await supabase
      .from('profiles')
      .select('daily_trades_used')
      .eq('id', params.userId)
      .single()
    if (readError || !profile) return { statut: 'erreur', message: readError?.message ?? 'profil introuvable' }

    const used = Number(profile.daily_trades_used ?? 0)
    if (used >= params.limit) return { statut: 'limite_atteinte', used, limit: params.limit }

    const { data: updated } = await supabase
      .from('profiles')
      .update({ daily_trades_used: used + 1 })
      .eq('id', params.userId)
      .eq('daily_trades_used', used)
      .select('id')
      .maybeSingle()

    if (updated) return { statut: 'autorise', used: used + 1 }
    // Sinon : un autre appel concurrent a gagné la CAS — on relit et retente.
  }
  return { statut: 'erreur', message: 'trop de contention sur daily_trades_used' }
}

export type EnforceMaxPositionsResult = { kept: boolean; openCount: number }

export async function enforceMaxPositions(
  supabase: ServiceLike,
  params: { userId: string; tradeId: string; maxPositions: number },
): Promise<EnforceMaxPositionsResult> {
  const { count } = await supabase
    .from('trades')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', params.userId)
    .eq('status', 'open')

  const openCount = count ?? 0
  if (openCount <= params.maxPositions) return { kept: true, openCount }

  // Recomptage post-insert : la limite est dépassée par une course concurrente — annule
  // CETTE position (celle qu'on vient d'ouvrir), jamais celles ouvertes avant elle.
  // `status='cancelled'` : seule valeur du CHECK constraint (open|closed|cancelled,
  // schema.sql:90) qui convient sémantiquement ici — pas de nouvelle valeur inventée.
  await supabase.from('trades').update({ status: 'cancelled' }).eq('id', params.tradeId)
  return { kept: false, openCount }
}
