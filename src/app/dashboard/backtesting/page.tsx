'use client';

import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { FlaskConical, Play, Lock, Zap, AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { useAuth } from '@/hooks/useAuth';
import BacktestResults from './BacktestResults';
import { requestBacktest, type BacktestReply } from '@/lib/trading/backtest-client';
import {
  pairOptions,
  periodOptions,
  periodToDates,
  strategyOptions,
  slOptions,
  tpOptions,
} from './constants';

const metricWarnings: Record<string, string> = {
  annualization_assumes_uncorrelated_returns: 'Les ratios annualisés supposent des rendements non corrélés dans le temps.',
  simulated_fees_and_slippage: 'Les frais et le glissement de prix sont simulés, pas des coûts d’exécution observés.',
  stop_before_target_if_intrabar_order_unknown: 'Si stop et objectif sont touchés dans la même bougie sans ordre connu, le stop est appliqué en premier.',
  trailing_extremes_apply_next_bar: 'Les nouveaux extrêmes du stop suiveur ne s’appliquent qu’à la bougie suivante.',
  final_position_forced_closed: 'Toute position encore ouverte est clôturée artificiellement à la fin de la période.',
  historical_simulation_not_future_guarantee: 'Cette simulation historique ne garantit aucun résultat futur.',
  no_closed_trades: 'Aucune transaction clôturée : les statistiques de transactions ne sont pas disponibles.',
  short_history_less_than_30_days: 'Historique inférieur à 30 jours : les ratios annualisés sont peu représentatifs.',
  invalid_or_irregular_equity: 'Courbe de capital invalide ou irrégulière : certains ratios ne sont pas calculables.',
  sharpe_undefined: 'Ratio de Sharpe indéfini avec ces observations.',
  sortino_undefined: 'Ratio de Sortino indéfini avec ces observations.',
  profit_factor_undefined: 'Facteur de profit indéfini avec ces observations.',
};

export default function BacktestingPage() {
  const { profile, loading: authLoading } = useAuth();
  const [pair, setPair] = useState('BTC/USDT');
  const [period, setPeriod] = useState('3m');
  const [strategy, setStrategy] = useState('momentum');
  const [capital, setCapital] = useState('10000');
  const [sl, setSl] = useState('2');
  const [tp, setTp] = useState('5');
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<BacktestReply | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [planRequired, setPlanRequired] = useState(false);
  const activeRequest = useRef<AbortController | null>(null);
  const errorRef = useRef<HTMLDivElement | null>(null);
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; activeRequest.current?.abort(); }; }, []);
  useEffect(() => {
    if (!error) return;
    const alert = errorRef.current;
    if (!alert) return;
    alert.focus({ preventScroll: true });
    if (typeof alert.scrollIntoView === 'function') {
      alert.scrollIntoView({ block: 'center', inline: 'nearest' });
    }
  }, [error]);

  const isFreeUser = !authLoading && (profile?.plan ?? 'free') === 'free';

  const handleRun = async () => {
    if (activeRequest.current || authLoading) return;
    const numericCapital = Number(capital);
    if (!Number.isFinite(numericCapital) || numericCapital <= 0 || numericCapital > 10_000_000) {
      setResult(null);
      setError('Saisis un capital supérieur à zéro et inférieur ou égal à 10 000 000 USDT.');
      return;
    }
    const controller = new AbortController();
    activeRequest.current = controller;
    const timer = setTimeout(() => controller.abort(), 30_000);
    setRunning(true);
    setResult(null);
    setError(null);
    setPlanRequired(false);

    try {
      const { startDate, endDate } = periodToDates(period);
      const reply = await requestBacktest({
        pair, startDate, endDate, strategy, capital: numericCapital,
        stopLossPct: Number(sl), takeProfitPct: Number(tp), timeframe: '4h',
      }, controller.signal);
      const expected = { execution: 'next_bar_open', intrabar: 'stop_before_target', fees: 'simulated', slippage: 'fixed_percentage', finalPosition: 'forced_closed', valuation: 'bar_close', monthlyReturns: 'realized_cash_without_empty_months' };
      if (!reply.assumptions || Object.entries(expected).some(([key, value]) => reply.assumptions[key as keyof typeof expected] !== value)
        || reply.result.summary.metric_warnings.some((warning) => typeof warning !== 'string')) throw new Error('Hypothèses non vérifiables');
      if (mounted.current && !controller.signal.aborted) setResult(reply);
    } catch (e) {
      if (!mounted.current) return;
      const message = e instanceof Error ? e.message : '';
      if (message === 'Le backtesting necessite un plan Pro ou superieur') setPlanRequired(true);
      setError(controller.signal.aborted ? 'Délai de simulation dépassé. Tes paramètres sont conservés.'
        : message === 'Non autorise' ? 'Session expirée. Reconnecte-toi.'
        : message === 'Trop de requêtes, réessaie dans un instant.' ? message
        : 'Simulation refusée, indisponible ou résultat non vérifiable. Vérifie les paramètres puis réessaie. Aucun indicateur confirmé.');
    } finally {
      clearTimeout(timer);
      activeRequest.current = null;
      if (mounted.current) setRunning(false);
    }
  };

  return (
    <div className="space-y-6" data-testid="backtesting-page">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-white font-[family-name:var(--font-orbitron)]">
          Backtesting
        </h1>
        <p className="text-sm text-white/60 mt-1">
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
            <p className="text-xs text-white/60 mt-1">
              Ton accès est vérifié par le serveur. La souscription est actuellement indisponible.
            </p>
          </div>
          <Button
            variant="primary"
            size="sm"
            icon={<Zap className="h-4 w-4" />}
            data-testid="upgrade-button"
            disabled
          >
            Souscription indisponible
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

        <fieldset disabled={running || authLoading} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <Select
            label="Paire"
            options={pairOptions}
            value={pair}
            onChange={setPair}
          />
          <Select
            label="Période"
            options={periodOptions}
            value={period}
            onChange={setPeriod}
          />
          <Select
            label="Stratégie"
            options={strategyOptions}
            value={strategy}
            onChange={setStrategy}
          />
          <div className="space-y-1.5">
            <label className="block text-xs text-white/60" htmlFor="capital">Capital initial (USDT)</label>
            <input id="capital"
              type="number"
              value={capital}
              onChange={(e) => setCapital(e.target.value)}
              min="0.00000001"
              max="10000000"
              step="any"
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
        </fieldset>

        <div className="mt-6 flex justify-end">
          <Button
            variant="primary"
            size="lg"
            icon={<Play className="h-4 w-4" />}
            loading={running}
            disabled={authLoading}
            onClick={handleRun}
            data-testid="run-backtest-button"
          >
            {running ? 'Simulation en cours...' : 'Lancer le Backtest'}
          </Button>
        </div>
      </motion.div>

      {error && (
        <div
          ref={errorRef}
          role="alert"
          tabIndex={-1}
          className="flex scroll-mt-20 items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70"
          data-testid="backtest-error"
        >
          <AlertCircle className="size-5 text-amber-400 flex-shrink-0 mt-0.5" />
          <div className="text-sm text-amber-100/80">{error}</div>
        </div>
      )}

      {result && <div className="space-y-2 text-sm text-white/70 break-words" role="status">
        <p>Source : {result.market_data_source}. Couverture complète : {result.coverage.candles} bougies de 4 h, dont {result.coverage.warmup_candles} de préparation. Fenêtre UTC du {new Date(result.coverage.first_open_time).toLocaleString('fr-FR', { timeZone: 'UTC' })} au {new Date(result.coverage.end_exclusive).toLocaleString('fr-FR', { timeZone: 'UTC' })} (fin exclue).</p>
        <p>Hypothèses : exécution à l’ouverture suivante, stop prioritaire si stop et objectif sont touchés, frais et glissement simulés, position finale clôturée. Valorisation en fin de bougie ; rendements mensuels réalisés, mois sans clôture omis.</p>
        {result.result.summary.metric_warnings.map((warning, index) => <p key={index}>{Object.hasOwn(metricWarnings, warning) ? metricWarnings[warning] : `Limite statistique non reconnue : ${warning}`}</p>)}
      </div>}
      <BacktestResults result={result?.result.summary ?? null} />
    </div>
  );
}
