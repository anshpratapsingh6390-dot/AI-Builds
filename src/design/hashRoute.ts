import { useCallback, useSyncExternalStore } from 'react';
import type { ViewType } from '../components/AppSidebar';

/**
 * Hash routing for WOLI OS. Goals:
 *  - A reload (or a shared link) lands on the same screen.
 *  - 6 simple destinations; old ViewType ids keep working (AI assistant, tests).
 *  - URL shape is easy to read:  #/plan/calendar?date=2026-12-12
 *
 *   #/today                    -> dashboard
 *   #/plan  #/plan/calendar  #/plan/time      -> planner | calendar | timer
 *   #/tasks  #/habits  #/goals
 *   #/progress  #/progress/reviews            -> analytics | history
 *   #/settings  #/assistant
 */
export type SectionId = 'today' | 'plan' | 'tasks' | 'habits' | 'goals' | 'progress' | 'settings' | 'assistant';

export interface Route {
  section: SectionId;
  tab?: string;
  date?: string; // YYYY-MM-DD
}

interface SectionDef {
  id: SectionId;
  label: string;
  defaultView: ViewType;
  tabs: { id: string; label: string; view: ViewType }[];
}

export const SECTIONS: readonly SectionDef[] = [
  { id: 'today', label: 'Today', defaultView: 'dashboard', tabs: [] },
  {
    id: 'plan',
    label: 'Plan',
    defaultView: 'planner',
    tabs: [
      { id: 'day', label: 'Day', view: 'planner' },
      { id: 'calendar', label: 'Calendar', view: 'calendar' },
      { id: 'time', label: 'Time log', view: 'timer' },
    ],
  },
  { id: 'tasks', label: 'Tasks', defaultView: 'tasks', tabs: [] },
  { id: 'habits', label: 'Habits', defaultView: 'habits', tabs: [] },
  { id: 'goals', label: 'Goals', defaultView: 'goals', tabs: [] },
  {
    id: 'progress',
    label: 'Progress',
    defaultView: 'analytics',
    tabs: [
      { id: 'overview', label: 'Overview', view: 'analytics' },
      { id: 'reviews', label: 'Reviews', view: 'history' },
    ],
  },
  { id: 'settings', label: 'Settings & backup', defaultView: 'settings', tabs: [] },
  { id: 'assistant', label: 'Assistant', defaultView: 'assistant', tabs: [] },
];

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DEFAULT_ROUTE: Route = { section: 'today' };

export function parseHash(hash: string): Route {
  const raw = hash.replace(/^#\/?/, '');
  const [path, query = ''] = raw.split('?');
  const [sectionRaw, tabRaw] = path.split('/').filter(Boolean);
  const def = SECTIONS.find((s) => s.id === sectionRaw);
  if (!def) return { ...DEFAULT_ROUTE };

  const route: Route = { section: def.id };
  if (tabRaw && def.tabs.some((t) => t.id === tabRaw)) route.tab = tabRaw;
  const date = new URLSearchParams(query).get('date');
  if (date && DATE_RE.test(date)) route.date = date;
  return route;
}

export function formatHash(route: Route): string {
  const def = SECTIONS.find((s) => s.id === route.section);
  const tab = def && route.tab && def.tabs.some((t) => t.id === route.tab) ? `/${route.tab}` : '';
  const query = route.date && DATE_RE.test(route.date) ? `?date=${route.date}` : '';
  return `#/${route.section}${tab}${query}`;
}

export function routeToView(route: Route): ViewType {
  const def = SECTIONS.find((s) => s.id === route.section) ?? SECTIONS[0];
  const tab = def.tabs.find((t) => t.id === route.tab);
  return tab ? tab.view : def.defaultView;
}

export function viewToRoute(view: ViewType): Route {
  for (const s of SECTIONS) {
    const tab = s.tabs.find((t) => t.view === view);
    if (tab) return { section: s.id, tab: tab.id };
    if (s.defaultView === view) return { section: s.id };
  }
  return { ...DEFAULT_ROUTE };
}

function subscribe(callback: () => void) {
  window.addEventListener('hashchange', callback);
  return () => window.removeEventListener('hashchange', callback);
}
const getSnapshot = () => window.location.hash;
const getServerSnapshot = () => '';

/**
 * Returns the current route and a navigate() that accepts either a Route or a
 * legacy ViewType (so existing `onNavigate(view)` props keep working).
 * Tip: memoise with useCallback; `navigate` identity is stable.
 */
export function useHashRoute() {
  const hash = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const route = parseHash(hash);

  const navigate = useCallback((target: Route | ViewType, opts: { replace?: boolean } = {}) => {
    const next = typeof target === 'string' ? viewToRoute(target) : target;
    const nextHash = formatHash(next);
    if (nextHash === window.location.hash) return;
    if (opts.replace) {
      window.history.replaceState(null, '', nextHash);
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    } else {
      window.location.hash = nextHash;
    }
  }, []);

  return { route, view: routeToView(route), navigate };
}
