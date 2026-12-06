'use client'

import { motion, AnimatePresence } from 'framer-motion'
import { X } from 'lucide-react'
import { typeConfig, AlertType, AlertCondition, PAIR_OPTIONS } from './alerts-config'
import { useModalA11y } from '@/hooks/useModalA11y'

interface NewAlertForm {
  pair: string
  type: AlertType
  condition: AlertCondition
  value: string
}

interface CreateAlertModalProps {
  show: boolean
  newAlert: NewAlertForm
  setNewAlert: React.Dispatch<React.SetStateAction<NewAlertForm>>
  onClose: () => void
  onCreate: () => void
}

/**
 * Modal de création d'alerte — extrait de page.tsx pour réduire sa taille
 */
export function CreateAlertModal({
  show,
  newAlert,
  setNewAlert,
  onClose,
  onCreate,
}: CreateAlertModalProps) {
  // R6 a11y : 0 role="dialog", 0 piège de focus, 0 Échap avant ce commit — seul un clic
  // (fond ou bouton X) fermait la boîte, formulaire réel (select/input) sans sortie clavier.
  const dialogRef = useModalA11y(show, onClose)
  const numericValue = Number(newAlert.value)
  const isValueValid = newAlert.value.trim() !== '' && Number.isFinite(numericValue) && numericValue > 0

  return (
    <AnimatePresence>
      {show && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={onClose}
        >
          <motion.div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-alert-title"
            aria-describedby="create-alert-description"
            tabIndex={-1}
            initial={{ scale: 0.95, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.95, opacity: 0 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-[#111115] border border-white/[0.08] p-6 shadow-2xl outline-none"
          >
            <div className="flex items-center justify-between mb-6">
              <h2
                id="create-alert-title"
                className="text-lg font-bold text-[var(--text-primary)]"
                style={{ fontFamily: 'var(--font-orbitron)' }}
              >
                Nouvelle alerte
              </h2>
              <button
                type="button"
                aria-label="Fermer la création d’alerte fictive"
                onClick={onClose}
                className="flex min-h-11 min-w-11 items-center justify-center rounded-lg transition-colors hover:bg-white/[0.05] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFD700]"
              >
                <X className="h-4 w-4 text-white/40" />
              </button>
            </div>

            <p id="create-alert-description" className="mb-5 text-xs leading-5 text-amber-100/70">
              Simulation locale uniquement. Aucun fournisseur, serveur de notification ou ordre n’est contacté.
            </p>

            <div className="space-y-4">
              <div>
                <label htmlFor="alert-pair" className="text-xs text-white/50 uppercase tracking-wider mb-1.5 block">
                  Paire
                </label>
                <select
                  id="alert-pair"
                  value={newAlert.pair}
                  onChange={(e) =>
                    setNewAlert((p) => ({ ...p, pair: e.target.value }))
                  }
                  className="w-full h-11 px-3 rounded-xl border border-white/[0.08] bg-white/[0.03] text-white text-sm focus:border-[#FFD700]/50 focus:outline-none"
                  data-testid="alert-pair-select"
                >
                  {PAIR_OPTIONS.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <span id="alert-type-label" className="text-xs text-white/50 uppercase tracking-wider mb-1.5 block">
                  Type
                </span>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="group" aria-labelledby="alert-type-label">
                  {(Object.keys(typeConfig) as AlertType[]).map((type) => {
                    const config = typeConfig[type]
                    return (
                      <button
                        type="button"
                        key={type}
                        onClick={() => setNewAlert((p) => ({ ...p, type }))}
                        aria-pressed={newAlert.type === type}
                        data-testid={`alert-type-${type}`}
                        className={`flex flex-col items-center gap-1 p-2.5 rounded-xl border transition-all ${
                          newAlert.type === type
                            ? 'border-[#FFD700]/30 bg-[#FFD700]/[0.05]'
                            : 'border-white/[0.06] bg-white/[0.02] hover:border-white/[0.12]'
                        }`}
                      >
                        <config.icon className={`h-4 w-4 ${config.color}`} />
                        <span className="text-[10px] text-white/60">
                          {config.label}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="min-w-0">
                  <label htmlFor="alert-condition" className="text-xs text-white/50 uppercase tracking-wider mb-1.5 block">
                    Condition
                  </label>
                  <select
                    id="alert-condition"
                    value={newAlert.condition}
                    onChange={(e) =>
                      setNewAlert((p) => ({
                        ...p,
                        condition: e.target.value as AlertCondition,
                      }))
                    }
                    className="w-full h-11 px-3 rounded-xl border border-white/[0.08] bg-white/[0.03] text-white text-sm focus:border-[#FFD700]/50 focus:outline-none"
                    data-testid="alert-condition-select"
                  >
                    <option value="above">Au-dessus de</option>
                    <option value="below">En-dessous de</option>
                  </select>
                </div>
                <div className="min-w-0">
                  <label htmlFor="alert-value" className="text-xs text-white/50 uppercase tracking-wider mb-1.5 block">
                    Valeur
                  </label>
                  <input
                    id="alert-value"
                    type="number"
                    min="0"
                    step="any"
                    inputMode="decimal"
                    value={newAlert.value}
                    onChange={(e) =>
                      setNewAlert((p) => ({ ...p, value: e.target.value }))
                    }
                    placeholder={
                      newAlert.type === 'price'
                        ? '70000'
                        : newAlert.type === 'signal'
                          ? '80'
                          : '5'
                    }
                    className="w-full h-11 px-3 rounded-xl border border-white/[0.08] bg-white/[0.03] text-white text-sm placeholder:text-white/20 focus:border-[#FFD700]/50 focus:outline-none"
                    data-testid="alert-value-input"
                  />
                </div>
              </div>

              <button
                type="button"
                onClick={onCreate}
                disabled={!isValueValid}
                className="min-h-11 w-full rounded-xl bg-[#FFD700] px-4 py-3 text-sm font-bold text-[#0A0A0F] transition-colors hover:bg-[#FFD700]/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFD700] focus-visible:ring-offset-2 focus-visible:ring-offset-[#111115] disabled:cursor-not-allowed disabled:opacity-40"
                data-testid="create-alert-submit"
              >
                Créer l&apos;alerte fictive
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

CreateAlertModal.displayName = 'CreateAlertModal'
export default CreateAlertModal
