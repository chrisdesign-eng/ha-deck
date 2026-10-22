// The server's own long-lived connection to Home Assistant. Used by the AI assistant,
// MCP, bots and alert rules. Browsers get their own relayed connection (see server.js).
import { EventEmitter } from 'node:events';
import WebSocket from 'ws';
import { Agent, fetch } from 'undici';   // same undici for fetch and its dispatcher

const insecureAgent = new Agent({ connect: { rejectUnauthorized: false } });
import { log } from './store.js';

export function haWsUrl(url) {
  const u = new URL(url);
  return (u.protocol === 'https:' ? 'wss:' : 'ws:') + '//' + u.host + u.pathname.replace(/\/$/, '') + '/api/websocket';
}

// Try a URL + token once; used by the setup page and the "test connection" button.
export function testHA(url, token, insecure) {
  return new Promise(resolve => {
    let ws, done = false;
    const finish = r => { if (done) return; done = true; try { ws.close(); } catch {} resolve(r); };
    try { ws = new WebSocket(haWsUrl(url), { rejectUnauthorized: !insecure, handshakeTimeout: 8000 }); }
    catch (e) { return finish({ ok: false, message: '地址格式不对：' + e.message }); }
    const t = setTimeout(() => finish({ ok: false, message: '连接超时，检查地址、端口和网络' }), 10000);
    ws.on('message', d => {
      let m; try { m = JSON.parse(d); } catch { return finish({ ok: false, message: '这个地址不是 Home Assistant' }); }
      if (m.type === 'auth_required') ws.send(JSON.stringify({ type: 'auth', access_token: token }));
      else if (m.type === 'auth_ok') { clearTimeout(t); finish({ ok: true, version: m.ha_version }); }
      else if (m.type === 'auth_invalid') { clearTimeout(t); finish({ ok: false, message: '令牌无效或已过期' }); }
    });
    ws.on('error', e => { clearTimeout(t); finish({ ok: false, message: '无法连接：' + (e.code || e.message) }); });
  });
}

