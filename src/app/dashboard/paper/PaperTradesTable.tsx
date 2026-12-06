'use client';

import { TrendingUp, TrendingDown, Loader2, FlaskConical } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/Card';
import Badge from '@/components/ui/Badge';

import { formatPaperDate, formatPaperNumber, type PaperTrade } from './paper-view';
export type { PaperTrade } from './paper-view';

interface PaperTradesTableProps {
  trades: PaperTrade[];
  loading: boolean;
  closingId: string | null;
  onClose: (id: string) => void;
  actionsDisabled?: boolean;
  total?: number;
}

export default function PaperTradesTable({ trades, loading, closingId, onClose, actionsDisabled = false, total = trades.length }: PaperTradesTableProps) {
  return (
    <Card>
      <CardContent className="p-0">
        <div role="region" aria-label="Historique des positions simulées" tabIndex={0} className="relative overflow-x-auto rounded-xl">
        {loading ? (
          <div role="status" className="p-8 text-center text-white/50 flex items-center justify-center gap-2">
            <Loader2 className="size-5 animate-spin" />
            Chargement…
          </div>
        ) : trades.length === 0 ? (
          <div className="p-12 text-center" data-testid="paper-empty">
            <FlaskConical className="size-12 text-white/20 mx-auto mb-3" />
            <p className="text-white/60 font-medium">{total === 0 ? 'Aucune position simulée pour l’instant' : 'Aucune position sur cette page'}</p>
            <p className="text-white/60 text-sm mt-1">
              {total === 0 ? 'Utilise Nouvelle position pour préparer une simulation.' : 'Reviens à la page précédente ou actualise l’historique.'}
            </p>
          </div>
        ) : (
          <table className="w-full text-sm" data-testid="paper-table">
            <caption className="sr-only">Positions simulées. Montants en USDT, quantités en actif de base, dates UTC.</caption>
            <thead className="border-b border-white/10 text-left text-xs uppercase tracking-wide text-white/60">
              <tr>
                <th scope="col" className="px-4 py-3">Paire</th>
                <th scope="col" className="px-4 py-3">Sens</th>
                <th scope="col" className="px-4 py-3 text-right">Entrée (USDT)</th>
                <th scope="col" className="px-4 py-3 text-right">Sortie (USDT)</th>
                <th scope="col" className="px-4 py-3 text-right">P&L net réalisé (USDT)</th>
                <th scope="col" className="px-4 py-3 text-right">Quantité (actif)</th>
                <th scope="col" className="px-4 py-3 text-right">Notionnel (USDT)</th>
                <th scope="col" className="px-4 py-3 text-right">Frais (USDT)</th>
                <th scope="col" className="px-4 py-3">Stratégie</th>
                <th scope="col" className="px-4 py-3">Statut</th>
                <th scope="col" className="px-4 py-3">Date</th>
                <th scope="col" className="px-4 py-3"><span className="sr-only">Action</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {trades.map((t) => {
                const pnl = t.netPnl;
                return (
                  <tr key={t.id} className="hover:bg-white/[0.02] transition" data-testid={`paper-row-${t.id}`}>
                    <td className="px-4 py-3 font-semibold text-white">{t.pair}</td>
                    <td className="px-4 py-3">
                      {t.side === 'buy' ? (
                        <Badge variant="success">
                          <TrendingUp className="size-3 mr-1 inline" /> LONG
                        </Badge>
                      ) : (
                        <Badge variant="danger">
                          <TrendingDown className="size-3 mr-1 inline" /> SHORT
                        </Badge>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right text-white/70">
                      {formatPaperNumber(t.entry_price)}
                    </td>
                    <td className="px-4 py-3 text-right text-white/70">
                      {t.exit_price !== null ? formatPaperNumber(t.exit_price) : '—'}
                    </td>
                    <td
                      className={`px-4 py-3 text-right font-medium ${
                        pnl !== null && pnl > 0 ? 'text-emerald-400' : pnl !== null && pnl < 0 ? 'text-red-400' : 'text-white/50'
                      }`}
                    >
                      {t.status === 'closed' && pnl !== null ? formatPaperNumber(pnl, true) : '—'}
                    </td>
                    <td className="px-4 py-3 text-right text-white/70">{formatPaperNumber(t.quantity)} {t.pair.split('/')[0]}</td>
                    <td className="px-4 py-3 text-right text-white/70">{formatPaperNumber(t.quote_amount)}</td>
                    <td className="px-4 py-3 text-right text-white/70">{formatPaperNumber(t.fees)}</td>
                    <td className="px-4 py-3 text-white/60 text-xs max-w-64 break-words">{t.strategy ?? '—'}</td>
                    <td className="px-4 py-3">
                      {t.status === 'open' && <Badge variant="info">Ouvert</Badge>}
                      {t.status === 'closed' && <Badge variant="default">Fermé</Badge>}
                      {t.status === 'error' && <Badge variant="danger">Erreur</Badge>}
                      {t.status === 'cancelled' && <Badge variant="warning">Annulé</Badge>}
                    </td>
                    <td className="px-4 py-3 text-white/60 text-xs">{formatPaperDate(t.created_at)}</td>
                    <td className="px-4 py-3 text-right">
                      {t.status === 'open' && (
                        <button
                          onClick={() => onClose(t.id)}
                          disabled={actionsDisabled || closingId !== null}
                          aria-label={`Clôturer la position ${t.pair} du ${formatPaperDate(t.created_at)}`}
                          data-testid={`paper-close-${t.id}`}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 text-red-400 text-xs font-medium transition disabled:opacity-50"
                        >
                          {closingId === t.id ? <Loader2 className="size-3 animate-spin" /> : null}
                          Clôturer
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        </div>
      </CardContent>
    </Card>
  );
}
