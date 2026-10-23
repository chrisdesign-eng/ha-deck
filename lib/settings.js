// Server settings (settings.json). Secrets never leave the server in clear text:
// the API returns "__SET__" in their place, and writing "__SET__" back keeps the stored value.
import { EventEmitter } from 'node:events';
import crypto from 'node:crypto';
import { readJSON, writeJSON, deepMerge } from './store.js';

export const MASK = '__SET__';
const SECRET_PATHS = [
  'ha.token', 'ai.apiKey', 'bots.telegram.token', 'bots.wecom.secret', 'bots.wecom.aesKey',
  'bots.wecom.token', 'update.token', 'alerts.channels.pushplus.token', 'alerts.channels.bark.url', 'alerts.channels.wecom.webhook'
];

export const DEFAULT_RULES = [
  { id: 'door', name: '门窗打开', enabled: true, classes: ['door', 'window', 'opening', 'garage_door'], to: 'on', when: 'night_or_away', forMin: 0, cooldownMin: 5, level: 'timeSensitive' },
  { id: 'door_long', name: '门窗长时间未关', enabled: true, classes: ['door', 'window', 'garage_door'], to: 'on', when: 'always', forMin: 15, cooldownMin: 60, level: 'active' },
  { id: 'motion', name: '离家时有人移动', enabled: true, classes: ['motion', 'occupancy', 'presence'], to: 'on', when: 'away', forMin: 0, cooldownMin: 10, level: 'timeSensitive' },
  { id: 'leak', name: '漏水', enabled: true, classes: ['moisture'], to: 'on', when: 'always', forMin: 0, cooldownMin: 10, level: 'critical' },
  { id: 'smoke', name: '烟雾或燃气', enabled: true, classes: ['smoke', 'gas', 'carbon_monoxide'], to: 'on', when: 'always', forMin: 0, cooldownMin: 5, level: 'critical' },
  { id: 'lock', name: '门锁长时间未锁', enabled: true, domains: ['lock'], to: 'unlocked', when: 'always', forMin: 10, cooldownMin: 60, level: 'active' },
  { id: 'doorbell', name: '门铃', enabled: true, classes: ['doorbell'], domains: [], to: '*', when: 'always', forMin: 0, cooldownMin: 1, level: 'timeSensitive' }
];

const DEFAULTS = {
  ha: { url: '', token: '', insecure: false },
  ai: { provider: 'openai', baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat', apiKey: '', allowLocks: false, useProxy: false, extraPrompt: '' },
  mcp: { key: '', xiaozhiUrl: '' },
  eew: { enabled: false, lat: '', lon: '', minMag: 3, maxDist: 500, minIntensity: 2, tts: true, push: true, sources: { sc_eew: true, cenc_eew: true, fj_eew: false, cq_eew: false, usgs: false } },
  doorbell: { trigger: '', lock: '', camera: '', snapshot: true },
  update: { repo: '', token: '' },
  guard: { maxFails: 3, windowMin: 60, blockHours: 24, whitelist: [] },
  net: { proxy: '' },
  bots: {
    telegram: { enabled: false, token: '', chatIds: [], useProxy: true },
    wecom: { enabled: false, corpId: '', agentId: '', secret: '', token: '', aesKey: '', users: '' }
  },
  alerts: {
    enabled: true,
    channels: {
      ha: { enabled: false, services: '' },
      bark: { enabled: false, url: '' },
      pushplus: { enabled: false, token: '' },
      ntfy: { enabled: false, url: '' },
      telegram: { enabled: false },
      wecom: { enabled: false, webhook: '' }
    },
    rules: DEFAULT_RULES
  }
};

const getPath = (o, p) => p.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
const setPath = (o, p, v) => { const ks = p.split('.'); const last = ks.pop(); const t = ks.reduce((a, k) => (a[k] ||= {}), o); t[last] = v; };

export class Settings extends EventEmitter {
  constructor() {
    super();
    this.data = deepMerge(structuredClone(DEFAULTS), readJSON('settings.json', {}));
    // first run: allow HA connection from environment variables
    if (!this.data.ha.url && process.env.HA_URL) this.data.ha.url = process.env.HA_URL.replace(/\/$/, '');
    if (!this.data.ha.token && process.env.HA_TOKEN) this.data.ha.token = process.env.HA_TOKEN;
    if (!this.data.mcp.key) this.data.mcp.key = crypto.randomBytes(18).toString('base64url');
    if (!Array.isArray(this.data.alerts.rules) || !this.data.alerts.rules.length) this.data.alerts.rules = structuredClone(DEFAULT_RULES);
    this.save();
  }
  get() { return this.data; }
  save() { writeJSON('settings.json', this.data); }
  masked() {
    const c = structuredClone(this.data);
    for (const p of SECRET_PATHS) if (getPath(c, p)) setPath(c, p, MASK);
    return c;
  }
  update(patch) {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('设置格式不对');
    const before = structuredClone(this.data);
    for (const p of SECRET_PATHS) if (getPath(patch, p) === MASK) setPath(patch, p, getPath(this.data, p));
    if (patch?.ha?.url) patch.ha.url = String(patch.ha.url).trim().replace(/\/$/, '');
    if (patch?.alerts?.rules) this.data.alerts.rules = []; // rules replace, not merge
    if (patch?.guard?.whitelist) this.data.guard.whitelist = [];
    for (const k of ['lat', 'lon', 'minMag', 'maxDist', 'minIntensity']) if (patch?.eew?.[k] != null && patch.eew[k] !== '') patch.eew[k] = Number(patch.eew[k]);
    if (patch?.bots?.telegram?.chatIds) this.data.bots.telegram.chatIds = [];
    this.data = deepMerge(this.data, patch);
    if (!this.data.mcp.key) this.data.mcp.key = crypto.randomBytes(18).toString('base64url');   // never leave MCP open
    this.save();
    const changed = Object.keys(patch || {}).filter(k => JSON.stringify(before[k]) !== JSON.stringify(this.data[k]));
    if (changed.length) this.emit('change', changed);
    return changed;
  }
}
