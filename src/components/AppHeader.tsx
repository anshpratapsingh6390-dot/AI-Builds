import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Plus,
  Play,
  Pause,
  Square,
  Search,
  Menu,
  Sun,
  Moon,
  Sparkles,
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
  onToggleMobileNav: () => void;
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
    <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-indigo-950/40 border border-indigo-500/30 text-indigo-300 text-xs">
      <span className="relative flex h-2 w-2">
        {!activeTimer.isPaused && (
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-indigo-400 opacity-75"></span>
        )}
        <span className="relative inline-flex rounded-full h-2 w-2 bg-indigo-500"></span>
      </span>
      <span className="font-mono font-bold tracking-tight text-white tabular-nums">
        {formatTimerClock(timerElapsedSeconds)}
      </span>
      <span className="hidden xl:inline text-neutral-400 truncate max-w-[120px]">
        {activeTimer.title}
      </span>

      <div className="flex items-center gap-1 ml-1 pl-1.5 border-l border-indigo-500/30">
        {activeTimer.isPaused ? (
          <button
            onClick={onResume}
            className="p-1 rounded text-emerald-400 hover:bg-emerald-500/20"
            aria-label="Resume timer"
          >
            <Play className="w-3.5 h-3.5" />
          </button>
        ) : (
          <button
            onClick={onPause}
            className="p-1 rounded text-amber-400 hover:bg-amber-500/20"
            aria-label="Pause timer"
          >
            <Pause className="w-3.5 h-3.5" />
          </button>
        )}
        <button
          onClick={onStop}
          className="p-1 rounded text-rose-400 hover:bg-rose-500/20"
          aria-label="Stop and save session"
        >
          <Square className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
});

