import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
type MockProfile = { id: string; full_name: string; plan: string; onboarding_completed: boolean };
const mocks = vi.hoisted(() => ({ auth: { user: { id: 'alice', email: 'alice@example.test' } as {id:string;email:string}|null, loading: false,
  profile: { id: 'alice', full_name: 'Alice', plan: 'pro', onboarding_completed: true } as MockProfile | null, refetch: vi.fn() }, notificationAccount: vi.fn(), success: vi.fn(), single: vi.fn(), update: vi.fn() }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => mocks.auth }));
vi.mock('@/hooks/useNotificationSession', () => ({
  useNotificationSession: () => mocks.auth.user && { accountId: mocks.notificationAccount() ?? mocks.auth.user.id, generation: 1 },
}));
vi.mock('sonner', () => ({ toast: { success: mocks.success } }));
vi.mock('next-intl', () => ({ useLocale: () => 'fr' }));
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({ from: () => ({ update: mocks.update }) }) }));
import MarketsPage from './markets/page';
import ChatPage from './chat/page';
import SettingsPage from './settings/page';
import TradingTab from '@/components/settings/TradingTab';
import BacktestingPage from './backtesting/page';
import { TRACKED_ASSETS } from './markets/constants';
import { historicalWindow } from '@/lib/exchange/candle-contract';
import type { BacktestRequest } from '@/lib/trading/backtest-client';

let root: Root, container: HTMLDivElement;
const network = vi.fn();
const reply = (body: unknown, status=200) => ({ ok: status>=200 && status<300, status, json: async()=>body });
const deferred = <T,>() => { let resolve!: (value:T)=>void; const promise = new Promise<T>(r=>{resolve=r;}); return {promise,resolve}; };
beforeEach(()=>{
  vi.clearAllMocks(); mocks.notificationAccount.mockReset(); vi.stubGlobal('fetch',network); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  mocks.auth.user={id:'alice',email:'alice@example.test'}; mocks.auth.profile={id:'alice',full_name:'Alice',plan:'pro',onboarding_completed:true}; mocks.auth.loading=false;
  mocks.update.mockImplementation(()=>({eq:()=>({select:()=>({single:mocks.single})})})); mocks.auth.refetch.mockResolvedValue(undefined);
  container=document.createElement('div');document.body.append(container);root=createRoot(container);
});
afterEach(async()=>{await act(async()=>root.unmount());container.remove();vi.restoreAllMocks();vi.unstubAllGlobals();vi.useRealTimers();});
const mount=async(node:React.ReactNode)=>{await act(async()=>root.render(node));};
const click=async(selector:string)=>{await act(async()=>{(container.querySelector(selector) as HTMLButtonElement).click();});};
const text=()=>container.textContent??'';
async function input(selector:string,value:string){await act(async()=>{const el=container.querySelector(selector) as HTMLInputElement|HTMLTextAreaElement;Object.getOwnPropertyDescriptor(el instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,'value')!.set!.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true}));});}
function prices(){return {source:'coingecko',currency:'USD',indicative:true,prices:Object.fromEntries(TRACKED_ASSETS.map(a=>[a.geckoId,{usd:42,usd_24h_change:1.5,usd_24h_vol:120000,last_updated_at:Date.now()/1000}]))};}

