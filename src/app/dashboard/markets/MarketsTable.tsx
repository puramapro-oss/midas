'use client'

import Link from 'next/link'
import { motion } from 'framer-motion'
import { Search, TrendingUp, TrendingDown, ArrowUpRight, Loader2 } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/Card'
import Badge from '@/components/ui/Badge'
import { formatPrice, volatilityBadgeVariant, type MarketPair } from './constants'

interface MarketsTableProps {
  pairs: MarketPair[]
  loading: boolean
}

export default function MarketsTable({ pairs, loading }: MarketsTableProps) {
  return (
    <Card>
      <CardContent className="p-0">
        {loading ? (
          <div className="p-16 text-center text-white/50 flex items-center justify-center gap-2" data-testid="markets-loading" role="status">
            <Loader2 className="size-5 animate-spin" />
            Chargement des marchés…
          </div>
        ) : (
          <div className="overflow-x-auto" role="region" aria-label="Observations de marché" tabIndex={0}>
            <table className="w-full" data-testid="markets-table"><caption className="sr-only">Prix et volumes indicatifs en USD, variation sur 24 heures</caption>
              <thead>
                <tr className="border-b border-white/[0.06]">
                  <th scope="col" className="text-left text-xs font-medium text-white/60 uppercase tracking-wider px-6 py-4">
                    Actif / devise
                  </th>
                  <th scope="col" className="text-right text-xs font-medium text-white/60 uppercase tracking-wider px-6 py-4">
                    Prix
                  </th>
                  <th scope="col" className="text-right text-xs font-medium text-white/60 uppercase tracking-wider px-6 py-4">
                    24h
                  </th>
                  <th scope="col" className="text-right text-xs font-medium text-white/60 uppercase tracking-wider px-6 py-4 hidden sm:table-cell">
                    Volume
                  </th>
                  <th scope="col" className="text-center text-xs font-medium text-white/60 uppercase tracking-wider px-6 py-4 hidden md:table-cell">
                    Tendance
                  </th>
                  <th scope="col" className="text-center text-xs font-medium text-white/60 uppercase tracking-wider px-6 py-4">
                    Volatilité
                  </th>
                  <th scope="col" className="px-6 py-4" />
                </tr>
              </thead>
              <tbody>
                {pairs.map((pair, i) => {
                  const isPositive = pair.change24h >= 0
                  return (
                    <motion.tr
                      key={pair.symbol}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      transition={{ delay: i * 0.04 }}
                      className="border-b border-white/[0.04] hover:bg-white/[0.02] transition-colors group"
                      data-testid={`market-row-${pair.symbol.replace('/', '-').toLowerCase()}`}
                    >
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-3">
                          <div className="w-9 h-9 rounded-lg bg-[#FFD700]/10 flex items-center justify-center text-xs font-bold text-[#FFD700]">
                            {pair.name.substring(0, 2).toUpperCase()}
                          </div>
                          <div>
                            <p className="text-sm font-semibold text-[var(--text-primary)]">{pair.symbol}</p>
                            <p className="text-xs text-[var(--text-tertiary)]">{pair.name}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-4 text-right">
                        <span
                          className="text-sm font-medium text-[var(--text-primary)]"
                          style={{ fontFamily: 'var(--font-jetbrains-mono)' }}
                        >
                          {formatPrice(pair.price)} USD
                        </span>
                      </td>
                      <td className="px-6 py-4 text-right">
                        <span
                          className={`inline-flex items-center gap-1 text-sm font-medium ${
                            isPositive ? 'text-emerald-400' : 'text-red-400'
                          }`}
                          style={{ fontFamily: 'var(--font-jetbrains-mono)' }}
                        >
                          {isPositive ? (
                            <TrendingUp className="h-3.5 w-3.5" />
                          ) : (
                            <TrendingDown className="h-3.5 w-3.5" />
                          )}
                          {isPositive ? '+' : ''}
                          {pair.change24h.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} %
                        </span>
                      </td>
                      <td className="px-6 py-4 text-right hidden sm:table-cell">
                        <span className="text-sm text-[var(--text-secondary)]">{pair.volume} USD</span>
                      </td>
                      <td className="px-6 py-4 hidden md:table-cell">
                        <div className="flex justify-center">
                          <span className="text-xs text-white/60">Indisponible</span>
                        </div>
                      </td>
                      <td className="px-6 py-4 text-center">
                        <Badge variant={volatilityBadgeVariant[pair.volatility]} size="sm">
                          {pair.volatility}
                        </Badge>
                      </td>
                      <td className="px-6 py-4 text-right">
                        {/* Page d'analyse détaillée neutralisée (D2=A) — le lien
                            pointe vers l'aide plutôt que de rebondir silencieusement. */}
                        <Link
                          href="/dashboard/help"
                          data-testid={`analyze-${pair.symbol.replace('/', '-').toLowerCase()}`}
                          className="inline-flex items-center gap-1 text-xs text-[#FFD700]/60 hover:text-[#FFD700] transition-colors "
                        >
                          Aide
                          <ArrowUpRight className="h-3 w-3" />
                        </Link>
                      </td>
                    </motion.tr>
                  )
                })}
              </tbody>
            </table>

            {pairs.length === 0 && (
              <div className="py-16 text-center" data-testid="markets-empty">
                <Search className="h-8 w-8 text-white/20 mx-auto mb-3" />
                <p className="text-sm text-[var(--text-secondary)]">Aucun actif trouvé</p>
                <p className="text-xs text-[var(--text-tertiary)] mt-1">Essayez un autre terme de recherche</p>
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
