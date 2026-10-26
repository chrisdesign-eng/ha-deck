// 寓控中枢 服务端
// - 托管面板页面，账号登录，登录失败锁定
// - 保管 HA 令牌，并为每个浏览器中转一条到 HA 的 WebSocket 连接
// - 保存面板设置、户型布局和 3D 模型，所有设备共用
// - AI 助手、MCP（含小智接入点）、安防提醒、Telegram 与企业微信机器人
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import WebSocket, { WebSocketServer } from 'ws';

import { DATA, readJSON, writeJSON, log } from './lib/store.js';
import { Settings } from './lib/settings.js';
import { Auth } from './lib/auth.js';
import { EventLog } from './lib/events.js';
import { HAClient, haWsUrl, testHA } from './lib/ha.js';
import { makeFetch } from './lib/net.js';
import { AI, PRESETS } from './lib/ai.js';
import { MCP } from './lib/mcp.js';
import { Notifier, CHANNEL_NAMES } from './lib/notify.js';
import { Alerts } from './lib/alerts.js';
import { Bots } from './lib/bots.js';
import { EEW } from './lib/eew.js';
import { Doorbell } from './lib/doorbell.js';

const VERSION = '2.1.7';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8099);
const TRUST_PROXY = process.env.TRUST_PROXY === '1';
const MODELS = path.join(DATA, 'models');
fs.mkdirSync(MODELS, { recursive: true });

// ---------------- recovery commands: node server.js <command> ----------------
const [cmd, a1, a2] = process.argv.slice(2);
if (cmd) {
  const settings = new Settings(), auth = new Auth(settings);
  try {
    if (cmd === 'unblock') {
      if (a1 === 'all' || !a1) { auth.guard = { fails: {}, blocked: {} }; writeJSON('guard.json', auth.guard); console.log('已解除所有 IP 封禁'); }
      else { auth.unblock(a1); console.log(`已解除 ${a1} 的封禁`); }
    } else if (cmd === 'reset-password') {
      const u = auth.users.find(u => u.name === a1); if (!u) throw new Error(`没有用户 ${a1}`);
      auth.setPassword(u.id, a2); console.log(`已重置 ${a1} 的密码`);
    } else if (cmd === 'add-admin') {
      auth.createUser(a1, a2, 'admin'); console.log(`已添加管理员 ${a1}`);
    } else if (cmd === 'users') {
      console.table(auth.list().map(u => ({ 用户名: u.name, 角色: u.role === 'admin' ? '管理员' : '家庭成员' })));
    } else console.log('可用命令：unblock [IP|all]、reset-password 用户名 新密码、add-admin 用户名 密码、users');
    console.log('如果服务正在运行，请重启它让修改生效：docker compose restart');
  } catch (e) { console.error('失败：' + e.message); process.exitCode = 1; }
  process.exit();
}

// ---------------- services ----------------
const settings = new Settings();
const events = new EventLog();
const auth = new Auth(settings, events);
const fetchX = makeFetch(settings);
const ha = new HAClient(settings);
const ai = new AI(settings, ha, events, fetchX);
const mcp = new MCP(settings, ha, ai, events);
const bots = new Bots(settings, ai, fetchX, events);
const notifier = new Notifier(settings, ha, fetchX, bots);
new Alerts(settings, ha, events, notifier);
const clients = new Set();
// close live connections whose session was removed (logout, account deleted, password changed)
function dropStaleClients() { for (const c of clients) if (!auth.session(c.sess.sid)) { try { c.close(4001, 'signed out'); } catch {} } }
function broadcast(obj, exceptSid) {
  const text = JSON.stringify(obj);
  for (const c of clients) if (c.readyState === 1 && c.sess.sid !== exceptSid) c.send(text);
}
const eew = new EEW(settings, ha, events, notifier, broadcast);
const doorbell = new Doorbell(settings, ha, events, notifier, broadcast);
ha.start(); mcp.startXiaozhi(); bots.start(); eew.start();

