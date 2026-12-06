import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parsePaperSnapshot, formatPaperNumber, formatPaperDate } from './paper-view';
const mocks = vi.hoisted(() => ({ auth: { user: { id: 'alice' } as {id:string}|null, session: { access_token: 'synthetic-a', expires_at: 4_000_000_000 }, loading: false }, success: vi.fn() }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => mocks.auth }));
vi.mock('sonner', () => ({ toast: { success: mocks.success } }));
import PaperPage from './page';
import PaperOpenForm from './PaperOpenForm';

let root: Root, container: HTMLDivElement;
const network = vi.fn();
beforeEach(() => {
  sessionStorage.clear();
  vi.clearAllMocks(); mocks.auth.user = { id: 'alice' }; mocks.auth.loading = false;
  mocks.auth.session = { access_token: 'synthetic-a', expires_at: 4_000_000_000 };
  vi.stubGlobal('fetch', network); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  container = document.createElement('div'); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); vi.useRealTimers(); });
const reply = (body: unknown, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
function snapshot(total = 0) {
  const trade = { id: 'one', pair: 'BTC/USDT', side: 'buy', quantity: 1, quote_amount: 100, entry_price: 100, exit_price: null, fees: 0.1, netPnl: null, pnlBasis: 'gross', status: 'open', strategy: 'Manuelle', created_at: '2026-10-01T00:00:00Z', closed_at: null };
  return { trades: Array.from({length: Math.min(total,50)}, (_,i) => i === 0 ? trade : {...trade,id:`row-${i}`,status:'closed',netPnl:8,exit_price:110,closed_at:'2026-10-02T00:00:00Z'}),
    stats: { total, open: total ? 1 : 0, closed: total ? total - 1 : 0, cancelled: 0, error: 0, wins: total ? total - 1 : 0, losses: 0, breakeven: 0, winRate: total > 1 ? 100 : null, totalPnl: total > 1 ? 960 : 0, grossPnl: total > 1 ? 1200 : 0, totalFees: total > 1 ? 240 : 0, openFees: total ? .1 : 0 },
    pagination: { offset: 0, limit: 50, returned: Math.min(total,50), total, hasMore: total > 50 },
    scope: { mode: 'paper', currency: 'USDT', asOf: '2026-10-12T10:00:00Z', pnlBasis: 'realized_net_of_recorded_fees', completenessChecked: true, atomicSnapshot: false, maximumPositions: 10000 } };
}
const mount = async (node: React.ReactNode = <PaperPage />) => { await act(async () => root.render(node)); };
const click = async (selector: string) => { await act(async () => (container.querySelector(selector) as HTMLButtonElement).click()); };
const text = () => container.textContent ?? '';
function closeReceipt() {
  return { is_paper: true, price_basis: 'public_observation_simulation', replayed: false,
    actions: [{ position_id: 'one', action: 'close_manual', reason: 'manual', new_stop_loss: null, close_price: 110 }],
    trade: { ...snapshot(1).trades[0], user_id: 'alice', is_paper_trade: true, exchange: 'binance',
      status: 'closed', exit_price: 110, fees: .21, pnl: 10, pnl_basis: 'gross',
      stop_loss: 95, take_profit: 115, updated_at: '2026-10-02T00:00:00Z', closed_at: '2026-10-02T00:00:00Z' } };
}
function deferred<T>() { let resolve!: (v:T)=>void; const promise = new Promise<T>((r)=>{resolve=r;}); return { promise, resolve }; }

describe('paper — états et contrat de présentation', () => {
  it('expiration seule pendant clôture : aucune confirmation, intention conservée sans logout', async () => {
    const pending = deferred<ReturnType<typeof reply>>();
    network.mockResolvedValueOnce(reply(snapshot(1))).mockReturnValueOnce(pending.promise);
    await mount(); await click('[data-testid="paper-close-one"]');
    mocks.auth.session = { access_token: 'synthetic-a', expires_at: 1 };
    await mount(); await act(async () => pending.resolve(reply(closeReceipt())));
    expect(mocks.success).not.toHaveBeenCalled();
    expect(text()).toContain('Session expirée.');
    expect(sessionStorage.getItem('midas-paper-pending-v1:alice')).toContain('one');
    expect(network.mock.calls.filter(call => call[1]?.method === 'POST')).toHaveLength(1);
  });
  it.each([
    ['reçu T8 incomplet', { trade: { id: 'one', status: 'closed', closed_at: '2026-10-02T00:00:00Z' } }],
    ['propriétaire absent', { ...closeReceipt(), trade: { ...closeReceipt().trade, user_id: undefined } }],
    ['autre propriétaire', { ...closeReceipt(), trade: { ...closeReceipt().trade, user_id: 'bob' } }],
    ['autre position', { ...closeReceipt(), trade: { ...closeReceipt().trade, id: 'two' } }],
    ['frais absents', { ...closeReceipt(), trade: { ...closeReceipt().trade, fees: undefined } }],
    ['frais négatifs', { ...closeReceipt(), trade: { ...closeReceipt().trade, fees: -.2 } }],
    ['frais perdus', { ...closeReceipt(), trade: { ...closeReceipt().trade, fees: .01 } }],
    ['montant changé', { ...closeReceipt(), trade: { ...closeReceipt().trade, quantity: 2, quote_amount: 200 } }],
    ['P&L non fini', { ...closeReceipt(), trade: { ...closeReceipt().trade, pnl: Infinity } }],
    ['base P&L absente', { ...closeReceipt(), trade: { ...closeReceipt().trade, pnl_basis: undefined } }],
    ['ordre réel', { ...closeReceipt(), trade: { ...closeReceipt().trade, is_paper_trade: false } }],
    ['action étrangère', { ...closeReceipt(), actions: [{ ...closeReceipt().actions[0], position_id: 'two' }] }],
  ])('clôture HTTP200 %s : inconnu, relecture sans POST ni faux succès', async (_name, body) => {
    network.mockResolvedValueOnce(reply(snapshot(1))).mockResolvedValueOnce(reply(body)).mockResolvedValue(reply(snapshot(1)));
    await mount(); await click('[data-testid="paper-close-one"]');
    expect(mocks.success).not.toHaveBeenCalled(); expect(text()).toContain('Clôture non confirmée');
    expect(container.querySelector('[data-testid="paper-stat-pnl"]')?.textContent).toBe('—');
    await click('[data-testid="paper-refresh"]');
    expect(text()).toContain('Clôture non confirmée');
    expect((container.querySelector('[data-testid="paper-close-one"]') as HTMLButtonElement).disabled).toBe(true);
    expect(network.mock.calls.filter(call => call[1]?.method === 'POST')).toHaveLength(1);
    expect(network.mock.calls.at(-1)?.[1].cache).toBe('no-store');
  });
  it('confirme seulement le reçu complet lié au compte et à la position', async () => {
    network.mockResolvedValueOnce(reply(snapshot(1))).mockResolvedValueOnce(reply(closeReceipt())).mockResolvedValue(reply(snapshot()));
    await mount(); await click('[data-testid="paper-close-one"]');
    expect(mocks.success).toHaveBeenCalledOnce();
    expect(network.mock.calls.filter(call => call[1]?.method === 'POST')).toHaveLength(1);
  });
  it('ignore une clôture complète tardive après changement de compte', async () => {
    const pending = deferred<ReturnType<typeof reply>>();
    network.mockResolvedValueOnce(reply(snapshot(1))).mockReturnValueOnce(pending.promise).mockResolvedValue(reply(snapshot()));
    await mount(); await click('[data-testid="paper-close-one"]');
    const signal = network.mock.calls[1][1].signal;
    mocks.auth.user = { id: 'bob' }; await mount(); await act(async () => pending.resolve(reply(closeReceipt())));
    expect(signal.aborted).toBe(true); expect(mocks.success).not.toHaveBeenCalled();
    expect(container.querySelector('[data-testid="paper-stat-total"]')?.textContent).toBe('0');
  });
  it.each([400,401,403,429,500,503])('HTTP %s ne produit ni historique vide ni total zéro', async (status) => {
    network.mockResolvedValue(reply({trades:[],stats:{}},status)); await mount();
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="paper-stat-total"]')?.textContent).toBe('—');
    expect(text()).not.toContain('Aucune position');
    if(status===401) expect(container.querySelector('a[href="/login"]')).not.toBeNull();
  });
  it.each([{}, {trades:[]}, {...snapshot(),scope:{currency:'USD'}}, {...snapshot(),stats:{...snapshot().stats,totalPnl:Infinity}}])('refuse une enveloppe 200 incomplète/invalide', async (body) => {
    network.mockResolvedValue(reply(body)); await mount(); expect(text()).toContain('non vérifiables'); expect(text()).not.toContain('0,00 USDT');
  });
  it('distingue le vide validé et le taux indéfini', async () => {
    network.mockResolvedValue(reply(snapshot())); await mount();
    expect(container.querySelector('[data-testid="paper-stat-total"]')?.textContent).toBe('0'); expect(text()).toContain('Indéfini'); expect(text()).toContain('0,00 USDT');
  });
  it('affiche le total serveur hors page et le net sans seconde soustraction de frais', async () => {
    network.mockResolvedValue(reply(snapshot(121))); await mount();
    expect(container.querySelector('[data-testid="paper-stat-total"]')?.textContent).toBe('121');
    expect(container.querySelector('[data-testid="paper-stat-pnl"]')?.textContent).toBe('+960,00 USDT');
    expect(text()).toContain('50 positions affichées sur 121'); expect(text()).toContain('UTC');
  });
  it('invalide le succès précédent après erreur, sans perdre le montant saisi', async () => {
    network.mockResolvedValueOnce(reply(snapshot(1))).mockResolvedValueOnce(reply({},503)); await mount(); await click('[data-testid="paper-open-toggle"]');
    const input = container.querySelector('input')!;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'1234'); input.dispatchEvent(new Event('input',{bubbles:true})); });
    await click('[data-testid="paper-refresh"]');
    expect(container.querySelector('[data-testid="paper-stat-total"]')?.textContent).toBe('—'); expect(input.value).toBe('1234');
    await click('[data-testid="paper-open-toggle"]'); await click('[data-testid="paper-open-toggle"]'); expect(input.value).toBe('1234');
  });
  it('ignore une réponse tardive appartenant au compte précédent', async () => {
    const old = deferred<ReturnType<typeof reply>>(); network.mockReturnValueOnce(old.promise).mockResolvedValueOnce(reply(snapshot())); await mount();
    const signal = network.mock.calls[0][1].signal;
    mocks.auth.user={id:'bob'}; await mount(); await act(async()=>old.resolve(reply(snapshot(121))));
    expect(signal.aborted).toBe(true); expect(container.querySelector('[data-testid="paper-stat-total"]')?.textContent).toBe('0');
  });
  it('retire les données à la déconnexion', async () => {
    network.mockResolvedValue(reply(snapshot(121))); await mount(); mocks.auth.user=null; await mount(); expect(text()).toContain('Session expirée'); expect(text()).not.toContain('960');
  });
  it('sort du chargement après délai réseau et permet une nouvelle lecture', async () => {
    vi.useFakeTimers();
    network.mockImplementationOnce((_url, options) => new Promise((_resolve, reject) => {
      options.signal.addEventListener('abort', () => reject(new DOMException('Timeout', 'AbortError')));
    })).mockResolvedValueOnce(reply(snapshot()));
    await mount(); expect(container.querySelector('[role="status"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="paper-stat-total"]')?.textContent).toBe('—');
    await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
    expect((container.querySelector('[data-testid="paper-refresh"]') as HTMLButtonElement).disabled).toBe(false);
    await click('[data-testid="paper-refresh"]');
    expect(container.querySelector('[data-testid="paper-stat-total"]')?.textContent).toBe('0');
  });
  it('déduplique la clôture et refuse de confirmer un 200 vide', async () => {
    const pending=deferred<ReturnType<typeof reply>>(); network.mockResolvedValueOnce(reply(snapshot(1))).mockReturnValueOnce(pending.promise); await mount();
    const button=container.querySelector('button[aria-label^="Clôturer"]') as HTMLButtonElement;
    expect(button).not.toBeNull(); await act(async()=>{button.click();button.click();}); expect(network).toHaveBeenCalledTimes(2);
    await act(async()=>pending.resolve(reply({}))); expect(mocks.success).not.toHaveBeenCalled(); expect(text()).toContain('Clôture non confirmée'); expect(text()).not.toContain('+0.00');
  });
  it('arrête la clôture quand la page redevient visible et exige une actualisation', async () => {
    network.mockResolvedValue(reply(snapshot(1))); await mount(); await act(async()=>document.dispatchEvent(new Event('visibilitychange')));
    expect((container.querySelector('button[aria-label^="Clôturer"]') as HTMLButtonElement).disabled).toBe(true); expect(text()).toContain('potentiellement périmées');
  });
  it('ne lance pas de pagination pendant une clôture en cours', async () => {
    const pending=deferred<ReturnType<typeof reply>>();
    network.mockResolvedValueOnce(reply(snapshot(121))).mockReturnValueOnce(pending.promise);
    await mount();await click('[data-testid="paper-close-one"]');
    const next=container.querySelector('nav[aria-label="Pagination de l’historique"] button:last-child') as HTMLButtonElement;
    expect(next.disabled).toBe(true);await act(async()=>next.click());expect(network).toHaveBeenCalledTimes(2);
    await act(async()=>pending.resolve(reply({},503)));
    expect(container.querySelector('[data-testid="paper-stat-total"]')?.textContent).toBe('—');
    expect((container.querySelector('[data-testid="paper-refresh"]') as HTMLButtonElement).disabled).toBe(false);
  });
  it('rapproche une clôture incertaine avec la nouvelle lecture sans renvoyer le POST', async () => {
    const closed = snapshot(1);
    closed.trades[0] = {...closed.trades[0],status:'closed',netPnl:8,exit_price:110,closed_at:'2026-10-02T00:00:00Z'};
    closed.stats = {...closed.stats,open:0,closed:1,wins:1,winRate:100,totalPnl:8,grossPnl:8.2,totalFees:.2,openFees:0};
    network.mockResolvedValueOnce(reply(snapshot(1))).mockResolvedValueOnce(reply({},503)).mockResolvedValueOnce(reply(closed));
    await mount();await click('[data-testid="paper-close-one"]');expect(text()).toContain('Clôture non confirmée');
    await click('[data-testid="paper-refresh"]');expect(text()).not.toContain('Clôture non confirmée');
    expect(container.querySelector('[data-testid="paper-stat-pnl"]')?.textContent).toBe('+8,00 USDT');
    expect(network.mock.calls.filter(call=>call[1]?.method==='POST')).toHaveLength(1);expect(mocks.success).not.toHaveBeenCalled();
  });
});

