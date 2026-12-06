'use client';

import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Sparkles } from 'lucide-react';
import { getRandomAffirmation } from '@/lib/spiritual/affirmations';
import { useModalA11y } from '@/hooks/useModalA11y';

export default function AffirmationModal() {
  const [show, setShow] = useState(false);
  const [affirmation] = useState(() => {
    const key = 'midas_affirmation_shown';
    const lastShown = sessionStorage.getItem(key);
    return lastShown ? '' : getRandomAffirmation();
  });

  useEffect(() => {
    // Show once per session (login)
    const key = 'midas_affirmation_shown';
    const lastShown = sessionStorage.getItem(key);
    if (!lastShown && affirmation) {
      const timer = setTimeout(() => setShow(true), 1500);
      return () => clearTimeout(timer);
    }
  }, [affirmation]);

  const handleAccept = () => {
    try { sessionStorage.setItem('midas_affirmation_shown', Date.now().toString()) } catch { /* stockage refusé (navigation privée, quota 0, verrouillage iOS) : ne jamais bloquer l'UI */ }
    setShow(false);
  };

  // R6 a11y : 0 role="dialog", 0 piège de focus, 0 Échap avant ce commit — seul un clic
  // (fond ou bouton) fermait la boîte, aucune sortie clavier possible.
  const dialogRef = useModalA11y(show, handleAccept);

  return (
    <AnimatePresence>
      {show && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 backdrop-blur-sm px-4"
          onClick={handleAccept}
        >
          <motion.div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-label="Affirmation du jour"
            tabIndex={-1}
            initial={{ opacity: 0, scale: 0.9, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.9, y: 20 }}
            transition={{ type: 'spring', stiffness: 300, damping: 30 }}
            className="relative max-w-md w-full bg-white/5 backdrop-blur-2xl border border-white/10 rounded-3xl p-8 text-center shadow-[0_20px_60px_rgba(0,0,0,0.5)] outline-none"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Golden glow */}
            <div className="absolute inset-0 rounded-3xl bg-gradient-to-b from-[#F59E0B]/5 to-transparent pointer-events-none" />

            <motion.div
              initial={{ scale: 0 }}
              animate={{ scale: 1 }}
              transition={{ delay: 0.2, type: 'spring' }}
              className="w-16 h-16 mx-auto mb-6 rounded-2xl bg-gradient-to-br from-[#F59E0B]/20 to-[#7C3AED]/20 border border-[#F59E0B]/30 flex items-center justify-center"
            >
              <Sparkles className="h-7 w-7 text-[#F59E0B]" />
            </motion.div>

            <motion.p
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.3 }}
              className="text-lg font-medium text-white/90 leading-relaxed mb-8"
            >
              &ldquo;{affirmation}&rdquo;
            </motion.p>

            <motion.button
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.5 }}
              whileTap={{ scale: 0.97 }}
              onClick={handleAccept}
              className="px-8 py-3 rounded-xl bg-gradient-to-r from-[#F59E0B] to-[#7C3AED] text-white font-semibold text-sm hover:opacity-90 transition-opacity shadow-[0_4px_20px_rgba(245,158,11,0.3)]"
            >
              J&apos;integre
            </motion.button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
