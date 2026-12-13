import { useRef } from 'react';
import type { KeyboardEvent } from 'react';
import { motion } from 'motion/react';
import { spring } from './motion';

/** Tabs with an animated pill. Arrow keys move between tabs (roving tabindex). */
export interface SegmentedItem<T extends string> {
  id: T;
  label: string;
  count?: number;
}

export function SegmentedTabs<T extends string>({
  items,
  value,
  onChange,
  label,
  idPrefix = 'seg',
}: {
  items: readonly SegmentedItem<T>[];
  value: T;
  onChange: (id: T) => void;
  label: string;
  idPrefix?: string;
}) {
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = items.findIndex((x) => x.id === value);
    const next = e.key === 'ArrowRight' ? (i + 1) % items.length : e.key === 'ArrowLeft' ? (i - 1 + items.length) % items.length : -1;
    if (next < 0) return;
    e.preventDefault();
    onChange(items[next].id);
    refs.current[items[next].id]?.focus();
  };

  return (
    <div role="tablist" aria-label={label} onKeyDown={onKeyDown} className="inline-flex gap-1 rounded-control bg-rail p-1">
      {items.map((item) => {
        const active = item.id === value;
        return (
          <button
            key={item.id}
            ref={(el) => {
              refs.current[item.id] = el;
            }}
            role="tab"
            type="button"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(item.id)}
            className={`relative rounded-[8px] px-3 py-1.5 text-sm font-medium transition-colors ${active ? 'text-ink' : 'text-ink-soft hover:text-ink'}`}
          >
            {active && (
              <motion.span layoutId={`${idPrefix}-pill`} transition={spring.snappy} className="absolute inset-0 rounded-[8px] border border-line bg-surface" />
            )}
            <span className="relative">
              {item.label}
              {item.count !== undefined && <span className="ml-1.5 text-ink-soft tnum">{item.count}</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}
