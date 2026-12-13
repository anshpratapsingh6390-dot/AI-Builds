import React, { useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { formatTimeRange } from '../../utils/dateUtils';
import type { CarryOverPreview } from '../../design/uiHelpers';
import { scrimVariants, sheetVariants } from '../../design/motion';

export interface CarryOverSheetProps {
  open: boolean;
  plan: CarryOverPreview | null;
  is12h: boolean;
  targetLabel: string;
  submitting?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

export const CarryOverSheet: React.FC<CarryOverSheetProps> = ({
  open,
  plan,
  is12h,
  targetLabel,
  submitting = false,
  onConfirm,
  onClose,
}) => {
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      panelRef.current?.focus();
    }
  }, [open]);

  const movedCount = plan?.moved.length ?? 0;
  const unplacedCount = plan?.unplaced.length ?? 0;

  return (
    <AnimatePresence>
      {open && plan && (
        <motion.div
          className="fixed inset-0 z-50 flex items-end justify-center sm:items-center"
          initial="hidden"
          animate="visible"
          exit="exit"
        >
          <motion.div
            variants={scrimVariants}
            className="absolute inset-0 bg-neutral-50/40"
            onClick={onClose}
            aria-hidden="true"
          />
          <motion.div
            ref={panelRef}
            variants={sheetVariants}
            role="dialog"
            aria-modal="true"
            aria-labelledby="carry-over-title"
            tabIndex={-1}
            onKeyDown={(e) => e.key === 'Escape' && onClose()}
            className="surface relative w-full max-w-lg rounded-b-none p-6 outline-none sm:rounded-b-panel space-y-4 max-h-[85vh] overflow-y-auto"
          >
            <div>
              <h2 id="carry-over-title" className="font-display text-lg font-semibold text-ink">
                Move yesterday&apos;s blocks to {targetLabel}
              </h2>
              <p className="mt-1 text-sm text-ink-soft">
                Each block is placed in the first open slot without overlapping your existing plan.
              </p>
            </div>

            {movedCount > 0 && (
              <div className="space-y-1.5">
                <h3 className="text-xs font-medium text-ink-soft">
                  Will be placed ({movedCount})
                </h3>
                <div className="divide-y divide-line border-t border-b border-line">
                  {plan.moved.map((item) => (
                    <div
                      key={item.block.id}
                      className="py-2.5 flex items-center justify-between gap-3 text-sm"
                    >
                      <span className="font-medium text-ink truncate">{item.block.title}</span>
                      <span className="text-xs text-brand-400 font-medium tnum whitespace-nowrap">
                        {formatTimeRange(
                          item.patch.startTime ?? item.block.startTime,
                          item.patch.endTime ?? item.block.endTime,
                          is12h,
                          false
                        )}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {unplacedCount > 0 && (
              <div className="space-y-1.5">
                <h3 className="text-xs font-medium text-rose-400">
                  Could not be placed ({unplacedCount})
                </h3>
                <div className="divide-y divide-line border-t border-b border-line">
                  {plan.unplaced.map((item) => (
                    <div key={item.block.id} className="py-2.5 space-y-0.5 text-sm">
                      <span className="block font-medium text-ink">{item.block.title}</span>
                      <span className="block text-xs text-ink-soft">{item.error}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[40px] px-4 py-2 rounded-control text-sm font-medium text-ink-soft hover:text-ink"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={movedCount === 0 || submitting}
                onClick={onConfirm}
                className="min-h-[40px] px-4 py-2 rounded-control bg-brand-600 hover:bg-brand-700 text-white text-sm font-medium transition-colors disabled:opacity-50"
              >
                {submitting
                  ? 'Moving…'
                  : movedCount === 1
                  ? 'Move 1 block'
                  : `Move ${movedCount} blocks`}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
