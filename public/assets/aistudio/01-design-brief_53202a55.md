# Design brief: WOLI OS

## Subject, audience, job
- **Subject:** a personal work-life operating system: plan the day, track habits and goals, review the month and the year.
- **Audience:** one person, daily, mostly on a laptop, sometimes on a phone. A student/knowledge worker who wants calm and clarity, not a dashboard to admire.
- **Primary job:** answer "what now?" in under two seconds and "am I on track?" in under ten.

## Concept: a tide chart for your days
Time here behaves like a tide: it comes in at a steady rate and what you do fills it. That gives
two visual devices that carry real information, and everything else stays out of their way.

1. **Day Ribbon**: today as one horizontal strip from your day start to day end. Planned blocks are
   outlines, finished work is filled, a thin marker shows now.
2. **Tide cells**: a small square whose water level (fill from the bottom) is the share of that day's
   plan that got done. A month is a grid of them; a year is 12 rows of them; a habit is a row of them.
   Same shape on every screen, so people learn it once.
3. **Waterline with a pace tick**: goal progress as a bar with a thin mark showing where you should be by today.

## Palette (named, with hex)
| Name | Light | Dark | Role |
|---|---|---|---|
| Sea-glass paper (canvas) | `#edf3f2` | `#0a1416` | page background |
| Panel | `#fafcfb` | `#132226` | sheets, the one raised panel |
| Ink | `#11262a` | `#eaf2f3` | headings, key numbers |
| Tide teal (brand) | `#0e797f` (white text on `brand-600 #0f7f86`) | `#55bcc6` | actions, now, water level |
| Moss | `#267b4d` | `#5cc98d` | done, ahead |
| Marigold | `#9c5e00` | `#f2b84b` | habits, streaks, caution |
| Open water | `#1d6eb6` | `#6bb6f2` | time and schedule |
| Iris | `#6a45c8` | `#a58bf0` | goals |
| Madder | `#c23852` | `#f07a8e` | overdue, needs attention |

One hue per kind of work: teal action, moss done, marigold habit, water time, iris goal, madder slipped.
Full scales and the light/dark flip are in `resources/design-tokens.css`.

## Type
- **Instrument Sans Variable**: all UI text. 15 px body / 1.5, 13 px secondary, 12 px minimum.
- **Bricolage Grotesque Variable**: page titles and the few big numbers. Titles 28/34 px, hero numbers 44 px, section headings 18 px.
- Numerals: `tabular-nums` (class `tnum`) wherever numbers line up.
- Line length under 70 characters in prose. Sentence case everywhere. Weight 500 for emphasis, 600 for headings; avoid 700+.
- Do not put one word of a heading in a different colour or italic.

## Shape, space, depth
- Radii: 6 (chips, cells), 10 (controls, rows), 16 (panels, sheets). Nothing else.
- Spacing on a 4 px base: 4, 8, 12, 16, 24, 32, 48.
- Depth: borders and background steps, not shadows. A soft shadow only on sheets and the single raised panel.
- Lists: rows separated by hairlines, not boxed individually. Cards only where content is a self-contained object (a goal, a habit).

## Information architecture (11 destinations become 6)
| Now | Section | Contains (old view ids kept) |
|---|---|---|
| Dashboard | **Today** `#/today` | `dashboard` |
| Daily Planner, Calendar, Time Tracker | **Plan** `#/plan`, `#/plan/calendar`, `#/plan/time` | `planner`, `calendar`, `timer` |
| Tasks | **Tasks** `#/tasks` | `tasks` |
| Habits | **Habits** `#/habits` | `habits` |
| Goals | **Goals** `#/goals` | `goals` |
| Analytics, History & Reviews | **Progress** `#/progress`, `#/progress/reviews` | `analytics`, `history` |
| WOLI AI, Data & Settings | footer of the rail: **Assistant**, **Settings & backup** | `assistant`, `settings` |

Desktop: left rail (collapsible to icons). Phone: bottom tab bar with the six sections; Assistant and
Settings in the top bar. The running timer shows as one chip in the header on every screen.

## Layout sketches (left-aligned, one main column plus one quiet side column)

**Today**
```
Saturday, 12 December                                   [ Quick add ]
You have finished 2 of 5 tasks and 3 of 4 habits, and tracked 2 h 10 m.

06 ─────────┬──────────┬────────────┬───────────── 23      <- Day Ribbon
            |▓▓▓▓▓▓▓▓▓▓|░░░░░░░░░░░░|  now
┌─ Now ───────────────────────────┐   Catch up (3)
│ Deep work: architecture   11:00 │   Review graph notes        [Move][Done]
│ 1 h 15 m tracked   [Pause][Stop]│   Gym session (Thu)         [Move][Drop]
└─────────────────────────────────┘
Next: Reading, 14:00                  Goals this month
Tasks due today                       DSA practice  ▬▬▬▬▬|▬▬  On track
 ○ Write report            High       Fitness       ▬▬▬|▬▬▬▬  A little behind
 ○ Reply to Sam
Habits today
 ● Workout     5-day streak
 ○ Read 15 pages
```

**Goals (ladder)**
```
Year    Finish my degree project        ▬▬▬▬▬▬|▬▬  62%   On track
 └ Month  Ship v1 by 30 Dec             ▬▬▬▬|▬▬▬▬  41%   A little behind
    └ Week  Write tests                 ▬▬▬▬▬▬▬▬▬  Done
```

**Progress, month**
```
[ Month | Year ]   < November 2026 >
Your best days were Tuesdays. Habit consistency is up 8 points on October.
 M  T  W  T  F  S  S       Tasks 74%   Habits 81%   Tracked 48 h   Average day 68%
 ▒  ▓  ▓  ▒  ░  ·  ·       Habit rows (tide strips), goals moved, how often you rescheduled and why
```

## Motion plan
- **One arrival:** on Today the Day Ribbon segments draw in left to right (about 0.5 s, staggered 55 ms).
- **Answers to actions:** checking a task or habit (pop on the checkbox, then the row collapses out); sheets rise 24 px with a fade; tab pill slides between tabs; progress bars and tide cells ease to their new level (0.5-0.7 s); a moved item shows a toast with Undo.
- **Never:** looping decoration, hover lift on every card, staggered fade-up on every section, parallax.
- Easing `cubic-bezier(0.22, 0.9, 0.3, 1)`; durations 140 / 220 / 450 ms. Reduced motion collapses all of it.

## Choices made after reviewing the first instinct
- A row of four equal KPI cards with coloured top borders: **replaced** by one sentence plus the Day Ribbon, because the cards ranked nothing.
- Tracked-out all-caps labels above every heading: **removed**; headings stand on their own.
- "Productivity Cockpit", "Deterministic Productivity Insights": **renamed** in plain words (see copy guide).
- Indigo and violet gradients: **dropped**; one teal brand and a hue per kind of work.
- Same rounded box with the same shadow for everything: **replaced** by a three-step radius scale, hairline lists and one raised panel.
- Kept Instrument Sans and Bricolage Grotesque after review: both are variable, bundle offline through `@fontsource-variable`, and Bricolage's width and optical-size axes give the headings character without a decorative face.
