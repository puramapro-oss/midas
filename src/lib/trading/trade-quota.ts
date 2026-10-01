/** Legacy CAS/compensation helpers. Production execution uses the atomic SQL
 * transaction in migration 010; compensation cannot guarantee a capacity bound.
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
  if (!params.userId || !Number.isSafeInteger(params.limit) || params.limit < 0) {
    return { statut: 'erreur', message: 'quota invalide' }
  }
  for (let attempt = 0; attempt < CAS_MAX_ATTEMPTS; attempt++) {
    const { data: profile, error: readError } = await supabase
      .from('profiles')
      .select('daily_trades_used')
      .eq('id', params.userId)
      .single()
    if (readError || !profile) return { statut: 'erreur', message: readError?.message ?? 'profil introuvable' }

    const used = Number(profile.daily_trades_used ?? 0)
    if (!Number.isSafeInteger(used) || used < 0) return { statut: 'erreur', message: 'compteur invalide' }
    if (used >= params.limit) return { statut: 'limite_atteinte', used, limit: params.limit }

    const query = supabase
      .from('profiles')
      .update({ daily_trades_used: used + 1 })
      .eq('id', params.userId)
    const comparison = profile.daily_trades_used == null
      ? query.is('daily_trades_used', null)
      : query.eq('daily_trades_used', used)
    const { data: updated, error: writeError } = await comparison.select('id')
      .maybeSingle()

    if (writeError) return { statut: 'erreur', message: writeError.message }
    if (updated) return { statut: 'autorise', used: used + 1 }
    // Sinon : un autre appel concurrent a gagné la CAS — on relit et retente.
  }
  return { statut: 'erreur', message: 'trop de contention sur daily_trades_used' }
}

export type EnforceMaxPositionsResult = { kept: boolean; openCount: number | null }

export async function enforceMaxPositions(
  supabase: ServiceLike,
  params: { userId: string; tradeId: string; maxPositions: number },
): Promise<EnforceMaxPositionsResult> {
  const { count, error } = await supabase
    .from('trades')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', params.userId)
    .eq('status', 'open')

  if (error || !Number.isSafeInteger(count) || count < 0 ||
      !Number.isSafeInteger(params.maxPositions) || params.maxPositions < 0) {
    return { kept: false, openCount: null }
  }
  const openCount = count
  if (openCount <= params.maxPositions) return { kept: true, openCount }

  // Recomptage post-insert : la limite est dépassée par une course concurrente — annule
  // CETTE position (celle qu'on vient d'ouvrir), jamais celles ouvertes avant elle.
  // `status='cancelled'` : seule valeur du CHECK constraint (open|closed|cancelled,
  // schema.sql:90) qui convient sémantiquement ici — pas de nouvelle valeur inventée.
  const { error: cancelError } = await supabase.from('trades').update({ status: 'cancelled' })
    .eq('id', params.tradeId).eq('user_id', params.userId).eq('status', 'open')
  if (cancelError) throw new Error('Annulation non confirmee')
  return { kept: false, openCount }
}
