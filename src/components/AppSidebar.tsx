import React, { useMemo } from 'react';
import { motion } from 'motion/react';
import {
  Sun,
  CalendarDays,
  CheckSquare,
  Repeat,
  Target,
  BarChart3,
  Settings,
  Layers,
  Sparkles,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';
import { useLifeOS } from '../context/LifeOSContext';
import { formatDateIso } from '../utils/dateUtils';
import {
  SECTIONS,
  type SectionId,
  viewToRoute,
} from '../design/hashRoute';
import { spring } from '../design/motion';

export type ViewType =
  | 'dashboard'
  | 'planner'
  | 'tasks'
  | 'habits'
  | 'timer'
  | 'goals'
  | 'calendar'
  | 'analytics'
  | 'history'
  | 'settings'
  | 'assistant';

interface AppSidebarProps {
  currentView: ViewType;
  onSelectView: (view: ViewType) => void;
  onPrefetchView?: (view: ViewType) => void;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

type PrimarySectionId = 'today' | 'plan' | 'tasks' | 'habits' | 'goals' | 'progress';
type FooterSectionId = 'assistant' | 'settings';

const PRIMARY_SECTIONS = SECTIONS.filter(
  (s): s is (typeof SECTIONS)[number] & { id: PrimarySectionId } =>
    s.id !== 'settings' && s.id !== 'assistant'
);

const FOOTER_SECTIONS = (['assistant', 'settings'] as const)
  .map((id) => SECTIONS.find((s) => s.id === id))
  .filter((s): s is (typeof SECTIONS)[number] & { id: FooterSectionId } => Boolean(s));

const SECTION_ICONS: Record<SectionId, React.ComponentType<{ className?: string }>> = {
  today: Sun,
  plan: CalendarDays,
  tasks: CheckSquare,
  habits: Repeat,
  goals: Target,
  progress: BarChart3,
  assistant: Sparkles,
  settings: Settings,
};

export const AppSidebar: React.FC<AppSidebarProps> = React.memo(({
  currentView,
  onSelectView,
  onPrefetchView,
}) => {
  const { tasks, activeTimer, settings, updateSettings } = useLifeOS();

  const collapsed = Boolean(settings.sidebarCollapsed);
  const activeSection = viewToRoute(currentView).section;

  const todayStr = formatDateIso(new Date());
  const overdueCount = useMemo(
    () =>
      tasks.filter((t) => {
        if (t.status === 'completed' || t.status === 'cancelled' || t.status === 'skipped') {
          return false;
        }
        return Boolean(t.dueDate && t.dueDate < todayStr);
      }).length,
    [tasks, todayStr]
  );

  const hasActiveTimer = Boolean(activeTimer);

  const handleToggleCollapse = () => {
    void updateSettings({ sidebarCollapsed: !collapsed });
  };

  return (
    <>
      {/* Desktop Left Rail: 232px expanded, 64px collapsed */}
      <aside
        aria-label="Primary navigation"
        className={`hidden lg:flex flex-col shrink-0 sticky top-0 h-screen z-40 bg-rail border-r border-line text-ink-soft select-none transition-[width] duration-200 ${
          collapsed ? 'w-16' : 'w-[232px]'
        }`}
      >
        {/* Brand row */}
        <div
          className={`h-16 border-b border-line flex items-center ${
            collapsed ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          <button
            type="button"
            onClick={() => onSelectView('dashboard')}
            className="flex items-center gap-2.5 rounded-control py-1 text-left focus-visible:outline-2"
            title="WOLI OS"
          >
            <span className="w-8 h-8 rounded-control bg-brand-600 flex items-center justify-center text-white shrink-0">
              <Layers className="w-4 h-4" />
            </span>
            {!collapsed && (
              <span className="font-display font-semibold tracking-tight text-ink text-base whitespace-nowrap">
                WOLI OS
              </span>
            )}
          </button>

          {!collapsed && (
            <button
              type="button"
              onClick={handleToggleCollapse}
              className="p-1.5 rounded-control text-ink-soft hover:text-ink hover:bg-surface transition-colors"
              aria-label="Collapse sidebar"
              title="Collapse sidebar"
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Six primary sections */}
        <nav className="flex-1 px-2.5 py-3 space-y-1 overflow-y-auto" aria-label="Sections">
          {PRIMARY_SECTIONS.map((sec) => {
            const Icon = SECTION_ICONS[sec.id];
            const isActive = activeSection === sec.id;
            const showOverdue = sec.id === 'tasks' && overdueCount > 0;
            const showTimerDot = sec.id === 'plan' && hasActiveTimer;

            return (
              <button
                key={sec.id}
                type="button"
                onClick={() => onSelectView(sec.defaultView)}
                onMouseEnter={() => onPrefetchView?.(sec.defaultView)}
                onFocus={() => onPrefetchView?.(sec.defaultView)}
                aria-current={isActive ? 'page' : undefined}
                title={collapsed ? sec.label : undefined}
                className={`relative w-full min-h-[40px] flex items-center ${
                  collapsed ? 'justify-center px-0' : 'justify-between px-3'
                } py-2 rounded-control text-sm font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'text-white font-medium'
                    : 'text-ink-soft hover:text-ink hover:bg-surface/70'
                }`}
              >
                {isActive && (
                  <motion.span
                    layoutId="nav-pill"
                    transition={spring.snappy}
                    aria-hidden="true"
                    className="absolute inset-0 rounded-control bg-brand-600"
                  />
                )}
                <span className="relative z-10 flex items-center gap-3 min-w-0">
                  <Icon
                    className={`w-4 h-4 shrink-0 ${isActive ? 'text-white' : 'text-ink-soft'}`}
                  />
                  {!collapsed && <span className="truncate">{sec.label}</span>}
                </span>

                {!collapsed && showOverdue && (
                  <span
                    className={`relative z-10 text-xs font-medium tnum px-1.5 py-0.5 rounded-chip ${
                      isActive
                        ? 'bg-white/20 text-white'
                        : 'bg-rose-950 text-rose-400'
                    }`}
                    aria-label={`${overdueCount} overdue tasks`}
                  >
                    {overdueCount}
                  </span>
                )}

                {!collapsed && showTimerDot && (
                  <span
                    className="relative z-10 inline-flex items-center gap-1 text-[11px] font-medium"
                    title="Timer running"
                  >
                    <span
                      className={`live-dot w-2 h-2 rounded-full ${
                        isActive ? 'bg-white' : 'bg-brand-400'
                      }`}
                    />
                    <span className="sr-only">Timer running</span>
                  </span>
                )}

                {collapsed && showOverdue && (
                  <span
                    className="absolute top-1.5 right-2 z-10 w-2 h-2 rounded-full bg-rose-400"
                    aria-label={`${overdueCount} overdue tasks`}
                  />
                )}

                {collapsed && showTimerDot && !showOverdue && (
                  <span
                    className={`live-dot absolute top-1.5 right-2 z-10 w-2 h-2 rounded-full ${
                      isActive ? 'bg-white' : 'bg-brand-400'
                    }`}
                    aria-label="Timer running"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Rail footer: Assistant, Settings & backup, and expand control when collapsed */}
        <div className="px-2.5 py-3 border-t border-line space-y-1">
          {FOOTER_SECTIONS.map((item) => {
            const Icon = SECTION_ICONS[item.id];
            const isActive = activeSection === item.id;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectView(item.defaultView)}
                onMouseEnter={() => onPrefetchView?.(item.defaultView)}
                onFocus={() => onPrefetchView?.(item.defaultView)}
                aria-current={isActive ? 'page' : undefined}
                title={collapsed ? item.label : undefined}
                className={`relative w-full min-h-[40px] flex items-center ${
                  collapsed ? 'justify-center px-0' : 'gap-3 px-3'
                } py-2 rounded-control text-sm font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'text-white'
                    : 'text-ink-soft hover:text-ink hover:bg-surface/70'
                }`}
              >
                {isActive && (
                  <motion.span
                    layoutId="nav-pill"
                    transition={spring.snappy}
                    aria-hidden="true"
                    className="absolute inset-0 rounded-control bg-brand-600"
                  />
                )}
                <Icon
                  className={`relative z-10 w-4 h-4 shrink-0 ${isActive ? 'text-white' : 'text-ink-soft'}`}
                />
                {!collapsed && <span className="relative z-10 truncate">{item.label}</span>}
              </button>
            );
          })}

          {collapsed && (
            <button
              type="button"
              onClick={handleToggleCollapse}
              className="w-full min-h-[40px] flex items-center justify-center rounded-control text-ink-soft hover:text-ink hover:bg-surface/70 transition-colors"
              aria-label="Expand sidebar"
              title="Expand sidebar"
            >
              <PanelLeftOpen className="w-4 h-4" />
            </button>
          )}
        </div>
      </aside>

      {/* Phone / Tablet Bottom Tab Bar (<1024px): 6 primary sections, 56px high + safe-area */}
      <nav
        aria-label="Primary navigation"
        className="lg:hidden fixed inset-x-0 bottom-0 z-40 bg-surface border-t border-line pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-6 min-h-[56px] items-stretch">
          {PRIMARY_SECTIONS.map((sec) => {
            const Icon = SECTION_ICONS[sec.id];
            const isActive = activeSection === sec.id;
            const showOverdue = sec.id === 'tasks' && overdueCount > 0;
            const showTimerDot = sec.id === 'plan' && hasActiveTimer;

            return (
              <button
                key={sec.id}
                type="button"
                onClick={() => onSelectView(sec.defaultView)}
                onMouseEnter={() => onPrefetchView?.(sec.defaultView)}
                onFocus={() => onPrefetchView?.(sec.defaultView)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[48px] px-1 text-[11px] font-medium transition-colors ${
                  isActive ? 'text-brand-400' : 'text-ink-soft hover:text-ink'
                }`}
              >
                {isActive && (
                  <motion.span
                    layoutId="mobile-nav-pill"
                    transition={spring.snappy}
                    aria-hidden="true"
                    className="absolute top-0 inset-x-3 h-0.5 rounded-full bg-brand-400"
                  />
                )}
                <span className="relative">
                  <Icon className="w-4 h-4" />
                  {showOverdue && (
                    <span
                      className="absolute -top-1 -right-2 min-w-[14px] h-[14px] px-0.5 rounded-full bg-rose-500 text-white text-[9px] font-semibold tnum flex items-center justify-center leading-none"
                      aria-label={`${overdueCount} overdue`}
                    >
                      {overdueCount > 9 ? '9+' : overdueCount}
                    </span>
                  )}
                  {showTimerDot && (
                    <span
                      className="live-dot absolute -top-0.5 -right-1.5 w-2 h-2 rounded-full bg-brand-400"
                      aria-label="Timer running"
                    />
                  )}
                </span>
                <span className="truncate max-w-full leading-tight">{sec.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
});
