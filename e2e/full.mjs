import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import WebSocket from 'ws';
import { startMock, setState, calls } from './mock-ha.js';

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-test-'));
fs.rmSync(DATA, { recursive: true, force: true });
const BASE = 'http://127.0.0.1:18099';
let pass = 0, fail = 0;
const ok = (cond, name, extra = '') => { cond ? pass++ : fail++; console.log(cond ? '  ✓' : '  ✗', name, cond ? '' : extra); };

// mock OpenAI-compatible model: first asks to turn on the kitchen light, then answers
const llmLog = [];
const llm = http.createServer((req, res) => {
  let b = ''; req.on('data', c => b += c); req.on('end', () => {
    const body = JSON.parse(b); llmLog.push(body);
    const last = body.messages[body.messages.length - 1];
    const msg = last.role === 'tool' ? { role: 'assistant', content: '好的，厨房灯已经打开了。' }
      : { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'control_device', arguments: JSON.stringify({ entity_id: 'light.kitchen', action: 'turn_on' }) } }] };
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ choices: [{ message: msg }] }));
  });
});
// push receiver (pretends to be ntfy)
const pushes = [];
const push = http.createServer((req, res) => { let b = ''; req.on('data', c => b += c); req.on('end', () => { pushes.push({ title: new URL(req.url, 'http://x').searchParams.get('title') || '', body: b }); res.writeHead(200); res.end('{}'); }); });

// fake Wolfx EEW feed
import { WebSocketServer } from 'ws';
const eewHttp = http.createServer(); const eewWss = new WebSocketServer({ server: eewHttp }); const eewSocks = [];
eewWss.on('connection', (s, req) => { s.path = req.url; eewSocks.push(s); });
await new Promise(r => eewHttp.listen(18202, r));
await startMock(); await new Promise(r => llm.listen(18200, r)); await new Promise(r => push.listen(18201, r));
fs.mkdirSync('public', { recursive: true }); if (!fs.existsSync('public/index.html')) fs.writeFileSync('public/index.html', '<!doctype html><title>t</title>');
const srv = spawn('node', ['server.js'], { cwd: new URL('../', import.meta.url), env: { ...process.env, DATA_DIR: DATA, PORT: '18099', EEW_WS_BASE: 'ws://127.0.0.1:18202/', GITHUB_API: 'http://127.0.0.1:18204' }, stdio: ['ignore', 'pipe', 'pipe'] });
let srvOut = ''; srv.stdout.on('data', d => srvOut += d); srv.stderr.on('data', d => srvOut += d);
await new Promise(r => setTimeout(r, 900));

