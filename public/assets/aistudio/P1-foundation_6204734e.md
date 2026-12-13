# P1: Foundation (tokens, fonts, hash routing, simpler navigation)

Attach the whole `resources/` folder to this message.

```
PHASE P1 of the WOLI OS redesign. Follow the system instructions and 01-design-brief.md.
Goal: new visual foundation and a simpler shell WITHOUT changing any feature behaviour.

1. COPY THE REFERENCE CODE VERBATIM
   - Create src/design/ with every file from resources/src/design/ exactly as attached
     (hashRoute.ts, reschedule.ts, analytics.ts, Waterline.tsx, TideGrid.tsx, DayRibbon.tsx,
     SegmentedTabs.tsx, RescheduleSheet.tsx, motion.ts and the three *.test.ts files).
   - Replace the contents of src/index.css with resources/design-tokens.css.
   - Run: npx --yes tsx --test src/design/*.test.ts  (all 21 must pass), then npm run lint.
   If lint fails because a type differs from what the files expect, fix the call site, not the files,
   and tell me what you changed.

2. FONTS (offline-safe)
   - Add @fontsource-variable/instrument-sans and @fontsource-variable/bricolage-grotesque to package.json.
   - Import both at the top of src/main.tsx, before './index.css'. Do not load fonts from a CDN
     (the app is an offline PWA). Confirm woff2 files appear in dist/ and in the service worker precache.

3. COLOUR CODEMOD (mechanical)
   - Replace every Tailwind class that uses the indigo scale with the brand scale, same step number:
     regex \bindigo-(\d{2,3})\b -> brand-$1 across src/**/*.tsx, including variants such as
     hover:text-indigo-300, bg-indigo-600/10, from-indigo-600.
   - Afterwards `grep -r "indigo-" src` must return nothing.
   - Replace the sidebar logo gradient (indigo to violet) with a flat bg-brand-600 square.
   - Do not restyle anything else in this step. Show a before/after diff count.

4. HASH ROUTING (see src/design/hashRoute.ts)
   - In App.tsx replace the useState + sessionStorage view logic with useHashRoute().
     Keep `currentView` (= route's view) and pass `navigate` wherever `setCurrentView`/`onNavigate`
     was passed. WoliAIProvider keeps its currentView/onNavigate props; the assistant's navigation
     tool must still work with the old view ids.
   - URLs must look like #/today, #/plan, #/plan/calendar, #/plan/time, #/tasks, #/habits, #/goals,
     #/progress, #/progress/reviews, #/settings, #/assistant. An optional ?date=YYYY-MM-DD selects the day.
   - Read ?date once on load to call setSelectedDate. When the user changes the date in the header,
     write it back with navigate(..., { replace: true }). Guard against feedback loops by comparing
     before setting either side.
   - Remove the now-unused sessionStorage view persistence.

5. SIMPLER SHELL (structure only; screen contents come in later phases)
   - Sidebar becomes SIX primary items from SECTIONS: Today, Plan, Tasks, Habits, Goals, Progress.
     Footer of the rail: Assistant and Settings & backup. Remove the "PRO" badge and the "Local-First DB"
     marketing card (a one-line "Saved on this device" status moves into Settings & backup).
   - Keep the overdue count badge on Tasks and a small "timer running" indicator on Plan.
   - Sections with tabs (Plan, Progress) show <SegmentedTabs> at the top of the main area, driven by
     the route's tab. Do not rewrite the views behind the tabs.
   - Phone (<1024 px): bottom tab bar with the six sections, 56 px high, safe-area padding; Assistant and
     Settings in the top bar. Desktop: rail 232 px, collapsible to 64 px icons (remember in settings).
   - Header: date navigator, search, Add (rename from "Quick Add"), theme toggle, and ONE timer chip when
     a timer runs (use the existing tick hook in a leaf component).
   - Wrap the app once in <MotionConfig reducedMotion="user"> from motion/react.
   - Keep ViewType exported from AppSidebar so other files still compile.

6. SURFACES
   - Introduce the .surface and .surface-flat classes where today's code uses repeated
     rounded-2xl border bg-neutral-900 wrappers on the SHELL only (header, rail, tab bar, modals).
     Per-view cards are restyled in later phases.

ACCEPTANCE (run and report each)
- Reloading on #/goals, #/plan/calendar and #/progress/reviews returns to the same screen. Back/forward work.
- A link with ?date=2026-12-01 opens that day. Changing the date updates the URL without adding history entries.
- "Open my goals" via the WOLI AI assistant still navigates correctly.
- No indigo class remains; light and dark both render; focus rings visible on every nav item.
- Tests: 21 pass; npm run lint and npm run build pass.
- Stop after reporting. Do not start P2.
```
