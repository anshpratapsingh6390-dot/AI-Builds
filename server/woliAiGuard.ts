import crypto from 'crypto';
import express, { type NextFunction, type Request, type Response, type Router } from 'express';
import {
  callGeminiWithRetry,
  executeGeminiAgentTurn,
  GEMINI_AGENT_MODEL,
  getGeminiClient,
} from './woliAgent.ts';

export const WOLI_AI_HEADER_NAME = 'x-woli-code';
export const AI_ACCESS_CODE_REQUIRED_ERROR = 'AI access code required';
export const AI_DISABLED_ERROR = 'AI is turned off on this deployment';

export const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
export const AGENT_CHAT_RATE_LIMIT_MAX = 20;
export const TRANSCRIBE_RATE_LIMIT_MAX = 5;

export const MAX_JSON_BODY_LIMIT = '1mb';
// Base64 of 5 MB audio is ~6.67 MB; 7mb allows valid 5 MB audio + JSON envelope while
// decoded byte size is strictly capped at MAX_AUDIO_BYTES below.
export const MAX_TRANSCRIBE_JSON_BODY_LIMIT = '7mb';
export const MAX_AUDIO_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_USER_MESSAGE_CHARS = 4_000;
export const MAX_WORKSPACE_SNAPSHOT_BYTES = 256 * 1024; // 256 KB
export const MAX_HISTORY_TOTAL_CHARS = 100_000;

const EPHEMERAL_HMAC_KEY = crypto.randomBytes(32);

export function getConfiguredAccessCode(env: NodeJS.ProcessEnv = process.env): string {
  const raw = env.WOLI_AI_ACCESS_CODE;
  return typeof raw === 'string' ? raw.trim() : '';
}

/**
 * Constant-time access code comparison that safely handles differing lengths
 * by comparing fixed-length HMAC-SHA256 digests with crypto.timingSafeEqual.
 */
export function constantTimeCodeMatch(provided: string, expected: string): boolean {
  if (typeof provided !== 'string' || typeof expected !== 'string') return false;
  if (provided.length === 0 || expected.length === 0) return false;

  const providedDigest = crypto.createHmac('sha256', EPHEMERAL_HMAC_KEY).update(provided, 'utf8').digest();
  const expectedDigest = crypto.createHmac('sha256', EPHEMERAL_HMAC_KEY).update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(providedDigest, expectedDigest);
}

/**
 * Returns the exact decoded byte count of a base64 payload without allocating the decoded buffer.
 */
export function getBase64DecodedByteLength(base64Input: string): number {
  const stripped = base64Input.replace(/^data:[^;]+;base64,/i, '').replace(/\s+/g, '');
  if (!stripped) return 0;
  let padding = 0;
  if (stripped.endsWith('==')) padding = 2;
  else if (stripped.endsWith('=')) padding = 1;
  return Math.max(0, Math.floor((stripped.length * 3) / 4) - padding);
}