// ---------------- helpers ----------------
const clientIp = req => String((TRUST_PROXY && req.headers['x-forwarded-for']?.split(',')[0].trim()) || req.socket.remoteAddress || '').replace(/^::ffff:/, '');
const isHttps = req => req.socket.encrypted || (TRUST_PROXY && req.headers['x-forwarded-proto'] === 'https');
function decodeCookieValue(value) {
  try { return decodeURIComponent(value); } catch { return ''; }
}
const cookies = req => Object.fromEntries(String(req.headers.cookie || '').split(';').map(c => c.trim().split('=')).filter(p => p[0]).map(([k, ...v]) => [k, decodeCookieValue(v.join('='))]));
function send(res, code, obj, headers = {}) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(body);
}
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', c => { size += c.length; if (size > limit) { reject(new Error('请求内容太大')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
const sessionCookie = (req, sid, maxAge) => `deck_sid=${sid}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${isHttps(req) ? '; Secure' : ''}`;

// ---------------- live connections (one relayed HA socket per open panel) ----------------
events.on('event', ev => broadcast({ type: 'deck_event', event: ev }));

// members can control devices but not change Home Assistant itself.
// An allowlist of the message types the panel actually uses: anything else (execute_script,
// config_entries/*, auth/*, backup/*, …) would let a member act as the admin's HA token.
const MEMBER_ALLOW = /^(get_states|get_config|get_services|ping|subscribe_events|unsubscribe_events|call_service|config\/[a-z_]+_registry\/list(_for_display)?|frontend\/get_user_data|history\/history_during_period|camera\/stream|weather\/subscribe_forecast)$/;
const MEMBER_BLOCK_DOMAINS = new Set(['homeassistant', 'hassio', 'backup', 'recorder', 'system_log', 'logger', 'shell_command', 'python_script', 'pyscript', 'rest_command', 'hassio']);
function allowedMsg(m, user) {
  if (user.role === 'admin') return true;
  if (!m || typeof m.type !== 'string' || !MEMBER_ALLOW.test(m.type)) return false;
  if (m.type === 'call_service' && MEMBER_BLOCK_DOMAINS.has(m.domain)) return false;
  return true;
}

function relay(client, sess) {
  client.sess = sess; clients.add(client);
  const cfg = settings.get().ha;
  const fail = message => { if (client.readyState === 1) client.send(JSON.stringify({ type: 'auth_invalid', message })); client.close(); };
  if (!cfg.url || !cfg.token) return fail('服务器还没有配置 Home Assistant，请管理员在后台「服务器」里设置');
  let up, authed = false; const queue = [];
  try { up = new WebSocket(haWsUrl(cfg.url), { rejectUnauthorized: !cfg.insecure, handshakeTimeout: 10000, maxPayload: 64 * 1024 * 1024 }); }
  catch (e) { return fail('服务器保存的 HA 地址无效'); }
  up.on('message', (data, isBin) => {
    const text = data.toString();
    if (!authed && text.includes('"auth')) {
      let m; try { m = JSON.parse(text); } catch { return; }
      if (m.type === 'auth_required') { up.send(JSON.stringify({ type: 'auth', access_token: cfg.token })); return; }
      if (m.type === 'auth_invalid') return fail('服务器保存的 HA 令牌无效或已过期，请管理员在后台更新');
      if (m.type === 'auth_ok') {
        authed = true;
        client.send(JSON.stringify({ type: 'auth_ok', ha_version: m.ha_version, deck: { version: VERSION, user: { id: sess.user.id, name: sess.user.name, role: sess.user.role } } }));
        for (const q of queue.splice(0)) up.send(q);
        return;
      }
    }
    if (client.readyState === 1) client.send(text);
  });
  up.on('error', e => fail('服务器连不上 Home Assistant：' + (e.code || e.message)));
  up.on('close', () => { if (client.readyState === 1) client.close(4000, 'ha closed'); });
  client.on('message', data => {
    let m; try { m = JSON.parse(data); } catch { return; }
    for (const one of Array.isArray(m) ? m : [m]) {
      if (one.type === 'auth') continue; // the token lives on the server
      if (!one || typeof one !== 'object') continue;
      if (!auth.session(sess.sid)) { client.close(4001, 'signed out'); return; }   // account deleted, signed out or password changed
      if (!allowedMsg(one, sess.user)) { client.send(JSON.stringify({ id: one.id, type: 'result', success: false, error: { code: 'forbidden', message: '家庭成员账号不能修改 Home Assistant 配置' } })); continue; }
      const t = JSON.stringify(one);
      authed && up.readyState === 1 ? up.send(t) : queue.push(t);
    }
  });
  client.on('close', () => { clients.delete(client); try { up.close(); } catch {} });
  const ping = setInterval(() => { if (client.readyState === 1) client.ping(); else clearInterval(ping); }, 30000);
}

