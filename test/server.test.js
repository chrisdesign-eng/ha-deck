import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

test('server startup, authentication, permissions and persistence', async t => {
  const data = await mkdtemp(path.join(tmpdir(), 'ha-deck-test-'));
  let child, base, output = '';
  async function start() {
    child = spawn(process.execPath, ['server.js'], {
      cwd: new URL('../', import.meta.url),
      env: { ...process.env, PORT: '0', DATA_DIR: data, HA_URL: '', HA_TOKEN: '' },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    child.stderr.on('data', chunk => { output += chunk; });
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(output || 'Startup timed out')), 10000);
      child.once('error', reject);
      child.once('exit', code => { clearTimeout(timer); reject(new Error(`Server exited ${code}: ${output}`)); });
      child.stdout.on('data', chunk => {
        output += chunk;
        const match = output.match(/http:\/\/0\.0\.0\.0:(\d+)/);
        if (match) { base = `http://127.0.0.1:${match[1]}`; clearTimeout(timer); resolve(); }
      });
    });
  }
  async function stop() {
    if (child && child.exitCode === null) {
      const exited = new Promise(resolve => child.once('exit', resolve));
      child.kill('SIGTERM'); await exited;
    }
  }
  t.after(async () => { await stop(); await rm(data, { recursive: true, force: true }); });
  const request = (route, method = 'GET', body, cookie) => fetch(base + route, {
    method, headers: { 'x-deck': '1', 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  await start();
  await t.test('health and page are served', async () => {
    assert.deepEqual(await (await request('/api/health')).json(), { ok: true, version: '2.1.7' });
    assert.equal((await request('/')).status, 200);
    assert.equal((await request('/vendor/three.min.js')).status, 200);
  });
  await t.test('unauthenticated access is rejected', async () => {
    assert.equal((await request('/api/settings')).status, 401);
    assert.equal((await fetch(base + '/api/setup', { method: 'POST' })).status, 403);
  });
  let admin;
  await t.test('initial setup runs once and returns an HttpOnly session', async () => {
    const response = await request('/api/setup', 'POST', { name: 'admin', password: 'test-password-123' });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('set-cookie'), /HttpOnly/);
    admin = response.headers.get('set-cookie').split(';')[0];
    assert.equal((await request('/api/setup', 'POST', { name: 'other', password: 'test-password-123' })).status, 409);
  });
  await t.test('settings persist and API keys are masked', async () => {
    assert.equal((await request('/api/settings', 'PUT', { ai: { apiKey: 'test-fixture-only' } }, admin)).status, 200);
    const response = await (await request('/api/settings', 'GET', undefined, admin)).json();
    assert.equal(response.settings.ai.apiKey, '__SET__');
  });
  await t.test('members cannot edit server settings', async () => {
    assert.equal((await request('/api/users', 'POST', { name: 'member', password: 'test-password-456', role: 'member' }, admin)).status, 200);
    const login = await request('/api/login', 'POST', { name: 'member', password: 'test-password-456' });
    assert.equal(login.status, 200);
    const member = login.headers.get('set-cookie').split(';')[0];
    assert.equal((await request('/api/settings', 'GET', undefined, member)).status, 403);
    assert.equal((await request('/api/settings', 'PUT', {}, member)).status, 403);
  });
  await t.test('malformed cookie cannot crash the server', async () => {
    assert.equal((await request('/api/session', 'GET', undefined, 'deck_sid=%ZZ')).status, 200);
    assert.equal((await request('/api/health')).status, 200);
  });
  await stop(); output = ''; await start();
  await t.test('accounts and settings survive restart', async () => {
    assert.equal((await (await request('/api/session')).json()).setup, false);
    const response = await request('/api/login', 'POST', { name: 'admin', password: 'test-password-123' });
    assert.equal(response.status, 200);
    const cookie = response.headers.get('set-cookie').split(';')[0];
    assert.equal((await (await request('/api/settings', 'GET', undefined, cookie)).json()).settings.ai.apiKey, '__SET__');
  });
});
