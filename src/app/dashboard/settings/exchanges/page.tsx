'use client';

import { motion } from 'framer-motion';
import { ArrowLeft, FlaskConical, ShieldCheck } from 'lucide-react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';

// Ancienne page de connexion de clés API exchange réelles — retirée (D1=C/D2=A
// NIYAMA, aucune clé réelle). Remplacée par un écran de confirmation du compte
// simulé, seul mode de fonctionnement de MIDAS. Route déjà neutralisée par
// EDUCATION_ONLY_PAGE_PREFIXES dans le middleware (redirect /dashboard/help) ;
// ce contenu reste défensif si la route est un jour atteinte directement.
export default function ExchangesSettingsPage() {
  const router = useRouter();

  return (
    <div className="space-y-6" data-testid="exchanges-page">
      <div className="flex items-center gap-4">
        <motion.button
          whileTap={{ scale: 0.95 }}
          onClick={() => router.push('/dashboard/settings')}
          aria-label="Retour aux paramètres"
          className="flex items-center justify-center w-10 h-10 rounded-xl bg-white/[0.04] border border-white/[0.06] text-white/60 hover:text-white hover:bg-white/[0.08] transition-all"
          data-testid="back-button"
        >
          <ArrowLeft className="h-4 w-4" />
        </motion.button>
        <div>
          <h1 className="text-2xl font-bold text-white font-[family-name:var(--font-orbitron)]">
            Compte simulé
          </h1>
          <p className="text-sm text-white/40 mt-1">Aucune connexion à un exchange réel</p>
        </div>
      </div>

      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        className="rounded-2xl border border-[#FFD700]/20 bg-[#FFD700]/[0.03] p-6 flex flex-col sm:flex-row items-start gap-4"
        data-testid="simulated-account-status"
      >
        <div className="w-12 h-12 rounded-xl bg-[#FFD700]/10 border border-[#FFD700]/20 flex items-center justify-center shrink-0">
          <ShieldCheck className="h-5 w-5 text-[#FFD700]" />
        </div>
        <div className="flex-1">
          <h3 className="text-sm font-semibold text-white">Ton compte simulé est actif</h3>
          <p className="text-xs text-white/50 mt-2 leading-relaxed">
            MIDAS fonctionne exclusivement en mode simulation : capital fictif, prix réels du marché,
            aucun ordre envoyé à un exchange. Aucune clé API réelle n&apos;est demandée ni stockée —
            c&apos;est un choix de conception, pas une limitation technique temporaire.
          </p>
          <Link
            href="/dashboard/paper"
            className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#FFD700]/10 border border-[#FFD700]/20 text-[#FFD700] text-sm font-semibold hover:bg-[#FFD700]/20 transition-colors"
            data-testid="goto-paper-trading"
          >
            <FlaskConical className="h-4 w-4" />
            Aller au Paper Trading
          </Link>
        </div>
      </motion.div>
    </div>
  );
}
