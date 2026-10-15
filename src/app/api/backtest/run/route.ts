import { recordedTimestamp, RECORDED_CACHE } from '@/lib/trading/recorded-performance';
import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { createReadOnlyServerClient as createServerClient } from '@/lib/supabase/request-client';
import { z } from 'zod';
import { runBacktest } from '@/lib/trading/backtest-engine';
import { MomentumStrategy } from '@/lib/trading/strategies/momentum';
import { MeanReversionStrategy } from '@/lib/trading/strategies/mean-reversion';
import { GridStrategy } from '@/lib/trading/strategies/grid';
import { ScalpingStrategy } from '@/lib/trading/strategies/scalping';
import { SwingStrategy } from '@/lib/trading/strategies/swing';
import { DCAStrategy } from '@/lib/trading/strategies/dca';
import { SmartEntryStrategy } from '@/lib/trading/strategies/smart-entry';
import { PLAN_LIMITS } from '@/lib/utils/constants';
import type { MidasPlan } from '@/types/stripe';
import type { Candle, BacktestConfig } from '@/types/trading';
import type { BaseStrategy } from '@/lib/trading/strategies/base-strategy';
import { fetchHistoricalKlines } from '@/lib/exchange/kraken-public';
import { historicalWindow } from '@/lib/exchange/candle-contract';
import { BACKTEST_STRATEGIES, BACKTEST_TIMEFRAMES, backtestWarmup, boundedBacktestRetryAfter } from '@/lib/trading/backtest-contract';
import { checkRateLimit } from '@/lib/utils/rate-limiter';

const bodySchema = z.object({
  pair: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{2,15}\/USDT$/),
  startDate: z.string().datetime({ offset: true }).or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)),
  endDate: z.string().datetime({ offset: true }).or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)),
  strategy: z.enum(BACKTEST_STRATEGIES),
  capital: z.number().positive().max(10000000).default(10000),
  stopLossPct: z.number().min(0.1).max(50).default(3),
  takeProfitPct: z.number().min(0.1).lt(100).default(6),
  timeframe: z.enum(BACKTEST_TIMEFRAMES).default('4h'),
  leverage: z.literal(1).default(1),
});

async function getAuthUser() {
  const cookieStore = await cookies();
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() { return cookieStore.getAll(); },
        setAll() {},
      },
    }
  );
  const { data: { user }, error } = await supabase.auth.getUser();
  return { user: error ? null : user, supabase };
}

function createStrategy(strategyName: string, pair: string, timeframe: string, capital: number): BaseStrategy {
  const config = {
    pair,
    timeframe,
    risk_per_trade: 0.02,
    allocated_capital: capital,
  };

  switch (strategyName) {
    case 'momentum':
      return new MomentumStrategy(config);
    case 'mean_reversion':
      return new MeanReversionStrategy(config);
    case 'grid':
      return new GridStrategy(config);
    case 'scalping':
      return new ScalpingStrategy(config);
    case 'swing':
      return new SwingStrategy(config);
    case 'dca':
      return new DCAStrategy(config);
    case 'smart_entry':
      return new SmartEntryStrategy(config);
    default:
      throw new Error('Unsupported backtest strategy');
  }
}