export function getSerializedByteLength(value: unknown): number {
  if (value === undefined || value === null) return 0;
  try {
    return Buffer.byteLength(JSON.stringify(value), 'utf8');
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}

export function redactSecrets(input: string, secrets: string[]): string {
  let out = input;
  for (const secret of secrets) {
    if (secret && secret.length >= 4) {
      out = out.split(secret).join('[REDACTED]');
    }
  }
  return out;
}

export interface RateLimitEntry {
  count: number;
  resetAt: number;
}

export interface InMemoryRateLimiterOptions {
  maxRequests: number;
  windowMs: number;
  now?: () => number;
  maxTrackedKeys?: number;
}

export function createInMemoryRateLimiter(options: InMemoryRateLimiterOptions) {
  const {
    maxRequests,
    windowMs,
    now = () => Date.now(),
    maxTrackedKeys = 5_000,
  } = options;
  const buckets = new Map<string, RateLimitEntry>();

  const pruneExpired = (currentTime: number) => {
    for (const [key, entry] of buckets.entries()) {
      if (entry.resetAt <= currentTime) {
        buckets.delete(key);
      }
    }
  };

  return (req: Request, res: Response, next: NextFunction) => {
    const currentTime = now();
    if (buckets.size > maxTrackedKeys) {
      pruneExpired(currentTime);
    }

    const clientIp = req.ip || req.socket?.remoteAddress || 'unknown';
    const existing = buckets.get(clientIp);

    if (!existing || existing.resetAt <= currentTime) {
      buckets.set(clientIp, { count: 1, resetAt: currentTime + windowMs });
      return next();
    }

    if (existing.count >= maxRequests) {
      const retryAfterSeconds = Math.max(1, Math.ceil((existing.resetAt - currentTime) / 1000));
      res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(429).json({
        error: `Too many AI requests. Please try again in ${retryAfterSeconds} seconds.`,
        code: 'RATE_LIMITED',
        retryAfterSeconds,
      });
    }

    existing.count += 1;
    return next();
  };
}

export function createAccessCodeMiddleware(env: NodeJS.ProcessEnv = process.env) {
  return (req: Request, res: Response, next: NextFunction) => {
    const expectedCode = getConfiguredAccessCode(env);
    if (!expectedCode) {
      return res.status(503).json({ error: AI_DISABLED_ERROR });
    }

    const rawHeader = req.headers[WOLI_AI_HEADER_NAME];
    const providedCode = typeof rawHeader === 'string' ? rawHeader : '';
    if (!constantTimeCodeMatch(providedCode, expectedCode)) {
      return res.status(401).json({ error: AI_ACCESS_CODE_REQUIRED_ERROR });
    }

    return next();
  };
}

export function validateUserMessageAndHistory(body: any): string | null {
  if (typeof body?.message === 'string' && body.message.length > MAX_USER_MESSAGE_CHARS) {
    return `Message exceeds the ${MAX_USER_MESSAGE_CHARS.toLocaleString()} character limit.`;
  }

  if (Array.isArray(body?.history)) {
    let totalHistoryChars = 0;
    for (const item of body.history) {
      if (typeof item?.content === 'string') {
        if (item.role === 'user' && item.content.length > MAX_USER_MESSAGE_CHARS) {
          return `Message exceeds the ${MAX_USER_MESSAGE_CHARS.toLocaleString()} character limit.`;
        }
        totalHistoryChars += item.content.length;
        if (totalHistoryChars > MAX_HISTORY_TOTAL_CHARS) {
          return 'Conversation history exceeds the maximum allowed size.';
        }
      }
    }
  }

  if (Array.isArray(body?.contents)) {
    let totalChars = 0;
    for (const turn of body.contents) {
      if (!turn || !Array.isArray(turn.parts)) continue;
      let turnUserChars = 0;
      for (const part of turn.parts) {
        if (typeof part?.text === 'string') {
          totalChars += part.text.length;
          if (turn.role === 'user') {
            turnUserChars += part.text.length;
          }
        }
      }
      if (turn.role === 'user' && turnUserChars > MAX_USER_MESSAGE_CHARS) {
        return `Message exceeds the ${MAX_USER_MESSAGE_CHARS.toLocaleString()} character limit.`;
      }
      if (totalChars > MAX_HISTORY_TOTAL_CHARS) {
        return 'Conversation contents exceed the maximum allowed size.';
      }
    }
  }

  return null;
}

export function payloadTooLargeErrorHandler(
  err: any,
  _req: Request,
  res: Response,
  next: NextFunction
) {
  if (err && (err.type === 'entity.too.large' || err.status === 413 || err.statusCode === 413)) {
    return res.status(413).json({
      error: 'Request payload is too large.',
      code: 'PAYLOAD_TOO_LARGE',
    });
  }
  return next(err);
}

export interface WoliAiRouterDependencies {
  env?: NodeJS.ProcessEnv;
  now?: () => number;
  getGeminiClientFn?: () => ReturnType<typeof getGeminiClient>;
  executeGeminiAgentTurnFn?: typeof executeGeminiAgentTurn;
  callGeminiWithRetryFn?: typeof callGeminiWithRetry;
  modelName?: string;
}

export function createWoliAiRouter(deps: WoliAiRouterDependencies = {}): Router {
  const env = deps.env ?? process.env;
  const now = deps.now ?? (() => Date.now());
  const getClient = deps.getGeminiClientFn ?? getGeminiClient;
  const runAgentTurn = deps.executeGeminiAgentTurnFn ?? executeGeminiAgentTurn;
  const runWithRetry = deps.callGeminiWithRetryFn ?? callGeminiWithRetry;
  const modelName = deps.modelName ?? GEMINI_AGENT_MODEL;

  const router = express.Router();

  const requireAccessCode = createAccessCodeMiddleware(env);
  const agentChatLimiter = createInMemoryRateLimiter({
    maxRequests: AGENT_CHAT_RATE_LIMIT_MAX,
    windowMs: RATE_LIMIT_WINDOW_MS,
    now,
  });
  const transcribeLimiter = createInMemoryRateLimiter({
    maxRequests: TRANSCRIBE_RATE_LIMIT_MAX,
    windowMs: RATE_LIMIT_WINDOW_MS,
    now,
  });

  const standardJsonParser = express.json({ limit: MAX_JSON_BODY_LIMIT });
  const transcribeJsonParser = express.json({ limit: MAX_TRANSCRIBE_JSON_BODY_LIMIT });

  const getActiveSecrets = (): string[] =>
    [getConfiguredAccessCode(env), typeof env.GEMINI_API_KEY === 'string' ? env.GEMINI_API_KEY.trim() : ''].filter(
      Boolean
    );

  // Public status endpoint (never reveals access code or API key)
  router.get('/status', (_req, res) => {
    const ai = getClient();
    const hasAccessCode = Boolean(getConfiguredAccessCode(env));
    const configured = Boolean(ai);
    res.json({
      enabled: configured && hasAccessCode,
      requiresCode: true,
      configured,
      model: modelName,
      capabilities: [
        'multi_step_agent',
        'function_calling',
        'workspace_awareness',
        'multilingual',
        'audio_transcription',
      ],
    });
  });

  // Primary Gemini Multi-Step Agent Turn Endpoint
  router.post('/agent', requireAccessCode, agentChatLimiter, standardJsonParser, async (req, res) => {
    try {
      const { contents, message, history = [], workspaceSnapshot, thinkingMode = 'balanced' } = req.body || {};

      const messageSizeError = validateUserMessageAndHistory(req.body);
      if (messageSizeError) {
        return res.status(413).json({ error: messageSizeError, code: 'PAYLOAD_TOO_LARGE' });
      }

      if (getSerializedByteLength(workspaceSnapshot) > MAX_WORKSPACE_SNAPSHOT_BYTES) {
        return res.status(413).json({
          error: 'Workspace snapshot exceeds the maximum allowed size.',
          code: 'PAYLOAD_TOO_LARGE',
        });
      }

      const ai = getClient();
      if (!ai) {
        return res.status(503).json({
          error: 'AI is not configured on this server.',
          code: 'MISSING_API_KEY',
        });
      }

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

      const result = await runAgentTurn(ai, {
        contents: normalizedContents,
        workspaceSnapshot,
        thinkingMode,
      });

      return res.json({
        success: true,
        ...result,
      });
    } catch (err: any) {
      const safeMessage = redactSecrets(
        String(err?.message || 'Gemini API request failed. Please try again.'),
        getActiveSecrets()
      );
      const status = typeof err?.status === 'number' && err.status >= 400 && err.status < 600 ? err.status : 500;
      console.error(`[WOLI AI Agent] Error (${status}): ${safeMessage}`);
      return res.status(status).json({
        error: safeMessage,
        code: err?.code || 'GEMINI_API_ERROR',
      });
    }
  });

  // Backward-compatible single-turn chat endpoint
  router.post('/chat', requireAccessCode, agentChatLimiter, standardJsonParser, async (req, res) => {
    try {
      const { message, history = [], context = {}, thinkingMode = 'fast' } = req.body || {};
      if (!message || typeof message !== 'string') {
        return res.status(400).json({ error: 'Message is required' });
      }

      const messageSizeError = validateUserMessageAndHistory(req.body);
      if (messageSizeError) {
        return res.status(413).json({ error: messageSizeError, code: 'PAYLOAD_TOO_LARGE' });
      }

      if (getSerializedByteLength(context) > MAX_WORKSPACE_SNAPSHOT_BYTES) {
        return res.status(413).json({
          error: 'Workspace snapshot exceeds the maximum allowed size.',
          code: 'PAYLOAD_TOO_LARGE',
        });
      }

      const ai = getClient();
      if (!ai) {
        return res.status(503).json({
          error: 'AI is not configured on this server.',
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

      const result = await runAgentTurn(ai, {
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
      const safeMessage = redactSecrets(
        String(err?.message || 'Gemini processing error'),
        getActiveSecrets()
      );
      const status = typeof err?.status === 'number' && err.status >= 400 && err.status < 600 ? err.status : 500;
      console.error(`[WOLI AI Chat] Error (${status}): ${safeMessage}`);
      return res.status(status).json({
        error: safeMessage,
        code: 'GEMINI_API_ERROR',
      });
    }
  });

  // WOLI AI Audio Transcription Endpoint
  router.post('/transcribe', requireAccessCode, transcribeLimiter, transcribeJsonParser, async (req, res) => {
    try {
      const { audioBase64, mimeType = 'audio/webm' } = req.body || {};
      if (!audioBase64 || typeof audioBase64 !== 'string') {
        return res.status(400).json({ error: 'audioBase64 is required' });
      }

      const decodedBytes = getBase64DecodedByteLength(audioBase64);
      if (decodedBytes > MAX_AUDIO_BYTES) {
        return res.status(413).json({
          error: 'Audio clip exceeds the 5 MB limit.',
          code: 'PAYLOAD_TOO_LARGE',
        });
      }

      const ai = getClient();
      if (!ai) {
        return res.status(503).json({ error: 'AI is not configured for audio transcription.' });
      }

      const response = await runWithRetry(() =>
        ai.models.generateContent({
          model: modelName,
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
      const safeMessage = redactSecrets(
        String(err?.message || 'Audio transcription failed'),
        getActiveSecrets()
      );
      console.warn(`[WOLI AI] Audio transcribe error: ${safeMessage}`);
      return res.status(500).json({ error: safeMessage });
    }
  });

  router.use(payloadTooLargeErrorHandler);

  return router;
}
