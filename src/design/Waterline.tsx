import type { CSSProperties } from 'react';
import type { PaceStatus } from './analytics';
import { useReady } from './useReady';

/**
 * Progress as a waterline with a pace tick: the thin mark shows where you
 * "should" be today. Colour never carries the meaning alone; always render
 * PACE_COPY[status] next to it.
 */
const FILL: Record<PaceStatus, string> = {
  ahead: 'bg-emerald-400',
  on_track: 'bg-brand-400',
  behind: 'bg-amber-400',
  at_risk: 'bg-rose-400',
  done: 'bg-emerald-400',
};

export const PACE_COPY: Record<PaceStatus, string> = {
  ahead: 'Ahead of plan',
  on_track: 'On track',
  behind: 'A little behind',
  at_risk: 'Needs attention',
  done: 'Done',
};

const clamp = (n: number) => Math.max(0, Math.min(100, n));

export interface WaterlineProps {
  percent: number; // 0..100
  expectedPercent?: number; // 0..100, draws the pace tick
  status?: PaceStatus;
  label: string; // accessible name, e.g. the goal title
  className?: string;
}

export function Waterline({ percent, expectedPercent, status = 'on_track', label, className = '' }: WaterlineProps) {
  const p = clamp(percent);
  const ready = useReady(); // fills from 0 on mount, then eases to new values
  const text =
    expectedPercent === undefined
      ? `${Math.round(p)}% done`
      : `${Math.round(p)}% done. The plan puts you at ${Math.round(clamp(expectedPercent))}% by today.`;

  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(p)}
      aria-valuetext={text}
      data-ready={ready}
      className={`waterline ${className}`}
    >
      <div className={`waterline__fill ${FILL[status]}`} style={{ ['--w' as string]: `${p}%` } as CSSProperties} />
      {expectedPercent !== undefined && status !== 'done' && (
        <div className="waterline__pace" style={{ left: `calc(${clamp(expectedPercent)}% - 1px)` }} aria-hidden="true" />
      )}
    </div>
  );
}
