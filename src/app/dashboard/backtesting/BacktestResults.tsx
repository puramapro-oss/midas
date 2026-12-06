'use client';

import { motion, AnimatePresence } from 'framer-motion';
import {
  TrendingUp,
  Target,
  BarChart3,
  Clock,
  DollarSign,
  ArrowUpRight,
  SearchX,
} from 'lucide-react';
import { cn } from '@/lib/utils/formatters';
import { Badge } from '@/components/ui/Badge';
import type { BacktestSummary } from '@/types/trading';
import { formatHoldingTime } from './constants';
import { formatPaperNumber } from '../paper/paper-view';

export type BacktestDisplaySummary = BacktestSummary;

interface BacktestResultsProps {
  result: BacktestDisplaySummary | null;
}

export default function BacktestResults({ result }: BacktestResultsProps) {
  if (!result) return null;

  if (result.total_trades === 0) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        className="rounded-2xl border border-white/[0.06] bg-white/[0.03] p-12 text-center"
        data-testid="backtest-empty"
      >
        <SearchX className="h-8 w-8 text-white/20 mx-auto mb-3" />
        <p className="text-sm text-white/60">Aucun trade généré par cette stratégie sur cette période</p>
        <p className="text-xs text-white/60 mt-1">Essaie une autre stratégie, paire ou période plus longue</p>
      </motion.div>
    );
  }

  const resultCards = [
    {
      label: 'P&L net simulé',
      value: formatPaperNumber(result.total_pnl_pct, true),
      unit: '%',
      sub: `${formatPaperNumber(result.total_pnl, true)} USDT`,
      icon: <TrendingUp className="h-4 w-4" />,
      color: result.total_pnl_pct >= 0 ? 'text-emerald-400' : 'text-red-400',
      bg: result.total_pnl_pct >= 0 ? 'bg-emerald-500/10 border-emerald-500/20' : 'bg-red-500/10 border-red-500/20',
    },
    {
      label: 'Win Rate',
      value: result.win_rate === null ? 'Indéfini' : formatPaperNumber(result.win_rate),
      unit: result.win_rate === null ? null : '%',
      sub: `${result.total_trades} trades`,
      icon: <Target className="h-4 w-4" />,
      color: 'text-[#FFD700]',
      bg: 'bg-[#FFD700]/10 border-[#FFD700]/20',
    },
    {
      label: 'Sharpe Ratio',
      value: result.sharpe_ratio === null ? 'Indéfini' : formatPaperNumber(result.sharpe_ratio),
      unit: null,
      sub: 'Estimation sur la période simulée',
      icon: <BarChart3 className="h-4 w-4" />,
      color: 'text-white',
      bg: 'bg-white/5 border-white/20',
    },
    {
      label: 'Max Drawdown',
      value: formatPaperNumber(result.max_drawdown_pct),
      unit: '%',
      sub: `Profit Factor: ${result.profit_factor === null ? 'Indéfini' : formatPaperNumber(result.profit_factor)}`,
      icon: <ArrowUpRight className="h-4 w-4" />,
      color: result.max_drawdown_pct > 15 ? 'text-red-400' : 'text-orange-400',
      bg: result.max_drawdown_pct > 15 ? 'bg-red-500/10 border-red-500/20' : 'bg-orange-500/10 border-orange-500/20',
    },
  ];

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -10 }}
        className="space-y-4"
        data-testid="backtest-results"
      >
        <div className="flex items-center gap-2">
          <BarChart3 className="h-5 w-5 text-[#FFD700]/60" />
          <h2 className="text-sm font-semibold text-white">Résultats du backtest</h2>
          <Badge variant="success" size="sm">
            Terminé
          </Badge>
        </div>

        <p className="text-xs text-white/60">Montants en USDT. Frais simulés déjà inclus : {formatPaperNumber(result.total_fees)} USDT. Les ratios indéfinis ne sont pas des zéros.</p>

        {/* KPI Grid */}
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,17rem),1fr))] gap-4">
          {resultCards.map((card, index) => (
            <motion.div
              key={card.label}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: index * 0.08 }}
              className={cn(
                'rounded-2xl border backdrop-blur-xl p-5 transition-all duration-300',
                card.bg
              )}
              data-testid={`result-${card.label.toLowerCase().replace(/\s+/g, '-')}`}
            >
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs text-white/60">{card.label}</span>
                <div className={cn('opacity-60', card.color)}>{card.icon}</div>
              </div>
              <p className={cn('text-xl font-bold font-mono', card.color)}>
                <span className="whitespace-nowrap" data-testid="backtest-kpi-number">{card.value}</span>{card.unit && <> <span>{card.unit}</span></>}
              </p>
              <p className="text-xs text-white/60 mt-1">{card.sub}</p>
            </motion.div>
          ))}
        </div>

        {/* Extra stats */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.4 }}
          className="rounded-2xl border border-white/[0.06] bg-white/[0.03] backdrop-blur-xl p-6"
        >
          <h3 className="text-xs text-white/60 mb-4 uppercase tracking-wider">
            Détails supplémentaires
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-6">
            <div>
              <p className="text-xs text-white/60 flex items-center gap-1">
                <Clock className="h-3 w-3" />
                Durée moy. trade
              </p>
              <p className="text-sm font-semibold text-white mt-1 font-mono">
                {formatHoldingTime(result.avg_holding_time_hours)}
              </p>
            </div>
            <div>
              <p className="text-xs text-white/60 flex items-center gap-1">
                <TrendingUp className="h-3 w-3" />
                Meilleur trade
              </p>
              <p className={`text-sm font-semibold mt-1 font-mono break-words ${result.best_trade < 0 ? 'text-red-400' : 'text-emerald-400'}`}>
                {formatPaperNumber(result.best_trade, true)} USDT
              </p>
            </div>
            <div>
              <p className="text-xs text-white/60 flex items-center gap-1">
                <DollarSign className="h-3 w-3" />
                Pire trade
              </p>
              <p className={`text-sm font-semibold mt-1 font-mono break-words ${result.worst_trade < 0 ? 'text-red-400' : 'text-emerald-400'}`}>
                {formatPaperNumber(result.worst_trade, true)} USDT
              </p>
            </div>
            <div>
              <p className="text-xs text-white/60 flex items-center gap-1">
                <BarChart3 className="h-3 w-3" />
                Profit Factor
              </p>
              <p className="text-sm font-semibold text-[#FFD700] mt-1 font-mono">
                {result.profit_factor === null ? 'Indéfini' : formatPaperNumber(result.profit_factor)}
              </p>
            </div>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}
