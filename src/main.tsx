import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { registerServiceWorker } from './pwa.ts';
import { initPhase0Diagnostics } from './diagnostics/phase0Instrumentation.tsx';

initPhase0Diagnostics();
registerServiceWorker();

createRoot(document.getElementById('root')!).render(<App />);
