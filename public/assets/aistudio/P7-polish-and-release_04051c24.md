# P7: Polish, accessibility, performance and release audit

```
PHASE P7: final pass. Do not add features. Find and fix what is inconsistent, slow or inaccessible, then prove it.

1. VISUAL REVIEW (use screenshots, not assumptions)
   Take screenshots of Today, Plan (day and calendar), Tasks, Habits, Goals, Progress (month and year), Settings, the Assistant,
   and the move sheet, at 375 px and 1440 px, light and dark. List every place where: a third border/shadow
   style appears, a radius other than 6/10/16 is used, a label is all caps or tracked out, colour alone carries meaning,
   or two screens call the same thing by different names. Fix them, then re-shoot.
   Then do the Chanel step: for each screen remove ONE decoration that is not carrying information.

2. ACCESSIBILITY
   - Keyboard: every control reachable in a logical order; visible focus; Esc closes sheets and returns focus.
   - Roles and names for tabs, dialogs, progressbars (Waterline), grids (TideMonth); live region for toasts.
   - Targets at least 44 px on touch; text at least 4.5:1; focus ring at least 3:1.
   - prefers-reduced-motion: confirm with the browser emulation that nothing moves except instant state changes.
   - Screen reader label for each tide cell reads date, percent and counts.

3. PERFORMANCE (re-measure against P0)
   - Zero page reloads in 10 minutes of use. Idle provider re-renders per second: 0. With a timer: only the timer leaf.
   - Lazy-load the heavy views with React.lazy and Suspense (Progress, Goals, Habits, Plan) while keeping them in the
     service-worker precache so offline still works. Report bundle size before and after.
   - Verify no component calls useLifeOS() unnecessarily: list the ones that do and why.
   - Remove dead code left by the redesign (old classes, unused components, unused CSS keyframes).

4. COPY PASS: apply reference/copy-guide.md everywhere, including toasts, errors and empty states.

5. DATA SAFETY REGRESSION
   Export a backup from the ORIGINAL zip's data, import it into the new build, and compare record counts per table and
   a sample of 20 records field by field. Restore a backup taken from the new build into a fresh browser profile.

6. RELEASE REPORT
   Return: a table of phases P0 to P7 with status; test and build output; bundle sizes; the list of any deviations from the
   brief with the reason for each; known issues; and the manual checks I still need to do on my phone.
   Stop after reporting.
```
