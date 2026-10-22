// Earthquake early warning (地震预警).
// Sources: Wolfx (四川 / 福建 / 重庆 / 中国地震台网 预警) over WebSocket, plus optional USGS global reports.
// Estimated local intensity and S-wave arrival are computed from the home coordinates.
import WebSocket from 'ws';
import { log } from './store.js';

const WS_BASE = process.env.EEW_WS_BASE || 'wss://ws-api.wolfx.jp/';
const HTTP_BASE = process.env.EEW_HTTP_BASE || 'https://api.wolfx.jp/';
const USGS = process.env.EEW_USGS_URL || 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_hour.geojson';
export const SOURCES = { sc_eew: '四川地震局', fj_eew: '福建地震局', cq_eew: '重庆地震局', cenc_eew: '中国地震台网', usgs: 'USGS' };
const S_WAVE = 3.5; // km/s

const rad = d => d * Math.PI / 180;
export function distanceKm(a, b, c, d) {
  const h = Math.sin(rad(c - a) / 2) ** 2 + Math.cos(rad(a)) * Math.cos(rad(c)) * Math.sin(rad(d - b) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}
// Empirical attenuation used by Chinese EEW receivers; an estimate, not an official value.
export function intensity(mag, hypoKm) { return Math.max(0, 0.92 + 1.63 * mag - 3.49 * Math.log10(Math.max(1, hypoKm))); }
const cst = s => { const t = Date.parse(String(s).replace(' ', 'T') + '+08:00'); return Number.isFinite(t) ? t : Date.now(); };

export class EEW {
  constructor(settings, ha, events, notifier, broadcast) {
    this.settings = settings; this.ha = ha; this.events = events; this.notifier = notifier; this.broadcast = broadcast;
    this.sockets = new Map(); this.status = {}; this.seen = new Map(); this.lastFiltered = null; this.active = new Map(); this.usgsT = null;
    settings.on('change', k => { if (k.includes('eew')) this.start(); });
  }
  cfg() { return this.settings.get().eew; }
  home() {
    const c = this.cfg();
    if (Number.isFinite(+c.lat) && Number.isFinite(+c.lon) && c.lat !== '' && c.lon !== '') return { lat: +c.lat, lon: +c.lon, from: 'settings' };
    if (this.ha.config?.latitude != null) return { lat: this.ha.config.latitude, lon: this.ha.config.longitude, from: 'ha' };
    return null;
  }
  start() {
    for (const ws of this.sockets.values()) { clearInterval(ws._hb); ws.removeAllListeners(); ws.on('error', () => {}); try { ws.terminate(); } catch {} }
    this.sockets.clear(); clearInterval(this.usgsT); this.status = {};
    const c = this.cfg(); if (!c.enabled) return;
    for (const [k, on] of Object.entries(c.sources || {})) {
      if (!on) continue;
      if (k === 'usgs') { this.status.usgs = { state: '轮询中', last: 0 }; this.pollUsgs(); this.usgsT = setInterval(() => this.pollUsgs(), 60e3); continue; }
      this.connect(k, 0);
    }
  }
  connect(k, retry) {
    if (!this.cfg().enabled || !this.cfg().sources?.[k]) return;
    const ws = new WebSocket(WS_BASE + k, { handshakeTimeout: 10000 });
    this.sockets.set(k, ws); this.status[k] = { state: '连接中', last: this.status[k]?.last || 0 };
    let alive = Date.now();
    const hb = ws._hb = setInterval(() => { if (Date.now() - alive > 90e3) ws.terminate(); else if (ws.readyState === 1) ws.send('ping'); }, 30e3);
    ws.on('open', () => { this.status[k].state = '已连接'; retry = 0; });
    ws.on('message', d => {
      alive = Date.now(); this.status[k].state = '已连接';
      let m; try { m = JSON.parse(d); } catch { return; }
      if (!m || ['heartbeat', 'pong'].includes(m.type)) return;
      this.status[k].last = Date.now();
      this.handle(k, m);
    });
    ws.on('error', e => { this.status[k].state = '连接失败：' + (e.code || e.message); });
    ws.on('close', () => { clearInterval(hb); if (this.sockets.get(k) !== ws) return; if (!String(this.status[k].state).startsWith('连接失败')) this.status[k].state = '已断开，正在重连'; setTimeout(() => this.connect(k, retry + 1), Math.min(60e3, 3000 * 2 ** retry)); });
  }
  normalize(src, m) {
    const mag = Number(m.Magunitude ?? m.Magnitude ?? m.magnitude);
    const lat = Number(m.Latitude ?? m.latitude), lon = Number(m.Longitude ?? m.longitude);
    if (!Number.isFinite(mag) || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    return { src, srcName: SOURCES[src] || src, id: String(m.EventID || m.ID || `${lat},${lon},${m.OriginTime}`), report: Number(m.ReportNum || 1), final: !!m.isFinal,
      place: m.HypoCenter || m.location || '未知地点', mag, lat, lon, depth: Number(m.Depth ?? m.depth ?? 10) || 10, origin: cst(m.OriginTime || m.time) };
  }
  evaluate(q, home = this.home()) {
    if (!home) return { ...q, distance: null, intensity: null, reason: 'no_home' };
    const epi = distanceKm(home.lat, home.lon, q.lat, q.lon), hypo = Math.hypot(epi, q.depth);
    const I = intensity(q.mag, hypo), arrive = q.origin + hypo / S_WAVE * 1000;
    const c = this.cfg();
    const reason = q.mag < c.minMag ? 'magnitude_below_min' : epi > c.maxDist ? 'distance_exceeds_max' : I < c.minIntensity ? 'intensity_below_min' : null;
    return { ...q, distance: Math.round(epi), intensity: Math.round(I * 10) / 10, arrive, reason };
  }
  handle(src, raw) {
    const q = this.normalize(src, raw); if (!q) return;
    if (Date.now() - q.origin > 10 * 60e3) return; // stale replay
    const e = this.evaluate(q);
    if (e.reason) { this.lastFiltered = { ...e, t: Date.now() }; return; }
    const key = src + ':' + e.id, prev = this.seen.get(key);
    if (prev && prev >= e.report) return;
    this.seen.set(key, e.report);
    if (this.seen.size > 500) this.seen.delete(this.seen.keys().next().value);
    this.fire(e, !prev);
  }
  async fire(e, first, test = false) {
    this.broadcast({ type: 'deck_eew', eew: { ...e, test, tts: this.cfg().tts } });
    if (!first) return;
    const secs = Math.round((e.arrive - Date.now()) / 1000);
    const title = `${test ? '【测试】' : ''}地震预警：${e.place} ${e.mag.toFixed(1)} 级`;
    const body = `距离你家约 ${e.distance} 公里，预估本地烈度 ${e.intensity} 度，${secs > 0 ? `横波约 ${secs} 秒后到达` : '横波已到达'}。来源：${e.srcName}${test ? '（这是测试消息）' : ''}`;
    this.events.add('eew', title, body, { level: 'critical' });
    if (this.cfg().push && !test) this.notifier.send({ title, body, level: 'critical', tag: 'eew-' + e.id }).catch(() => {});
    log(title, body);
  }
  test(seconds = 30) {
    const home = this.home() || { lat: 30.66, lon: 104.06 };
    const dist = seconds * S_WAVE * 0.98;
    const lat = home.lat + dist / 111;
    // origin chosen so the S-wave arrives `seconds` after the warning shows (3 s from now)
    const origin = Date.now() + 3000 + seconds * 1000 - Math.hypot(dist, 10) / S_WAVE * 1000;
    const q = { src: 'test', srcName: '模拟测试', id: 'test-' + Date.now(), report: 1, place: '模拟震中（测试）', mag: 5.6, lat, lon: home.lon, depth: 10, origin };
    const e = this.evaluate(q, home);
    setTimeout(() => this.fire({ ...e, reason: null }, true, true), 3000);
    return e;
  }
  async pollUsgs() {
    try {
      const r = await fetch(USGS, { signal: AbortSignal.timeout(20000) });
      const d = await r.json(); this.status.usgs = { state: '正常', last: Date.now() };
      for (const f of d.features || []) {
        const p = f.properties, [lon, lat, depth] = f.geometry.coordinates;
        this.handle('usgs', { EventID: f.id, location: p.place, magnitude: p.mag, latitude: lat, longitude: lon, depth, time: new Date(p.time + 8 * 3600e3).toISOString().slice(0, 19).replace('T', ' '), ReportNum: p.updated });
      }
    } catch (e) { this.status.usgs = { state: '获取失败：' + e.message, last: this.status.usgs?.last || 0 }; }
  }
  async recent() {
    const home = this.home(), out = [];
    try {
      const r = await fetch(HTTP_BASE + 'cenc_eqlist.json', { signal: AbortSignal.timeout(15000) });
      const d = await r.json();
      for (const [k, v] of Object.entries(d)) {
        if (!/^No\d+$/.test(k)) continue;
        const q = { src: 'cenc', srcName: v.type === 'reviewed' ? '台网正式测定' : '台网自动测定', id: k, place: v.location, mag: +v.magnitude, lat: +v.latitude, lon: +v.longitude, depth: +v.depth || 10, origin: cst(v.time) };
        const e = home ? this.evaluate(q, home) : q; out.push(e);
      }
    } catch (e) { return { error: '获取中国地震台网数据失败：' + e.message, list: [] }; }
    return { list: out.sort((a, b) => b.origin - a.origin).slice(0, 20), home };
  }
  state() { return { home: this.home(), status: this.status, lastFiltered: this.lastFiltered, sources: SOURCES }; }
}
