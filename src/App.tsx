/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Suspense, startTransition, useCallback, useEffect, useMemo, useRef } from 'react';
import { MotionConfig } from 'motion/react';
import { LifeOSProvider, useLifeOS } from './context/LifeOSContext';
import { AppSidebar, ViewType } from './components/AppSidebar';
import { AppHeader } from './components/AppHeader';
import { QuickAddModal } from './components/QuickAddModal';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAUpdatePrompt } from './components/PWAUpdatePrompt';
import { DashboardView } from './views/DashboardView';
import { FloatingAIAssistant } from './components/FloatingAIAssistant';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ViewSkeleton } from './components/ViewSkeleton';
import { WoliAIProvider } from './context/WoliAIContext';
import { Phase0ErrorBoundary, Phase0Profiler } from './diagnostics/phase0Instrumentation';
import { SECTIONS, useHashRoute } from './design/hashRoute';
import { SegmentedTabs } from './design/SegmentedTabs';
import { UndoToastProvider, useUndoToast } from './context/UndoToastContext';

const viewLoaders: Partial<Record<ViewType, () => Promise<unknown>>> = {
  planner: () => import('./views/DailyPlannerView'),
  tasks: () => import('./views/TasksView'),
  habits: () => import('./views/HabitsView'),
  timer: () => import('./views/TimeTrackerView'),
  goals: () => import('./views/GoalsView'),
  calendar: () => import('./views/CalendarView'),
  analytics: () => import('./views/AnalyticsView'),
  history: () => import('./views/HistoryView'),
  settings: () => import('./views/DataSettingsView'),
  assistant: () => import('./views/WoliAIView'),
};

const prefetchedViews = new Set<ViewType>();
export function prefetchView(view: ViewType): void {
  if (prefetchedViews.has(view)) return;
  const loader = viewLoaders[view];
  if (!loader) return;
  prefetchedViews.add(view);
  void loader();
}

const DailyPlannerView = React.lazy(() =>
  import('./views/DailyPlannerView').then((m) => ({ default: m.DailyPlannerView }))
);
const TasksView = React.lazy(() =>
  import('./views/TasksView').then((m) => ({ default: m.TasksView }))
);
const HabitsView = React.lazy(() =>
  import('./views/HabitsView').then((m) => ({ default: m.HabitsView }))
);
const TimeTrackerView = React.lazy(() =>
  import('./views/TimeTrackerView').then((m) => ({ default: m.TimeTrackerView }))
);
const GoalsView = React.lazy(() =>
  import('./views/GoalsView').then((m) => ({ default: m.GoalsView }))
);
const CalendarView = React.lazy(() =>
  import('./views/CalendarView').then((m) => ({ default: m.CalendarView }))
);
const AnalyticsView = React.lazy(() =>
  import('./views/AnalyticsView').then((m) => ({ default: m.AnalyticsView }))
);
const HistoryView = React.lazy(() =>
  import('./views/HistoryView').then((m) => ({ default: m.HistoryView }))
);
const DataSettingsView = React.lazy(() =>
  import('./views/DataSettingsView').then((m) => ({ default: m.DataSettingsView }))
);
const WoliAIView = React.lazy(() =>
  import('./views/WoliAIView').then((m) => ({ default: m.WoliAIView }))
);

