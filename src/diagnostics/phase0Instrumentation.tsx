import React, { Profiler } from 'react';

const BOOTS_STORAGE_KEY = 'woli_diag_boots_v1';
const EVENTS_STORAGE_KEY = 'woli_diag_events_v1';
const SERVER_STORAGE_KEY = 'woli_diag_server_starts_v1';
const MAX_STORED_ITEMS = 40;

export function isPhase0DiagnosticsEnabled(): boolean {
  if (!import.meta.env.DEV) return false;
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('woli_diag') === '0') return false;
    if (params.get('woli_diag') === '1') return true;
    if (window.localStorage.getItem('WOLI_DIAG') === '1') return true;
  } catch {
    // ignore storage access errors
  }
  return false;
}

interface BootEntry {
  bootIndex: number;
  isoTime: string;
  timeOrigin: number;
  msSincePrevBoot: number | null;
  navType: string;
  visibilityState: string;
  href: string;
  swController: string | null;
}

interface DiagEvent {
  isoTime: string;
  kind: string;
  detail: Record<string, unknown>;
}

interface RenderBucket {
  count: number;
  totalMs: number;
  maxMs: number;
  mounts: number;
  updates: number;
}

interface RenderSample {
  isoTime: string;
  windowSec: number;
  timerRunning: boolean;
  components: Record<
    string,
    {
      renders: number;
      rendersPerSec: number;
      mounts: number;
      updates: number;
      avgMs: number;
      maxMs: number;
    }
  >;
}

const windowBuckets = new Map<string, RenderBucket>();
const cumulativeCounts = new Map<string, number>();
const renderHistory: RenderSample[] = [];
let initialized = false;
let isTimerRunningFlag = false;
let reportTimerId: ReturnType<typeof setInterval> | null = null;
let lastReportAt = Date.now();