describe('marchés — provenance, devise et reprise',()=>{
  it('montre USD, source, date UTC et absence de courbe au lieu de données USDT mélangées',async()=>{
    network.mockResolvedValue(reply(prices()));await mount(<MarketsPage/>);expect(text()).toContain('BTC/USD');expect(text()).not.toContain('BTC/USDT');expect(text()).toContain('8/8');expect(text()).toContain('UTC');expect(network).toHaveBeenCalledTimes(1);
  });
  it.each(['currency','missing','stale','invalid'])('refuse %s sans fabriquer un tableau vide',async(mode)=>{
    const body=prices();if(mode==='currency')body.currency='USDT';if(mode==='missing')delete body.prices.bitcoin;if(mode==='stale')body.prices.bitcoin.last_updated_at=0;if(mode==='invalid')body.prices.bitcoin.usd=NaN;
    network.mockResolvedValue(reply(body));await mount(<MarketsPage/>);expect(container.querySelector('[role="alert"]')).not.toBeNull();expect(container.querySelector('table')).toBeNull();
  });
  it('préserve recherche et filtre lors de 200 vers 503 et retire les anciens prix',async()=>{
    network.mockResolvedValueOnce(reply(prices())).mockResolvedValueOnce(reply({},503));await mount(<MarketsPage/>);await input('input','Bitcoin');await click('[data-testid="filter-gainers"]');await click('[data-testid="markets-refresh"]');
    expect((container.querySelector('input') as HTMLInputElement).value).toBe('Bitcoin');expect(container.querySelector('[aria-pressed="true"]')?.textContent).toBe('Top Gainers');expect(container.querySelector('table')).toBeNull();expect(text()).not.toContain('42,00');
  });
  it('annule au démontage et ignore sa réponse tardive',async()=>{
    const old=deferred<ReturnType<typeof reply>>();network.mockReturnValue(old.promise);await mount(<MarketsPage/>);const signal=network.mock.calls[0][1].signal;await mount(<p>Autre parcours</p>);await act(async()=>old.resolve(reply(prices())));expect(signal.aborted).toBe(true);expect(text()).toBe('Autre parcours');
  });
});

