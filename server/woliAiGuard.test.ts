import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import {
  AGENT_CHAT_RATE_LIMIT_MAX,
  AI_ACCESS_CODE_REQUIRED_ERROR,
  AI_DISABLED_ERROR,
  constantTimeCodeMatch,
  createWoliAiRouter,
  MAX_AUDIO_BYTES,
  MAX_JSON_BODY_LIMIT,
  MAX_USER_MESSAGE_CHARS,
  MAX_WORKSPACE_SNAPSHOT_BYTES,
  payloadTooLargeErrorHandler,
  RATE_LIMIT_WINDOW_MS,
  TRANSCRIBE_RATE_LIMIT_MAX,
} from './woliAiGuard.ts';

interface TestServerHandle {
  baseUrl: string;
  close: () => Promise<void>;
  setNow: (ts: number) => void;
  geminiCalls: number;
}

async function startTestServer(opts: {
  accessCode?: string;
  hasGemini?: boolean;
  startTime?: number;
} = {}): Promise<TestServerHandle> {
  const { accessCode = 'test-secret-code-9876', hasGemini = true, startTime = 1_700_000_000_000 } = opts;
  let currentTime = startTime;
  let geminiCalls = 0;

  const env: NodeJS.ProcessEnv = {
    ...(accessCode !== undefined ? { WOLI_AI_ACCESS_CODE: accessCode } : {}),
    GEMINI_API_KEY: hasGemini ? 'mock-gemini-key-secret-value' : '',
  };

  const mockAi: any = hasGemini
    ? {
        models: {
          generateContent: async () => {
            geminiCalls += 1;
            return { text: 'mocked voice transcript' };
          },
        },
      }
    : null;

  const app = express();
  app.set('trust proxy', 1);

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.use(
    '/api/woli-ai',
    createWoliAiRouter({
      env,
      now: () => currentTime,
      getGeminiClientFn: () => mockAi,
      executeGeminiAgentTurnFn: async () => {
        geminiCalls += 1;
        return {
          model: 'mock-gemini',
          status: 'completed' as const,
          text: 'Mock Gemini response',
          toolCalls: [],
          modelContent: null,
        };
      },
      callGeminiWithRetryFn: async (fn) => fn(),
      modelName: 'mock-gemini',
    })
  );

  app.use(express.json({ limit: MAX_JSON_BODY_LIMIT }));
  app.use(payloadTooLargeErrorHandler);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  assert.ok(address && typeof address === 'object');

  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    close: () => new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
    setNow: (ts: number) => {
      currentTime = ts;
    },
    get geminiCalls() {
      return geminiCalls;
    },
  };
}

test('constantTimeCodeMatch compares safely across identical and differing lengths', () => {
  assert.equal(constantTimeCodeMatch('my-secret', 'my-secret'), true);
  assert.equal(constantTimeCodeMatch('my-secret', 'my-secreX'), false);
  assert.equal(constantTimeCodeMatch('short', 'much-longer-secret-code'), false);
  assert.equal(constantTimeCodeMatch('much-longer-secret-code', 'short'), false);
  assert.equal(constantTimeCodeMatch('', 'my-secret'), false);
  assert.equal(constantTimeCodeMatch('my-secret', ''), false);
});

test('/api/health and /api/woli-ai/status stay public and never reveal the access code', async () => {
  const secret = 'super-secret-code-do-not-leak';
  const srv = await startTestServer({ accessCode: secret });
  try {
    const healthRes = await fetch(`${srv.baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const healthBody = await healthRes.json();
    assert.equal(healthBody.ok, true);

    const statusRes = await fetch(`${srv.baseUrl}/api/woli-ai/status`);
    assert.equal(statusRes.status, 200);
    const rawStatusText = await statusRes.text();
    assert.equal(rawStatusText.includes(secret), false);
    const statusBody = JSON.parse(rawStatusText);
    assert.equal(statusBody.enabled, true);
    assert.equal(statusBody.requiresCode, true);
  } finally {
    await srv.close();
  }
});

test('returns 401 without x-woli-code on agent, chat, and transcribe', async () => {
  const srv = await startTestServer({ accessCode: 'valid-code-123' });
  try {
    for (const [path, body] of [
      ['/api/woli-ai/agent', { message: 'hello' }],
      ['/api/woli-ai/chat', { message: 'hello' }],
      ['/api/woli-ai/transcribe', { audioBase64: Buffer.from('abc').toString('base64') }],
    ] as const) {
      const res = await fetch(`${srv.baseUrl}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      assert.equal(res.status, 401, `${path} should return 401 without code`);
      const json = await res.json();
      assert.deepEqual(json, { error: AI_ACCESS_CODE_REQUIRED_ERROR });
    }
    assert.equal(srv.geminiCalls, 0);
  } finally {
    await srv.close();
  }
});

