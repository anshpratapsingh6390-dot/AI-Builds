type PWAUpdateListener = (updateAvailable: boolean) => void;

let updateAvailableState = false;
let pendingUpdateFn: ((reloadPage?: boolean) => Promise<void>) | null = null;
const listeners = new Set<PWAUpdateListener>();

function notifyListeners() {
  for (const listener of listeners) {
    listener(updateAvailableState);
  }
}

export function subscribeToPWAUpdate(listener: PWAUpdateListener): () => void {
  listeners.add(listener);
  listener(updateAvailableState);
  return () => {
    listeners.delete(listener);
  };
}

export function dismissPWAUpdate(): void {
  updateAvailableState = false;
  notifyListeners();
}

export async function applyPWAUpdate(): Promise<void> {
  if (!pendingUpdateFn) return;
  updateAvailableState = false;
  notifyListeners();
  try {
    await pendingUpdateFn(true);
  } catch {
    // ignore registration update errors
  }
}

export function registerServiceWorker() {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return;
  }

  // In development mode, unregister any stale service workers and clear stale SW caches
  // without reloading the page so cached pre-fix /@vite/client scripts cannot keep firing.
  if (import.meta.env.DEV) {
    navigator.serviceWorker
      .getRegistrations()
      .then((registrations) => Promise.all(registrations.map((reg) => reg.unregister())))
      .catch(() => {
        // ignore
      });

    if ('caches' in window) {
      window.caches
        .keys()
        .then((keys) =>
          Promise.all(
            keys
              .filter(
                (key) =>
                  key === 'app-shell-cache' ||
                  key === 'images-cache' ||
                  key.includes('workbox') ||
                  key.includes('vite-pwa')
              )
              .map((key) => window.caches.delete(key))
          )
        )
        .catch(() => {
          // ignore
        });
    }
    return;
  }

  // In production, use user-controlled React prompt mode so a background SW update
  // NEVER forcibly refreshes the page while the user is actively working.
  import('virtual:pwa-register')
    .then(({ registerSW }) => {
      const updateSW = registerSW({
        immediate: false,
        onNeedRefresh() {
          pendingUpdateFn = updateSW;
          updateAvailableState = true;
          notifyListeners();
        },
        onOfflineReady() {
          console.log('[WOLI OS] Offline-first IndexedDB caching ready.');
        },
        onRegisterError(error) {
          console.warn('[WOLI OS] Service worker registration error:', error);
        },
      });
      pendingUpdateFn = updateSW;
    })
    .catch(() => {
      // ignore when virtual:pwa-register is unavailable
    });
}