describe('chat — confirmation et saisie',()=>{
  it.each([401,403,429,503])('HTTP %s conserve le brouillon sans faux message assistant',async(status)=>{
    network.mockResolvedValue(reply({},status));await mount(<ChatPage/>);await input('textarea','Ma question');await click('[data-testid="chat-send"]');expect((container.querySelector('textarea') as HTMLTextAreaElement).value).toBe('Ma question');expect(container.querySelectorAll('[data-testid^="message-"]').length).toBe(0);expect(container.querySelector('[role="alert"]')).not.toBeNull();expect(text()).toContain('Non disponible');
  });
  it('déduplique et conserve le nouveau brouillon arrivé pendant une réponse',async()=>{
    const pending=deferred<ReturnType<typeof reply>>();network.mockReturnValue(pending.promise);await mount(<ChatPage/>);await input('textarea','Première');await act(async()=>{const b=container.querySelector('[data-testid="chat-send"]') as HTMLButtonElement;b.click();b.click();});await input('textarea','Deuxième');
    await act(async()=>pending.resolve(reply({response:'Réponse pédagogique',conversationId:'11111111-1111-4111-8111-111111111111'})));expect(network).toHaveBeenCalledTimes(1);expect((container.querySelector('textarea') as HTMLTextAreaElement).value).toBe('Deuxième');expect(container.querySelectorAll('[data-testid^="message-"]').length).toBe(2);expect(text()).toContain('Non disponible');
  });
  it('ignore la réponse de la conversation effacée',async()=>{
    const pending=deferred<ReturnType<typeof reply>>();network.mockReturnValue(pending.promise);await mount(<ChatPage/>);await input('textarea','Question');await click('[data-testid="chat-send"]');const signal=network.mock.calls[0][1].signal;await click('[data-testid="clear-chat-button"]');await act(async()=>pending.resolve(reply({response:'Obsolète',conversationId:'11111111-1111-4111-8111-111111111111'})));expect(signal.aborted).toBe(true);expect(text()).not.toContain('Obsolète');
  });
  it('ne soumet pas la validation IME et refuse un 200 invalide',async()=>{
    network.mockResolvedValue(reply({response:'',conversationId:'wrong'}));await mount(<ChatPage/>);await input('textarea','Question');await act(async()=>container.querySelector('textarea')!.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',isComposing:true,bubbles:true})));expect(network).not.toHaveBeenCalled();await click('[data-testid="chat-send"]');expect(text()).toContain('non vérifiable');
  });
});

describe('paramètres — sauvegarde réelle et identité',()=>{
  it.each(['immédiat', 'tardif'])('préserve les opt-outs du profil %s lors de la première sauvegarde des préférences', async (timing) => {
    const profile = { ...mocks.auth.profile!, notifications_email_daily: false, notifications_push: false };
    mocks.auth.profile = timing === 'immédiat' ? profile : null;
    const defaults = { email_enabled: true, push_enabled: true, trading_signals: true, community_updates: true, marketing: false };
    const expected = { ...defaults, email_enabled: false, push_enabled: false };
    network.mockResolvedValueOnce(reply({ preferences: defaults, persisted: false }))
      .mockResolvedValueOnce(reply({ preferences: expected, persisted: true }));

    function SettingsWithFastClick({ ready }: { ready: boolean }) {
      React.useLayoutEffect(() => {
        // Simule un clic dès la réactivation du fieldset, avant les effets de chargement.
        if (ready) container.querySelector<HTMLButtonElement>('[data-testid="notification-preferences-save"]')?.click();
      }, [ready]);
      return <SettingsPage />;
    }
    await mount(<SettingsWithFastClick ready={false} />);
    const tab = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(item => item.textContent === 'Notifications');
    await act(async () => tab!.click());

    if (timing === 'tardif') {
      mocks.auth.profile = profile;
      await mount(<SettingsWithFastClick ready />);
      expect(network.mock.calls.filter(([, init]) => init.method === 'PATCH')).toEqual([]);
    }
    const switches = [...container.querySelectorAll('[role="switch"]')];
    expect(switches).toHaveLength(5);
    expect(switches[0].getAttribute('aria-checked')).toBe('false');
    expect(switches[1].getAttribute('aria-checked')).toBe('false');
    expect(container.querySelector('[data-testid="settings-save-button"]')).toBeNull();
    await click('[data-testid="notification-preferences-save"]');
    expect(network).toHaveBeenLastCalledWith('/api/notifications/preferences', expect.objectContaining({
      method: 'PATCH',
      headers: expect.objectContaining({ 'x-midas-account-id': 'alice' }),
      body: JSON.stringify(expected),
    }));
    expect(mocks.update).not.toHaveBeenCalled();
    expect(text()).toContain('Préférences enregistrées.');
  });
  it('bloque les réglages si la relecture du profil échoue ou si la session a changé', async () => {
    const profile = mocks.auth.profile;
    mocks.auth.profile = null;
    await mount(<SettingsPage />);
    const tab = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(item => item.textContent === 'Notifications');
    await act(async () => tab!.click());
    // useAuth absorbe les erreurs de transport et conserve un profil null.
    await click('[data-testid="notification-profile-retry"]');
    expect(mocks.auth.refetch).toHaveBeenCalledOnce();
    expect(container.querySelector('[role="switch"]')).toBeNull();
    expect(network).not.toHaveBeenCalled();
    mocks.auth.profile = profile;
    mocks.notificationAccount.mockReturnValue('bob');
    await mount(<SettingsPage />);
    expect(container.querySelector('[data-testid="notification-preferences-save"]')).toBeNull();
    expect(network).not.toHaveBeenCalled();
  });
  it('une erreur ou une absence de ligne confirmée préserve le nom sans toast succès',async()=>{
    mocks.single.mockResolvedValue({data:null,error:null});await mount(<SettingsPage/>);await input('[data-testid="settings-name-input"]','Nom très long '.repeat(12));await click('[data-testid="settings-save-button"]');expect(text()).toContain('non confirmé');expect((container.querySelector('[data-testid="settings-name-input"]') as HTMLInputElement).value).toContain('Nom très long');expect(mocks.success).not.toHaveBeenCalled();expect(mocks.update).toHaveBeenCalledWith({full_name:'Nom très long '.repeat(12).trim()});
  });
  it('déduplique et confirme seulement la ligne du compte courant',async()=>{
    const pending=deferred<{data:{id:string};error:null}>();mocks.single.mockReturnValue(pending.promise);await mount(<SettingsPage/>);await act(async()=>{const b=container.querySelector('[data-testid="settings-save-button"]') as HTMLButtonElement;b.click();b.click();});expect(mocks.update).toHaveBeenCalledTimes(1);expect(mocks.success).not.toHaveBeenCalled();await act(async()=>pending.resolve({data:{id:'alice'},error:null}));expect(mocks.success).toHaveBeenCalledTimes(1);
  });
  it('un refetch ne remplace pas les saisies et une déconnexion les retire',async()=>{
    await mount(<SettingsPage/>);await input('[data-testid="settings-name-input"]','Brouillon');mocks.auth.profile={...mocks.auth.profile!,full_name:'Ancienne valeur serveur'};await mount(<SettingsPage/>);expect((container.querySelector('[data-testid="settings-name-input"]') as HTMLInputElement).value).toBe('Brouillon');mocks.auth.user=null;await mount(<SettingsPage/>);expect(text()).not.toContain('Brouillon');expect(text()).toContain('Session expirée');
  });
  it('charge les plafonds par fournisseur sans inventer de réglages financiers',async()=>{
    network.mockResolvedValue(reply({configured:true,ceilings:{maxOrderNotional:100,maxExposure:500,maxDailyLoss:50,maxOpenPositions:3,maxLeverage:1,maxDataAgeMs:5000,maxSpreadBps:10,maxSlippageBps:10},settings:null,liveTradingEnabled:false}));
    await mount(<SettingsPage/>);const tab=container.querySelector('[role="tab"]') as HTMLButtonElement;tab.focus();await act(async()=>tab.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true})));await act(async()=>{});
    expect(network).toHaveBeenCalledWith('/api/risk-settings?provider=kraken',expect.objectContaining({cache:'no-store'}));expect(container.querySelector('fieldset')?.disabled).toBe(false);expect((container.querySelector('[data-testid="risk-maxOrderNotional"]') as HTMLInputElement).value).toBe('');expect((container.querySelector('[data-testid="risk-settings-save"]') as HTMLButtonElement).disabled).toBe(true);expect(document.activeElement?.textContent).toBe('Trading');
  });
  it('confirme la version sauvegardée puis la recharge après actualisation',async()=>{
    const ceilings={maxOrderNotional:100,maxExposure:500,maxDailyLoss:50,maxOpenPositions:3,maxLeverage:1,maxDataAgeMs:5000,maxSpreadBps:10,maxSlippageBps:10};
    const values={...ceilings,maxOrderNotional:25,maxExposure:125,maxDailyLoss:15,maxOpenPositions:2,maxDataAgeMs:3000,maxSpreadBps:8,maxSlippageBps:7,emergencyStop:true};
    network.mockResolvedValueOnce(reply({configured:true,ceilings,settings:null,liveTradingEnabled:false}))
      .mockResolvedValueOnce(reply({provider:'kraken',settings:{...values,version:1,updatedAt:'2026-10-15T20:00:00.000Z'},liveTradingEnabled:false}))
      .mockResolvedValueOnce(reply({configured:true,ceilings,settings:{...values,version:1,updatedAt:'2026-10-15T20:00:00.000Z'},liveTradingEnabled:false}));
    await mount(<TradingTab key="before-save"/>);
    for(const [key,value] of Object.entries(values)) if(key!=='emergencyStop') await input(`[data-testid="risk-${key}"]`,String(value));
    await click('[data-testid="risk-settings-save"]');
    expect(text()).toContain('Version enregistrée : 1');expect(mocks.success).toHaveBeenCalledTimes(1);
    await mount(<TradingTab key="after-refresh"/>);await act(async()=>{});
    expect(text()).toContain('Version enregistrée : 1');
    expect((container.querySelector('[data-testid="risk-maxOrderNotional"]') as HTMLInputElement).value).toBe('25');
    expect(network).toHaveBeenCalledTimes(3);
  });
});

