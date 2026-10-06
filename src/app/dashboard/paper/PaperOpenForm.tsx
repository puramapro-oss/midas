'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { AlertCircle, X } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';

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
  onOpened: () => Promise<void> | void;
}

export default function PaperOpenForm({ onClose, onOpened }: PaperOpenFormProps) {
  const [pair, setPair] = useState('BTC/USDT');
  const [side, setSide] = useState<'buy' | 'sell'>('buy');
  const [quoteAmount, setQuoteAmount] = useState('1000');
  const [opening, setOpening] = useState(false);
  const [openError, setOpenError] = useState<string | null>(null);

  const handleOpenPosition = async () => {
    setOpening(true);
    setOpenError(null);
    try {
      const amount = Number(quoteAmount);
      if (!Number.isFinite(amount) || amount <= 0) {
        setOpenError('Montant invalide.');
        return;
      }
      const res = await fetch('/api/paper/trades', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pair, side, quoteAmount: amount }),
      });
      const json = await res.json();
      if (!res.ok) {
        setOpenError(json.error ?? `Erreur ${res.status}`);
        return;
      }
      toast.success(`Position simulée ouverte sur ${pair}`);
      onClose();
      await onOpened();
    } catch (e) {
      setOpenError(e instanceof Error ? e.message : 'Erreur de connexion');
    } finally {
      setOpening(false);
    }
  };

  return (
    <Card data-testid="paper-open-form">
      <CardContent className="p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-white">Ouvrir une position simulée</h3>
          <button onClick={onClose} aria-label="Fermer le formulaire" className="text-white/40 hover:text-white/70">
            <X className="size-4" />
          </button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Select label="Paire" options={PAIR_OPTIONS} value={pair} onChange={setPair} />
          <Select
            label="Sens"
            options={SIDE_OPTIONS}
            value={side}
            onChange={(v) => setSide(v as 'buy' | 'sell')}
          />
          <div className="space-y-1.5">
            <label className="block text-xs text-white/40" htmlFor="quote-amount">
              Montant simulé ($)
            </label>
            <input
              id="quote-amount"
              type="number"
              min="10"
              step="10"
              value={quoteAmount}
              onChange={(e) => setQuoteAmount(e.target.value)}
              data-testid="paper-amount-input"
              className="w-full h-11 px-4 rounded-xl border border-white/[0.08] bg-white/[0.03] text-sm text-white outline-none transition-all duration-200 hover:border-white/[0.12] focus:border-[#FFD700]/50 font-mono"
            />
          </div>
        </div>
        {openError && (
          <div className="flex items-start gap-2 p-3 rounded-xl border border-amber-500/30 bg-amber-500/5 text-sm text-amber-100/80" data-testid="paper-open-error">
            <AlertCircle className="size-4 text-amber-400 flex-shrink-0 mt-0.5" />
            {openError}
          </div>
        )}
        <div className="flex justify-end">
          <Button
            variant="primary"
            loading={opening}
            onClick={handleOpenPosition}
            data-testid="paper-open-submit"
          >
            Ouvrir la position
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
