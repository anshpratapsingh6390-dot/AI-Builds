import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import {
  getNoOpViteClientModule,
  getViteMiddlewareServerOptions,
  parseServerPort,
  shouldStubViteClient,
} from './serverConfig';

test('parseServerPort respects --port flag, --port= flag, PORT env, and default', () => {
  assert.equal(parseServerPort(['node', 'server.ts', '--port', '4123'], '3000', 3000, {}), 4123);
  assert.equal(parseServerPort(['node', 'server.ts', '--port=4567'], '3000', 3000, {}), 4567);
  assert.equal(parseServerPort(['node', 'server.ts'], '8080', 3000, { NODE_ENV: 'production', NGINX_PORT: '8080' }), 8080);
  assert.equal(parseServerPort(['node', 'server.ts'], '8080', 3000, { NODE_ENV: 'development', NGINX_PORT: '8080', DEFAULT_APP_PORT: '3000' }), 3000);
  assert.equal(parseServerPort(['node', 'server.ts'], null, 3000, {}), 3000);
  assert.equal(parseServerPort(['node', 'server.ts', '--port', 'invalid'], 'bad', 3000, {}), 3000);
});

test('getViteMiddlewareServerOptions disables WebSocket, HMR, and file watcher when DISABLE_HMR=true', () => {
  const dummyServer = http.createServer();
  const opts = getViteMiddlewareServerOptions(dummyServer, { DISABLE_HMR: 'true' });

  assert.equal(opts.middlewareMode, true);
  assert.equal(opts.hmr, false);
  assert.equal(opts.ws, false);
  assert.equal(opts.watch, null);
});

test('getViteMiddlewareServerOptions attaches httpServer ws when DISABLE_HMR is not true', () => {
  const dummyServer = http.createServer();
  const opts = getViteMiddlewareServerOptions(dummyServer, { DISABLE_HMR: 'false' });

  assert.equal(opts.middlewareMode, true);
  assert.equal(opts.hmr, true);
  assert.deepEqual(opts.ws, { server: dummyServer });
});

test('shouldStubViteClient & getNoOpViteClientModule prevent WebSocket reloads when DISABLE_HMR=true', () => {
  assert.equal(shouldStubViteClient({ DISABLE_HMR: 'true' }), true);
  assert.equal(shouldStubViteClient({ DISABLE_HMR: 'false' }), false);
  assert.equal(shouldStubViteClient({}), false);

  const code = getNoOpViteClientModule();
  assert.ok(code.includes('export function updateStyle'));
  assert.ok(code.includes('export function removeStyle'));
  assert.ok(code.includes('export function createHotContext'));
  assert.ok(code.includes('export function injectQuery'));
  assert.ok(code.includes('export class ErrorOverlay'));
  assert.equal(code.includes('WebSocket'), false);
  assert.equal(code.includes('location.reload'), false);
});