function flatBacktest(request:BacktestRequest){
  const w=historicalWindow(Date.parse(request.startDate),Date.parse(request.endDate),'4h');
  const summary={total_trades:0,winning_trades:0,losing_trades:0,breakeven_trades:0,total_pnl:0,total_pnl_pct:0,max_drawdown:0,max_drawdown_pct:0,max_consecutive_wins:0,max_consecutive_losses:0,avg_win:0,avg_loss:0,avg_holding_time_hours:0,best_trade:0,worst_trade:0,total_fees:0,win_rate:null,sharpe_ratio:null,sortino_ratio:null,profit_factor:null,calmar_ratio:null,recovery_factor:null,annualized_return_pct:null,metric_warnings:['Ratios indéfinis sur une période plate']};
  const equity_curve=Array.from({length:w.count+1},(_,i)=>({timestamp:w.first+i*14_400_000,value:request.capital}));
  return {currency:'USDT',pnl_basis:'net',market_data_source:'binance',coverage:{complete:true,first_open_time:w.first,end_exclusive:w.endExclusive,candles:w.count,warmup_candles:50},assumptions:{execution:'next_bar_open',intrabar:'stop_before_target',fees:'simulated',slippage:'fixed_percentage',finalPosition:'forced_closed',valuation:'bar_close',monthlyReturns:'realized_cash_without_empty_months'},result:{config:{symbol:request.pair,strategy:request.strategy,timeframe:request.timeframe,initial_capital:request.capital,start_date:request.startDate,end_date:request.endDate,stop_loss_pct:request.stopLossPct,take_profit_pct:request.takeProfitPct},summary,trades:[],monthly_returns:[],equity_curve,drawdown_curve:equity_curve.map(p=>({...p,value:0}))}};
}
describe('backtest — lecteur canonique T4',()=>{
  it('affiche couverture et avertissements pour le vide validé puis invalide après 503',async()=>{
    network.mockImplementationOnce((_url,init)=>Promise.resolve(reply(flatBacktest(JSON.parse(init.body))))).mockResolvedValueOnce(reply({},503));await mount(<BacktestingPage/>);await click('[data-testid="run-backtest-button"]');expect(text()).toContain('Couverture complète');expect(text()).toContain('Ratios indéfinis');expect(container.querySelector('[data-testid="backtest-empty"]')).not.toBeNull();await click('[data-testid="run-backtest-button"]');expect(text()).not.toContain('Couverture complète');expect(container.querySelector('[data-testid="backtest-empty"]')).toBeNull();expect((container.querySelector('input') as HTMLInputElement).value).toBe('10000');
  });
  it.each(['currency','coverage','config','totals','warning'])('refuse la réponse 200 corrompue : %s',async(mode)=>{
    network.mockImplementation((_url,init)=>{const b=flatBacktest(JSON.parse(init.body));if(mode==='currency')b.currency='EUR';if(mode==='coverage')b.coverage.complete=false;if(mode==='config')b.result.config.symbol='ETH/USDT';if(mode==='totals')b.result.summary.total_pnl=100;if(mode==='warning')(b.result.summary.metric_warnings as unknown[]).push({secret:'invalid'});return Promise.resolve(reply(b));});await mount(<BacktestingPage/>);await click('[data-testid="run-backtest-button"]');expect(container.querySelector('[role="alert"]')).not.toBeNull();expect(container.querySelector('[data-testid="backtest-empty"]')).toBeNull();
  });
  it('refuse un capital nul sans requête',async()=>{await mount(<BacktestingPage/>);await input('input','0');await click('[data-testid="run-backtest-button"]');expect(network).not.toHaveBeenCalled();expect(text()).toContain('supérieur à zéro');});
});
