/**
 * R4 STRESS LAB — midas trade-quota.ts
 *
 * claimDailyTradeUse() : invariant = "au plus `limit` trades sont autorisés par jour, quel
 * que soit le nombre d'exécutions concurrentes". Ancien code = lecture unique en tête de
 * requête + incrément calculé côté client écrit à la fin — lost update classique.
 *
 * enforceMaxPositions() : invariant = "jamais plus de `maxPositions` positions ouvertes
 * simultanément". Ancien code = COUNT lu une fois avant l'insert, sans aucune contrainte
 * liée à ce compte sur l'insert lui-même.
 *
 * Exécuté avec le test runner natif de Node (`node --test`, vitest non installé dans
 * cette app). Le mock simule l'atomicité Postgres réelle d'un UPDATE...WHERE...RETURNING
 * (test du WHERE + écriture SYNCHRONES, sans await entre les deux).
 */
import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { claimDailyTradeUse, enforceMaxPositions } from './trade-quota.ts'

let dailyTradesUsed: number
let openTrades: Set<string>
let cancelledTrades: Set<string>

function makeFakeClient() {
  function from(table: string) {
    const filters: Array<[string, unknown]> = []
    let pendingPatch: Record<string, unknown> | null = null
    let countMode = false

    return {
      select(_cols: string, opts?: { count?: string; head?: boolean }) {
        if (opts?.count) countMode = true
        return this
      },
      update(patch: Record<string, unknown>) {
        pendingPatch = patch
        return this
      },
      eq(col: string, val: unknown) {
        filters.push([col, val])
        return this
      },
      async single() {
        if (table !== 'profiles') return { data: null, error: null }
        return { data: { daily_trades_used: dailyTradesUsed }, error: null }
      },
      async maybeSingle() {
        if (table !== 'profiles') return { data: null, error: null }
        const usedFilter = filters.find(([c]) => c === 'daily_trades_used')
        if (usedFilter && usedFilter[1] !== dailyTradesUsed) return { data: null, error: null }
        if (pendingPatch && 'daily_trades_used' in pendingPatch) {
          dailyTradesUsed = pendingPatch.daily_trades_used as number
        }
        return { data: { id: 'user-1' }, error: null }
      },
      then(resolve: (v: unknown) => unknown) {
        // `.select(..., {count}).eq().eq()` awaité directement (enforceMaxPositions).
        if (table === 'trades' && countMode) {
          return resolve({ count: openTrades.size, error: null })
        }
        // `.update({status:'cancelled'}).eq('id', tradeId)` awaité directement.
        if (table === 'trades' && pendingPatch && pendingPatch.status === 'cancelled') {
          const idFilter = filters.find(([c]) => c === 'id')
          if (idFilter) {
            openTrades.delete(idFilter[1] as string)
            cancelledTrades.add(idFilter[1] as string)
          }
        }
        return resolve({ error: null })
      },
    }
  }
  return { from }
}

describe('midas trade-quota — stress concurrence', () => {
  beforeEach(() => {
    dailyTradesUsed = 0
    openTrades = new Set()
    cancelledTrades = new Set()
  })

  for (const n of [2, 5, 10, 25]) {
    it(`claimDailyTradeUse — N=${n} tentatives concurrentes, limite=3 : jamais plus de 3 autorisees`, async () => {
      const sb = makeFakeClient()
      const results = await Promise.all(
        Array.from({ length: n }, () => claimDailyTradeUse(sb as never, { userId: 'user-1', limit: 3 })),
      )
      const autorises = results.filter((r) => r.statut === 'autorise')
      assert.ok(autorises.length <= 3, `attendu <=3 autorises, recu ${autorises.length}`)
      assert.equal(dailyTradesUsed, autorises.length, 'le compteur final doit refleter EXACTEMENT les claims reussis')
    })
  }

  for (const n of [2, 5, 10]) {
    it(`enforceMaxPositions — N=${n} positions concurrentes, max=3 : jamais plus de 3 gardees ouvertes`, async () => {
      const sb = makeFakeClient()
      // Simule N trades DEJA inseres de façon optimiste (comme le fait executeTrade avant
      // l'appel a enforceMaxPositions), puis on applique la garde post-insert sur chacun.
      for (let i = 0; i < n; i++) openTrades.add(`trade-${i}`)

      const results = await Promise.all(
        Array.from({ length: n }, (_, i) =>
          enforceMaxPositions(sb as never, { userId: 'user-1', tradeId: `trade-${i}`, maxPositions: 3 })),
      )
      const gardees = results.filter((r) => r.kept)

      // Invariant central : quel que soit l'entrelacement reel des N recomptages
      // concurrents, JAMAIS plus de `maxPositions` positions ne restent ouvertes a la fin
      // (l'ancien code n'avait aucune garde ici : les N positions restaient toutes ouvertes).
      assert.ok(openTrades.size <= 3, `attendu <=3 positions ouvertes a la fin, recu ${openTrades.size}`)
      assert.equal(gardees.length, openTrades.size, 'le nombre de "kept" doit correspondre exactement aux positions reellement encore ouvertes')
      assert.equal(cancelledTrades.size + openTrades.size, n, 'chaque trade est soit garde soit annule, jamais perdu ni compte 2x')
    })
  }
})