test('returns 401 with wrong x-woli-code (including different lengths)', async () => {
  const srv = await startTestServer({ accessCode: 'exact-secret-passphrase' });
  try {
    for (const wrongCode of ['x', 'exact-secret-passphrasE', 'exact-secret-passphrase-extra-long']) {
      const res = await fetch(`${srv.baseUrl}/api/woli-ai/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-woli-code': wrongCode,
        },
        body: JSON.stringify({ message: 'hi' }),
      });
      assert.equal(res.status, 401);
      const json = await res.json();
      assert.deepEqual(json, { error: AI_ACCESS_CODE_REQUIRED_ERROR });
    }
    assert.equal(srv.geminiCalls, 0);
  } finally {
    await srv.close();
  }
});

test('succeeds with 200 when right x-woli-code is sent (mock Gemini) on agent, chat, and transcribe', async () => {
  const code = 'right-access-code-42';
  const srv = await startTestServer({ accessCode: code });
  try {
    const agentRes = await fetch(`${srv.baseUrl}/api/woli-ai/agent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-woli-code': code },
      body: JSON.stringify({ message: 'Plan my day' }),
    });
    assert.equal(agentRes.status, 200);
    const agentJson = await agentRes.json();
    assert.equal(agentJson.success, true);
    assert.equal(agentJson.text, 'Mock Gemini response');

    const chatRes = await fetch(`${srv.baseUrl}/api/woli-ai/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-woli-code': code },
      body: JSON.stringify({ message: 'Summary please' }),
    });
    assert.equal(chatRes.status, 200);
    const chatJson = await chatRes.json();
    assert.equal(chatJson.success, true);
    assert.equal(chatJson.text, 'Mock Gemini response');

    const transcribeRes = await fetch(`${srv.baseUrl}/api/woli-ai/transcribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-woli-code': code },
      body: JSON.stringify({ audioBase64: Buffer.from('mock-audio-bytes').toString('base64'), mimeType: 'audio/webm' }),
    });
    assert.equal(transcribeRes.status, 200);
    const transcribeJson = await transcribeRes.json();
    assert.equal(transcribeJson.success, true);
    assert.equal(transcribeJson.transcript, 'mocked voice transcript');
    assert.equal(srv.geminiCalls, 3);
  } finally {
    await srv.close();
  }
});

