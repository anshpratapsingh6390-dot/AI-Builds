import type { Transition, Variants } from 'motion/react';

/**
 * Motion vocabulary for WOLI OS (library: `motion/react`, already installed).
 * Rules:
 *  - Motion answers an action (open, check, move, reschedule) or marks ONE arrival.
 *  - Wrap the app once in <MotionConfig reducedMotion="user"> so users who ask
 *    for less motion get it everywhere.
 *  - Never animate layout of big lists on every data refresh.
 */
export const EASE_OUT_SOFT = [0.22, 0.9, 0.3, 1] as const;

export const duration = { fast: 0.14, base: 0.22, slow: 0.45 } as const;

export const spring = {
  snappy: { type: 'spring', stiffness: 520, damping: 34, mass: 0.8 } satisfies Transition,
  soft: { type: 'spring', stiffness: 260, damping: 28 } satisfies Transition,
} as const;

export const tween = {
  base: { duration: duration.base, ease: EASE_OUT_SOFT } satisfies Transition,
  slow: { duration: duration.slow, ease: EASE_OUT_SOFT } satisfies Transition,
} as const;

/** Bottom sheet / dialog */
export const sheetVariants: Variants = {
  hidden: { opacity: 0, y: 24 },
  visible: { opacity: 1, y: 0, transition: tween.base },
  exit: { opacity: 0, y: 16, transition: { duration: duration.fast } },
};

export const scrimVariants: Variants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { duration: duration.base } },
  exit: { opacity: 0, transition: { duration: duration.fast } },
};

/** A list row leaving because the user completed/moved it: collapse, don't vanish. */
export const rowExit: Variants = {
  initial: { opacity: 0, height: 0 },
  animate: { opacity: 1, height: 'auto', transition: tween.base },
  exit: { opacity: 0, height: 0, transition: { duration: duration.base, ease: EASE_OUT_SOFT } },
};

/** Stagger helper for the single page-load moment (Today screen only). */
export const staggerDelay = (index: number, step = 0.055, base = 0.12) => base + index * step;