export class HAClient extends EventEmitter {
  constructor(settings) {
    super();
    this.settings = settings;
    this.ws = null; this.id = 1; this.pending = new Map();
    this.states = new Map(); this.areas = new Map(); this.floors = []; this.entReg = new Map(); this.devArea = new Map();
    this.connected = false; this.error = '未配置 Home Assistant'; this.version = ''; this.retry = 0; this.timer = null;
    settings.on('change', keys => { if (keys.includes('ha')) this.restart(); });
  }
  get cfg() { return this.settings.get().ha; }
  start() {
    clearTimeout(this.timer);
    if (!this.cfg.url || !this.cfg.token) { this.error = '未配置 Home Assistant'; return; }
    let ws;
    try { ws = new WebSocket(haWsUrl(this.cfg.url), { rejectUnauthorized: !this.cfg.insecure, handshakeTimeout: 10000 }); }
    catch (e) { this.error = '地址格式不对'; return; }
    this.ws = ws;
    ws.on('message', d => { let m; try { m = JSON.parse(d); } catch { return; } if (this.ws === ws) this.onMessage(m).catch(e => log('处理 HA 消息出错', e.message)); });
    ws.on('error', e => { this.error = '无法连接：' + (e.code || e.message); });
    ws.on('close', () => {
      if (this.ws !== ws) return;
      const was = this.connected; this.connected = false;
      for (const p of this.pending.values()) p.reject(new Error('与 HA 的连接断开了'));
      this.pending.clear();
      if (was) { log('与 Home Assistant 的连接断开，准备重连'); this.emit('down'); }
      const wait = this.error.includes('令牌') ? 300e3 : Math.min(60e3, 1000 * 2 ** this.retry++);
      this.timer = setTimeout(() => this.start(), wait);
    });
  }
  restart() { const ws = this.ws; this.ws = null; try { ws && ws.close(); } catch {} this.connected = false; this.retry = 0; this.start(); }
  async onMessage(m) {
    if (m.type === 'auth_required') this.ws.send(JSON.stringify({ type: 'auth', access_token: this.cfg.token }));
    else if (m.type === 'auth_invalid') { this.error = 'HA 令牌无效或已过期'; log(this.error); this.ws.close(); }
    else if (m.type === 'auth_ok') {
      this.version = m.ha_version; this.error = '';
      try { await this.load(); this.connected = true; this.retry = 0; log(`已连接 Home Assistant ${m.ha_version}，${this.states.size} 个实体`); this.emit('ready'); }
      catch (e) { this.error = '读取设备失败：' + e.message; this.ws.close(); }
    }
    else if (m.type === 'result') {
      const p = this.pending.get(m.id); if (!p) return; this.pending.delete(m.id);
      m.success ? p.resolve(m.result) : p.reject(new Error(m.error?.message || '未知错误'));
    }
    else if (m.type === 'event') {
      const ev = m.event;
      if (ev.event_type === 'state_changed') {
        const { entity_id, new_state, old_state } = ev.data;
        if (new_state) this.states.set(entity_id, new_state); else this.states.delete(entity_id);
        this.emit('state', entity_id, new_state, old_state);
      } else if (/registry_updated$/.test(ev.event_type)) {
        clearTimeout(this.regT); this.regT = setTimeout(() => this.loadRegistry().catch(() => {}), 2000);
      }
    }
  }
  async load() {
    const states = await this.call({ type: 'get_states' });
    this.states = new Map(states.map(s => [s.entity_id, s]));
    this.config = await this.call({ type: 'get_config' }).catch(() => null);
    await this.loadRegistry();
    await this.call({ type: 'subscribe_events', event_type: 'state_changed' });
    for (const t of ['area_registry_updated', 'entity_registry_updated', 'device_registry_updated'])
      await this.call({ type: 'subscribe_events', event_type: t }).catch(() => {});
  }
  async loadRegistry() {
    const [areas, ents, devs, floors] = await Promise.all([
      this.call({ type: 'config/area_registry/list' }).catch(() => []),
      this.call({ type: 'config/entity_registry/list' }).catch(() => []),
      this.call({ type: 'config/device_registry/list' }).catch(() => []),
      this.call({ type: 'config/floor_registry/list' }).catch(() => [])
    ]);
    this.areas = new Map(areas.map(a => [a.area_id, a]));
    this.entReg = new Map(ents.map(e => [e.entity_id, e]));
    this.devArea = new Map(devs.map(d => [d.id, d.area_id]));
    this.floors = floors;
  }
  call(msg, timeout = 20000) {
    return new Promise((resolve, reject) => {
      if (!this.ws || this.ws.readyState !== 1) return reject(new Error('还没有连上 Home Assistant'));
      const id = this.id++;
      const t = setTimeout(() => { this.pending.delete(id); reject(new Error('HA 响应超时')); }, timeout);
      this.pending.set(id, { resolve: v => { clearTimeout(t); resolve(v); }, reject: e => { clearTimeout(t); reject(e); } });
      this.ws.send(JSON.stringify({ id, ...msg }));
    });
  }
  callService(domain, service, data = {}, entity_id) {
    return this.call({ type: 'call_service', domain, service, service_data: data, ...(entity_id ? { target: { entity_id } } : {}) });
  }
  areaOf(id) { const r = this.entReg.get(id); return r ? (r.area_id || this.devArea.get(r.device_id) || null) : null; }
  areaName(aid) { return aid ? this.areas.get(aid)?.name || aid : ''; }
  hiddenEntity(id) { const r = this.entReg.get(id); return !!(r && (r.hidden_by || r.disabled_by || r.entity_category)); }
  name(s) { return s?.attributes?.friendly_name || s?.entity_id || ''; }
  // REST helper (camera snapshots, history fallbacks)
  rest(path, opts = {}) {
    return fetch(this.cfg.url + path, { ...opts, ...(this.cfg.insecure ? { dispatcher: insecureAgent } : {}), headers: { Authorization: 'Bearer ' + this.cfg.token, ...(opts.headers || {}) } });
  }
  isNight() { const s = this.states.get('sun.sun'); if (s) return s.state === 'below_horizon'; const h = new Date().getHours(); return h < 6 || h >= 19; }
  isAway() {
    const ps = [...this.states.values()].filter(s => s.entity_id.startsWith('person.'));
    return ps.length > 0 && ps.every(p => p.state !== 'home');
  }
}
