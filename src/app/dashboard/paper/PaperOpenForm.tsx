'use client';

import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { parsePaperReceipt } from '@/lib/trading/paper-outcome';

const PAIR_OPTIONS = [
  { value: 'BTC/USDT', label: 'BTC/USDT' },
  { value: 'ETH/USDT', label: 'ETH/USDT' },
  { value: 'SOL/USDT', label: 'SOL/USDT' },
  { value: 'BNB/USDT', label: 'BNB/USDT' },
  { value: 'XRP/USDT', label: 'XRP/USDT' },
  { value: 'ADA/USDT', label: 'ADA/USDT' },
];

const SIDE_OPTIONS = [
  { value: 'buy', label: 'Long (achat)' },
  { value: 'sell', label: 'Short (vente)' },
];

interface PaperOpenFormProps {
  onClose: () => void;
  onRecorded?: () => void;
}

export default function PaperOpenForm({ onClose, onRecorded }: PaperOpenFormProps) {
  const [pair, setPair] = useState('BTC/USDT');
  const [side, setSide] = useState<'buy' | 'sell'>('buy');
  const [quoteAmount, setQuoteAmount] = useState('1000');
  const [stopLossPct, setStopLossPct] = useState('');
  const [takeProfitPct, setTakeProfitPct] = useState('');
  const [pending, setPending] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const mounted = useRef(false);
  const inFlight = useRef(false);
  const controller = useRef<AbortController | null>(null);
  const intent = useRef<{ operation_id: string; pair: string; side: 'buy' | 'sell'; quoteAmount: number; stopLossPct: number; takeProfitPct: number } | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; controller.current?.abort(); };
  }, []);

  async function handleOpenPosition() {
    if (inFlight.current || confirmed) return;
    if (!intent.current) {
      const amount = Number(quoteAmount), stop = Number(stopLossPct), target = Number(takeProfitPct);
      if (![amount, stop, target].every(Number.isFinite) || amount <= 0 || amount > 1_000_000 ||
          stop < 0.1 || stop > 15 || target <= 0 || target > 100 || target / stop < 1.5) {
        setMessage('Montant positif requis. Stop entre 0,1 et 15 %, objectif au moins 1,5 fois le stop et au plus 100 %.');
        return;
      }
      intent.current = { operation_id: crypto.randomUUID(), pair, side, quoteAmount: amount, stopLossPct: stop, takeProfitPct: target };
    }
    const operation = intent.current;
    inFlight.current = true;
    setPending(true);
    setMessage(null);
    const request = new AbortController();
    controller.current = request;
    const timer = setTimeout(() => request.abort(), 20_000);
    try {
      const response = await fetch('/api/paper/trades', { method: 'POST', cache: 'no-store',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(operation), signal: request.signal });
      const body = await response.json();
      if (!mounted.current) return;
      if (request.signal.aborted) throw new Error('unconfirmed');
      if (!response.ok) {
        // Only an explicit no-execution receipt permits changing this intent.
        if (body?.success === false && body.operation_id === operation.operation_id &&
            body.state === 'not_executed' && body.audit_status === 'not_recorded') {
          intent.current = null;
          setUncertain(false);
          setMessage('Position non ouverte. Vérifie tes paramètres ou réessaie plus tard.');
          return;
        }
        throw new Error('unconfirmed');
      }
      parsePaperReceipt(body, operation.operation_id);
      setUncertain(false);
      setConfirmed(true);
      setMessage('Position simulée enregistrée. Actualisation de l’historique…');
      onRecorded?.();
    } catch {
      if (!mounted.current) return;
      setUncertain(true);
      setMessage(`Ouverture non confirmée. Vérifie avec le même identifiant : ${operation.operation_id}. Aucun montant exécuté n’est confirmé.`);
    } finally {
      clearTimeout(timer);
      inFlight.current = false;
      if (mounted.current) setPending(false);
    }
  }

  return (
    <Card data-testid="paper-open-form">
      <CardContent className="p-5 space-y-4">
        <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void handleOpenPosition(); }}>
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-white">Préparer une position simulée</h3>
          <button type="button" onClick={onClose} aria-label="Masquer le formulaire" className="p-2 text-white/60 hover:text-white">
            <X className="size-4" />
          </button>
        </div>
        <fieldset disabled={pending || uncertain || confirmed} className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Select label="Paire" options={PAIR_OPTIONS} value={pair} onChange={setPair} />
          <Select
            label="Sens"
            options={SIDE_OPTIONS}
            value={side}
            onChange={(v) => setSide(v as 'buy' | 'sell')}
          />
          <div className="space-y-1.5">
            <label className="block text-xs text-white/60" htmlFor="quote-amount">
              Montant simulé (USDT)
            </label>
            <input
              id="quote-amount"
              type="number"
              min="0.00000001"
              max="1000000"
              step="any"
              required
              aria-describedby="paper-open-help"
              value={quoteAmount}
              onChange={(e) => setQuoteAmount(e.target.value)}
              data-testid="paper-amount-input"
              className="w-full h-11 px-4 rounded-xl border border-white/[0.08] bg-white/[0.03] text-sm text-white outline-none transition-all duration-200 hover:border-white/[0.12] focus:border-[#FFD700]/50 font-mono"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="paper-stop" className="block text-xs text-white/60">Stop simulé (%)</label>
            <input id="paper-stop" type="number" min="0.1" max="15" step="any" required value={stopLossPct}
              onChange={(event) => setStopLossPct(event.target.value)} aria-describedby="paper-open-help"
              className="w-full h-11 px-4 rounded-xl border border-white/10 bg-white/5 text-white focus:border-[#FFD700]/50" />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="paper-target" className="block text-xs text-white/60">Objectif simulé (%)</label>
            <input id="paper-target" type="number" min="0.1" max="100" step="any" required value={takeProfitPct}
              onChange={(event) => setTakeProfitPct(event.target.value)} aria-describedby="paper-open-help"
              className="w-full h-11 px-4 rounded-xl border border-white/10 bg-white/5 text-white focus:border-[#FFD700]/50" />
          </div>
        </fieldset>
        <p id="paper-open-help" className="text-sm text-white/60">
          Capital fictif, aucun ordre réel. Choisis un stop et un objectif au moins 1,5 fois supérieur au stop.
        </p>
        {message && <p role={confirmed ? 'status' : 'alert'} className="break-words text-sm text-amber-200">{message}</p>}
        <div className="flex flex-col justify-end gap-2 sm:flex-row">
          <Button
            variant="primary"
            type="submit"
            disabled={pending || confirmed}
            data-testid="paper-open-submit"
          >
            {pending ? 'Vérification en cours…' : confirmed ? 'Position enregistrée' : uncertain ? 'Vérifier cette ouverture' : 'Ouvrir la position simulée'}
          </Button>
          {confirmed && <Button type="button" variant="secondary" onClick={() => { intent.current = null; setConfirmed(false); setMessage(null); }}>Préparer une autre position</Button>}
        </div>
        </form>
      </CardContent>
    </Card>
  );
}