test('returns 503 when WOLI_AI_ACCESS_CODE secret is missing and status reports enabled: false', async () => {
  const srv = await startTestServer({ accessCode: '' });
  try {
    const statusRes = await fetch(`${srv.baseUrl}/api/woli-ai/status`);
    assert.equal(statusRes.status, 200);
    const statusJson = await statusRes.json();
    assert.equal(statusJson.enabled, false);
    assert.equal(statusJson.requiresCode, true);

    for (const [path, body] of [
      ['/api/woli-ai/agent', { message: 'hello' }],
      ['/api/woli-ai/chat', { message: 'hello' }],
      ['/api/woli-ai/transcribe', { audioBase64: Buffer.from('abc').toString('base64') }],
    ] as const) {
      const res = await fetch(`${srv.baseUrl}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-woli-code': 'anything' },
        body: JSON.stringify(body),
      });
      assert.equal(res.status, 503, `${path} should return 503 when secret is missing`);
      const json = await res.json();
      assert.deepEqual(json, { error: AI_DISABLED_ERROR });
    }
    assert.equal(srv.geminiCalls, 0);
  } finally {
    await srv.close();
  }
});

test('enforces 20 requests per 10 minutes on agent/chat and 5 per 10 minutes on transcribe with Retry-After and trust proxy IP', async () => {
  const code = 'rate-limit-code';
  const start = 1_700_000_000_000;
  const srv = await startTestServer({ accessCode: code, startTime: start });
  try {
    // Send 20 requests across agent and chat from client IP 203.0.113.10
    for (let i = 0; i < AGENT_CHAT_RATE_LIMIT_MAX; i++) {
      const endpoint = i % 2 === 0 ? '/api/woli-ai/agent' : '/api/woli-ai/chat';
      const res = await fetch(`${srv.baseUrl}${endpoint}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-woli-code': code,
          'X-Forwarded-For': '203.0.113.10',
        },
        body: JSON.stringify({ message: `req ${i}` }),
      });
      assert.equal(res.status, 200, `Request ${i + 1} should succeed`);
    }

    // 21st request from same IP hits 429 with Retry-After header
    const limitedRes = await fetch(`${srv.baseUrl}/api/woli-ai/agent`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-woli-code': code,
        'X-Forwarded-For': '203.0.113.10',
      },
      body: JSON.stringify({ message: 'over limit' }),
    });
    assert.equal(limitedRes.status, 429);
    const retryAfter = Number(limitedRes.headers.get('retry-after'));
    assert.ok(Number.isFinite(retryAfter) && retryAfter > 0 && retryAfter <= 600);

    // A different client IP behind the proxy still succeeds
    const otherIpRes = await fetch(`${srv.baseUrl}/api/woli-ai/agent`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-woli-code': code,
        'X-Forwarded-For': '198.51.100.77',
      },
      body: JSON.stringify({ message: 'different ip' }),
    });
    assert.equal(otherIpRes.status, 200);

    // Transcribe allows 5 requests per 10 minutes then returns 429 with Retry-After
    const sampleAudio = Buffer.from('audio-sample').toString('base64');
    for (let i = 0; i < TRANSCRIBE_RATE_LIMIT_MAX; i++) {
      const res = await fetch(`${srv.baseUrl}/api/woli-ai/transcribe`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-woli-code': code,
          'X-Forwarded-For': '203.0.113.10',
        },
        body: JSON.stringify({ audioBase64: sampleAudio }),
      });
      assert.equal(res.status, 200, `Transcribe ${i + 1} should succeed`);
    }
    const limitedTranscribe = await fetch(`${srv.baseUrl}/api/woli-ai/transcribe`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-woli-code': code,
        'X-Forwarded-For': '203.0.113.10',
      },
      body: JSON.stringify({ audioBase64: sampleAudio }),
    });
    assert.equal(limitedTranscribe.status, 429);
    const transcribeRetry = Number(limitedTranscribe.headers.get('retry-after'));
    assert.ok(Number.isFinite(transcribeRetry) && transcribeRetry > 0);

    // Advancing clock past 10-minute window resets limit
    srv.setNow(start + RATE_LIMIT_WINDOW_MS + 1000);
    const afterWindowRes = await fetch(`${srv.baseUrl}/api/woli-ai/agent`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-woli-code': code,
        'X-Forwarded-For': '203.0.113.10',
      },
      body: JSON.stringify({ message: 'after reset' }),
    });
    assert.equal(afterWindowRes.status, 200);
  } finally {
    await srv.close();
  }
});

test('rejects oversized message, workspaceSnapshot, JSON body, and audio payloads with 413', async () => {
  const code = 'size-check-code';
  const srv = await startTestServer({ accessCode: code });
  try {
    // 1. User message > 4,000 chars
    const longMsgRes = await fetch(`${srv.baseUrl}/api/woli-ai/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-woli-code': code },
      body: JSON.stringify({ message: 'a'.repeat(MAX_USER_MESSAGE_CHARS + 1) }),
    });
    assert.equal(longMsgRes.status, 413);

    // 2. Agent contents user message > 4,000 chars
    const longContentsRes = await fetch(`${srv.baseUrl}/api/woli-ai/agent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-woli-code': code },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: 'b'.repeat(MAX_USER_MESSAGE_CHARS + 1) }] }],
      }),
    });
    assert.equal(longContentsRes.status, 413);

    // 3. Oversized workspaceSnapshot (> 256 KB)
    const bigSnapshotRes = await fetch(`${srv.baseUrl}/api/woli-ai/agent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-woli-code': code },
      body: JSON.stringify({
        message: 'hello',
        workspaceSnapshot: { blob: 'x'.repeat(MAX_WORKSPACE_SNAPSHOT_BYTES + 1024) },
      }),
    });
    assert.equal(bigSnapshotRes.status, 413);

    // 4. Oversized JSON body (> 1 MB) on /agent
    const bigJsonRes = await fetch(`${srv.baseUrl}/api/woli-ai/agent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-woli-code': code },
      body: JSON.stringify({ message: 'hi', pad: 'z'.repeat(1_150_000) }),
    });
    assert.equal(bigJsonRes.status, 413);

    // 5. Oversized audio (> 5 MB decoded bytes) on /transcribe
    const oversizedAudioBase64 = Buffer.alloc(MAX_AUDIO_BYTES + 1024, 1).toString('base64');
    const bigAudioRes = await fetch(`${srv.baseUrl}/api/woli-ai/transcribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-woli-code': code },
      body: JSON.stringify({ audioBase64: oversizedAudioBase64, mimeType: 'audio/webm' }),
    });
    assert.equal(bigAudioRes.status, 413);

    assert.equal(srv.geminiCalls, 0);
  } finally {
    await srv.close();
  }
});
