'use client';

import { TrendingUp, TrendingDown, Loader2, FlaskConical } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/Card';
import Badge from '@/components/ui/Badge';

export interface PaperTrade {
  id: string;
  pair: string;
  side: 'buy' | 'sell';
  entry_price: number | null;
  exit_price: number | null;
  amount: number | null;
  pnl: number | null;
  pnl_percent: number | null;
  status: 'open' | 'closed' | 'cancelled';
  strategy: string | null;
  created_at: string;
  closed_at: string | null;
}

interface PaperTradesTableProps {
  trades: PaperTrade[];
  loading: boolean;
  closingId: string | null;
  onClose: (id: string) => void;
}

function formatDate(d: string): string {
  return new Date(d).toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function PaperTradesTable({ trades, loading, closingId, onClose }: PaperTradesTableProps) {
  return (
    <Card>
      <CardContent className="p-0 overflow-x-auto">
        {loading ? (
          <div className="p-8 text-center text-white/50 flex items-center justify-center gap-2">
            <Loader2 className="size-5 animate-spin" />
            Chargement…
          </div>
        ) : trades.length === 0 ? (
          <div className="p-12 text-center" data-testid="paper-empty">
            <FlaskConical className="size-12 text-white/20 mx-auto mb-3" />
            <p className="text-white/60 font-medium">Aucun trade simulé pour l&apos;instant</p>
            <p className="text-white/40 text-sm mt-1">
              Clique sur « Nouvelle position » pour ouvrir ton premier trade simulé.
            </p>
          </div>
        ) : (
          <table className="w-full text-sm" data-testid="paper-table">
            <thead className="border-b border-white/10 text-left text-xs uppercase tracking-wide text-white/40">
              <tr>
                <th className="px-4 py-3">Paire</th>
                <th className="px-4 py-3">Sens</th>
                <th className="px-4 py-3 text-right">Entrée</th>
                <th className="px-4 py-3 text-right">Sortie</th>
                <th className="px-4 py-3 text-right">P&L</th>
                <th className="px-4 py-3">Stratégie</th>
                <th className="px-4 py-3">Statut</th>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {trades.map((t) => {
                const pnl = Number(t.pnl ?? 0);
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
                      {Number(t.entry_price ?? 0).toFixed(2)}
                    </td>
                    <td className="px-4 py-3 text-right text-white/70">
                      {t.exit_price ? Number(t.exit_price).toFixed(2) : '—'}
                    </td>
                    <td
                      className={`px-4 py-3 text-right font-medium ${
                        pnl > 0 ? 'text-emerald-400' : pnl < 0 ? 'text-red-400' : 'text-white/50'
                      }`}
                    >
                      {t.status === 'closed' ? (pnl !== 0 ? `${pnl > 0 ? '+' : ''}${pnl.toFixed(2)}$` : '—') : '—'}
                    </td>
                    <td className="px-4 py-3 text-white/60 text-xs">{t.strategy ?? '—'}</td>
                    <td className="px-4 py-3">
                      {t.status === 'open' && <Badge variant="info">Ouvert</Badge>}
                      {t.status === 'closed' && <Badge variant="default">Fermé</Badge>}
                      {t.status === 'cancelled' && <Badge variant="warning">Annulé</Badge>}
                    </td>
                    <td className="px-4 py-3 text-white/40 text-xs">{formatDate(t.created_at)}</td>
                    <td className="px-4 py-3 text-right">
                      {t.status === 'open' && (
                        <button
                          onClick={() => onClose(t.id)}
                          disabled={closingId === t.id}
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
      </CardContent>
    </Card>
  );
}
