# WOLI OS: Google AI Studio redesign kit

Everything Google AI Studio needs to take your WOLI OS app from "works" to "professional":
a simpler structure, a distinctive visual identity, smooth purposeful motion, and the
goal, habit, rescheduling and analytics features finished properly.

It is written against **your uploaded zip** (React 19, Vite, Tailwind v4, Dexie/IndexedDB,
`motion`, Express + Gemini server). Nothing here asks AI Studio to rebuild the app or touch your data.

## What is in the folder

```
00-system-instructions.md   paste ONCE at the start (rules, design principles, reporting format)
01-design-brief.md          the design: palette, type, layout wireframes, motion, what we avoid
prompts/
  P0-stability-first.md     fix the lag/reload problem first (diagnose, then fix)
  P1-foundation.md          tokens, fonts, hash routing, simpler navigation shell
  P2-today.md               Today screen (Day Ribbon, Now/Next, Catch up)
  P3-plan-and-rescheduling.md   Plan section + the new rescheduling system
  P4-habits.md              Habits with tide rows and per-habit detail
  P5-goals.md               Goals as a ladder with pace
  P6-progress.md            Monthly and yearly analytics + reviews
  P7-polish-and-release.md  accessibility, mobile, performance, regression audit
resources/
  design-tokens.css         Tailwind v4 theme: light + dark, all colours, radii, motion
  src/design/               tested reference code to copy into your project's src/design/
    hashRoute.ts            #/plan/calendar style routing + legacy view mapping
    reschedule.ts           catch-up list, free-slot finder, move planner, carry-over
    analytics.ts            day/month/year reports, habit consistency, goal pace
    Waterline.tsx  TideGrid.tsx  DayRibbon.tsx  SegmentedTabs.tsx  RescheduleSheet.tsx
    motion.ts               easing, springs, sheet/row variants
    *.test.ts               21 unit tests (node:test)
reference/
  app-map.md                how your app is built today (files, data, state flow)
  feature-gap-spec.md       goals / habits / rescheduling / analytics: what exists, what is missing
  copy-guide.md             plain-language names and error/empty-state voice
acceptance/checklist.md     tick-list to verify each phase before moving on
mcp/                        why AI Studio cannot use MCP, and an optional config for local tools
```

## How to use it (about 10 minutes of setup, then one phase at a time)

1. Open your WOLI OS project in AI Studio **Build** mode. Download a backup zip first, and
   export a JSON backup from the app (Settings & backup).
2. Paste `00-system-instructions.md` into the system-instructions field if your build chat has
   one. If it does not, paste it as your first message and say "Follow this for the whole session."
3. Attach `01-design-brief.md`, `reference/*.md` and the whole `resources/` folder
   (your project already holds two earlier attachments under `public/assets/aistudio/`, so attaching works the same way).
4. Paste prompts **one at a time**, in order, starting with P0. After each one run the matching
   section of `acceptance/checklist.md` before sending the next. Do not paste several together.
5. After each phase, download the project zip. If a phase goes badly, you can go back to the last good zip.

Run the kit's tests at any point (AI Studio can run them for you):

```
npx --yes tsx --test src/design/*.test.ts
npm run lint
npm run build
```

## What I checked before handing this over

I copied `resources/src/design/` and `design-tokens.css` into a copy of your original zip and ran:

- `tsc --noEmit` on the whole project: no errors.
- The 21 unit tests: all pass, also under four time zones (Asia/Kolkata, America/Los_Angeles,
  Pacific/Auckland, UTC). Date handling uses local dates, never UTC slices.
- `vite build` with the new Tailwind v4 theme: builds.
- Colour contrast computed for every text colour on canvas and panel in both themes. The light
  theme hue values in `design-tokens.css` were darkened until they reached at least 4.6:1.

What I did **not** do: render the screens in a browser. The components compile, are tested where
they hold logic, and follow the tokens, but nobody has looked at pixels yet. P7 asks AI Studio to
review screenshots, and the checklist has a "look at it" step for each phase.

## Things to know

- **MCP:** Google AI Studio's Build mode has no way to connect MCP servers, so nothing here depends on
  one. The resources folder replaces it with files the model can read. See `mcp/README.md`.
- **Baseline:** the kit targets the zip you uploaded (indigo palette, 11-item sidebar). If your
  live copy already differs, say so in the first message and P1 will adapt.
- **"Simplify the hash":** I read this as "make the app easy to understand and work with":
  11 sidebar items become 6 plain destinations, jargon becomes plain words, and URLs become
  readable (`#/goals`, `#/plan/calendar`) so a reload lands where you were. If you meant something else,
  tell AI Studio before P1.
- **Run P0 first.** Redesigning on top of a screen that re-renders every second hides real
  problems and makes animations stutter.