export const AppHeader: React.FC<AppHeaderProps> = React.memo(({ onToggleMobileNav, onNavigate }) => {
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
          subtitle: `Goal • ${g.category} • Due ${g.targetDate}`,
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
          subtitle: `Planner • ${b.date} • ${b.startTime}-${b.endTime}`,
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
          subtitle: `Task • ${t.category}${t.dueDate ? ` • Due ${t.dueDate}` : ''}`,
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
          subtitle: `Habit • ${h.category} • ${h.frequency}`,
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

  // Date label formatting
  const dateObj = parseDate(selectedDate);
  const isToday = selectedDate === formatDateIso(new Date());
  const dateStringFormatted = dateObj.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  return (
    <header className="h-16 border-b border-neutral-800 bg-neutral-900 px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-30">
      {/* Left: Mobile Nav toggle + Date Nav */}
      <div className="flex items-center gap-3">
        <button
          onClick={onToggleMobileNav}
          className="lg:hidden p-2 rounded-xl text-neutral-400 hover:text-neutral-100 hover:bg-neutral-800"
          aria-label="Toggle navigation menu"
        >
          <Menu className="w-5 h-5" />
        </button>

        {/* Date Selector */}
        <div className="flex items-center gap-1.5 bg-neutral-950/80 border border-neutral-800 rounded-xl px-2.5 py-1.5 text-xs">
          <button
            onClick={handlePrevDay}
            className="p-1 rounded-md text-neutral-400 hover:text-neutral-100 hover:bg-neutral-800"
            aria-label="Previous day"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <button
            onClick={handleToday}
            className={`px-2 py-0.5 rounded-md font-semibold transition-colors ${
              isToday
                ? 'bg-indigo-600/20 text-indigo-400 border border-indigo-500/30'
                : 'text-neutral-300 hover:text-white'
            }`}
          >
            {isToday ? 'Today' : 'Go to Today'}
          </button>

          <span className="hidden sm:inline font-medium text-neutral-200 px-1.5 border-l border-neutral-800">
            {dateStringFormatted}
          </span>

          <button
            onClick={handleNextDay}
            className="p-1 rounded-md text-neutral-400 hover:text-neutral-100 hover:bg-neutral-800"
            aria-label="Next day"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Center: Global Search with Live Results Dropdown */}
      <div ref={searchContainerRef} className="hidden md:flex items-center flex-1 max-w-xs relative">
        <Search className="w-3.5 h-3.5 text-neutral-500 absolute left-3 pointer-events-none" />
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
          className="w-full pl-9 pr-7 py-1.5 rounded-xl bg-neutral-950/70 border border-neutral-800 text-xs text-neutral-200 placeholder-neutral-500 focus:outline-none focus:border-indigo-500"
        />
        {searchQuery && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => {
              setSearchQuery('');
              setSearchFocused(false);
            }}
            className="absolute right-2.5 text-xs text-neutral-500 hover:text-neutral-300"
          >
            ×
          </button>
        )}

        {searchFocused && searchQuery.trim().length > 0 && (
          <div
            role="listbox"
            className="absolute top-full left-0 right-0 mt-1.5 rounded-xl bg-neutral-900 border border-neutral-700 shadow-2xl overflow-hidden z-50"
          >
            {searchResults.length === 0 ? (
              <div className="px-3.5 py-3 text-xs text-neutral-400 text-center">
                No matching goals, tasks, habits, or schedule blocks.
              </div>
            ) : (
              <div className="max-h-72 overflow-y-auto divide-y divide-neutral-800/80">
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
                    className="w-full px-3.5 py-2.5 text-left hover:bg-neutral-800/80 transition-colors flex items-center gap-2.5"
                  >
                    {item.type === 'goal' && <Target className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
                    {item.type === 'schedule' && <Clock className="w-3.5 h-3.5 text-sky-400 shrink-0" />}
                    {item.type === 'task' && <CheckSquare className="w-3.5 h-3.5 text-indigo-400 shrink-0" />}
                    {item.type === 'habit' && <Repeat className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-neutral-100 truncate">
                        {item.title}
                      </div>
                      <div className="text-[10px] text-neutral-400 truncate">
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

      {/* Right: Active Timer Widget + Quick Add */}
      <div className="flex items-center gap-3">
        {/* Active Timer Floating Pill (isolated timer tick) */}
        {activeTimer && (
          <HeaderTimerChip
            activeTimer={activeTimer}
            onResume={resumeTimer}
            onPause={pauseTimer}
            onStop={handleStopTimer}
          />
        )}

        {/* Theme Toggle Button (Light / Dark) */}
        <button
          onClick={toggleTheme}
          className="p-2 rounded-xl text-neutral-400 hover:text-neutral-100 hover:bg-neutral-800 transition-colors border border-neutral-800/80 bg-neutral-900/60"
          title={`Switch to ${settings.theme === 'dark' ? 'Light' : 'Dark'} mode`}
          aria-label="Toggle light or dark theme"
        >
          {settings.theme === 'dark' ? (
            <Sun className="w-4 h-4 text-amber-400" />
          ) : (
            <Moon className="w-4 h-4 text-indigo-600" />
          )}
        </button>

        {/* In-App PWA Install Button */}
        <PWAInstallButton compact />

        {/* Universal Quick Add Button */}
        <button
          onClick={() => setQuickAddOpen(true)}
          className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-xs shadow-sm shadow-indigo-950 transition-colors cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span className="hidden sm:inline">Quick Add</span>
        </button>

        {/* Gemini-in-Sheets style top-right WOLI AI Side Panel Toggle */}
        {currentView !== 'assistant' && (
          <button
            type="button"
            onClick={toggleSidePanel}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
              sidePanelOpen
                ? 'bg-indigo-600/20 text-indigo-300 border-indigo-500/50'
                : 'bg-neutral-900 hover:bg-neutral-800 text-neutral-200 border-neutral-800 hover:border-indigo-500/40'
            }`}
            title="Toggle WOLI AI Agent Side Panel (Ctrl/⌘ + J)"
            aria-label="Toggle WOLI AI Side Panel"
          >
            <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
            <span className="hidden md:inline">WOLI AI</span>
          </button>
        )}
      </div>
    </header>
  );
});