// ---------------- the panel page ----------------
const PAGE = path.join(HERE, 'public', 'index.html');
let page = null;
function loadPage() {
  const st = fs.statSync(PAGE);
  if (page && page.mtime === st.mtimeMs) return page;
  const raw = fs.readFileSync(PAGE);
  page = { mtime: st.mtimeMs, raw, gz: zlib.gzipSync(raw, { level: 9 }), etag: '"' + crypto.createHash('sha1').update(raw).digest('hex').slice(0, 16) + '"' };
  return page;
}
function servePage(req, res) {
  const p = loadPage();
  if (req.headers['if-none-match'] === p.etag) { res.writeHead(304); return res.end(); }
  const gz = /\bgzip\b/.test(req.headers['accept-encoding'] || '');
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', ETag: p.etag, Vary: 'Accept-Encoding', ...(gz ? { 'Content-Encoding': 'gzip' } : {}) });
  res.end(gz ? p.gz : p.raw);
}

const VENDOR = path.join(HERE, 'public', 'vendor');
const MIME = { '.js':'text/javascript; charset=utf-8', '.glb':'model/gltf-binary', '.png':'image/png', '.wasm':'application/wasm' };
function serveStatic(req, res, rel){
  const f = path.join(VENDOR, path.basename(rel));
  if (!f.startsWith(VENDOR) || !fs.existsSync(f)) return send(res, 404, { error: '文件不存在' });
  const st = fs.statSync(f), etag = `"${st.size}-${Math.round(st.mtimeMs)}"`;
  if (req.headers['if-none-match'] === etag) { res.writeHead(304); return res.end(); }
  const ext = path.extname(f), gz = ext === '.js' && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'public, max-age=604800', ETag: etag, Vary: 'Accept-Encoding', ...(gz ? { 'Content-Encoding': 'gzip' } : {}) });
  if (gz) fs.createReadStream(f).pipe(zlib.createGzip()).pipe(res); else fs.createReadStream(f).pipe(res);
}

// ---------------- routes ----------------
const routes = [];
const route = (method, pattern, opts, fn) => routes.push({ method, re: new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), ...opts, fn });

route('GET', '/api/health', { auth: 'none' }, ({ res }) => send(res, 200, { ok: true, version: VERSION }));

route('GET', '/api/session', { auth: 'none' }, ({ res, sess }) => send(res, 200, {
  server: true, version: VERSION, setup: !auth.hasUsers(),
  user: sess ? { id: sess.user.id, name: sess.user.name, role: sess.user.role } : null,
  ha: { configured: !!(settings.get().ha.url && settings.get().ha.token), connected: ha.connected, error: ha.error }
}));

route('POST', '/api/setup', { auth: 'none' }, async ({ req, res, body, ip }) => {
  if (auth.hasUsers()) return send(res, 409, { error: '已经初始化过了，请直接登录' });
  if (body.haUrl) {
    const url = String(body.haUrl).trim().replace(/\/$/, '');
    const t = await testHA(url, body.haToken, !!body.insecure);
    if (!t.ok) return send(res, 400, { error: 'Home Assistant 连接失败：' + t.message, field: 'ha' });
    settings.update({ ha: { url, token: body.haToken, insecure: !!body.insecure } });
  }
  const u = auth.createUser(body.name, body.password, 'admin');
  const sid = auth.login(u, ip, req.headers['user-agent']);
  events.add('login', `创建管理员 ${u.name}`, ip);
  send(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(req, sid, 30 * 86400) });
});

route('POST', '/api/login', { auth: 'none' }, async ({ req, res, body, ip }) => {
  const until = auth.blockedUntil(ip);
  if (until) return send(res, 429, { error: `尝试次数太多，这个网络地址已被暂时封禁，${new Date(until).toLocaleString('zh-CN', { hour12: false })} 后解除。管理员可以在服务器上运行 node server.js unblock ${ip} 立即解除。` });
  const u = auth.verify(body.name, body.password);
  if (!u) {
    await new Promise(r => setTimeout(r, 400 + Math.random() * 400));
    const f = auth.fail(ip, body.name);
    if (f.blocked) return send(res, 429, { error: `密码错误次数太多，这个网络地址已被封禁 ${auth.cfg().blockHours} 小时。` });
    return send(res, 401, { error: Number.isFinite(f.left) ? `用户名或密码不对，还可以再试 ${f.left} 次` : '用户名或密码不对' });
  }
  auth.success(ip);
  const sid = auth.login(u, ip, req.headers['user-agent']);
  events.add('login', `${u.name} 登录`, `${ip}，${String(req.headers['user-agent'] || '').slice(0, 80)}`);
  send(res, 200, { ok: true, user: { name: u.name, role: u.role } }, { 'Set-Cookie': sessionCookie(req, sid, 30 * 86400) });
});

