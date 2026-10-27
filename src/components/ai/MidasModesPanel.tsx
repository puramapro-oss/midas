'use client';

import { useState } from 'react';
import type { MidasModeView } from '@/lib/ai/midas-mode-adapters';
import type { MidasMode } from '@/lib/ai/midas-modes';

const REASONS: Record<string, string> = {
  server_observations_not_connected: 'Les observations serveur de ce mode ne sont pas raccordées.',
  jev_guide_and_grok_contract_required: 'La méthode Jev et le contrat Grok restent à qualifier.',
  multiple_models_required: 'Deux modèles distincts sur le même instantané sont nécessaires.',
  single_coordinator_required: 'Une observation du coordinateur est nécessaire pour ce mode.',
  invalid_or_stale_context: 'L’instantané de marché est absent, invalide ou périmé.',
};

/** Embedded in the existing authenticated dashboard. Selection changes only
 * the displayed analysis; it never saves an execution mode or enables a bot. */
export default function MidasModesPanel({ view }: { view: MidasModeView }) {
  const [selected, setSelected] = useState<MidasMode>('autonomous');
  const mode = view.modes.find(value => value.id === selected);
  return <section className="mx-auto max-w-4xl space-y-6" aria-labelledby="midas-modes-title">
    <header className="space-y-2">
      <h1 id="midas-modes-title" className="text-2xl font-semibold">Modes MIDAS</h1>
      <p className="text-sm text-slate-300">Analyse uniquement. Les autorisations d’exécution, plafonds et arrêts d’urgence restent gérés par le moteur de risque.</p>
    </header>
    <fieldset className="grid gap-3 sm:grid-cols-3">
      <legend className="mb-2 text-sm">Mode à consulter</legend>
      {view.modes.map(item => <label key={item.id} className="flex cursor-pointer items-center gap-2 rounded border border-slate-600 p-3 focus-within:ring-2 focus-within:ring-amber-300">
        <input type="radio" name="midas-analysis-mode" value={item.id} checked={selected === item.id}
          onChange={() => setSelected(item.id)} aria-controls="midas-mode-result" />
        {item.label}
      </label>)}
    </fieldset>
    <div id="midas-mode-result" aria-live="polite" aria-atomic="true" className="space-y-4 rounded border border-slate-600 p-4">
      {mode ? <>
        <h2 className="text-xl font-medium">{mode.label}</h2>
        <p>{mode.receipt.status === 'analysis_only' ? 'Analyse disponible' : 'Indisponible'}</p>
        {mode.receipt.reason && <p>{REASONS[mode.receipt.reason] ?? 'Les preuves d’analyse ne satisfont pas le contrat de ce mode.'}</p>}
        {mode.missing.length > 0 && <ul className="list-disc space-y-1 pl-5">{mode.missing.map(item => <li key={item}>{item}</li>)}</ul>}
        {mode.market && <dl className="space-y-1 break-words text-sm">
          <div><dt>Marché</dt><dd>{mode.market.pair}</dd></div>
          <div><dt>Instantané UTC</dt><dd><time dateTime={new Date(mode.market.asOf).toISOString()}>{new Date(mode.market.asOf).toISOString()}</time></dd></div>
          <div><dt>Empreinte des entrées</dt><dd className="break-all font-mono">{mode.market.inputSha256}</dd></div>
        </dl>}
        {mode.receipt.rows.length > 0 && <div className="overflow-x-auto"><table className="w-full text-left text-sm">
          <caption className="mb-2 text-left">Scores locaux −1 à +1 ; confiance heuristique non calibrée. Appels modèles non vérifiés indépendamment.</caption>
          <thead><tr><th scope="col">Source / modèle</th><th scope="col">Score</th><th scope="col">Confiance</th></tr></thead>
          <tbody>{mode.receipt.rows.map(row => <tr key={`${row.provider}/${row.model}`}>
            <th scope="row" className="break-all py-2">{row.provider} / {row.model}</th><td>{row.score.toFixed(3)}</td><td>{row.confidence.toFixed(3)}</td>
          </tr>)}</tbody>
        </table></div>}
      </> : <p role="alert">Contrat de mode indisponible.</p>}
    </div>
  </section>;
}
