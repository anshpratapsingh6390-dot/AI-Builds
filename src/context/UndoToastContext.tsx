import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { X } from 'lucide-react';
import type { RescheduleUndoSnapshot } from '../design/uiHelpers';
import { useLifeOSActions } from './LifeOSContext';

export interface ToastItem {
  id: string;
  message: string;
  undoSnapshot?: RescheduleUndoSnapshot;
  durationMs?: number;
}

interface UndoToastContextValue {
  showToast: (message: string, opts?: { undoSnapshot?: RescheduleUndoSnapshot; durationMs?: number }) => void;
  dismissToast: () => void;
}

const UndoToastContext = createContext<UndoToastContextValue>({
  showToast: () => {},
  dismissToast: () => {},
});

export function useUndoToast(): UndoToastContextValue {
  return useContext(UndoToastContext);
}

/**
 * Isolated toast provider so displaying or auto-dismissing a move/undo toast
 * never causes LifeOSContext consumers to re-render.
 */
export const UndoToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { undoReschedule } = useLifeOSActions();
  const [toast, setToast] = useState<ToastItem | null>(null);
  const [undoing, setUndoing] = useState(false);
  const timerRef = useRef<number | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const dismissToast = useCallback(() => {
    clearTimer();
    setToast(null);
  }, [clearTimer]);

  const showToast = useCallback(
    (message: string, opts?: { undoSnapshot?: RescheduleUndoSnapshot; durationMs?: number }) => {
      clearTimer();
      const duration = opts?.durationMs ?? 8000;
      const item: ToastItem = {
        id: `toast-${Date.now()}`,
        message,
        undoSnapshot: opts?.undoSnapshot,
        durationMs: duration,
      };
      setToast(item);
      setUndoing(false);
      timerRef.current = window.setTimeout(() => {
        setToast(null);
        timerRef.current = null;
      }, duration);
    },
    [clearTimer]
  );

  useEffect(() => () => clearTimer(), [clearTimer]);

  const handleUndo = useCallback(async () => {
    if (!toast?.undoSnapshot || undoing) return;
    setUndoing(true);
    clearTimer();
    const res = await undoReschedule(toast.undoSnapshot);
    setUndoing(false);
    if (res.ok) {
      setToast({
        id: `toast-undone-${Date.now()}`,
        message: 'Move undone.',
        durationMs: 3500,
      });
      timerRef.current = window.setTimeout(() => {
        setToast(null);
        timerRef.current = null;
      }, 3500);
    } else {
      setToast(null);
    }
  }, [toast, undoing, clearTimer, undoReschedule]);

  return (
    <UndoToastContext.Provider value={{ showToast, dismissToast }}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="true"
        className="pointer-events-none fixed bottom-20 left-1/2 z-50 flex -translate-x-1/2 justify-center px-4 lg:bottom-6"
      >
        <AnimatePresence>
          {toast && (
            <motion.div
              key={toast.id}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0, transition: { duration: 0.22, ease: [0.22, 0.9, 0.3, 1] } }}
              exit={{ opacity: 0, transition: { duration: 0.16, ease: 'easeOut' } }}
              className="surface pointer-events-auto flex items-center gap-3 rounded-control border border-line px-4 py-2.5 text-sm text-ink"
            >
              <span>{toast.message}</span>
              {toast.undoSnapshot && (
                <button
                  type="button"
                  onClick={() => void handleUndo()}
                  disabled={undoing}
                  className="rounded-chip px-2.5 py-1 text-sm font-semibold text-brand-400 hover:bg-brand-950/60 transition-colors disabled:opacity-50"
                >
                  {undoing ? 'Undoing…' : 'Undo'}
                </button>
              )}
              <button
                type="button"
                onClick={dismissToast}
                aria-label="Dismiss notification"
                className="rounded-chip p-1 text-ink-soft hover:text-ink transition-colors"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </UndoToastContext.Provider>
  );
};