let cookie = '';
const api = async (method, p, body, opts = {}) => {
  const r = await fetch(BASE + p, { method, headers: { 'Content-Type': 'application/json', 'X-Deck': '1', ...(opts.cookie !== undefined ? (opts.cookie ? { Cookie: opts.cookie } : {}) : cookie ? { Cookie: cookie } : {}), ...(opts.headers || {}) }, body: body === undefined ? undefined : typeof body === 'string' || body instanceof Buffer ? body : JSON.stringify(body) });
  const sc = r.headers.get('set-cookie'); if (sc && !opts.keepCookie) cookie = sc.split(';')[0];
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; }
  return { status: r.status, body: j };
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
try {
  console.log('setup & login');
  let r = await api('GET', '/api/session'); ok(r.body.setup === true && r.body.server, 'fresh install asks for setup');
  r = await api('POST', '/api/setup', { name: 'admin', password: 'secret12', haUrl: 'http://127.0.0.1:18123', haToken: 'wrong' }); ok(r.status === 400 && /令牌/.test(r.body.error), 'setup rejects bad HA token', JSON.stringify(r.body));
  r = await api('POST', '/api/setup', { name: 'admin', password: 'secret12', haUrl: 'http://127.0.0.1:18123', haToken: 'test-token' }); ok(r.status === 200 && cookie.startsWith('deck_sid='), 'setup creates admin and signs in');
  r = await api('POST', '/api/setup', { name: 'x', password: 'secret12' }); ok(r.status === 409, 'setup cannot run twice');
  r = await api('POST', '/api/logout', {}, { keepCookie: true }); ok(r.status === 200, 'logout');
  r = await api('GET', '/api/deck'); ok(r.status === 401, 'old session rejected after logout');
  r = await api('POST', '/api/login', { name: 'admin', password: 'secret12' }); ok(r.status === 200, 'login');
  r = await api('PUT', '/api/deck', { cfg: { title: 'x' } }, { headers: { 'X-Deck': '' } }); ok(r.status === 403, 'state change without X-Deck header blocked (CSRF)');
  await sleep(600);
  r = await api('GET', '/api/status'); ok(r.body.ha.connected && r.body.ha.entities > 20, 'server connected to HA', JSON.stringify(r.body.ha));

  console.log('guard');
  for (let i = 0; i < 2; i++) { r = await api('POST', '/api/login', { name: 'admin', password: 'nope' }, { cookie: '', keepCookie: true }); }
  ok(r.status === 401 && /再试 1 次/.test(r.body.error), 'counts remaining attempts', r.body.error);
  r = await api('POST', '/api/login', { name: 'admin', password: 'nope' }, { cookie: '', keepCookie: true }); ok(r.status === 429, 'third failure blocks the IP');
  r = await api('POST', '/api/login', { name: 'admin', password: 'secret12' }, { cookie: '', keepCookie: true }); ok(r.status === 429, 'blocked even with right password');
  r = await api('GET', '/api/guard'); ok(r.body.blocked.length === 1, 'admin sees blocked IP');
  r = await api('DELETE', '/api/guard/' + encodeURIComponent(r.body.blocked[0].ip)); ok(r.status === 200, 'admin unblocks');

  console.log('users');
  r = await api('POST', '/api/users', { name: '妈妈', password: 'mama1234', role: 'member' }); ok(r.status === 200, 'create member');
  const memberLogin = await fetch(BASE + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Deck': '1' }, body: JSON.stringify({ name: '妈妈', password: 'mama1234' }) });
  const mcookie = memberLogin.headers.get('set-cookie').split(';')[0];
  r = await api('GET', '/api/settings', undefined, { cookie: mcookie, keepCookie: true }); ok(r.status === 403, 'member cannot read settings');
  r = await api('GET', '/api/settings'); ok(r.body.settings.ha.token === '__SET__', 'HA token is masked');

  console.log('relay');
  const wsOpen = (ck) => new Promise((res, rej) => { const w = new WebSocket(BASE.replace('http', 'ws') + '/api/ws', { headers: { Cookie: ck } }); const msgs = []; w.on('message', d => msgs.push(JSON.parse(d))); w.on('open', () => res({ w, msgs })); w.on('unexpected-response', (q, s) => rej(new Error('status ' + s.statusCode))); w.on('error', rej); });
  let denied = false; try { await wsOpen(''); } catch { denied = true; } ok(denied, 'relay refuses without session');
  const { w, msgs } = await wsOpen(cookie); await sleep(400);
  ok(msgs[0]?.type === 'auth_ok' && msgs[0].deck.user.name === 'admin', 'relay authenticates with server token', JSON.stringify(msgs[0]));
  w.send(JSON.stringify({ type: 'auth', access_token: 'ignored' }));
  w.send(JSON.stringify({ id: 1, type: 'get_states' })); w.send(JSON.stringify({ id: 2, type: 'subscribe_events', event_type: 'state_changed' })); await sleep(300);
  ok(msgs.find(m => m.id === 1)?.result?.length > 20, 'get_states through relay');
  w.send(JSON.stringify({ id: 3, type: 'call_service', domain: 'light', service: 'toggle', target: { entity_id: 'light.living_strip' } })); await sleep(300);
  ok(msgs.some(m => m.type === 'event' && m.event.data.entity_id === 'light.living_strip'), 'state events flow back');
  const mw = await wsOpen(mcookie); await sleep(300);
  mw.w.send(JSON.stringify({ id: 9, type: 'config/area_registry/create', name: 'x' })); mw.w.send(JSON.stringify({ id: 10, type: 'call_service', domain: 'homeassistant', service: 'restart' })); mw.w.send(JSON.stringify({ id: 11, type: 'config/area_registry/list' })); await sleep(300);
  ok(mw.msgs.find(m => m.id === 9)?.error?.code === 'forbidden' && mw.msgs.find(m => m.id === 10)?.error?.code === 'forbidden', 'member cannot change HA config or restart');
  ok(mw.msgs.find(m => m.id === 11)?.success, 'member can read area list');
  mw.w.send(JSON.stringify({ id: 12, type: 'execute_script', sequence: [{ service: 'homeassistant.restart' }] })); mw.w.send(JSON.stringify({ id: 13, type: 'config_entries/delete', entry_id: 'x' })); mw.w.send(JSON.stringify({ id: 14, type: 'auth/long_lived_access_token', client_name: 'x', lifespan: 3650 })); await sleep(300);
  ok([12, 13, 14].every(id => mw.msgs.find(m => m.id === id)?.error?.code === 'forbidden'), 'member cannot run scripts, delete integrations or mint tokens');

  console.log('deck storage & models');
  r = await api('PUT', '/api/deck', { cfg: { title: '我的家' }, plan: { rooms: [] } }); await sleep(150);
  ok(r.status === 200 && mw.msgs.some(m => m.type === 'deck_changed'), 'saving the deck notifies other panels');
  r = await api('GET', '/api/deck', undefined, { cookie: mcookie, keepCookie: true }); ok(r.body.cfg.title === '我的家', 'member reads shared deck');
  r = await api('PUT', '/api/deck', { cfg: {} }, { cookie: mcookie, keepCookie: true }); ok(r.status === 403, 'member cannot change deck');
  const glb = fs.readFileSync(new URL('../public/vendor/sample.glb', import.meta.url));
  r = await api('PUT', '/api/models?name=' + encodeURIComponent('我的公寓'), glb, { headers: { 'Content-Type': 'application/octet-stream' } }); ok(r.status === 200 && r.body.size === glb.length, 'upload model', JSON.stringify(r.body));
  const mid = r.body.id;
  const mr = await fetch(BASE + '/api/models/' + mid, { headers: { Cookie: mcookie } }); ok(mr.status === 200 && (await mr.arrayBuffer()).byteLength === glb.length, 'download model');
  r = await api('PUT', '/api/models?name=x', 'not a model', { headers: { 'Content-Type': 'application/octet-stream' } }); ok(r.status === 400, 'reject non-glTF upload');
  const cam = await fetch(BASE + '/api/camera/camera.front_door', { headers: { Cookie: mcookie } }); ok(cam.status === 200 && cam.headers.get('content-type') === 'image/jpeg', 'camera snapshot proxied');
  const hlsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hls-')); process.env.MOCK_HLS_DIR = hlsDir;
  fs.writeFileSync(path.join(hlsDir, 'master_playlist.m3u8'), '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nplaylist.m3u8\n'); fs.writeFileSync(path.join(hlsDir, 'init.mp4'), Buffer.alloc(64, 1));
  r = await api('POST', '/api/camera/camera.front_door/hls', {}, { cookie: mcookie, keepCookie: true }); ok(r.status === 200 && r.body.url === 'api/hls/tok123/master_playlist.m3u8', 'HLS stream URL for member', JSON.stringify(r.body));
  const pl = await fetch(BASE + '/api/hls/tok123/master_playlist.m3u8', { headers: { Cookie: mcookie } }); ok(pl.status === 200 && /playlist\.m3u8/.test(await pl.text()), 'HLS playlist relayed');
  const seg = await fetch(BASE + '/api/hls/tok123/init.mp4', { headers: { Cookie: mcookie } }); ok(seg.status === 200 && (await seg.arrayBuffer()).byteLength === 64, 'HLS segment relayed');
  ok((await fetch(BASE + '/api/hls/tok123/init.mp4')).status === 401, 'HLS needs login');
  ok((await fetch(BASE + '/api/hls/other/init.mp4', { headers: { Cookie: mcookie } })).status === 404, 'HLS rejects tokens it did not issue');

  console.log('AI');
  r = await api('POST', '/api/ai/chat', { messages: [{ role: 'user', content: '打开客厅灯带' }] }); ok(r.body.via === 'fast' && /客厅氛围灯带/.test(r.body.reply), 'fast path: 打开客厅灯带', JSON.stringify(r.body));
  r = await api('POST', '/api/ai/chat', { messages: [{ role: 'user', content: '把客厅空调调到25度' }] }); ok(r.body.via === 'fast' && calls.some(c => c.svc === 'set_temperature' && c.data.temperature === 25), 'fast path: 空调调到25度', JSON.stringify(r.body));
  r = await api('POST', '/api/ai/chat', { messages: [{ role: 'user', content: '关掉所有灯' }] }); ok(r.body.via === 'fast' && r.body.actions.length >= 3, 'fast path: 关掉所有灯', JSON.stringify(r.body));
  r = await api('POST', '/api/ai/chat', { messages: [{ role: 'user', content: '客厅温度多少' }] }); ok(/26.5/.test(r.body.reply), 'fast path: 客厅温度多少', JSON.stringify(r.body));
  r = await api('POST', '/api/ai/chat', { messages: [{ role: 'user', content: '执行观影模式' }] }); ok(/观影/.test(r.body.reply) && r.body.via === 'fast', 'fast path: 执行观影模式', JSON.stringify(r.body));
  r = await api('POST', '/api/ai/chat', { messages: [{ role: 'user', content: '打开门锁' }] }); ok(/安全/.test(r.body.reply) && !calls.some(c => c.svc === 'unlock'), 'locks refuse to open by voice', JSON.stringify(r.body));
  r = await api('POST', '/api/ai/chat', { messages: [{ role: 'user', content: '我要做饭了，厨房太暗' }] }); ok(r.body.via === 'none' && /没有配置/.test(r.body.reply), 'no model configured: friendly answer');
  await api('PUT', '/api/settings', { ai: { provider: 'openai', baseUrl: 'http://127.0.0.1:18200/v1', model: 'mock', apiKey: 'k' } });
  r = await api('POST', '/api/ai/chat', { messages: [{ role: 'user', content: '我要做饭了，厨房太暗' }] });
  ok(r.body.via === 'ai' && r.body.actions[0]?.entity_id === 'light.kitchen' && /厨房灯/.test(r.body.reply), 'LLM tool loop turns on kitchen light', JSON.stringify(r.body));
  ok(llmLog[0].tools.length === 4 && /light.kitchen/.test(llmLog[0].messages[0].content), 'LLM gets tools and device list');
  r = await api('POST', '/api/settings/test-ai'); ok(r.body.ok !== false, 'AI test button', JSON.stringify(r.body));

  console.log('MCP');
  const key = (await api('GET', '/api/status')).body.mcpKey;
  const rpcNull = await fetch(BASE + '/api/v1/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (await api('GET', '/api/status')).body.mcpKey }, body: JSON.stringify({ jsonrpc: '2.0', id: 7, method: 'initialize', params: null }) });
  ok(rpcNull.status === 200 && (await rpcNull.json()).result?.serverInfo, 'MCP tolerates params: null');
  const rpc = (b, k = key) => fetch(BASE + '/api/v1/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + k }, body: JSON.stringify(b) });
  let x = await rpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 't' } } }, 'bad'); ok(x.status === 401, 'MCP rejects wrong key');
  x = await (await rpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } })).json(); ok(x.result?.serverInfo?.name === 'ha-deck', 'MCP initialize');
  x = await rpc({ jsonrpc: '2.0', method: 'notifications/initialized' }); ok(x.status === 202, 'MCP notification accepted');
  x = await (await rpc({ jsonrpc: '2.0', id: 2, method: 'tools/list' })).json(); ok(x.result.tools.some(t => t.name === 'home_command'), 'MCP tools/list');
  x = await (await rpc({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'home_command', arguments: { text: '关闭客厅窗帘' } } })).json(); ok(/客厅窗帘/.test(x.result.content[0].text) && !x.result.isError, 'MCP home_command', JSON.stringify(x));
  x = await (await rpc({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'control_device', arguments: { entity_id: 'lock.front_door', action: 'unlock' } } })).json(); ok(x.result.isError, 'MCP cannot unlock');

  console.log('alerts');
  await api('PUT', '/api/settings', { alerts: { channels: { ntfy: { enabled: true, url: 'http://127.0.0.1:18201/deck' } } } });
  r = await api('POST', '/api/alerts/test', { channel: 'ntfy' }); ok(r.body.ok && pushes.length === 1, 'test push to ntfy', JSON.stringify(r.body));
  setState('binary_sensor.bath_leak', 'on'); await sleep(400);
  ok(pushes.some(p => /漏水/.test(p.title) && /卫生间/.test(p.body)), 'leak alert pushed', JSON.stringify(pushes));
  ok(w && msgs.some(m => m.type === 'deck_event' && m.event.kind === 'alert'), 'alert streamed to open panels');
  setState('binary_sensor.front_door', 'on'); await sleep(300);
  ok(!pushes.some(p => /门窗打开/.test(p.title)), 'door rule waits for night/away');
  setState('binary_sensor.front_door', 'off'); setState('sun.sun', 'below_horizon'); setState('binary_sensor.front_door', 'on'); await sleep(400);
  ok(pushes.some(p => /门窗打开/.test(p.title)), 'door alert at night', JSON.stringify(pushes.map(p => p.title)));
  setState('event.doorbell', '2026-10-22T07:00:00+00:00'); await sleep(400);
  ok(pushes.some(p => /门铃/.test(p.title)), 'doorbell alert');
  r = await api('GET', '/api/events?n=50'); ok(r.body.some(e => e.kind === 'guard') && r.body.some(e => e.kind === 'login') && r.body.some(e => e.kind === 'ai'), 'event log has guard, login, ai');

  console.log('earthquake warning');
  await api('PUT', '/api/settings', { eew: { enabled: true, minMag: 3, maxDist: 500, minIntensity: 2 } }); await sleep(500);
  ok(eewSocks.some(x => x.path === '/sc_eew') && eewSocks.some(x => x.path === '/cenc_eew'), 'connects to EEW sources', eewSocks.map(x => x.path).join());
  const cstNow = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 19).replace('T', ' ');
  const sc = eewSocks.find(x => x.path === '/sc_eew');
  sc.send(JSON.stringify({ type: 'sc_eew', ID: 1, EventID: 'far', ReportNum: 1, OriginTime: cstNow, HypoCenter: '新疆和田', Latitude: 37.1, Longitude: 79.9, Magunitude: 4.1, Depth: 10, MaxIntensity: 5 }));
  sc.send(JSON.stringify({ type: 'sc_eew', ID: 2, EventID: 'near', ReportNum: 1, OriginTime: cstNow, HypoCenter: '四川彭州', Latitude: 31.05, Longitude: 103.9, Magunitude: 5.2, Depth: 12, MaxIntensity: 7 }));
  await sleep(400);
  const eewMsg = msgs.find(m => m.type === 'deck_eew');
  ok(eewMsg && eewMsg.eew.place === '四川彭州' && eewMsg.eew.distance > 30 && eewMsg.eew.distance < 60 && eewMsg.eew.intensity > 3, 'near quake reaches panels with distance and intensity', JSON.stringify(eewMsg?.eew));
  ok(!msgs.some(m => m.type === 'deck_eew' && m.eew.place === '新疆和田'), 'far quake filtered out');
  ok(pushes.some(p => /地震预警/.test(p.title)), 'EEW pushed');
  r = await api('GET', '/api/status'); ok(r.body.eew.lastFiltered?.reason === 'distance_exceeds_max' && r.body.eew.status.sc_eew.state === '已连接', 'status shows filter reason and source state', JSON.stringify(r.body.eew));
  r = await api('POST', '/api/eew/test', { seconds: 20 }); await sleep(3400);
  const t = msgs.filter(m => m.type === 'deck_eew' && m.eew.test).pop();
  ok(t && Math.abs((t.eew.arrive - Date.now()) / 1000 - 20) < 3, 'simulated warning with 20 s countdown', JSON.stringify(t?.eew));

  console.log('doorbell');
  await api('PUT', '/api/settings', { doorbell: { trigger: 'event.doorbell', lock: 'lock.front_door', camera: 'camera.front_door', snapshot: true } });
  setState('event.doorbell', '2026-10-22T08:00:00+00:00'); await sleep(500);
  const bell = msgs.filter(m => m.type === 'deck_doorbell').pop();
  ok(bell && bell.snapshot && bell.camera === 'camera.front_door', 'doorbell popup with snapshot', JSON.stringify(bell));
  r = await api('GET', '/api/doorbell/snapshots'); ok(r.body.length === 1, 'snapshot saved');
  const img = await fetch(BASE + '/api/doorbell/snapshots/' + r.body[0].file, { headers: { Cookie: mcookie } }); ok(img.status === 200, 'member can view snapshot');
  const snapFile = r.body[0].file;
  r = await api('DELETE', '/api/doorbell/snapshots/' + snapFile, {}, { cookie: mcookie, keepCookie: true }); ok(r.status === 403, 'member cannot delete snapshots');
  r = await api('POST', '/api/doorbell/unlock', {}, { cookie: mcookie, keepCookie: true }); ok(r.status === 200 && calls.some(c => c.svc === 'unlock'), 'swipe to unlock');
  r = await api('DELETE', '/api/doorbell/snapshots/' + snapFile); ok(r.body.ok === true, 'admin deletes snapshot');
  r = await api('GET', '/api/doorbell/snapshots?all=1'); ok(r.body.length === 0, 'snapshot list empty after delete');

  console.log('accounts');
  r = await api('POST', '/api/me/password', { current: 'mama1234', password: 'mama5678' }, { cookie: mcookie, keepCookie: true }); ok(r.status === 200, 'member changes own password');
  r = await api('GET', '/api/deck', undefined, { cookie: mcookie, keepCookie: true }); ok(r.status === 200, 'still signed in after changing password');
  r = await api('POST', '/api/users', { name: 'guest1', password: 'guest1234', role: 'member' }); const gid = r.body.id;
  const gl = await fetch(BASE + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Deck': '1' }, body: JSON.stringify({ name: 'guest1', password: 'guest1234' }) });
  const gw = await wsOpen(gl.headers.get('set-cookie').split(';')[0]); let gClosed = false; gw.w.on('close', () => { gClosed = true; });
  r = await api('DELETE', '/api/users/' + gid); await sleep(400);
  ok(r.status === 200 && gClosed, 'deleting an account closes its live connection');
  r = await api('PUT', '/api/users/' + gid, { name: '<b>x</b>' }); ok(r.status === 400, 'rename rejects bad user names');
  r = await api('PUT', '/api/settings', { mcp: { key: '' } }); ok(r.body.settings.mcp.key && r.body.settings.mcp.key.length > 10, 'MCP key can never be empty');
  r = await (await fetch(BASE + '/api/v1/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) })).status; ok(r === 401, 'MCP refuses an empty key');

  console.log('update check');
  const gh = http.createServer((req, res) => {
    const auth = req.headers.authorization === 'Bearer ghp_test';
    if (!auth) { res.writeHead(404); return res.end('{"message":"Not Found"}'); }
    if (req.url.endsWith('/releases/latest')) { res.writeHead(404); return res.end('{"message":"Not Found"}'); }
    if (req.url.endsWith('/contents/package.json')) { res.writeHead(200); return res.end(JSON.stringify({ name: 'x', version: '9.0.0' })); }
    if (req.url.endsWith('/contents/CHANGELOG.md')) { res.writeHead(200); return res.end('# 更新记录\n\n## 9.0.0\n\n- 新功能 A\n\n## 2.1.0\n\n- 旧的\n'); }
    res.writeHead(404); res.end('{}');
  }); await new Promise(r => gh.listen(18204, r));
  await api('PUT', '/api/settings', { update: { repo: 'me/ha-deck', token: '' } });
  r = await api('GET', '/api/update'); ok(!r.body.latest && /访问令牌/.test(r.body.message), 'private repo without token explains what to do', JSON.stringify(r.body));
  await api('PUT', '/api/settings', { update: { token: 'ghp_test' } });
  r = await api('GET', '/api/settings'); ok(r.body.settings.update.token === '__SET__', 'update token is masked');
  r = await api('GET', '/api/update'); ok(r.body.latest === '9.0.0' && r.body.newer === true && /新功能 A/.test(r.body.notes) && !/旧的/.test(r.body.notes), 'update check reads version and notes from a private repo', JSON.stringify(r.body));
  gh.close();

  console.log('backup');
  const bk = await fetch(BASE + '/api/backup', { headers: { Cookie: cookie } }); const bkj = await bk.json();
  ok(bk.headers.get('content-disposition')?.includes('attachment') && bkj.models.length === 1 && bkj.settings.ha.token === '__SET__', 'backup download without secrets');
  await api('PUT', '/api/deck', { cfg: { title: '改过了' } });
  r = await api('POST', '/api/restore', bkj); ok(r.status === 200, 'restore');
  r = await api('GET', '/api/deck'); ok(r.body.cfg.title === '我的家', 'restore brings back deck');
  r = await api('GET', '/api/status'); ok(r.body.ha.connected, 'masked token kept on restore');

  console.log('self repair');
  fs.writeFileSync(DATA + '/deck.json', '{broken');
  r = await api('GET', '/api/deck'); ok(r.body.cfg?.title === '我的家', 'corrupted deck.json restored from backup', JSON.stringify(r.body).slice(0, 80));
} catch (e) { fail++; console.error('TEST CRASH', e); }
finally {
  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail) console.log('--- server output ---\n' + srvOut.slice(-3000));
  srv.kill(); eewHttp.close(); process.exit(fail ? 1 : 0);
}
