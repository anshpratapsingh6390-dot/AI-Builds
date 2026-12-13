import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  Play,
  Pause,
  Square,
  Search,
  Sun,
  Moon,
  Sparkles,
  Settings,
  Target,
  CheckSquare,
  Repeat,
  Clock,
} from 'lucide-react';
import { useLifeOS, useTimerElapsed } from '../context/LifeOSContext';
import { useWoliAI } from '../context/WoliAIContext';
import { ActiveTimerState } from '../types';
import { addDays, formatDateIso, parseDate } from '../utils/dateUtils';
import { PWAInstallButton } from './PWAInstallButton';
import { ViewType } from './AppSidebar';

interface AppHeaderProps {
  onToggleMobileNav?: () => void;
  onNavigate?: (view: ViewType) => void;
}

function formatTimerClock(sec: number) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return `${h > 0 ? `${h}:` : ''}${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

const HeaderTimerChip = React.memo(function HeaderTimerChip({
  activeTimer,
  onResume,
  onPause,
  onStop,
}: {
  activeTimer: ActiveTimerState;
  onResume: () => void;
  onPause: () => void;
  onStop: () => void;
}) {
  const timerElapsedSeconds = useTimerElapsed();
  return (
    <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-control bg-brand-950 border border-brand-400/40 text-ink text-xs shrink-0">
      <span
        className={`inline-block w-2 h-2 rounded-full shrink-0 ${
          activeTimer.isPaused ? 'bg-amber-400' : 'bg-brand-400 live-dot'
        }`}
        aria-hidden="true"
      />
      <span className="font-semibold tracking-tight text-ink tnum whitespace-nowrap">
        {formatTimerClock(timerElapsedSeconds)}
      </span>
      <span className="hidden xl:inline text-ink-soft truncate max-w-[120px]">
        {activeTimer.title}
      </span>

      <div className="flex items-center gap-0.5 ml-0.5 pl-1.5 border-l border-line">
        {activeTimer.isPaused ? (
          <button
            type="button"
            onClick={onResume}
            className="p-1 rounded-chip text-emerald-400 hover:bg-surface transition-colors"
            aria-label="Resume timer"
          >
            <Play className="w-3.5 h-3.5" />
          </button>
        ) : (
          <button
            type="button"
            onClick={onPause}
            className="p-1 rounded-chip text-amber-400 hover:bg-surface transition-colors"
            aria-label="Pause timer"
          >
            <Pause className="w-3.5 h-3.5" />
          </button>
        )}
        <button
          type="button"
          onClick={onStop}
          className="p-1 rounded-chip text-rose-400 hover:bg-surface transition-colors"
          aria-label="Stop and save session"
        >
          <Square className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
});

export const AppHeader: React.FC<AppHeaderProps> = React.memo(({ onNavigate }) => {
  const {
    selectedDate,
    setSelectedDate,
    activeTimer,
    pauseTimer,
    resumeTimer,
    stopAndSaveTimer,
    setQuickAddOpen,
    settings,
    toggleTheme,
    tasks,
    goals,
    habits,
    scheduleBlocks,
  } = useLifeOS();
  const { sidePanelOpen, toggleSidePanel, currentView } = useWoliAI();

  const [searchQuery, setSearchQuery] = useState('');
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [searchFocused, setSearchFocused] = useState(false);
  const searchContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target as Node)) {
        setSearchFocused(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const searchResults = useMemo(() => {
    const q = deferredSearchQuery.trim().toLowerCase();
    if (!q) return [];
    const results: Array<{
      id: string;
      type: 'goal' | 'task' | 'schedule' | 'habit';
      title: string;
      subtitle: string;
      targetView: ViewType;
      date?: string;
    }> = [];

    goals
      .filter(
        (g) =>
          !g.isArchived &&
          g.status !== 'archived' &&
          (g.title.toLowerCase().includes(q) ||
            g.category.toLowerCase().includes(q) ||
            (g.matchingTaskNames || []).some((m) => m.toLowerCase().includes(q)))
      )
      .slice(0, 4)
      .forEach((g) => {
        results.push({
          id: `goal-${g.id}`,
          type: 'goal',
          title: g.title,
          subtitle: `Goal, ${g.category}, due ${g.targetDate}`,
          targetView: 'goals',
        });
      });

    scheduleBlocks
      .filter(
        (b) =>
          b.status !== 'cancelled' &&
          (b.title.toLowerCase().includes(q) || b.category.toLowerCase().includes(q))
      )
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 4)
      .forEach((b) => {
        results.push({
          id: `sched-${b.id}`,
          type: 'schedule',
          title: b.title,
          subtitle: `Plan, ${b.date}, ${b.startTime}–${b.endTime}`,
          targetView: 'planner',
          date: b.date,
        });
      });

    tasks
      .filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          t.category.toLowerCase().includes(q) ||
          (t.tags || []).some((tag) => tag.toLowerCase().includes(q))
      )
      .slice(0, 4)
      .forEach((t) => {
        results.push({
          id: `task-${t.id}`,
          type: 'task',
          title: t.title,
          subtitle: `Task, ${t.category}${t.dueDate ? `, due ${t.dueDate}` : ''}`,
          targetView: 'tasks',
        });
      });

    habits
      .filter(
        (h) =>
          !h.isArchived &&
          (h.name.toLowerCase().includes(q) || h.category.toLowerCase().includes(q))
      )
      .slice(0, 4)
      .forEach((h) => {
        results.push({
          id: `habit-${h.id}`,
          type: 'habit',
          title: h.name,
          subtitle: `Habit, ${h.category}, ${h.frequency}`,
          targetView: 'habits',
        });
      });

    return results.slice(0, 10);
  }, [deferredSearchQuery, goals, scheduleBlocks, tasks, habits]);

  const handlePrevDay = () => {
    const prev = addDays(parseDate(selectedDate), -1);
    setSelectedDate(formatDateIso(prev));
  };

  const handleNextDay = () => {
    const next = addDays(parseDate(selectedDate), 1);
    setSelectedDate(formatDateIso(next));
  };

  const handleToday = () => {
    setSelectedDate(formatDateIso(new Date()));
  };

  const handleStopTimer = useCallback(() => {
    void stopAndSaveTimer();
  }, [stopAndSaveTimer]);

  const dateObj = parseDate(selectedDate);
  const isToday = selectedDate === formatDateIso(new Date());
  const dateStringFormatted = dateObj.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  return (
    <header className="h-16 border-b border-line bg-surface px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-4 sticky top-0 z-30">
      {/* Left: Date navigator */}
      <div className="flex items-center gap-2 min-w-0">
        <div className="flex items-center gap-1 bg-canvas border border-line rounded-control px-1.5 py-1 text-xs">
          <button
            type="button"
            onClick={handlePrevDay}
            className="p-1.5 rounded-chip text-ink-soft hover:text-ink hover:bg-surface transition-colors"
            aria-label="Previous day"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={handleToday}
            className={`px-2 py-1 rounded-chip font-medium transition-colors whitespace-nowrap ${
              isToday
                ? 'bg-brand-950 text-brand-400'
                : 'text-ink-soft hover:text-ink'
            }`}
          >
            {isToday ? 'Today' : 'Go to today'}
          </button>

          <span className="hidden sm:inline font-medium text-ink px-2 border-l border-line whitespace-nowrap tnum">
            {dateStringFormatted}
          </span>

          <button
            type="button"
            onClick={handleNextDay}
            className="p-1.5 rounded-chip text-ink-soft hover:text-ink hover:bg-surface transition-colors"
            aria-label="Next day"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Center: Global Search */}
      <div ref={searchContainerRef} className="hidden md:flex items-center flex-1 max-w-xs relative">
        <Search className="w-3.5 h-3.5 text-ink-soft absolute left-3 pointer-events-none" />
        <input
          type="text"
          aria-label="Global search"
          placeholder="Search tasks, habits, goals..."
          value={searchQuery}
          onFocus={() => setSearchFocused(true)}
          onChange={(e) => {
            setSearchQuery(e.target.value);
            setSearchFocused(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setSearchFocused(false);
              setSearchQuery('');
            }
          }}
          className="w-full pl-9 pr-7 py-1.5 rounded-control bg-canvas border border-line text-sm text-ink placeholder:text-ink-soft focus:border-brand-400"
        />
        {searchQuery && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => {
              setSearchQuery('');
              setSearchFocused(false);
            }}
            className="absolute right-2.5 text-sm text-ink-soft hover:text-ink"
          >
            ×
          </button>
        )}

        {searchFocused && searchQuery.trim().length > 0 && (
          <div
            role="listbox"
            className="pop-in surface absolute top-full left-0 right-0 mt-1.5 overflow-hidden z-50"
          >
            {searchResults.length === 0 ? (
              <div className="px-3.5 py-3 text-xs text-ink-soft text-center">
                No matching goals, tasks, habits, or blocks.
              </div>
            ) : (
              <div className="max-h-72 overflow-y-auto divide-y divide-line">
                {searchResults.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      if (item.date) {
                        setSelectedDate(item.date);
                      }
                      onNavigate?.(item.targetView);
                      setSearchFocused(false);
                      setSearchQuery('');
                    }}
                    className="w-full px-3.5 py-2.5 text-left hover:bg-rail transition-colors flex items-center gap-2.5"
                  >
                    {item.type === 'goal' && <Target className="w-3.5 h-3.5 text-violet-400 shrink-0" />}
                    {item.type === 'schedule' && <Clock className="w-3.5 h-3.5 text-sky-400 shrink-0" />}
                    {item.type === 'task' && <CheckSquare className="w-3.5 h-3.5 text-brand-400 shrink-0" />}
                    {item.type === 'habit' && <Repeat className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium text-ink truncate">
                        {item.title}
                      </div>
                      <div className="text-[11px] text-ink-soft truncate tnum">
                        {item.subtitle}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Right: Timer chip, Theme toggle, Add, and phone Assistant/Settings */}
      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        {activeTimer && (
          <HeaderTimerChip
            activeTimer={activeTimer}
            onResume={resumeTimer}
            onPause={pauseTimer}
            onStop={handleStopTimer}
          />
        )}

        <button
          type="button"
          onClick={toggleTheme}
          className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-control text-ink-soft hover:text-ink hover:bg-rail transition-colors border border-line bg-canvas"
          title={`Switch to ${settings.theme === 'dark' ? 'light' : 'dark'} theme`}
          aria-label="Toggle light or dark theme"
        >
          {settings.theme === 'dark' ? (
            <Sun className="w-4 h-4 text-amber-400" />
          ) : (
            <Moon className="w-4 h-4 text-brand-400" />
          )}
        </button>

        <PWAInstallButton compact />

        <button
          type="button"
          onClick={() => setQuickAddOpen(true)}
          className="min-h-[38px] flex items-center gap-1.5 px-3 sm:px-3.5 py-1.5 rounded-control bg-brand-600 hover:bg-brand-700 text-white font-medium text-xs sm:text-sm transition-colors cursor-pointer whitespace-nowrap"
          aria-label="Add item"
        >
          <Plus className="w-4 h-4" />
          <span className="hidden sm:inline">Add</span>
        </button>

        {/* Desktop WOLI AI side-panel toggle */}
        {currentView !== 'assistant' && (
          <button
            type="button"
            onClick={toggleSidePanel}
            className={`hidden lg:flex min-h-[38px] items-center gap-1.5 px-3 py-1.5 rounded-control text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
              sidePanelOpen
                ? 'bg-brand-950 text-brand-400 border-brand-400/50'
                : 'bg-canvas hover:bg-rail text-ink border-line'
            }`}
            title="Toggle Assistant panel (Ctrl/⌘ + J)"
            aria-label="Toggle Assistant panel"
          >
            <Sparkles className="w-3.5 h-3.5 text-brand-400" />
            <span>Assistant</span>
          </button>
        )}

        {/* Phone (<1024px): Assistant and Settings in top bar */}
        <button
          type="button"
          onClick={() => onNavigate?.('assistant')}
          aria-label="Assistant"
          aria-current={currentView === 'assistant' ? 'page' : undefined}
          className={`lg:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded-control border transition-colors ${
            currentView === 'assistant'
              ? 'bg-brand-950 text-brand-400 border-brand-400/50'
              : 'bg-canvas text-ink-soft hover:text-ink border-line'
          }`}
        >
          <Sparkles className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => onNavigate?.('settings')}
          aria-label="Settings & backup"
          aria-current={currentView === 'settings' ? 'page' : undefined}
          className={`lg:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded-control border transition-colors ${
            currentView === 'settings'
              ? 'bg-brand-950 text-brand-400 border-brand-400/50'
              : 'bg-canvas text-ink-soft hover:text-ink border-line'
          }`}
        >
          <Settings className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
});