route('POST', '/api/logout', { auth: 'user' }, ({ req, res, sess }) => { auth.logout(sess.sid); dropStaleClients(); send(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(req, '', 0) }); });

route('POST', '/api/me/password', { auth: 'user' }, ({ res, sess, body }) => {
  if (!auth.verify(sess.user.name, body.current)) return send(res, 400, { error: '当前密码不对' });
  auth.setPassword(sess.user.id, body.password, sess.sid); dropStaleClients(); send(res, 200, { ok: true });
});

// users (admin)
route('GET', '/api/users', { auth: 'admin' }, ({ res }) => send(res, 200, auth.list()));
route('POST', '/api/users', { auth: 'admin' }, ({ res, body }) => { const u = auth.createUser(body.name, body.password, body.role); send(res, 200, { id: u.id }); });
route('PUT', '/api/users/:id', { auth: 'admin' }, ({ res, body, params, sess }) => {
  auth.updateUser(params.id, body); if (body.password) auth.setPassword(params.id, body.password, params.id === sess.user.id ? sess.sid : null); dropStaleClients(); send(res, 200, { ok: true });
});
route('DELETE', '/api/users/:id', { auth: 'admin' }, ({ res, params, sess }) => {
  if (params.id === sess.user.id) return send(res, 400, { error: '不能删除自己' });
  auth.deleteUser(params.id); dropStaleClients(); send(res, 200, { ok: true });
});
route('GET', '/api/guard', { auth: 'admin' }, ({ res }) => send(res, 200, { blocked: auth.blockedList(), cfg: auth.cfg() }));
route('DELETE', '/api/guard/:ip', { auth: 'admin' }, ({ res, params }) => { auth.unblock(decodeURIComponent(params.ip)); send(res, 200, { ok: true }); });

// settings (admin)
route('GET', '/api/settings', { auth: 'admin' }, ({ res }) => send(res, 200, { settings: settings.masked(), presets: PRESETS, channels: CHANNEL_NAMES }));
route('PUT', '/api/settings', { auth: 'admin' }, ({ res, body }) => { settings.update(body); send(res, 200, { settings: settings.masked() }); });
route('POST', '/api/settings/test-ha', { auth: 'admin' }, async ({ res, body }) => {
  const token = body.token === '__SET__' || !body.token ? settings.get().ha.token : body.token;
  send(res, 200, await testHA(String(body.url || '').replace(/\/$/, ''), token, !!body.insecure));
});
route('POST', '/api/settings/test-ai', { auth: 'admin' }, async ({ res }) => {
  try { send(res, 200, await ai.test()); } catch (e) { send(res, 200, { ok: false, error: e.message }); }
});
route('POST', '/api/alerts/test', { auth: 'admin' }, async ({ res, body }) => {
  const r = await notifier.send({ title: '寓控测试提醒', body: '收到这条消息，说明这个推送通道工作正常。', level: 'active', tag: 'test' }, body.channel);
  send(res, 200, r[0] || { ok: false, error: '没有这个通道' });
});
route('GET', '/api/status', { auth: 'admin' }, ({ res }) => send(res, 200, {
  version: VERSION, uptime: process.uptime(), panels: clients.size,
  ha: { connected: ha.connected, error: ha.error, version: ha.version, entities: ha.states.size },
  xiaozhi: mcp.xzStatus, telegram: bots.tg.status, wecom: bots.wx.status, mcpKey: settings.get().mcp.key,
  eew: eew.state(), haConfig: ha.config ? { lat: ha.config.latitude, lon: ha.config.longitude, name: ha.config.location_name } : null
}));

// earthquake early warning
route('POST', '/api/eew/test', { auth: 'admin' }, ({ res, body }) => send(res, 200, eew.test(Math.max(5, Math.min(120, Number(body.seconds) || 30)))));
route('GET', '/api/eew/recent', { auth: 'user' }, async ({ res }) => send(res, 200, await eew.recent()));

