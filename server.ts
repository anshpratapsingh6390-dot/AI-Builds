// Clean up any global __dirname that may have been injected by tsx preflight,
// which prevents vite-plugin-pwa from failing when reading its own package.json
delete (globalThis as any).__dirname;

import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import {
  createWoliAiRouter,
  MAX_JSON_BODY_LIMIT,
  payloadTooLargeErrorHandler,
} from './server/woliAiGuard.ts';

import {
  getNoOpViteClientModule,
  getViteMiddlewareServerOptions,
  parseServerPort,
  shouldStubViteClient,
} from './server/serverConfig.ts';

dotenv.config();

process.on('unhandledRejection', (reason) => {
  console.error('[WOLI OS Server] Unhandled promise rejection:', reason instanceof Error ? reason.message : 'Unknown rejection');
});

process.on('uncaughtException', (err) => {
  console.error('[WOLI OS Server] Uncaught exception:', err instanceof Error ? err.message : 'Unknown error');
});

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.set('trust proxy', 1);

const httpServer = http.createServer(app);
const PORT = parseServerPort();
const SERVER_STARTED_AT = new Date().toISOString();

// Lightweight health check endpoint for container readiness probes & restart diagnostics (stays public)
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    mode: process.env.NODE_ENV || 'development',
    pid: process.pid,
    startedAt: SERVER_STARTED_AT,
    uptimeSeconds: Number(process.uptime().toFixed(2)),
    disableHmr: process.env.DISABLE_HMR === 'true',
    viteClientStubbed:
      process.env.NODE_ENV !== 'production' && shouldStubViteClient(process.env),
  });
});

// Protected WOLI AI endpoints (status stays public; agent/chat/transcribe enforce access code, rate limits, and size caps)
app.use('/api/woli-ai', createWoliAiRouter());

// Default 1 MB JSON body limit for any remaining routes
app.use(express.json({ limit: MAX_JSON_BODY_LIMIT }));
app.use(payloadTooLargeErrorHandler);

// Setup Vite middleware in dev or static files in production
async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  let activeVite: { close: () => Promise<void> } | null = null;
  let isShuttingDown = false;

  const shutdown = async () => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    try {
      if (activeVite) {
        await activeVite.close();
      }
    } catch {
      // ignore close errors during shutdown
    }
    httpServer.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 1500).unref();
  };

  process.once('SIGTERM', () => void shutdown());
  process.once('SIGINT', () => void shutdown());

  const listenWithRetry = (maxRetries = 5, retryDelayMs = 300) => {
    let attempts = 0;

    const tryListen = () => {
      attempts += 1;
      httpServer.listen(PORT, '0.0.0.0');
    };

    httpServer.on('listening', () => {
      console.log(`WOLI OS server running at http://0.0.0.0:${PORT}`);
    });

    httpServer.on('error', (err: NodeJS.ErrnoException) => {
      if (err.code === 'EADDRINUSE' && attempts < maxRetries && !isShuttingDown) {
        console.warn(
          `[WOLI OS Server] Port ${PORT} busy (attempt ${attempts}/${maxRetries}), retrying in ${retryDelayMs}ms...`
        );
        setTimeout(tryListen, retryDelayMs);
        return;
      }
      console.error('[WOLI OS Server] HTTP listen error:', err);
      process.exit(1);
    });

    tryListen();
  };

  if (!isProd) {
    let viteError: Error | null = null;
    const vitePromise = import('vite')
      .then(({ createServer: createViteServer }) =>
        createViteServer({
          server: getViteMiddlewareServerOptions(httpServer, process.env),
          appType: 'spa',
        })
      )
      .then((vite) => {
        activeVite = vite;
        return vite;
      })
      .catch((err) => {
        viteError = err instanceof Error ? err : new Error(String(err));
        console.error('[WOLI OS Server] Vite initialization failed:', viteError);
        throw viteError;
      });

    if (shouldStubViteClient(process.env)) {
      const noOpViteClient = getNoOpViteClientModule();
      app.get('/@vite/client', (_req, res) => {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.send(noOpViteClient);
      });
    }

    // Dev-only kill-switch for any browser still polling the removed dev-dist/sw.js or /sw.js:
    // clears stale Workbox/app-shell caches and unregisters itself without reloading pages.
    const devKillSwitchSw = [
      "self.addEventListener('install', () => { self.skipWaiting(); });",
      "self.addEventListener('activate', (event) => {",
      '  event.waitUntil((async () => {',
      '    try {',
      '      const keys = await caches.keys();',
      '      await Promise.all(keys.map((key) => caches.delete(key)));',
      '    } catch {}',
      '    try {',
      '      await self.registration.unregister();',
      '    } catch {}',
      '  })());',
      '});',
      '',
    ].join('\n');

    app.get(['/dev-dist/sw.js', '/sw.js'], (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store, max-age=0');
      res.setHeader('Service-Worker-Allowed', '/');
      res.send(devKillSwitchSw);
    });

    app.use((req, res, next) => {
      if (viteError) {
        return res.status(500).send(`Vite initialization error: ${viteError.message}`);
      }
      vitePromise
        .then((vite) => vite.middlewares(req, res, next))
        .catch((err) => next(err));
    });

    // Listen immediately so container port probes and /api/health succeed without waiting on cold Vite boot
    listenWithRetry();
    await vitePromise;
    return;
  }

  const distPath = path.resolve(__dirname, 'dist');
  app.use(
    express.static(distPath, {
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('index.html') || filePath.endsWith('sw.js')) {
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        }
      },
    })
  );
  app.get('*', (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.sendFile(path.resolve(distPath, 'index.html'));
  });

  listenWithRetry();
}

startServer().catch((err) => {
  console.error('[WOLI OS Server] Fatal startup error:', err);
  process.exit(1);
});
