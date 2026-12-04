import type http from 'http';

export function parseServerPort(
  argv: string[] = process.argv,
  envPort: string | undefined | null = process.env.PORT,
  defaultPort = 3000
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
  if (Number.isInteger(fromEnv) && fromEnv > 0 && fromEnv <= 65535) {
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