function readSessionJson<T>(key: string, fallback: T): T {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeSessionJson(key: string, value: unknown): void {
  try {
    sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore quota / restricted sessionStorage errors
  }
}

export function recordDiagEvent(kind: string, detail: Record<string, unknown>): void {
  if (!isPhase0DiagnosticsEnabled()) return;
  const entry: DiagEvent = {
    isoTime: new Date().toISOString(),
    kind,
    detail,
  };
  const existing = readSessionJson<DiagEvent[]>(EVENTS_STORAGE_KEY, []);
  existing.push(entry);
  writeSessionJson(EVENTS_STORAGE_KEY, existing.slice(-MAX_STORED_ITEMS));
}

export function setDiagTimerRunning(running: boolean): void {
  isTimerRunningFlag = running;
}

export function recordComponentRender(
  id: string,
  phase: 'mount' | 'update' | 'nested-update' = 'update',
  actualDuration = 0
): void {
  if (!isPhase0DiagnosticsEnabled()) return;
  cumulativeCounts.set(id, (cumulativeCounts.get(id) || 0) + 1);
  const existing = windowBuckets.get(id) || {
    count: 0,
    totalMs: 0,
    maxMs: 0,
    mounts: 0,
    updates: 0,
  };
  existing.count += 1;
  existing.totalMs += actualDuration;
  if (actualDuration > existing.maxMs) existing.maxMs = actualDuration;
  if (phase === 'mount') existing.mounts += 1;
  else existing.updates += 1;
  windowBuckets.set(id, existing);
}

function flushRenderWindow(): RenderSample {
  const now = Date.now();
  const windowSec = Math.max(0.5, (now - lastReportAt) / 1000);
  lastReportAt = now;

  const components: RenderSample['components'] = {};
  for (const [id, b] of windowBuckets.entries()) {
    components[id] = {
      renders: b.count,
      rendersPerSec: Number((b.count / windowSec).toFixed(2)),
      mounts: b.mounts,
      updates: b.updates,
      avgMs: b.count > 0 ? Number((b.totalMs / b.count).toFixed(2)) : 0,
      maxMs: Number(b.maxMs.toFixed(2)),
    };
  }
  windowBuckets.clear();

  const sample: RenderSample = {
    isoTime: new Date().toISOString(),
    windowSec: Number(windowSec.toFixed(2)),
    timerRunning: isTimerRunningFlag,
    components,
  };

  renderHistory.push(sample);
  if (renderHistory.length > 60) {
    renderHistory.shift();
  }

  console.info(
    `[WOLI-DIAG][RENDERS][${isTimerRunningFlag ? 'TIMER_RUNNING' : 'IDLE'}]`,
    sample.components
  );
  return sample;
}

async function inspectHealthAndViteClient(): Promise<{
  health: Record<string, unknown> | null;
  viteClient: Record<string, unknown> | null;
}> {
  let health: Record<string, unknown> | null = null;
  let viteClient: Record<string, unknown> | null = null;

  try {
    const res = await fetch('/api/health', { cache: 'no-store' });
    if (res.ok) {
      health = (await res.json()) as Record<string, unknown>;
      const prevStarts = readSessionJson<Array<{ pid: unknown; startedAt: unknown; seenAt: string }>>(
        SERVER_STORAGE_KEY,
        []
      );
      const last = prevStarts[prevStarts.length - 1];
      const serverChanged =
        Boolean(last) &&
        (last.pid !== health.pid || last.startedAt !== health.startedAt);
      if (!last || serverChanged) {
        prevStarts.push({
          pid: health.pid,
          startedAt: health.startedAt,
          seenAt: new Date().toISOString(),
        });
        writeSessionJson(SERVER_STORAGE_KEY, prevStarts.slice(-20));
      }
      console.info('[WOLI-DIAG][HEALTH]', {
        ...health,
        serverRestartDetectedSinceLastBoot: serverChanged,
        distinctServerStartsInSession: prevStarts.length,
      });
      if (serverChanged) {
        recordDiagEvent('server_restart_detected', { prev: last, current: health });
      }
    }
  } catch (err) {
    console.warn('[WOLI-DIAG][HEALTH] fetch failed:', err);
  }

  try {
    const res = await fetch('/@vite/client', { cache: 'no-store' });
    const text = await res.text();
    viteClient = {
      status: res.status,
      length: text.length,
      hasWebSocket: text.includes('WebSocket'),
      hasLocationReload: text.includes('location.reload'),
      hasWaitForSuccessfulPing: text.includes('waitForSuccessfulPing'),
      preview: text.slice(0, 120),
    };
    console.info('[WOLI-DIAG][VITE_CLIENT_CHECK]', viteClient);
    recordDiagEvent('vite_client_check', viteClient);
  } catch (err) {
    console.warn('[WOLI-DIAG][VITE_CLIENT_CHECK] fetch failed:', err);
  }

  return { health, viteClient };
}

export function initPhase0Diagnostics(): void {
  if (!isPhase0DiagnosticsEnabled() || initialized) return;
  initialized = true;

  // 1. Record boot entry in sessionStorage
  const navEntry = performance.getEntriesByType?.('navigation')?.[0] as
    | PerformanceNavigationTiming
    | undefined;
  const navType = navEntry?.type || 'unknown';
  const prevBoots = readSessionJson<BootEntry[]>(BOOTS_STORAGE_KEY, []);
  const prevBoot = prevBoots[prevBoots.length - 1];
  const timeOrigin = performance.timeOrigin;
  const bootEntry: BootEntry = {
    bootIndex: (prevBoot?.bootIndex || 0) + 1,
    isoTime: new Date().toISOString(),
    timeOrigin,
    msSincePrevBoot: prevBoot ? Math.round(timeOrigin - prevBoot.timeOrigin) : null,
    navType,
    visibilityState: document.visibilityState,
    href: window.location.href,
    swController: navigator.serviceWorker?.controller?.scriptURL || null,
  };
  prevBoots.push(bootEntry);
  writeSessionJson(BOOTS_STORAGE_KEY, prevBoots.slice(-MAX_STORED_ITEMS));

  console.info('[WOLI-DIAG][BOOT]', bootEntry);

  // 2. Lifecycle listeners (pagehide, beforeunload, visibilitychange)
  window.addEventListener('pagehide', (e) => {
    const detail = { persisted: e.persisted, visibilityState: document.visibilityState };
    recordDiagEvent('pagehide', detail);
    console.info('[WOLI-DIAG][LIFECYCLE] pagehide', detail);
  });

  window.addEventListener('beforeunload', () => {
    const detail = { visibilityState: document.visibilityState };
    recordDiagEvent('beforeunload', detail);
    console.info('[WOLI-DIAG][LIFECYCLE] beforeunload', detail);
  });

  document.addEventListener('visibilitychange', () => {
    const detail = { visibilityState: document.visibilityState };
    recordDiagEvent('visibilitychange', detail);
    console.info('[WOLI-DIAG][LIFECYCLE] visibilitychange', detail);
  });

  // 3. Service Worker controllerchange + registration inspection (read-only)
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      const detail = {
        controllerScriptURL: navigator.serviceWorker.controller?.scriptURL || null,
      };
      recordDiagEvent('sw_controllerchange', detail);
      console.warn('[WOLI-DIAG][SW] controllerchange', detail);
    });

    navigator.serviceWorker
      .getRegistrations()
      .then((regs) => {
        const summary = regs.map((r) => ({
          scope: r.scope,
          active: r.active?.scriptURL || null,
          waiting: r.waiting?.scriptURL || null,
          installing: r.installing?.scriptURL || null,
        }));
        console.info('[WOLI-DIAG][SW] registrations', {
          count: summary.length,
          controller: navigator.serviceWorker.controller?.scriptURL || null,
          registrations: summary,
        });
        if (summary.length > 0) {
          recordDiagEvent('sw_registrations_present', { registrations: summary });
        }
      })
      .catch(() => {
        // ignore
      });
  }

  // 4. Observe any "[vite]" console messages without suppressing them
  const levels = ['log', 'info', 'warn', 'error', 'debug'] as const;
  for (const level of levels) {
    const original = console[level].bind(console);
    console[level] = (...args: unknown[]) => {
      try {
        const joined = args
          .map((a) => (typeof a === 'string' ? a : ''))
          .join(' ');
        if (joined.includes('[vite]') || joined.includes('[hmr]')) {
          recordDiagEvent(`console_${level}_vite`, { message: joined.slice(0, 300) });
        }
      } catch {
        // never break console
      }
      original(...args);
    };
  }

  // 5. Runtime error / unhandled rejection visibility
  window.addEventListener('error', (e) => {
    recordDiagEvent('window_error', {
      message: e.message,
      filename: e.filename,
      lineno: e.lineno,
      colno: e.colno,
    });
  });

  window.addEventListener('unhandledrejection', (e) => {
    recordDiagEvent('window_unhandledrejection', {
      reason: e.reason instanceof Error ? e.reason.message : String(e.reason),
    });
  });

  // 6. Inspect /api/health and /@vite/client once on boot
  void inspectHealthAndViteClient();

  // 7. Periodic 5-second render-rate logger (pure memory counters; never calls setState)
  lastReportAt = Date.now();
  reportTimerId = setInterval(() => {
    flushRenderWindow();
  }, 5000);

  // 8. Expose console helper for easy inspection and copy-paste export
  (window as unknown as Record<string, unknown>).__WOLI_DIAG__ = {
    enabled: true,
    dump: () => ({
      capturedAt: new Date().toISOString(),
      bootCount: readSessionJson<BootEntry[]>(BOOTS_STORAGE_KEY, []).length,
      boots: readSessionJson<BootEntry[]>(BOOTS_STORAGE_KEY, []),
      serverStarts: readSessionJson(SERVER_STORAGE_KEY, []),
      events: readSessionJson<DiagEvent[]>(EVENTS_STORAGE_KEY, []),
      cumulativeRenders: Object.fromEntries(cumulativeCounts.entries()),
      recentRenderSamples: renderHistory.slice(-15),
    }),
    flushRenders: () => flushRenderWindow(),
    checkHealth: () => inspectHealthAndViteClient(),
    reset: () => {
      try {
        sessionStorage.removeItem(BOOTS_STORAGE_KEY);
        sessionStorage.removeItem(EVENTS_STORAGE_KEY);
        sessionStorage.removeItem(SERVER_STORAGE_KEY);
      } catch {
        // ignore
      }
      cumulativeCounts.clear();
      windowBuckets.clear();
      renderHistory.length = 0;
      console.info('[WOLI-DIAG] Cleared diagnostic counters and session history.');
    },
    disable: () => {
      try {
        localStorage.setItem('WOLI_DIAG', '0');
      } catch {
        // ignore
      }
      if (reportTimerId) clearInterval(reportTimerId);
      console.info('[WOLI-DIAG] Disabled via localStorage.WOLI_DIAG=0 (takes full effect on next load).');
    },
  };
}

