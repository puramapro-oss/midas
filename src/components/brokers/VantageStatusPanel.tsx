export function VantageStatusPanel() {
  return (
    <section aria-labelledby="vantage-title" className="space-y-2 rounded-2xl border border-white/10 bg-white/[0.03] p-5">
      <h2 id="vantage-title" className="text-lg font-semibold text-white">MetaApi retiré</h2>
      <p className="text-sm text-white/60">Capital.com est le courtier retenu en lecture seule, avec les identifiants déjà enregistrés. Cette page ne relit plus MetaApi et n’envoie aucun ordre.</p>
    </section>
  );
}
