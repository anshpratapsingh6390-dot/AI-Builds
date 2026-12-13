import React from 'react';
import { motion } from 'motion/react';
import type { CatchUpItem } from '../../design/reschedule';
import { rowExit } from '../../design/motion';

export interface CatchUpRowProps {
  item: CatchUpItem;
  onMove: (item: CatchUpItem) => void;
  onDone: (item: CatchUpItem) => void;
  onDrop: (item: CatchUpItem) => void;
}

function formatHowLate(daysLate: number): string {
  if (daysLate <= 1) return 'Yesterday';
  return `${daysLate} days ago`;
}

export const CatchUpRow = React.memo(function CatchUpRow({
  item,
  onMove,
  onDone,
  onDrop,
}: CatchUpRowProps) {
  return (
    <motion.li
      variants={rowExit}
      initial="initial"
      animate="animate"
      exit="exit"
      className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 py-2.5 overflow-hidden"
    >
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium text-ink truncate">{item.title}</div>
        <div className="text-xs text-ink-soft tnum">
          {formatHowLate(item.daysLate)}
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => onMove(item)}
          className="min-h-[36px] px-2.5 py-1 rounded-control border border-line bg-surface hover:bg-rail text-xs font-medium text-ink transition-colors"
        >
          Move
        </button>
        <button
          type="button"
          onClick={() => onDone(item)}
          className="min-h-[36px] px-2.5 py-1 rounded-control border border-line hover:bg-rail text-xs font-medium text-ink-soft hover:text-ink transition-colors"
        >
          Done
        </button>
        <button
          type="button"
          onClick={() => onDrop(item)}
          className="min-h-[36px] px-2.5 py-1 rounded-control text-xs font-medium text-ink-soft hover:text-rose-400 hover:bg-rail transition-colors"
        >
          Drop
        </button>
      </div>
    </motion.li>
  );
});