export const Phase0Profiler: React.FC<{ id: string; children: React.ReactNode }> = ({
  id,
  children,
}) => {
  if (!isPhase0DiagnosticsEnabled()) {
    return <>{children}</>;
  }
  return (
    <Profiler
      id={id}
      onRender={(profilerId, phase, actualDuration) => {
        recordComponentRender(profilerId, phase, actualDuration);
      }}
    >
      {children}
    </Profiler>
  );
};

interface Phase0ErrorBoundaryState {
  error: Error | null;
  componentStack: string | null;
}

export class Phase0ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  Phase0ErrorBoundaryState
> {
  state: Phase0ErrorBoundaryState = { error: null, componentStack: null };

  static getDerivedStateFromError(error: Error): Partial<Phase0ErrorBoundaryState> {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    const componentStack = info.componentStack || null;
    this.setState({ error, componentStack });
    console.error('[WOLI-DIAG][ERROR_BOUNDARY] Uncaught React render error:', error);
    if (componentStack) {
      console.error('[WOLI-DIAG][ERROR_BOUNDARY] Component stack:', componentStack);
    }
    recordDiagEvent('react_error_boundary', {
      message: error.message,
      stack: error.stack?.slice(0, 1200) || null,
      componentStack: componentStack?.slice(0, 1200) || null,
    });
  }

  render() {
    if (this.state.error && isPhase0DiagnosticsEnabled()) {
      return (
        <div className="min-h-screen bg-neutral-950 text-rose-200 p-6 font-mono text-xs overflow-auto">
          <div className="max-w-4xl mx-auto border border-rose-500/60 bg-rose-950/30 rounded-2xl p-6 space-y-4">
            <h1 className="text-lg font-bold text-rose-300">
              [WOLI-DIAG] Uncaught React Error (not hidden)
            </h1>
            <div className="font-semibold text-white">{this.state.error.message}</div>
            {this.state.error.stack && (
              <pre className="whitespace-pre-wrap text-[11px] text-rose-200/90 bg-black/40 p-3 rounded-xl overflow-auto">
                {this.state.error.stack}
              </pre>
            )}
            {this.state.componentStack && (
              <div>
                <div className="text-rose-300 font-bold mb-1">Component Stack:</div>
                <pre className="whitespace-pre-wrap text-[11px] text-amber-200/90 bg-black/40 p-3 rounded-xl overflow-auto">
                  {this.state.componentStack}
                </pre>
              </div>
            )}
          </div>
        </div>
      );
    }
    if (this.state.error) {
      throw this.state.error;
    }
    return this.props.children;
  }
}
