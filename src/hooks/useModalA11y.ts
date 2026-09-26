import { useEffect, useRef, type RefObject } from 'react';

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * useModalA11y — R6 a11y : hook réutilisable pour toute boîte de dialogue custom (overlay
 * `fixed inset-0` maison, pas `ui/Modal.tsx`) qui n'avait ni `role="dialog"`, ni piège de focus
 * Tab/Shift+Tab, ni Échap, ni restauration du focus à la fermeture — trouvé sur
 * DailyGiftModal/AffirmationModal/CreateAlertModal/AddFundingModal (0 des 4 protections).
 * Usage : `const dialogRef = useModalA11y(open, onClose)` puis poser
 * `ref={dialogRef} role="dialog" aria-modal="true" tabIndex={-1}` sur le conteneur de la boîte.
 */
export function useModalA11y(open: boolean, onClose: () => void): RefObject<HTMLDivElement | null> {
  const dialogRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<Element | null>(null);

  useEffect(() => {
    if (!open) return;

    triggerRef.current = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const getFocusables = () =>
      Array.from(dialogRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR) ?? []);

    // Le contenu (affirmation, cadeau, etc.) arrive parfois après un montage animé (framer-motion) :
    // un court délai laisse le DOM du dialogue se peupler avant de chercher le 1er focusable.
    const focusTimer = setTimeout(() => {
      const first = getFocusables()[0];
      (first ?? dialogRef.current)?.focus();
    }, 0);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key !== 'Tab') return;
      const focusables = getFocusables();
      if (focusables.length === 0) {
        e.preventDefault();
        return;
      }
      const firstEl = focusables[0];
      const lastEl = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === firstEl) {
        e.preventDefault();
        lastEl.focus();
      } else if (!e.shiftKey && document.activeElement === lastEl) {
        e.preventDefault();
        firstEl.focus();
      }
    };
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      clearTimeout(focusTimer);
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
      const trigger = triggerRef.current;
      if (trigger instanceof HTMLElement) trigger.focus();
    };
  }, [open, onClose]);

  return dialogRef;
}
