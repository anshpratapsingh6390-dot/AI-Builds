// Clean up any global __dirname that may have been injected by tsx preflight,
// which prevents vite-plugin-pwa from failing when reading its own package.json
delete (globalThis as any).__dirname;

import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import {
  callGeminiWithRetry,
  executeGeminiAgentTurn,
  GEMINI_AGENT_MODEL,
  getGeminiClient,
} from './server/woliAgent.ts';

import {
  getNoOpViteClientModule,
  getViteMiddlewareServerOptions,
  parseServerPort,
  shouldStubViteClient,
} from './server/serverConfig.ts';

dotenv.config();

process.on('unhandledRejection', (reason) => {
  console.error('[WOLI OS Server] Unhandled promise rejection:', reason);
});

process.on('uncaughtException', (err) => {
  console.error('[WOLI OS Server] Uncaught exception:', err);
});

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const httpServer = http.createServer(app);
const PORT = parseServerPort();
const SERVER_STARTED_AT = new Date().toISOString();

app.use(express.json({ limit: '12mb' }));

// Lightweight health check endpoint for container readiness probes & restart diagnostics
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

// Health & Gemini availability check (never exposes secrets)
app.get('/api/woli-ai/status', (_req, res) => {
  const ai = getGeminiClient();
  res.json({
    configured: Boolean(ai),
    model: GEMINI_AGENT_MODEL,
    capabilities: [
      'multi_step_agent',
      'function_calling',
      'workspace_awareness',
      'multilingual',
      'audio_transcription',
    ],
  });
});

// Primary Gemini 4 Multi-Step Agent Turn Endpoint
app.post('/api/woli-ai/agent', async (req, res) => {
  try {
    const { contents, message, history = [], workspaceSnapshot, thinkingMode = 'balanced' } = req.body || {};

    const ai = getGeminiClient();
    if (!ai) {
      return res.status(503).json({
        error: 'GEMINI_API_KEY is not configured on the server. Add GEMINI_API_KEY in AI Studio Secrets to enable the Gemini 4 WOLI AI Agent.',
        code: 'MISSING_API_KEY',
      });
    }

    // Build contents array either from explicit multi-step `contents` (preserves thoughtSignature + functionResponse)
    // or from simple `message` + `history`
    let normalizedContents: any[] = [];
    if (Array.isArray(contents) && contents.length > 0) {
      normalizedContents = contents;
    } else if (typeof message === 'string' && message.trim()) {
      for (const h of history) {
        if (!h || typeof h.content !== 'string' || !h.content.trim()) continue;
        const role = h.role === 'user' ? 'user' : 'model';
        if (normalizedContents.length === 0 && role !== 'user') continue;
        const prev = normalizedContents[normalizedContents.length - 1];
        if (prev && prev.role === role) {
          prev.parts.push({ text: h.content });
        } else {
          normalizedContents.push({ role, parts: [{ text: h.content }] });
        }
      }

      const last = normalizedContents[normalizedContents.length - 1];
      if (last && last.role === 'user') {
        last.parts.push({ text: message.trim() });
      } else {
        normalizedContents.push({ role: 'user', parts: [{ text: message.trim() }] });
      }
    } else {
      return res.status(400).json({ error: 'Either contents or message is required.' });
    }

    const result = await executeGeminiAgentTurn(ai, {
      contents: normalizedContents,
      workspaceSnapshot,
      thinkingMode,
    });

    return res.json({
      success: true,
      ...result,
    });
  } catch (err: any) {
    console.error('[WOLI AI Agent] Gemini API error:', err);
    const status = typeof err?.status === 'number' && err.status >= 400 && err.status < 600 ? err.status : 500;
    return res.status(status).json({
      error: err?.message || 'Gemini API request failed. Please try again.',
      code: err?.code || 'GEMINI_API_ERROR',
    });
  }
});

// Backward-compatible single-turn chat endpoint powered by Gemini 4
app.post('/api/woli-ai/chat', async (req, res) => {
  try {
    const { message, history = [], context = {}, thinkingMode = 'fast' } = req.body || {};
    if (!message || typeof message !== 'string') {
      return res.status(400).json({ error: 'Message is required' });
    }

    const ai = getGeminiClient();
    if (!ai) {
      return res.status(503).json({
        error: 'GEMINI_API_KEY is not configured on the server.',
        code: 'MISSING_API_KEY',
      });
    }

    const contents: any[] = [];
    for (const msg of history) {
      if (!msg?.content) continue;
      const role = msg.role === 'user' ? 'user' : 'model';
      if (contents.length === 0 && role !== 'user') continue;
      const prev = contents[contents.length - 1];
      if (prev && prev.role === role) {
        prev.parts.push({ text: msg.content });
      } else {
        contents.push({ role, parts: [{ text: msg.content }] });
      }
    }
    const last = contents[contents.length - 1];
    if (last && last.role === 'user') {
      last.parts.push({ text: message });
    } else {
      contents.push({ role: 'user', parts: [{ text: message }] });
    }

    const result = await executeGeminiAgentTurn(ai, {
      contents,
      workspaceSnapshot: context,
      thinkingMode,
    });

    return res.json({
      success: true,
      model: result.model,
      text: result.text,
      toolCalls: result.toolCalls,
      modelContent: result.modelContent,
    });
  } catch (err: any) {
    console.error('[WOLI AI Chat] Gemini API error:', err);
    const status = typeof err?.status === 'number' && err.status >= 400 && err.status < 600 ? err.status : 500;
    return res.status(status).json({
      error: err?.message || 'Gemini processing error',
      code: 'GEMINI_API_ERROR',
    });
  }
});

// WOLI AI Audio Transcription Endpoint (powered by Gemini 4 multimodal audio understanding)
app.post('/api/woli-ai/transcribe', async (req, res) => {
  try {
    const { audioBase64, mimeType = 'audio/webm' } = req.body || {};
    if (!audioBase64 || typeof audioBase64 !== 'string') {
      return res.status(400).json({ error: 'audioBase64 is required' });
    }

    const ai = getGeminiClient();
    if (!ai) {
      return res.status(503).json({ error: 'GEMINI_API_KEY is not configured for audio transcription.' });
    }

    const response = await callGeminiWithRetry(() =>
      ai.models.generateContent({
        model: GEMINI_AGENT_MODEL,
        contents: [
          {
            role: 'user',
            parts: [
              {
                inlineData: {
                  mimeType,
                  data: audioBase64,
                },
              },
              {
                text: 'Accurately transcribe the spoken voice in this audio clip. The speaker may speak English, Hindi (हिन्दी), or Hinglish. Output ONLY the verbatim transcribed text without commentary, quotes, or markdown formatting.',
              },
            ],
          },
        ],
      })
    );

    const transcript = response.text?.trim() || '';
    return res.json({ success: true, transcript });
  } catch (err: any) {
    console.warn('[WOLI AI] Audio transcribe error:', err);
    return res.status(500).json({ error: err?.message || 'Audio transcription failed' });
  }
});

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