function LifeOSContent() {
  const { route, view: currentView, navigate } = useHashRoute();
  const sectionDef = useMemo(
    () => SECTIONS.find((s) => s.id === route.section),
    [route.section]
  );
  const tab = sectionDef && sectionDef.tabs.length > 0 ? (route.tab ?? sectionDef.tabs[0].id) : undefined;
  const routeDate = route.date;
  const { showToast } = useUndoToast();
  const {
    loading,
    selectedDate,
    setSelectedDate,
    recentGoalCompletionAlert,
    dismissGoalCompletionAlert,
  } = useLifeOS();
  const mainRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (mainRef.current) {
      mainRef.current.scrollTop = 0;
    }
  }, [currentView]);

  useEffect(() => {
    if (!recentGoalCompletionAlert) return;
    showToast(`Goal completed: ${recentGoalCompletionAlert.goalTitle}.`, { durationMs: 6000 });
    dismissGoalCompletionAlert();
  }, [recentGoalCompletionAlert, showToast, dismissGoalCompletionAlert]);

  const handleNavigate = useCallback(
    (targetView: ViewType) => {
      startTransition(() => {
        navigate(targetView);
      });
    },
    [navigate]
  );

  const handleOpenFullAssistant = useCallback(() => {
    startTransition(() => {
      navigate('assistant');
    });
  }, [navigate]);

  // Sync ?date=YYYY-MM-DD between URL hash and selectedDate without feedback loops.
  const initialDateAppliedRef = useRef(false);
  const lastAppliedRouteDateRef = useRef<string | null>(null);
  const prevSelectedDateRef = useRef<string>(selectedDate);

  useEffect(() => {
    if (routeDate && routeDate !== lastAppliedRouteDateRef.current) {
      lastAppliedRouteDateRef.current = routeDate;
      initialDateAppliedRef.current = true;
      if (routeDate !== selectedDate) {
        prevSelectedDateRef.current = routeDate;
        setSelectedDate(routeDate);
      }
      return;
    }
    initialDateAppliedRef.current = true;
  }, [routeDate, selectedDate, setSelectedDate]);

  useEffect(() => {
    if (!initialDateAppliedRef.current) return;
    if (selectedDate === prevSelectedDateRef.current) return;
    prevSelectedDateRef.current = selectedDate;
    if (routeDate !== selectedDate) {
      lastAppliedRouteDateRef.current = selectedDate;
      navigate({ ...route, date: selectedDate }, { replace: true });
    }
  }, [selectedDate, routeDate, route, navigate]);

  const tabItems = useMemo(
    () => (sectionDef && sectionDef.tabs.length > 0 ? sectionDef.tabs.map((t) => ({ id: t.id, label: t.label })) : null),
    [sectionDef]
  );

  const handleTabChange = useCallback(
    (nextTabId: string) => {
      const target = sectionDef?.tabs?.find((t) => t.id === nextTabId);
      if (target) {
        startTransition(() => {
          navigate(target.view);
        });
      }
    },
    [sectionDef, navigate]
  );

  if (loading) {
    return (
      <div className="min-h-screen bg-canvas flex flex-col items-center justify-center text-ink-soft space-y-4">
        <div className="w-10 h-10 border-2 border-brand-500 border-t-transparent rounded-full animate-spin" />
        <p className="text-sm font-medium text-ink">
          Opening WOLI OS...
        </p>
      </div>
    );
  }

  return (
    <WoliAIProvider currentView={currentView} onNavigate={handleNavigate}>
      <div className="flex h-screen bg-canvas text-ink font-sans antialiased overflow-hidden selection:bg-brand-600 selection:text-white">
        {/* Desktop Left Rail & Phone Bottom Tab Bar */}
        <Phase0Profiler id="AppSidebar">
          <AppSidebar
            currentView={currentView}
            onSelectView={handleNavigate}
            onPrefetchView={prefetchView}
          />
        </Phase0Profiler>

        {/* Main Content Area */}
        <div className="flex-1 flex flex-col h-full min-w-0 overflow-hidden">
          {/* Persistent App Header */}
          <Phase0Profiler id="AppHeader">
            <AppHeader onNavigate={handleNavigate} />
          </Phase0Profiler>

          {/* Scrollable View Container */}
          <main
            ref={mainRef}
            className="[scrollbar-gutter:stable] flex-1 overflow-y-auto px-4 sm:px-8 py-6 pb-24 lg:pb-6 max-w-7xl w-full mx-auto"
          >
            {tabItems && tab && sectionDef && (
              <div className="mb-5">
                <SegmentedTabs
                  items={tabItems}
                  value={tab}
                  onChange={handleTabChange}
                  label={`${sectionDef.label} views`}
                  idPrefix={`section-${sectionDef.id}`}
                />
              </div>
            )}

            <Phase0Profiler id={`ActiveView:${currentView}`}>
              <Suspense fallback={<ViewSkeleton />}>
                <div key={`${sectionDef?.id ?? currentView}-${tab ?? 'root'}`} className="view-enter">
                  {currentView === 'dashboard' && <DashboardView onNavigate={handleNavigate} />}
                  {currentView === 'planner' && <DailyPlannerView />}
                  {currentView === 'tasks' && <TasksView />}
                  {currentView === 'habits' && <HabitsView />}
                  {currentView === 'timer' && <TimeTrackerView />}
                  {currentView === 'goals' && <GoalsView />}
                  {currentView === 'calendar' && <CalendarView onNavigate={handleNavigate} />}
                  {currentView === 'analytics' && <AnalyticsView />}
                  {currentView === 'history' && <HistoryView />}
                  {currentView === 'settings' && <DataSettingsView />}
                  {currentView === 'assistant' && <WoliAIView onNavigate={handleNavigate} />}
                </div>
              </Suspense>
            </Phase0Profiler>
          </main>
        </div>

        {/* Docked Right-Side WOLI AI Agent Panel */}
        <FloatingAIAssistant onOpenFullView={handleOpenFullAssistant} />

        {/* Universal Add Modal */}
        <Phase0Profiler id="QuickAddModal">
          <QuickAddModal />
        </Phase0Profiler>

        {/* Offline Status & IndexedDB Notification */}
        <OfflineIndicator />

        {/* User-Controlled App Update Prompt (never auto-reloads) */}
        <PWAUpdatePrompt />
      </div>
    </WoliAIProvider>
  );
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <ErrorBoundary>
        <Phase0ErrorBoundary>
          <Phase0Profiler id="LifeOSProvider">
            <LifeOSProvider>
              <UndoToastProvider>
                <LifeOSContent />
              </UndoToastProvider>
            </LifeOSProvider>
          </Phase0Profiler>
        </Phase0ErrorBoundary>
      </ErrorBoundary>
    </MotionConfig>
  );
}