// doorbell
route('GET', '/api/doorbell/snapshots', { auth: 'user' }, ({ res, u }) => send(res, 200, doorbell.list(u.searchParams.get('all') ? 1000 : 60)));
route('DELETE', '/api/doorbell/snapshots/:file', { auth: 'admin' }, ({ res, params }) => send(res, 200, { ok: doorbell.remove(params.file) }));
route('GET', '/api/doorbell/snapshots/:file', { auth: 'user' }, ({ res, params }) => {
  const f = doorbell.file(params.file); if (!f) return send(res, 404, { error: '照片不存在' });
  res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=86400' }); fs.createReadStream(f).pipe(res);
});
route('POST', '/api/doorbell/test', { auth: 'admin' }, async ({ res }) => { await doorbell.ring(true); send(res, 200, { ok: true }); });
route('POST', '/api/doorbell/unlock', { auth: 'user' }, async ({ res, sess }) => {
  const lock = settings.get().doorbell.lock; if (!lock) return send(res, 400, { error: '后台还没有设置门锁' });
  await ha.callService('lock', 'unlock', {}, lock);
  events.add('doorbell', `${sess.user.name} 远程开门`, ha.name(ha.states.get(lock)) || lock);
  send(res, 200, { ok: true });
});

// full backup / restore (工程备份与容灾)
route('GET', '/api/backup', { auth: 'admin' }, ({ res, u }) => {
  const withModels = u.searchParams.get('models') !== '0', withSecrets = u.searchParams.get('secrets') === '1';
  const b = { app: 'ha-deck', version: VERSION, created: Date.now(), secrets: withSecrets, settings: withSecrets ? settings.get() : settings.masked(), users: readJSON('users.json', []), deck: DECK(), models: [] };
  if (withModels) for (const m of modelList()) { try { b.models.push({ ...m, data: fs.readFileSync(path.join(MODELS, m.id + '.glb')).toString('base64') }); } catch {} }
  const name = `寓控备份-${new Date().toISOString().slice(0, 10)}.json`;
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}`, 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(b));
});
route('POST', '/api/restore', { auth: 'admin', limit: 600 * 1024 * 1024 }, ({ res, body }) => {
  if (body.app !== 'ha-deck') return send(res, 400, { error: '这不是寓控的备份文件' });
  if (body.settings) settings.update(body.settings);
  if (Array.isArray(body.users) && body.users.length) { writeJSON('users.json', body.users); auth.users = body.users; }
  if (body.deck) writeJSON('deck.json', body.deck);
  const list = modelList();
  for (const m of body.models || []) {
    if (!m.data || !/^[\w-]+$/.test(m.id)) continue;
    fs.writeFileSync(path.join(MODELS, m.id + '.glb'), Buffer.from(m.data, 'base64'));
    if (!list.some(x => x.id === m.id)) list.push({ id: m.id, name: m.name, size: m.size, t: m.t });
  }
  writeJSON('models.json', list);
  broadcast({ type: 'deck_changed', what: ['cfg', 'plan'], by: '备份还原' });
  events.add('system', '已从备份还原', `备份时间 ${new Date(body.created).toLocaleString('zh-CN', { hour12: false })}`);
  send(res, 200, { ok: true });
});

// update check against the GitHub repository set in 系统设置.
// Uses the latest release when there is one, otherwise the version in package.json on the default branch,
// so a private repository works with an access token and without publishing releases.
const newerThan = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
function changelogSection(md, ver) {
  const parts = String(md || '').split(/^## /m).slice(1);
  const hit = parts.find(p => p.split('\n')[0].trim().replace(/^v/, '') === ver) || parts[0] || '';
  return hit.split('\n').slice(1).join('\n').trim().slice(0, 3000);
}
route('GET', '/api/update', { auth: 'admin' }, async ({ res }) => {
  const { repo, token } = settings.get().update;
  if (!repo) return send(res, 200, { current: VERSION, latest: null, message: '没有设置发布仓库' });
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return send(res, 200, { current: VERSION, latest: null, message: '仓库名格式不对，应该像 yourname/ha-deck' });
  const gh = (p, accept = 'application/vnd.github+json') => fetchX(`${process.env.GITHUB_API || 'https://api.github.com'}/repos/${repo}${p}`, { headers: { Accept: accept, 'User-Agent': 'ha-deck', 'X-GitHub-Api-Version': '2022-11-28', ...(token ? { Authorization: 'Bearer ' + token } : {}) } }, settings.get().ai.useProxy);
  const why = r => r.status === 401 ? '访问令牌无效或已过期' : r.status === 403 ? 'GitHub 拒绝了请求（令牌权限不够，或检查太频繁，稍后再试）' : r.status === 404 ? (token ? '找不到仓库，检查仓库名和令牌能访问的仓库' : '找不到仓库。私有仓库需要填写访问令牌') : 'GitHub 返回 ' + r.status;
  try {
    let latest, notes = '', url = `https://github.com/${repo}`;
    const r = await gh('/releases/latest');
    if (r.ok) {
      const d = await r.json();
      latest = String(d.tag_name || '').replace(/^v/, ''); notes = String(d.body || '').slice(0, 3000); url = d.html_url || url;
    } else if (r.status === 404) {
      const p = await gh('/contents/package.json', 'application/vnd.github.raw+json');
      if (!p.ok) throw new Error(why(p));
      latest = String(JSON.parse(await p.text()).version || '');
      const c = await gh('/contents/CHANGELOG.md', 'application/vnd.github.raw+json');
      if (c.ok) notes = changelogSection(await c.text(), latest);
    } else throw new Error(why(r));
    if (!latest) throw new Error('仓库里没有找到版本号');
    send(res, 200, { current: VERSION, latest, newer: newerThan(latest, VERSION), notes, url });
  } catch (e) { send(res, 200, { current: VERSION, latest: null, message: '检查更新失败：' + e.message }); }
});


