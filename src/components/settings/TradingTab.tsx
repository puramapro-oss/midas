'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Loader2, Save, ShieldAlert } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { Toggle } from '@/components/ui/Toggle';
import type { EditableRiskSettings } from '@/lib/live-execution/risk-settings';
import type { LiveProvider } from '@/lib/live-execution/types';

type NumericField = Exclude<keyof EditableRiskSettings, 'emergencyStop'>;
type RiskForm = Record<NumericField, string> & { emergencyStop: boolean };
type ServerSettings = EditableRiskSettings & { version: number; updatedAt: string };
type RiskResponse = { configured: boolean; ceilings: Omit<EditableRiskSettings, 'emergencyStop'> | null;
  settings: ServerSettings | null; liveTradingEnabled: boolean; error?: string };

const fields: Array<{ key: NumericField; label: string; unit: string; step: string }> = [
  { key: 'maxOrderNotional', label: 'Montant maximal par trade', unit: 'USD', step: '0.01' },
  { key: 'maxExposure', label: 'Exposition totale maximale', unit: 'USD', step: '0.01' },
  { key: 'maxDailyLoss', label: 'Perte journalière maximale', unit: 'USD', step: '0.01' },
  { key: 'maxOpenPositions', label: 'Nombre maximal de positions', unit: '', step: '1' },
  { key: 'maxLeverage', label: 'Levier maximal', unit: '×', step: '0.01' },
  { key: 'maxSpreadBps', label: 'Spread maximal', unit: 'bps', step: '0.01' },
  { key: 'maxSlippageBps', label: 'Slippage maximal', unit: 'bps', step: '0.01' },
  { key: 'maxDataAgeMs', label: 'Âge maximal des données', unit: 'ms', step: '1' },
];

const emptyForm = (): RiskForm => ({ maxOrderNotional: '', maxExposure: '', maxDailyLoss: '', maxOpenPositions: '',
  maxLeverage: '', maxDataAgeMs: '', maxSpreadBps: '', maxSlippageBps: '', emergencyStop: true });

function toForm(settings: ServerSettings | null): RiskForm {
  if (!settings) return emptyForm();
  return { maxOrderNotional: String(settings.maxOrderNotional), maxExposure: String(settings.maxExposure),
    maxDailyLoss: String(settings.maxDailyLoss), maxOpenPositions: String(settings.maxOpenPositions),
    maxLeverage: String(settings.maxLeverage), maxDataAgeMs: String(settings.maxDataAgeMs),
    maxSpreadBps: String(settings.maxSpreadBps), maxSlippageBps: String(settings.maxSlippageBps),
    emergencyStop: settings.emergencyStop };
}

function validResponse(value: unknown): value is RiskResponse {
  return Boolean(value && typeof value === 'object' && 'configured' in value && 'liveTradingEnabled' in value);
}

function validServerSettings(value: unknown): value is ServerSettings {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<ServerSettings>;
  return fields.every(({ key }) => Number.isFinite(candidate[key])) &&
    typeof candidate.emergencyStop === 'boolean' && Number.isSafeInteger(candidate.version) &&
    Number(candidate.version) > 0 && typeof candidate.updatedAt === 'string' && candidate.updatedAt.length > 0;
}

