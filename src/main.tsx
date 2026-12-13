import '@fontsource-variable/instrument-sans';
import '@fontsource-variable/bricolage-grotesque';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { registerServiceWorker } from './pwa.ts';
import { initPhase0Diagnostics } from './diagnostics/phase0Instrumentation.tsx';

initPhase0Diagnostics();
registerServiceWorker();

if (import.meta.env.DEV && typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('probe')) {
  const routes = [
    '#/today',
    '#/plan',
    '#/plan/calendar',
    '#/tasks',
    '#/habits',
    '#/goals',
    '#/progress',
    '#/progress/reviews',
  ];
  void import('./dev/motionProbe').then((m) =>
    window.setTimeout(() => {
      void m.runMotionProbe(routes).then((res) => {
        (window as unknown as { __woliMotionProbe?: unknown }).__woliMotionProbe = res;
      });
    }, 2500)
  );
}

createRoot(document.getElementById('root')!).render(<App />);
