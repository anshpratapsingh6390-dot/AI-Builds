# P0: Stability first (lag and reloads)

Paste this before any redesign work. A redesign on top of a screen that re-renders every second
will look broken and hide real bugs. Stop after Phase 1 if you want to review the diagnosis.

```
You are a senior front-end/performance engineer working on my EXISTING WOLI OS app. Do NOT rebuild it.
Follow the system instructions for this session.

PROBLEM
The UI lags and the app reloads/flickers frequently, often about once per second. IndexedDB data
usually survives, but the constant reloads make the app unusable. Earlier fixes (PWA prompt mode,
a stubbed /@vite/client when DISABLE_HMR=true, a separate timer tick context) are already in the
code and did not resolve it, so the root cause is still unidentified. Do not guess; prove it.

FACTS FROM A CODE AUDIT (re-verify each before relying on it)
1. No window.location.reload/replace/assign exists in src/. A literal page reload must come from
   outside React: the Vite dev client/HMR WebSocket, a server process restart, the preview iframe,
   or the service worker. Otherwise what I see is a re-render or remount storm.
2. LifeOSContext.refreshAll() re-reads all 13 Dexie tables and sets every state array to a NEW
   reference. It is called from dozens of mutation paths and also from Dexie creating/updating/
   deleting hooks (80 ms debounce). Every useLifeOS() consumer re-renders on each call, even when
   nothing changed.
3. One ~2,000-line context exposes all data and all actions in a single useMemo value. Main views and
   shell components use no React.memo. TasksView, HabitsView, CalendarView, AppSidebar and
   QuickAddModal have no useMemo. AppSidebar, AppHeader, QuickAddModal and FloatingAIAssistant are
   always mounted.
4. A 1-second setInterval in LifeOSContext runs while a timer is active; AppHeader and TimeTrackerView
   subscribe to it.
5. There is no React error boundary, and server.ts has no unhandledRejection/uncaughtException
   handlers, so a render error or server crash could look like a reload.
6. A leftover dev service worker (dev-dist/sw.js, containing skipWaiting and clientsClaim) is in the repo.

PHASE 0: Instrument (no behaviour change; dev-only, behind a flag, easy to remove)
- At boot record performance.timeOrigin, navigation type, document.visibilityState and an incrementing
  boot counter with timestamps in sessionStorage. If the counter rises while I am just using the app,
  the reloads are literal.
- Log pagehide/beforeunload, serviceWorker controllerchange and any "[vite]" client messages. Add
  uptime and process start time to /api/health so server restarts are detectable.
- Add a React Profiler or render counter to LifeOSProvider, AppHeader, AppSidebar, the active view
  and QuickAddModal. Log renders per second when idle and when a timer is running.
- Add a temporary error boundary that LOGS the error and component stack but does not hide it.
- Tell me exactly how to read these logs and what to send you if you cannot reproduce the problem.

PHASE 1: Classify with evidence
Decide which it is, citing the logs: (a) dev server/HMR/WebSocket issue or server restart;
(b) service worker update or control change; (c) render storm; (d) remounting from unstable keys,
components defined inside components, or a crash; (e) a combination. For (a) verify at runtime that
DISABLE_HMR is really 'true', that the /@vite/client stub is actually served, and that nothing else
can trigger a full reload.

PHASE 2: Fix the proven root cause with the smallest safe change. Show before/after evidence.

PHASE 3: Harden performance, only where profiling shows a hotspot. Preferred order:
1. Make refreshAll skip work and preserve array/object identity when records are unchanged. Coalesce
   overlapping refreshes into one in-flight run plus one trailing run; refresh only affected tables where practical.
2. Keep the 1-second tick isolated so only small leaf components that show the timer re-render.
3. Split data from actions, or add selector-style subscriptions, so components that only need actions do
   not re-render on data changes.
4. Apply useMemo/React.memo only to measured hot components.
5. Check persistent layers for expensive CSS (backdrop-blur, infinite animations).

PHASE 4: Verify with measurements
- Zero document reloads over 10 minutes idle and 10 minutes of active use, including a running timer
  and a visit to every view.
- Idle with no timer: zero provider re-renders per second. Timer running: only the timer display
  components re-render each second.
- One user mutation causes at most one refresh pass.
- IndexedDB record counts per table are identical before and after. Export a JSON backup before
  testing and confirm it restores.
- Run npm run lint, npm run build and the existing *.test.ts files. Report real results.

HARD RULES
Preserve the UI, features, data models and the Dexie database. No destructive DB operations.
Do not edit the DISABLE_HMR logic unless Phase 1 proves it is the cause, and explain why first.
Remove or flag off all Phase 0 instrumentation when finished.
Before editing list the root cause, files to change and risks. Afterwards list each changed file and
what still needs manual browser verification. Then stop.
```
