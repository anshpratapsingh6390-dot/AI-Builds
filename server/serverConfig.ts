import type http from 'http';

export function parseServerPort(
  argv: string[] = process.argv,
  envPort: string | undefined | null = process.env.PORT,
  defaultPort = 3000,
  env: Record<string, string | undefined> = process.env
): number {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--port' && i + 1 < argv.length) {
      const parsed = Number(argv[i + 1]);
      if (Number.isInteger(parsed) && parsed > 0 && parsed <= 65535) {
        return parsed;
      }
    } else if (arg.startsWith('--port=')) {
      const parsed = Number(arg.slice('--port='.length));
      if (Number.isInteger(parsed) && parsed > 0 && parsed <= 65535) {
        return parsed;
      }
    }
  }

  const fromEnv = Number(envPort);
  const nginxPort = Number(env.NGINX_PORT);
  const isProd = env.NODE_ENV === 'production';

  if (Number.isInteger(fromEnv) && fromEnv > 0 && fromEnv <= 65535) {
    if (!isProd && Number.isInteger(nginxPort) && fromEnv === nginxPort) {
      const appPort = Number(env.DEFAULT_APP_PORT);
      if (Number.isInteger(appPort) && appPort > 0 && appPort <= 65535 && appPort !== nginxPort) {
        return appPort;
      }
      return defaultPort;
    }
    return fromEnv;
  }

  return defaultPort;
}

export function getViteMiddlewareServerOptions(
  httpServer: http.Server,
  env: Record<string, string | undefined> = process.env
) {
  const disableHmr = env.DISABLE_HMR === 'true';

  if (disableHmr) {
    // Strictly disable Vite's HMR WebSocket server and file watcher when DISABLE_HMR=true.
    // Leaving `ws` attached behind a reverse proxy causes idle WebSocket drops every 30-60s,
    // which makes `/@vite/client` emit `vite:ws:disconnect` and execute `location.reload()`.
    return {
      middlewareMode: true as const,
      hmr: false as const,
      ws: false as const,
      watch: null,
    };
  }

  return {
    middlewareMode: true as const,
    hmr: true as const,
    ws: {
      server: httpServer,
    },
  };
}

export function shouldStubViteClient(
  env: Record<string, string | undefined> = process.env
): boolean {
  return env.DISABLE_HMR === 'true';
}

/**
 * Returns a clean ESM replacement for `/@vite/client` when DISABLE_HMR=true.
 * Preserves Vite's dev CSS injection (`updateStyle`/`removeStyle`) and module HMR API
 * (`createHotContext`, `injectQuery`, `ErrorOverlay`) while eliminating WebSockets,
 * background ping workers, and intermittent `location.reload()` calls.
 */
export function getNoOpViteClientModule(): string {
  return `const sheetsMap = new Map();
const linkSheetsMap = new Map();
if (typeof document !== 'undefined') {
  document.querySelectorAll('style[data-vite-dev-id]').forEach((el) => {
    sheetsMap.set(el.getAttribute('data-vite-dev-id'), el);
  });
  document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id]').forEach((el) => {
    linkSheetsMap.set(el.getAttribute('data-vite-dev-id'), el);
  });
}
let lastInsertedStyle;
export function updateStyle(id, content) {
  if (typeof document === 'undefined' || linkSheetsMap.has(id)) return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => { lastInsertedStyle = undefined; }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement('afterend', style);
    }
    lastInsertedStyle = style;
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  if (typeof document === 'undefined') return;
  if (linkSheetsMap.has(id)) {
    document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id="' + CSS.escape(id) + '"]').forEach((el) => el.remove());
    linkSheetsMap.delete(id);
  }
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (!url || (url[0] !== '.' && url[0] !== '/')) return url;
  const pathname = url.replace(/[?#].*$/, '');
  const parsed = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (parsed.search ? '&' + parsed.search.slice(1) : '') + (parsed.hash || '');
}
export class ErrorOverlay extends (typeof HTMLElement !== 'undefined' ? HTMLElement : Object) {}
`;
}
