// Load from main.tsx only when the URL has ?probe, for example:
// if (new URLSearchParams(window.location.search).has('probe')) {
//   const routes = ['#/today', '#/plan', '#/plan/calendar', '#/tasks', '#/habits', '#/goals', '#/progress', '#/progress/reviews'];
//   import('./dev/motionProbe').then((m) => setTimeout(() => m.runMotionProbe(routes), 2500));
// }
// Dev-only smoothness probe. Open the app with ?probe=1 and read the table in the console.
export async function runMotionProbe(routes: string[]) {
  const frames: number[] = [];
  const longTasks: number[] = [];
  let cls = 0;
  let running = true;
  let last = performance.now();

  const lt = new PerformanceObserver((list) => list.getEntries().forEach((e) => longTasks.push(e.duration)));
  const ls = new PerformanceObserver((list) =>
    list.getEntries().forEach((e) => {
      const shift = e as PerformanceEntry & { value: number; hadRecentInput: boolean };
      if (!shift.hadRecentInput) cls += shift.value;
    }),
  );
  try { lt.observe({ type: 'longtask' }); } catch { /* not supported */ }
  try { ls.observe({ type: 'layout-shift' }); } catch { /* not supported */ }

  const tick = (t: number) => {
    frames.push(t - last);
    last = t;
    if (running) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);

  for (let pass = 0; pass < 2; pass++) {
    for (const r of routes) {
      window.location.hash = r;
      await new Promise((res) => setTimeout(res, 700));
    }
  }
  running = false;
  lt.disconnect();
  ls.disconnect();

  const sorted = [...frames].sort((a, b) => a - b);
  const avg = frames.reduce((a, b) => a + b, 0) / frames.length;
  const result = {
    frames: frames.length,
    avgFps: +(1000 / avg).toFixed(1),
    p95FrameMs: +sorted[Math.floor(sorted.length * 0.95)].toFixed(1),
    maxFrameMs: +sorted[sorted.length - 1].toFixed(1),
    longTasks: longTasks.length,
    maxLongTaskMs: Math.round(Math.max(0, ...longTasks)),
    layoutShift: +cls.toFixed(3),
  };
  console.table(result);
  return result;
}