// panel config, floor plans and 3D models (shared by every device)
const DECK = () => readJSON('deck.json', { cfg: null, plan: null, updated: 0 });
route('GET', '/api/deck', { auth: 'user' }, ({ res }) => send(res, 200, DECK()));
route('PUT', '/api/deck', { auth: 'admin', limit: 40 * 1024 * 1024 }, ({ res, body, sess }) => {
  const d = DECK();
  if (body.cfg !== undefined) d.cfg = body.cfg;
  if (body.plan !== undefined) d.plan = body.plan;
  d.updated = Date.now(); writeJSON('deck.json', d);
  broadcast({ type: 'deck_changed', what: Object.keys(body).filter(k => ['cfg', 'plan'].includes(k)), by: sess.user.name }, sess.sid);
  send(res, 200, { ok: true, updated: d.updated });
});
const modelList = () => readJSON('models.json', []);
route('GET', '/api/models', { auth: 'user' }, ({ res }) => send(res, 200, modelList()));
route('PUT', '/api/models', { auth: 'admin', raw: true }, async ({ req, res, u }) => {
  const name = String(u.searchParams.get('name') || '模型').slice(0, 80);
  const id = 'm' + Date.now().toString(36) + crypto.randomBytes(2).toString('hex');
  const tmp = path.join(MODELS, id + '.part');
  let size = 0;
  try {
    await pipeline(req, async function* (src) { for await (const c of src) { size += c.length; if (size > 120 * 1024 * 1024) throw new Error('模型超过 120 MB'); yield c; } }, fs.createWriteStream(tmp));
    const head = Buffer.alloc(4); const fd = fs.openSync(tmp, 'r'); fs.readSync(fd, head, 0, 4, 0); fs.closeSync(fd);
    if (head.toString() !== 'glTF' && head[0] !== 0x7b) throw new Error('这不是 glTF/GLB 文件');
    fs.renameSync(tmp, path.join(MODELS, id + '.glb'));
  } catch (e) { try { fs.unlinkSync(tmp); } catch {} return send(res, 400, { error: e.message }); }
  const m = { id, name, size, t: Date.now() };
  writeJSON('models.json', [m, ...modelList()]);
  send(res, 200, m);
});
route('GET', '/api/models/:id', { auth: 'user' }, ({ req, res, params }) => {
  const f = path.join(MODELS, path.basename(params.id) + '.glb');
  if (!fs.existsSync(f)) return send(res, 404, { error: '模型不存在' });
  const st = fs.statSync(f), etag = `"${st.size}-${Math.round(st.mtimeMs)}"`;
  if (req.headers['if-none-match'] === etag) { res.writeHead(304); return res.end(); }
  res.writeHead(200, { 'Content-Type': 'model/gltf-binary', 'Content-Length': st.size, 'Cache-Control': 'private, max-age=31536000, immutable', ETag: etag });
  fs.createReadStream(f).pipe(res);
});
route('DELETE', '/api/models/:id', { auth: 'admin' }, ({ res, params }) => {
  try { fs.unlinkSync(path.join(MODELS, path.basename(params.id) + '.glb')); } catch {}
  writeJSON('models.json', modelList().filter(m => m.id !== params.id)); send(res, 200, { ok: true });
});