export async function POST(request: Request) {
  try {
    request.signal.throwIfAborted();
    const { user, supabase } = await getAuthUser();
    if (!user) {
      return NextResponse.json({ code: 'UNAUTHENTICATED', error: 'Non autorise' }, { status: 401, headers: RECORDED_CACHE });
    }

    const rl = await checkRateLimit(user.id, 'free' as MidasPlan);
    if (!rl.allowed) {
      const retry_after_ms = boundedBacktestRetryAfter(rl.reset - Date.now());
      return NextResponse.json({ code: 'RATE_LIMITED', error: 'Trop de requêtes, réessaie dans un instant.', retry_after_ms },
        { status: 429, headers: { ...RECORDED_CACHE, ...(retry_after_ms === undefined ? {} : { 'Retry-After': String(Math.ceil(retry_after_ms / 1000)) }) } });
    }

    const body = await request.json().catch(() => null);
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ code: 'INVALID_QUERY', error: 'Donnees invalides', details: parsed.error.flatten() }, { status: 400, headers: RECORDED_CACHE });
    }

    const { pair, startDate, endDate, strategy, capital, stopLossPct, takeProfitPct, timeframe, leverage } = parsed.data;

    // Verify pro+ plan
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('id, plan, role')
      .eq('id', user.id)
      .single();

    if (profileError) return NextResponse.json({ code: 'PROFILE_UNAVAILABLE', error: 'Profil indisponible.' }, { status: 503, headers: RECORDED_CACHE });
    if (!profile) {
      return NextResponse.json({ code: 'PROFILE_NOT_FOUND', error: 'Profil introuvable' }, { status: 404, headers: RECORDED_CACHE });
    }

    if (profile.role !== 'super_admin') {
      const plan = (profile.plan as MidasPlan) ?? 'free';
      const hasBacktest = PLAN_LIMITS[plan]?.limits.backtesting ?? false;
      if (!hasBacktest) {
        return NextResponse.json(
          { code: 'PLAN_REQUIRED', error: 'Le backtesting necessite un plan Pro ou superieur', required_plan: 'pro' },
          { status: 403, headers: RECORDED_CACHE }
        );
      }
    }

    // Validate date range
    const parseDate = (value: string) => recordedTimestamp(/^\d{4}-\d{2}-\d{2}$/.test(value) ? value + 'T00:00:00Z' : value);
    const startMs = parseDate(startDate), endMs = parseDate(endDate);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs || endMs > Date.now()) {
      return NextResponse.json({ code: 'INVALID_QUERY', error: 'Période invalide. Bornes [début, fin) en UTC.' }, { status: 400, headers: RECORDED_CACHE });
    }

    const maxRangeMs = 732 * 24 * 60 * 60 * 1000;
    if (endMs - startMs > maxRangeMs) {
      return NextResponse.json({ code: 'INVALID_QUERY', error: 'La plage de dates ne peut pas depasser 2 ans' }, { status: 400, headers: RECORDED_CACHE });
    }

    let window;
    try { window = historicalWindow(startMs, endMs, timeframe); }
    catch { return NextResponse.json({ code: 'INVALID_QUERY', error: 'Choisis une periode plus courte ou des bougies plus longues (5000 bougies maximum).' }, { status: 400, headers: RECORDED_CACHE }); }
    if (window.count > 720) {
      return NextResponse.json({ code: 'KRAKEN_HISTORY_LIMIT', error: 'Kraken limite les historiques OHLC a 720 bougies. Choisis une periode plus courte.' },
        { status: 400, headers: RECORDED_CACHE });
    }
    request.signal.throwIfAborted();
    const marketData = await fetchHistoricalKlines(pair, timeframe, startMs, endMs, { signal: request.signal });
    request.signal.throwIfAborted();
    const candles = marketData.candles as Candle[];

    if (!marketData.complete || !Array.isArray(candles) || candles.length !== window.count ||
        marketData.first !== window.first || marketData.endExclusive !== window.endExclusive ||
        candles[0]?.timestamp !== window.first || !marketData.sources.length ||
        candles.length < backtestWarmup(strategy) + 2) {
      const read = 'read' in marketData ? marketData.read : undefined;
      const retry_after_ms = boundedBacktestRetryAfter(read?.retry_after_ms);
      const code = read?.reason === 'timeout' ? 'HISTORY_TIMEOUT'
        : read?.status === 429 || read?.reason === 'provider_cooldown' ? 'HISTORY_RATE_LIMITED' : 'HISTORY_INCOMPLETE';
      return NextResponse.json({ code, error: 'Historique reel insuffisant pour cette periode; aucun backtest synthetique genere', retry_after_ms },
        { status: 503, headers: { ...RECORDED_CACHE, ...(retry_after_ms === undefined ? {} : { 'Retry-After': String(Math.ceil(retry_after_ms / 1000)) }) } });
    }

    // Build backtest config
    const config: BacktestConfig = {
      symbol: pair,
      timeframe: timeframe as BacktestConfig['timeframe'],
      strategy,
      start_date: startDate,
      end_date: endDate,
      initial_capital: capital,
      leverage,
      fee_rate: 0.001,
      slippage_pct: 0.05,
      take_profit_pct: takeProfitPct,
      stop_loss_pct: stopLossPct,
      trailing_stop: false,
      trailing_stop_pct: 1,
      max_concurrent_positions: 1,
      use_ai_signals: false,
      custom_params: {},
    };

    // Create strategy instance
    const strategyInstance = createStrategy(strategy, pair, timeframe, capital);

    // Run backtest
    const result = await runBacktest(config, candles, strategyInstance);
    request.signal.throwIfAborted();

    return NextResponse.json({ result, market_data_source: marketData.sources.join(', '),
      coverage: { complete: true, first_open_time: marketData.first, end_exclusive: marketData.endExclusive,
        candles: candles.length, warmup_candles: backtestWarmup(strategy) }, currency: 'USDT', pnl_basis: 'net',
      assumptions: { execution: 'next_bar_open', intrabar: 'stop_before_target', fees: 'simulated', slippage: 'fixed_percentage', finalPosition: 'forced_closed', valuation: 'bar_close', monthlyReturns: 'realized_cash_without_empty_months' } }, { headers: RECORDED_CACHE });
  } catch {
    if (request.signal.aborted) return NextResponse.json({ code: 'BACKTEST_CANCELLED', error: 'Simulation annulée. Aucun résultat valide.' }, { status: 503, headers: RECORDED_CACHE });
    return NextResponse.json({ code: 'BACKTEST_UNAVAILABLE', error: 'Simulation indisponible ou incomplète. Aucun résultat valide.' }, { status: 503, headers: RECORDED_CACHE });
  }
}