export default function TradingTab() {
  const [provider, setProvider] = useState<LiveProvider>('kraken');
  const [form, setForm] = useState<RiskForm>(emptyForm);
  const [version, setVersion] = useState(0);
  const [ceilings, setCeilings] = useState<RiskResponse['ceilings']>(null);
  const [configured, setConfigured] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestNumber = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    const current = ++requestNumber.current;
    fetch(`/api/risk-settings?provider=${provider}`, { cache: 'no-store', signal: controller.signal })
      .then(async response => ({ response, body: await response.json().catch(() => null) }))
      .then(({ response, body }) => {
        if (current !== requestNumber.current || controller.signal.aborted) return;
        if (!response.ok || !validResponse(body)) throw new Error('Réglages indisponibles');
        if (body.settings !== null && !validServerSettings(body.settings)) throw new Error('Réglages indisponibles');
        setConfigured(body.configured); setCeilings(body.ceilings); setForm(toForm(body.settings));
        setVersion(body.settings?.version ?? 0); setError(null);
      }).catch(() => { if (!controller.signal.aborted) setError('Impossible de charger les limites. Aucun réglage ne sera appliqué.'); })
      .finally(() => { if (current === requestNumber.current && !controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [provider]);

  const selectProvider = (value: string) => {
    const nextProvider = value as LiveProvider;
    if (nextProvider === provider) return;
    setLoading(true); setError(null); setCeilings(null); setConfigured(false); setForm(emptyForm()); setVersion(0);
    setProvider(nextProvider);
  };

  const parsed = useMemo(() => Object.fromEntries(fields.map(({ key }) => [key, Number(form[key])])) as Record<NumericField, number>, [form]);
  const invalidFields = useMemo(() => fields.filter(({ key }) => !Number.isFinite(parsed[key]) || parsed[key] <= 0 ||
    (key === 'maxOpenPositions' && !Number.isSafeInteger(parsed[key])) || (ceilings && parsed[key] > ceilings[key])).map(({ key }) => key), [parsed, ceilings]);
  const canSave = Boolean(configured && ceilings && invalidFields.length === 0 && parsed.maxOrderNotional <= parsed.maxExposure && !loading && !saving);

  const save = async () => {
    if (!canSave) { setError('Corrige les valeurs invalides ou supérieures aux plafonds serveur.'); return; }
    setSaving(true); setError(null);
    try {
      const response = await fetch('/api/risk-settings', { method: 'PATCH', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ provider, expectedVersion: version, ...parsed, emergencyStop: form.emergencyStop }) });
      const body: unknown = await response.json().catch(() => null);
      const apiError = body && typeof body === 'object' && 'error' in body && typeof body.error === 'string' ? body.error : null;
      const settings = body && typeof body === 'object' && 'settings' in body ? body.settings : null;
      if (!response.ok || !validServerSettings(settings)) {
        throw new Error(response.status === 409 ? 'Ces réglages ont changé ailleurs. Recharge cet onglet.' : apiError ?? 'Sauvegarde non confirmée.');
      }
      setForm(toForm(settings)); setVersion(settings.version); toast.success('Limites de risque enregistrées');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Sauvegarde non confirmée.'); }
    finally { setSaving(false); }
  };

  return (
    <div className="space-y-6" data-testid="settings-trading">
      <div className="rounded-xl border border-amber-400/20 bg-amber-400/[0.06] p-4 text-sm text-amber-100">
        <div className="flex items-start gap-3"><ShieldAlert className="mt-0.5 size-5 shrink-0" />
          <p>Ces préférences ne peuvent jamais dépasser les plafonds serveur. Le trading réel reste désactivé et D2A/NIYAMA restent obligatoires.</p></div>
      </div>
      <Select label="Compte fournisseur" value={provider} onChange={selectProvider}
        options={[{ value: 'kraken', label: 'Kraken Spot' }, { value: 'metaapi', label: 'Vantage MT4 / MetaApi' }]} />

      {loading ? <div role="status" className="flex items-center gap-2 py-8 text-sm text-white/60"><Loader2 className="size-4 animate-spin" />Chargement des plafonds…</div> : null}
      {!loading && !configured ? <div role="alert" className="flex items-start gap-3 rounded-xl border border-red-400/30 bg-red-400/[0.06] p-4 text-sm text-red-100">
        <AlertTriangle className="mt-0.5 size-5 shrink-0" /><p>Les plafonds serveur de ce fournisseur sont incomplets. La sauvegarde et toute exécution restent bloquées.</p></div> : null}

      {!loading && configured && ceilings ? <>
        <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-2">
          {fields.map(({ key, label, unit, step }) => {
            const invalid = invalidFields.includes(key) || (key === 'maxOrderNotional' && parsed.maxOrderNotional > parsed.maxExposure);
            return <div key={key} className="min-w-0">
              <label htmlFor={`risk-${key}`} className="mb-1.5 block text-xs font-medium text-white/70">{label}</label>
              <div className="flex min-w-0 items-center rounded-xl border border-white/[0.08] bg-white/[0.03] focus-within:border-[#FFD700]/50">
                <input id={`risk-${key}`} data-testid={`risk-${key}`} type="number" inputMode="decimal" min="0" step={step}
                  value={form[key]} aria-invalid={invalid} aria-describedby={`risk-${key}-help`}
                  onChange={event => setForm(current => ({ ...current, [key]: event.target.value }))}
                  className="h-11 min-w-0 flex-1 bg-transparent px-3 text-sm text-white outline-none" />
                {unit ? <span className="shrink-0 pr-3 text-xs text-white/40">{unit}</span> : null}
              </div>
              <p id={`risk-${key}-help`} className={`mt-1 text-xs ${invalid ? 'text-red-300' : 'text-white/40'}`}>
                Plafond non contournable : {ceilings[key]} {unit}
              </p>
            </div>;
          })}
        </div>
        <div className="rounded-xl border border-red-400/20 bg-red-400/[0.04] p-4">
          <Toggle checked={form.emergencyStop} onChange={emergencyStop => setForm(current => ({ ...current, emergencyStop }))}
            label="Arrêt d’urgence de ce compte" description="Activé : toute nouvelle exécution est refusée avant accès au fournisseur." />
        </div>
        <div className="flex flex-col-reverse gap-3 border-t border-white/[0.06] pt-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-white/40">Version enregistrée : {version || 'aucune'}</p>
          <Button type="button" variant="primary" icon={<Save className="size-4" />} loading={saving} disabled={!canSave} onClick={save}
            data-testid="risk-settings-save">Sauvegarder les limites</Button>
        </div>
      </> : null}
      {error ? <p role="alert" className="rounded-xl border border-red-400/30 bg-red-400/[0.06] p-4 text-sm text-red-100">{error}</p> : null}
    </div>
  );
}