// camera snapshots and live MJPEG, so browsers never need the HA token
route('GET', '/api/camera/:id', { auth: 'user' }, async ({ req, res, params, u }) => {
  const id = params.id; if (!/^camera\.[\w]+$/.test(id)) return send(res, 400, { error: '无效的摄像头' });
  const live = u.searchParams.get('live') === '1';
  const ac = new AbortController(); req.on('close', () => ac.abort());
  try {
    const r = await ha.rest(`/api/${live ? 'camera_proxy_stream' : 'camera_proxy'}/${id}`, { signal: ac.signal });
    if (!r.ok) return send(res, r.status, { error: '摄像头没有返回画面' });
    res.writeHead(200, { 'Content-Type': r.headers.get('content-type') || 'image/jpeg', 'Cache-Control': 'no-store' });
    await pipeline(Readable.fromWeb(r.body), res).catch(() => {});
  } catch (e) { if (!res.headersSent) send(res, 502, { error: '读取摄像头失败：' + e.message }); else res.end(); }
});

// HLS: ask HA for a stream token, then relay the playlist and fMP4 segments.
// The token in the path is what HA checks; we only relay tokens we handed out to logged-in users.
const hlsTokens = new Map();   // token -> expiry
route('POST', '/api/camera/:id/hls', { auth: 'user' }, async ({ res, params }) => {
  const id = params.id; if (!/^camera\.[\w]+$/.test(id)) return send(res, 400, { error: '无效的摄像头' });
  const r = await ha.call({ type: 'camera/stream', entity_id: id, format: 'hls' }, 20000);
  const m = /^\/api\/hls\/([\w-]+)\/(.+)$/.exec(r && r.url || '');
  if (!m) return send(res, 502, { error: 'HA 没有返回视频流地址' });
  const now = Date.now();
  for (const [t, exp] of hlsTokens) if (exp < now) hlsTokens.delete(t);
  hlsTokens.set(m[1], now + 6 * 3600e3);
  send(res, 200, { url: `api/hls/${m[1]}/${m[2]}` });
});
route('GET', '/api/hls/:token/(?<rest>[\\w./-]+)', { auth: 'user' }, async ({ req, res, params, u }) => {
  const exp = hlsTokens.get(params.token);
  if (!exp || exp < Date.now() || params.rest.includes('..')) return send(res, 404, { error: '视频流已失效，请重新打开' });
  const ac = new AbortController(); req.on('close', () => ac.abort());
  try {
    const r = await ha.rest(`/api/hls/${params.token}/${params.rest}${u.search}`, { signal: ac.signal });
    if (!r.ok) return send(res, r.status, { error: '视频流读取失败' });
    const h = { 'Content-Type': r.headers.get('content-type') || 'application/octet-stream', 'Cache-Control': 'no-store' };
    if (r.headers.get('content-length')) h['Content-Length'] = r.headers.get('content-length');
    res.writeHead(200, h);
    await pipeline(Readable.fromWeb(r.body), res).catch(() => {});
  } catch (e) { if (!res.headersSent) send(res, 502, { error: '视频流读取失败：' + e.message }); else res.end(); }
});

// AI assistant
route('POST', '/api/ai/chat', { auth: 'user' }, async ({ res, body, sess }) => {
  const msgs = Array.isArray(body.messages) ? body.messages.slice(-12) : [];
  try { send(res, 200, await ai.chat(msgs, sess.user.name)); }
  catch (e) { send(res, 200, { reply: '出错了：' + e.message, actions: [], error: true }); }
});

route('GET', '/api/events', { auth: 'user' }, ({ res, u }) => send(res, 200, events.recent(Math.min(500, Number(u.searchParams.get('n') || 100)))));