describe('ouverture — reçu durable et identité stable', () => {
  async function prepare() {
    for (const [selector, value] of [['#paper-stop','1'],['#paper-target','2']]) {
      await act(async () => {
        const input = container.querySelector(selector)!;
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
    }
  }
  async function submit() {
    await act(async () => { container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
  }
  function receipt(operation_id: string) {
    return { success: true, trade_id: '22222222-2222-4222-8222-222222222222', operation_id, order_id: `PAPER-${operation_id}`,
      state: 'paper_executed', audit_status: 'recorded', is_paper: true, error: null,
      executed_price: 100, executed_quantity: 10, fees: 1, slippage_pct: 0.1, timestamp: Date.now() };
  }
  it('ne choisit pas un stop ou objectif financier à la place de l’utilisateur', async () => {
    await mount(<PaperOpenForm ownerId="alice" onClose={vi.fn()}/>); await submit();
    expect(network).not.toHaveBeenCalled(); expect(text()).toContain('Stop entre');
  });
  it('déduplique, conserve le brouillon et reprend le même UUID après 200 vide', async () => {
    const pending = deferred<ReturnType<typeof reply>>();
    const onRecorded = vi.fn();
    network.mockReturnValueOnce(pending.promise).mockImplementationOnce((_url, options) => reply(receipt(JSON.parse(options.body).operation_id)));
    await mount(<PaperOpenForm ownerId="alice" onClose={vi.fn()} onRecorded={onRecorded}/>); await prepare();
    await submit(); await submit(); expect(network).toHaveBeenCalledTimes(1);
    const first = JSON.parse(network.mock.calls[0][1].body);
    await act(async () => pending.resolve(reply({})));
    expect(onRecorded).not.toHaveBeenCalled(); expect(text()).toContain('Ouverture non confirmée');
    expect(container.querySelector('fieldset')!.disabled).toBe(true);
    await submit(); expect(network).toHaveBeenCalledTimes(2);
    expect(JSON.parse(network.mock.calls[1][1].body)).toEqual(first);
    expect(onRecorded).toHaveBeenCalledOnce(); expect(text()).toContain('Position simulée enregistrée');
    await submit(); expect(network).toHaveBeenCalledTimes(2);
  });
  it('refuse un reçu pour un autre UUID', async () => {
    network.mockResolvedValue(reply(receipt('11111111-1111-4111-8111-111111111111')));
    const onRecorded = vi.fn(); await mount(<PaperOpenForm ownerId="alice" onClose={vi.fn()} onRecorded={onRecorded}/>); await prepare(); await submit();
    expect(onRecorded).not.toHaveBeenCalled(); expect(text()).toContain('Ouverture non confirmée');
  });
  it('annule au changement de compte et ignore le reçu tardif', async () => {
    const pending = deferred<ReturnType<typeof reply>>(), onRecorded = vi.fn();
    network.mockReturnValue(pending.promise);
    await mount(<PaperOpenForm key="alice" ownerId="alice" onClose={vi.fn()} onRecorded={onRecorded}/>); await prepare(); await submit();
    const options = network.mock.calls[0][1];
    await mount(<PaperOpenForm key="bob" ownerId="bob" onClose={vi.fn()} onRecorded={onRecorded}/>);
    expect(options.signal.aborted).toBe(true);
    await act(async () => pending.resolve(reply(receipt(JSON.parse(options.body).operation_id))));
    expect(onRecorded).not.toHaveBeenCalled(); expect(text()).not.toContain('enregistrée');
    expect((container.querySelector('#paper-stop') as HTMLInputElement).value).toBe('');
    await mount(<PaperOpenForm key="alice-restored" ownerId="alice" onClose={vi.fn()} onRecorded={onRecorded}/>);
    expect(text()).toContain(JSON.parse(options.body).operation_id);
    expect(network).toHaveBeenCalledTimes(1);
    network.mockImplementationOnce((_url, retry) => reply(receipt(JSON.parse(retry.body).operation_id)));
    await submit();
    expect(JSON.parse(network.mock.calls[1][1].body)).toEqual(JSON.parse(options.body));
    expect(onRecorded).toHaveBeenCalledOnce();
  });
  it('refuse une nouvelle mutation si la reprise locale est corrompue', async () => {
    sessionStorage.setItem('midas-paper-pending-v1:alice', '{invalid');
    await mount(<PaperOpenForm ownerId="alice" onClose={vi.fn()}/>); await prepare(); await submit();
    expect(network).not.toHaveBeenCalled(); expect(text()).toContain('Reprise locale indisponible');
  });
});

it('refuse une page manquante présentée comme historique complet', async()=>{
  const body=snapshot(121);body.trades=[];body.pagination.returned=0;
  network.mockResolvedValue(reply(body));await mount();expect(text()).toContain('non vérifiables');expect(container.querySelector('[data-testid="paper-stat-total"]')?.textContent).toBe('—');
});

it('formatte les petites quantités, zéros, montants non finis et dates UTC explicitement',()=>{
  expect(formatPaperNumber(1e-8)).toBe('0,00000001'); expect(formatPaperNumber(-0,true)).toBe('0,00'); expect(formatPaperNumber(Infinity)).toBe('Indisponible'); expect(formatPaperDate('invalid')).toBe('Date indisponible'); expect(formatPaperDate('2026-10-12T23:00:00-02:00')).toContain('13 oct.');
  expect(()=>parsePaperSnapshot(snapshot(),50,50)).toThrow();
});
