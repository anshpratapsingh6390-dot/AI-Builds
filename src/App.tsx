/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useState } from 'react';
import { LifeOSProvider, useLifeOS } from './context/LifeOSContext';
import { AppSidebar, ViewType } from './components/AppSidebar';
import { AppHeader } from './components/AppHeader';
import { QuickAddModal } from './components/QuickAddModal';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAUpdatePrompt } from './components/PWAUpdatePrompt';
import { DashboardView } from './views/DashboardView';
import { DailyPlannerView } from './views/DailyPlannerView';
import { TasksView } from './views/TasksView';
import { HabitsView } from './views/HabitsView';
import { TimeTrackerView } from './views/TimeTrackerView';
import { GoalsView } from './views/GoalsView';
import { CalendarView } from './views/CalendarView';
import { AnalyticsView } from './views/AnalyticsView';
import { HistoryView } from './views/HistoryView';
import { DataSettingsView } from './views/DataSettingsView';
import { WoliAIView } from './views/WoliAIView';
import { FloatingAIAssistant } from './components/FloatingAIAssistant';
import { ErrorBoundary } from './components/ErrorBoundary';
import { WoliAIProvider } from './context/WoliAIContext';
import { Phase0ErrorBoundary, Phase0Profiler } from './diagnostics/phase0Instrumentation';

import { Trophy, X as CloseIcon, ArrowRight } from 'lucide-react';

const VALID_VIEWS: readonly ViewType[] = [
  'dashboard',
  'planner',
  'tasks',
  'habits',
  'timer',
  'goals',
  'calendar',
  'analytics',
  'history',
  'settings',
  'assistant',
];
const ACTIVE_VIEW_STORAGE_KEY = 'woli_os_active_view';

function readInitialView(): ViewType {
  try {
    const saved = sessionStorage.getItem(ACTIVE_VIEW_STORAGE_KEY);
    if (saved && VALID_VIEWS.includes(saved as ViewType)) {
      return saved as ViewType;
    }
  } catch {
    // ignore storage errors in restricted contexts
  }
  return 'dashboard';
}

function LifeOSContent() {
  const [currentView, setCurrentView] = useState<ViewType>(readInitialView);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const { loading, recentGoalCompletionAlert, dismissGoalCompletionAlert } = useLifeOS();
  const handleToggleMobileNav = useCallback(() => setMobileNavOpen((o) => !o), []);
  const handleCloseMobileNav = useCallback(() => setMobileNavOpen(false), []);
  const handleOpenFullAssistant = useCallback(() => setCurrentView('assistant'), []);

  useEffect(() => {
    try {
      sessionStorage.setItem(ACTIVE_VIEW_STORAGE_KEY, currentView);
    } catch {
      // ignore storage errors
    }
  }, [currentView]);

  if (loading) {
    return (
      <div className="min-h-screen bg-neutral-950 flex flex-col items-center justify-center text-neutral-400 space-y-4">
        <div className="w-10 h-10 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin" />
        <p className="text-sm font-semibold tracking-wide text-neutral-300">
          Initializing WOLI OS Local Database...
        </p>
      </div>
    );
  }

  return (
    <WoliAIProvider currentView={currentView} onNavigate={setCurrentView}>
      <div className="flex h-screen bg-neutral-950 text-neutral-100 font-sans antialiased overflow-hidden selection:bg-indigo-600 selection:text-white">
        {/* Global Automatic / Sync Goal Completion Banner */}
        {recentGoalCompletionAlert && (
          <div
            role="status"
            aria-live="polite"
            className="fixed top-4 right-4 z-50 max-w-md w-[calc(100vw-2rem)] p-4 rounded-2xl bg-neutral-900 border border-emerald-500/50 shadow-2xl text-neutral-100 space-y-2.5"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-950 border border-emerald-500/40 flex items-center justify-center shrink-0">
                  <Trophy className="w-4.5 h-4.5 text-emerald-400" />
                </div>
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-400">
                    Goal Achieved Automatically
                  </div>
                  <div className="text-sm font-bold text-neutral-100 leading-snug">
                    {recentGoalCompletionAlert.goalTitle}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={dismissGoalCompletionAlert}
                aria-label="Dismiss goal completion notification"
                className="p-1 rounded-lg text-neutral-400 hover:text-neutral-100 hover:bg-neutral-800 transition-colors"
              >
                <CloseIcon className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center justify-between gap-3 text-xs pt-1 border-t border-neutral-800">
              <span className="font-mono text-emerald-300 font-semibold">
                {recentGoalCompletionAlert.currentValue} / {recentGoalCompletionAlert.targetValue}{' '}
                {recentGoalCompletionAlert.unit} (100% Completed)
              </span>
              <button
                type="button"
                onClick={() => {
                  setCurrentView('goals');
                  dismissGoalCompletionAlert();
                }}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] transition-colors shrink-0"
              >
                <span>View Goal</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>
          </div>
        )}

        {/* Desktop & Mobile Sidebar */}
        <Phase0Profiler id="AppSidebar">
          <AppSidebar
            currentView={currentView}
            onSelectView={setCurrentView}
            mobileOpen={mobileNavOpen}
            onCloseMobile={handleCloseMobileNav}
          />
        </Phase0Profiler>

        {/* Main Content Area */}
        <div className="flex-1 flex flex-col h-full min-w-0 overflow-hidden">
          {/* Persistent App Header */}
          <Phase0Profiler id="AppHeader">
            <AppHeader
              onToggleMobileNav={handleToggleMobileNav}
              onNavigate={setCurrentView}
            />
          </Phase0Profiler>

          {/* Scrollable View Container */}
          <main className="flex-1 overflow-y-auto px-4 sm:px-8 py-6 max-w-7xl w-full mx-auto">
            <Phase0Profiler id={`ActiveView:${currentView}`}>
              {currentView === 'dashboard' && <DashboardView onNavigate={setCurrentView} />}
              {currentView === 'planner' && <DailyPlannerView />}
              {currentView === 'tasks' && <TasksView />}
              {currentView === 'habits' && <HabitsView />}
              {currentView === 'timer' && <TimeTrackerView />}
              {currentView === 'goals' && <GoalsView />}
              {currentView === 'calendar' && <CalendarView onNavigate={setCurrentView} />}
              {currentView === 'analytics' && <AnalyticsView />}
              {currentView === 'history' && <HistoryView />}
              {currentView === 'settings' && <DataSettingsView />}
              {currentView === 'assistant' && <WoliAIView onNavigate={setCurrentView} />}
            </Phase0Profiler>
          </main>
        </div>

        {/* Gemini-in-Sheets style Docked Right-Side WOLI AI Agent Panel */}
        <FloatingAIAssistant onOpenFullView={handleOpenFullAssistant} />

        {/* Universal Quick Add Modal */}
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
    <ErrorBoundary>
      <Phase0ErrorBoundary>
        <Phase0Profiler id="LifeOSProvider">
          <LifeOSProvider>
            <LifeOSContent />
          </LifeOSProvider>
        </Phase0Profiler>
      </Phase0ErrorBoundary>
    </ErrorBoundary>
  );
}