// MCP over HTTP
route('POST', '/api/v1/mcp', { auth: 'none', noCsrf: true, limit: 1024 * 1024 }, async ({ req, res, body, u }) => {
  const key = settings.get().mcp.key;
  const given = (req.headers.authorization || '').replace(/^Bearer\s+/i, '') || u.searchParams.get('key') || '';
  const ok = !!key && Buffer.byteLength(given) === Buffer.byteLength(key) && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(key));
  if (!ok) return send(res, 401, { jsonrpc: '2.0', id: null, error: { code: -32001, message: 'MCP 密钥不对' } });
  const r = await mcp.handle(body, 'MCP 客户端');
  if (!r) { res.writeHead(202); return res.end(); }
  send(res, 200, r);
});
route('GET', '/api/v1/mcp', { auth: 'none' }, ({ res }) => send(res, 405, { error: '请用 POST 发送 JSON-RPC 请求' }, { Allow: 'POST' }));

// 企业微信 callback
route('GET', '/api/wecom', { auth: 'none' }, ({ res, u }) => {
  try { const t = bots.wecomVerify(Object.fromEntries(u.searchParams)); res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end(t); }
  catch (e) { res.writeHead(403); res.end(e.message); }
});
route('POST', '/api/wecom', { auth: 'none', noCsrf: true, raw: true }, async ({ req, res, u }) => {
  const xml = (await readBody(req, 256 * 1024)).toString();
  try { bots.wecomMessage(Object.fromEntries(u.searchParams), xml); } catch (e) { log('企业微信回调：', e.message); }
  res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end('');
});

// ---------------- http server ----------------
const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  const u = new URL(req.url, 'http://local');
  if (!u.pathname.startsWith('/api/')) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'Method not allowed' });
    if (u.pathname === '/' || u.pathname === '/index.html') return servePage(req, res);
    if (u.pathname === '/favicon.ico') { res.writeHead(204); return res.end(); }
    if (u.pathname.startsWith('/vendor/')) return serveStatic(req, res, u.pathname.slice(8));
    return send(res, 404, { error: '页面不存在' });
  }
  let m;
  const r = routes.find(r => r.method === req.method && (m = u.pathname.match(r.re)));
  if (!r) return send(res, 404, { error: '接口不存在' });
  if (!['GET', 'HEAD'].includes(req.method) && !r.noCsrf && req.headers['x-deck'] !== '1') return send(res, 403, { error: '请求被拒绝' });
  const sess = auth.session(cookies(req).deck_sid);
  if (r.auth !== 'none' && !sess) return send(res, 401, { error: '登录已过期，请重新登录', code: 'login' });
  if (r.auth === 'admin' && sess.user.role !== 'admin') return send(res, 403, { error: '需要管理员权限' });
  try {
    let body = {};
    if (!r.raw && ['POST', 'PUT', 'DELETE'].includes(req.method)) {
      const buf = await readBody(req, r.limit || 2 * 1024 * 1024);
      if (buf.length) { try { body = JSON.parse(buf); } catch { return send(res, 400, { error: '请求格式不对' }); } }
    }
    await r.fn({ req, res, u, ip: clientIp(req), sess, body, params: m.groups || {} });
  } catch (e) {
    if (!res.headersSent) send(res, 400, { error: e.message });
  }
});

const wss = new WebSocketServer({ noServer: true, maxPayload: 32 * 1024 * 1024 });
server.on('upgrade', (req, sock, head) => {
  const u = new URL(req.url, 'http://local');
  const deny = code => { sock.write(`HTTP/1.1 ${code} Denied\r\n\r\n`); sock.destroy(); };
  if (u.pathname !== '/api/ws') return deny(404);
  const origin = req.headers.origin;
  if (origin) { try { if (new URL(origin).host !== req.headers.host) return deny(403); } catch { return deny(403); } }
  const sess = auth.session(cookies(req).deck_sid);
  if (!sess) return deny(401);
  wss.handleUpgrade(req, sock, head, ws => relay(ws, sess));
});

server.listen(PORT, () => {
  log(`寓控中枢 ${VERSION} 已启动：http://0.0.0.0:${server.address().port}  数据目录：${DATA}`);
  if (!auth.hasUsers()) log('首次使用：用浏览器打开上面的地址，创建管理员账号');
});
// a failed background task (HA, bots, push) must not take the whole server down
process.on('unhandledRejection', e => log('后台任务出错：', e?.stack || e));
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { log('正在退出'); server.close(); process.exit(0); });
