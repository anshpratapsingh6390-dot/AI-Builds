import type { CSSProperties } from 'react';

/**
 * The Day Ribbon: today as one horizontal strip. Planned blocks are outlines,
 * finished work is filled, "now" is a vertical marker. This is the memorable
 * element of the Today screen, so it is the ONE place that animates on load
 * (segments draw in once via .ribbon-seg).
 * Presentational only: pass blocks in, get onSelect back. Do not call
 * useLifeOS() in here.
 */
export interface RibbonBlock {
  id: string;
  title: string;
  startTime: string; // HH:MM
  endTime: string; // HH:MM
  status: 'scheduled' | 'in_progress' | 'completed' | 'skipped' | 'cancelled';
}

const toMin = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};

const TONE: Record<RibbonBlock['status'], string> = {
  completed: 'bg-emerald-400 text-canvas border-emerald-400',
  in_progress: 'bg-brand-400 text-canvas border-brand-400',
  scheduled: 'bg-brand-950 text-ink border-brand-400/60',
  skipped: 'bg-transparent text-ink-soft border-line border-dashed',
  cancelled: 'bg-transparent text-ink-soft border-line border-dashed line-through',
};

export interface DayRibbonProps {
  blocks: RibbonBlock[];
  dayStartHour: number;
  dayEndHour: number;
  nowMinutes?: number | null; // minutes since midnight; pass null for non-today dates
  onSelect?: (blockId: string) => void;
}

export function DayRibbon({ blocks, dayStartHour, dayEndHour, nowMinutes = null, onSelect }: DayRibbonProps) {
  const start = dayStartHour * 60;
  const end = dayEndHour * 60;
  const span = Math.max(60, end - start);
  const pos = (min: number) => `${((Math.min(end, Math.max(start, min)) - start) / span) * 100}%`;

  // Greedy lanes so overlapping blocks stack instead of hiding each other.
  const sorted = [...blocks].sort((a, b) => toMin(a.startTime) - toMin(b.startTime));
  const laneEnds: number[] = [];
  const placed = sorted
    .map((b) => {
      const s = toMin(b.startTime);
      const e = toMin(b.endTime) <= s ? end : toMin(b.endTime);
      if (e <= start || s >= end) return null;
      let lane = laneEnds.findIndex((le) => le <= s);
      if (lane === -1) lane = laneEnds.push(0) - 1;
      laneEnds[lane] = e;
      return { b, s, e, lane };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const lanes = Math.max(1, laneEnds.length);
  const LANE_H = 30;
  const ticks = Array.from({ length: Math.floor((end - start) / 180) + 1 }, (_, i) => start + i * 180);

  return (
    <div className="w-full" role="group" aria-label="Today's blocks">
      <div className="relative rounded-control bg-rail" style={{ height: lanes * LANE_H + 8 }}>
        {placed.map(({ b, s, e, lane }, i) => (
          <button
            key={b.id}
            type="button"
            onClick={() => onSelect?.(b.id)}
            title={`${b.title}, ${b.startTime}–${b.endTime}`}
            className={`ribbon-seg absolute overflow-hidden rounded-chip border px-1.5 text-left text-[11px] font-medium leading-6 ${TONE[b.status]}`}
            style={{ left: pos(s), width: `calc(${pos(e)} - ${pos(s)})`, top: 4 + lane * LANE_H, height: LANE_H - 4, ['--i' as string]: i } as CSSProperties}
          >
            <span className="block truncate">{b.title}</span>
          </button>
        ))}
        {nowMinutes !== null && nowMinutes >= start && nowMinutes <= end && (
          <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-ink" style={{ left: pos(nowMinutes) }} aria-label="Now" role="img">
            <span className="live-dot absolute -top-1 -left-[3px] h-2 w-2 rounded-full bg-ink" />
          </div>
        )}
      </div>
      <div className="relative mt-1 h-4 text-[11px] text-ink-soft tnum" aria-hidden="true">
        {ticks.map((t) => (
          <span key={t} className="absolute -translate-x-1/2" style={{ left: pos(t) }}>
            {String(Math.floor(t / 60) % 24).padStart(2, '0')}
          </span>
        ))}
      </div>
    </div>
  );
}
