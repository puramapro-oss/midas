'use client';

import { useState } from 'react';
import { motion } from 'framer-motion';
import { FlaskConical, Play, Lock, Zap, AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { useAuth } from '@/hooks/useAuth';
import type { BacktestSummary } from '@/types/trading';
import BacktestResults from './BacktestResults';
import {
  pairOptions,
  periodOptions,
  periodToDates,
  strategyOptions,
  slOptions,
  tpOptions,
} from './constants';

export default function BacktestingPage() {
  const { profile, loading: authLoading } = useAuth();
  const [pair, setPair] = useState('BTC/USDT');
  const [period, setPeriod] = useState('3m');
  const [strategy, setStrategy] = useState('momentum');
  const [capital, setCapital] = useState('10000');
  const [sl, setSl] = useState('2');
  const [tp, setTp] = useState('5');
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<BacktestSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [planRequired, setPlanRequired] = useState(false);

  const isFreeUser = !authLoading && (profile?.plan ?? 'free') === 'free';

  const handleRun = async () => {
    setRunning(true);
    setResult(null);
    setError(null);
    setPlanRequired(false);

    try {
      const { startDate, endDate } = periodToDates(period);
      const res = await fetch('/api/backtest/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pair,
          startDate,
          endDate,
          strategy,
          capital: Number(capital) || 10000,
          stopLossPct: Number(sl) || 2,
          takeProfitPct: Number(tp) || 5,
          timeframe: '4h',
        }),
      });

      const json = await res.json();

      if (res.status === 403) {
        setPlanRequired(true);
        return;
      }
      if (res.status === 503) {
        setError('Historique réel insuffisant pour cette période. Essaie une période plus longue ou une autre paire.');
        return;
      }
      if (res.status === 429) {
        setError('Trop de requêtes, réessaie dans un instant.');
        return;
      }
      if (!res.ok) {
        setError(json.error ?? `Erreur ${res.status}`);
        return;
      }

      setResult(json.result.summary as BacktestSummary);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur de connexion');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-6" data-testid="backtesting-page">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-white font-[family-name:var(--font-orbitron)]">
          Backtesting
        </h1>
        <p className="text-sm text-white/40 mt-1">
          Teste tes stratégies sur des données historiques réelles — aucun ordre réel, aucune garantie de
          performance future.
        </p>
      </div>

      {/* Free user upgrade prompt */}
      {(isFreeUser || planRequired) && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="rounded-2xl border border-[#FFD700]/20 bg-[#FFD700]/[0.03] p-6 flex flex-col sm:flex-row items-start sm:items-center gap-4"
          data-testid="upgrade-prompt"
        >
          <div className="w-12 h-12 rounded-xl bg-[#FFD700]/10 border border-[#FFD700]/20 flex items-center justify-center shrink-0">
            <Lock className="h-5 w-5 text-[#FFD700]" />
          </div>
          <div className="flex-1 min-w-0">
            <h3 className="text-sm font-semibold text-white">
              Fonctionnalité Premium
            </h3>
            <p className="text-xs text-white/40 mt-1">
              Le backtesting est réservé aux plans Pro et supérieurs. Accède à des simulations illimitées,
              toutes les stratégies et des rapports détaillés.
            </p>
          </div>
          <Button
            variant="primary"
            size="sm"
            icon={<Zap className="h-4 w-4" />}
            data-testid="upgrade-button"
          >
            Passer à Pro
          </Button>
        </motion.div>
      )}

      {/* Configuration Form */}
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="rounded-2xl border border-white/[0.06] bg-white/[0.03] backdrop-blur-xl p-6"
        data-testid="backtest-form"
      >
        <div className="flex items-center gap-2 mb-6">
          <FlaskConical className="h-5 w-5 text-[#FFD700]/60" />
          <h2 className="text-sm font-semibold text-white">Configuration du backtest</h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <Select
            label="Paire"
            options={pairOptions}
            value={pair}
            onChange={setPair}
          />
          <Select
            label="Periode"
            options={periodOptions}
            value={period}
            onChange={setPeriod}
          />
          <Select
            label="Strategie"
            options={strategyOptions}
            value={strategy}
            onChange={setStrategy}
          />
          <div className="space-y-1.5">
            <label className="block text-xs text-white/40" htmlFor="capital">Capital initial ($)</label>
            <input id="capital"
              type="number"
              value={capital}
              onChange={(e) => setCapital(e.target.value)}
              min="100"
              step="100"
              className="w-full h-11 px-4 rounded-xl border border-white/[0.08] bg-white/[0.03] text-sm text-white outline-none transition-all duration-200 hover:border-white/[0.12] focus:border-[#FFD700]/50 focus:shadow-[0_0_12px_rgba(255,215,0,0.15)] font-mono"
              data-testid="capital-input"
            />
          </div>
          <Select
            label="Stop Loss"
            options={slOptions}
            value={sl}
            onChange={setSl}
          />
          <Select
            label="Take Profit"
            options={tpOptions}
            value={tp}
            onChange={setTp}
          />
        </div>

        <div className="mt-6 flex justify-end">
          <Button
            variant="primary"
            size="lg"
            icon={<Play className="h-4 w-4" />}
            loading={running}
            onClick={handleRun}
            data-testid="run-backtest-button"
          >
            {running ? 'Simulation en cours...' : 'Lancer le Backtest'}
          </Button>
        </div>
      </motion.div>

      {error && (
        <div
          className="flex items-start gap-3 p-4 rounded-xl border border-amber-500/30 bg-amber-500/5"
          data-testid="backtest-error"
        >
          <AlertCircle className="size-5 text-amber-400 flex-shrink-0 mt-0.5" />
          <div className="text-sm text-amber-100/80">{error}</div>
        </div>
      )}

      <BacktestResults result={result} />
    </div>
  );
}
