import type { CSSProperties } from 'react';
import type { DayPoint } from './analytics';
import { useReady } from './useReady';

/**
 * Tide cells: each day is a small square whose WATER LEVEL (fill from the
 * bottom) encodes how much of the day's plan was done. Level is 0..1, null =
 * "nothing planned" (shown as an empty outlined cell, never as zero).
 *
 * TideMonth: calendar grid, cells are buttons (keyboard + screen reader friendly).
 * TideYear : 12 rows x 31 days overview; cells are decorative with a title,
 *            each month label is the button that drills into that month.
 * Number-on-water contrast: when the cell is almost full the day number flips
 * to the canvas colour (text-canvas), which works in both themes.
 */
const pct = (level: number | null) => (level === null ? 'no plan' : `${Math.round(level * 100)}%`);
const dayNumber = (date: string) => Number(date.slice(8, 10));

const cellStyle = (level: number | null, index = 0): CSSProperties => ({ ['--level' as string]: level ?? 0, ['--i' as string]: Math.round(index) });

export function defaultCellLabel(p: DayPoint) {
  const bits: string[] = [];
  if (p.tasksDue) bits.push(`${p.tasksDone} of ${p.tasksDue} tasks`);
  if (p.habitsScheduled) bits.push(`${Math.round(p.habitsScore)} of ${p.habitsScheduled} habits`);
  return `${p.date}: ${pct(p.level)}${bits.length ? `, ${bits.join(', ')}` : ''}`;
}

export interface TideMonthProps {
  points: DayPoint[]; // every day of ONE month, in order
  today: string;
  weekStartDay?: 0 | 1;
  selectedDate?: string;
  onSelect?: (date: string) => void;
  labelFor?: (p: DayPoint) => string;
}

export function TideMonth({ points, today, weekStartDay = 1, selectedDate, onSelect, labelFor = defaultCellLabel }: TideMonthProps) {
  const ready = useReady();
  if (!points.length) return null;
  const firstDow = new Date(`${points[0].date}T00:00:00`).getDay();
  const blanks = (firstDow - weekStartDay + 7) % 7;
  const weekdayNames = Array.from({ length: 7 }, (_, i) =>
    new Intl.DateTimeFormat(undefined, { weekday: 'narrow' }).format(new Date(2026, 11, 6 + ((weekStartDay + i) % 7))),
  );

  return (
    <div role="grid" aria-label="Month at a glance" data-ready={ready} className="grid grid-cols-7 gap-1.5">
      {weekdayNames.map((n, i) => (
        <div key={i} role="columnheader" className="text-center text-[11px] font-medium text-ink-soft">
          {n}
        </div>
      ))}
      {Array.from({ length: blanks }, (_, i) => (
        <div key={`b${i}`} aria-hidden="true" />
      ))}
      {points.map((p, i) => {
        const isFuture = p.date > today;
        const full = (p.level ?? 0) >= 0.85;
        return (
          <button
            key={p.date}
            type="button"
            role="gridcell"
            onClick={() => onSelect?.(p.date)}
            aria-label={labelFor(p)}
            aria-pressed={selectedDate === p.date}
            data-today={p.date === today}
            data-future={isFuture}
            data-empty={!isFuture && p.level === null}
            style={cellStyle(isFuture ? null : p.level, i)}
            className="tide-cell aspect-square min-h-8 text-left disabled:cursor-default"
            disabled={!onSelect}
          >
            <span className="tide-cell__water" aria-hidden="true" />
            <span className={`relative p-1 text-[11px] font-medium tnum ${full ? 'text-canvas' : 'text-ink-soft'}`}>{dayNumber(p.date)}</span>
          </button>
        );
      })}
    </div>
  );
}

export interface TideYearProps {
  months: { month: string; label: string; points: DayPoint[] }[];
  today: string;
  onSelectMonth?: (month: string) => void;
}

export function TideYear({ months, today, onSelectMonth }: TideYearProps) {
  const ready = useReady();
  return (
    <div className="overflow-x-auto" data-ready={ready} role="group" aria-label="Year at a glance">
      <div className="min-w-[640px] space-y-1">
        {months.map((m, mi) => (
          <div key={m.month} className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onSelectMonth?.(m.month)}
              className="w-9 shrink-0 text-left text-xs font-medium text-ink-soft hover:text-ink"
              aria-label={`Open ${m.label}`}
            >
              {m.label}
            </button>
            <div className="grid flex-1 gap-[3px]" style={{ gridTemplateColumns: 'repeat(31, minmax(0, 1fr))' }}>
              {Array.from({ length: 31 }, (_, i) => {
                const p = m.points[i];
                if (!p) return <span key={i} aria-hidden="true" />;
                const isFuture = p.date > today;
                return (
                  <span
                    key={p.date}
                    title={defaultCellLabel(p)}
                    data-today={p.date === today}
                    data-future={isFuture}
                    data-empty={!isFuture && p.level === null}
                    style={cellStyle(isFuture ? null : p.level, mi * 3 + i / 8)}
                    className="tide-cell aspect-square"
                  >
                    <span className="tide-cell__water" aria-hidden="true" />
                  </span>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
