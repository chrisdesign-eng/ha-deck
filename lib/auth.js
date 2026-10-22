// Accounts, sessions and login protection (失败锁定，参考 Aura Guard).
import crypto from 'node:crypto';
import { readJSON, writeJSON, writeLater, log } from './store.js';

const SESSION_DAYS = 30;
const hash = (pw, salt) => crypto.scryptSync(String(pw), salt, 64).toString('hex');

export class Auth {
  constructor(settings, events) {
    this.settings = settings;
    this.events = events;
    this.users = readJSON('users.json', []);
    this.sessions = readJSON('sessions.json', {});
    this.guard = readJSON('guard.json', { fails: {}, blocked: {} });
    this.prune();
    setInterval(() => this.prune(), 3600e3).unref();
  }

  // ---------- users ----------
  hasUsers() { return this.users.length > 0; }
  list() { return this.users.map(({ id, name, role, created }) => ({ id, name, role, created })); }
  byId(id) { return this.users.find(u => u.id === id); }
  createUser(name, password, role = 'member') {
    name = String(name || '').trim();
    if (!/^[\p{L}\p{N}_.-]{1,32}$/u.test(name)) throw new Error('用户名只能包含文字、数字和 _ . -，最长 32 个字');
    if (String(password || '').length < 6) throw new Error('密码至少 6 位');
    if (this.users.some(u => u.name.toLowerCase() === name.toLowerCase())) throw new Error('这个用户名已经存在');
    const salt = crypto.randomBytes(16).toString('hex');
    const u = { id: crypto.randomUUID(), name, role: role === 'admin' ? 'admin' : 'member', salt, hash: hash(password, salt), created: Date.now() };
    this.users.push(u);
    writeJSON('users.json', this.users);
    return u;
  }
  verify(name, password) {
    if (typeof password !== 'string' && typeof password !== 'number') password = '';
    const u = this.users.find(u => u.name.toLowerCase() === String(name || '').trim().toLowerCase());
    const salt = u ? u.salt : 'x'.repeat(32);
    const h = Buffer.from(hash(password || '', salt), 'hex');
    const ok = u && crypto.timingSafeEqual(h, Buffer.from(u.hash, 'hex'));
    return ok ? u : null;
  }
  setPassword(id, password, keepSid = null) {
    const u = this.byId(id); if (!u) throw new Error('找不到这个用户');
    if (String(password || '').length < 6) throw new Error('密码至少 6 位');
    u.salt = crypto.randomBytes(16).toString('hex'); u.hash = hash(password, u.salt);
    writeJSON('users.json', this.users);
    // sign out that user's other sessions (the one changing the password stays signed in)
    for (const [sid, s] of Object.entries(this.sessions)) if (s.uid === id && sid !== keepSid) delete this.sessions[sid];
    writeJSON('sessions.json', this.sessions);
  }
  updateUser(id, { name, role }) {
    const u = this.byId(id); if (!u) throw new Error('找不到这个用户');
    if (role && role !== u.role) {
      if (u.role === 'admin' && this.users.filter(x => x.role === 'admin').length === 1) throw new Error('至少要保留一个管理员');
      u.role = role === 'admin' ? 'admin' : 'member';
    }
    if (name && name !== u.name) {
      name = String(name).trim();
      if (!/^[\p{L}\p{N}_.-]{1,32}$/u.test(name)) throw new Error('用户名只能包含文字、数字和 _ . -，最长 32 个字');
      if (this.users.some(x => x !== u && x.name.toLowerCase() === name.toLowerCase())) throw new Error('这个用户名已经存在');
      u.name = name;
    }
    writeJSON('users.json', this.users);
  }
  deleteUser(id) {
    const u = this.byId(id); if (!u) return;
    if (u.role === 'admin' && this.users.filter(x => x.role === 'admin').length === 1) throw new Error('至少要保留一个管理员');
    this.users = this.users.filter(x => x.id !== id);
    for (const [sid, s] of Object.entries(this.sessions)) if (s.uid === id) delete this.sessions[sid];
    writeJSON('users.json', this.users); writeJSON('sessions.json', this.sessions);
  }

  // ---------- sessions ----------
  login(user, ip, ua) {
    const sid = crypto.randomBytes(32).toString('base64url');
    this.sessions[sid] = { uid: user.id, created: Date.now(), last: Date.now(), ip, ua: String(ua || '').slice(0, 160) };
    writeJSON('sessions.json', this.sessions);
    return sid;
  }
  session(sid) {
    const s = sid && this.sessions[sid]; if (!s) return null;
    const u = this.byId(s.uid);
    if (!u || Date.now() - s.last > SESSION_DAYS * 864e5) { delete this.sessions[sid]; writeLater('sessions.json', () => this.sessions); return null; }
    if (Date.now() - s.last > 60e3) { s.last = Date.now(); writeLater('sessions.json', () => this.sessions, 10000); }
    return { sid, user: u };
  }
  logout(sid) { if (this.sessions[sid]) { delete this.sessions[sid]; writeJSON('sessions.json', this.sessions); } }
  prune() {
    const now = Date.now();
    for (const [sid, s] of Object.entries(this.sessions)) if (now - s.last > SESSION_DAYS * 864e5) delete this.sessions[sid];
    for (const [ip, until] of Object.entries(this.guard.blocked)) if (until < now) delete this.guard.blocked[ip];
    writeJSON('sessions.json', this.sessions); writeJSON('guard.json', this.guard);
  }

  // ---------- login protection ----------
  cfg() { return { maxFails: 3, windowMin: 60, blockHours: 24, whitelist: [], ...this.settings.get().guard }; }
  whitelisted(ip) { return (this.cfg().whitelist || []).some(w => w && (ip === w || (w.endsWith('.') || w.endsWith(':')) && ip.startsWith(w) || w.endsWith('*') && ip.startsWith(w.slice(0, -1)))); }
  blockedUntil(ip) {
    const u = this.guard.blocked[ip];
    if (u && u > Date.now()) return u;
    if (u) { delete this.guard.blocked[ip]; writeJSON('guard.json', this.guard); }
    return 0;
  }
  fail(ip, name) {
    if (this.whitelisted(ip)) return { left: Infinity };
    const c = this.cfg(), now = Date.now();
    const arr = (this.guard.fails[ip] || []).filter(t => t > now - c.windowMin * 60e3);
    arr.push(now); this.guard.fails[ip] = arr;
    let blocked = 0;
    if (arr.length >= c.maxFails) {
      blocked = now + c.blockHours * 3600e3;
      this.guard.blocked[ip] = blocked; delete this.guard.fails[ip];
      log(`登录保护：${ip} 连续 ${arr.length} 次密码错误，已封禁 ${c.blockHours} 小时`);
      this.events?.add('guard', '已封禁可疑 IP', `${ip} 在 ${c.windowMin} 分钟内输错 ${arr.length} 次密码（尝试的用户名：${name || '空'}），封禁 ${c.blockHours} 小时`);
    }
    writeJSON('guard.json', this.guard);
    return { left: Math.max(0, c.maxFails - arr.length), blocked };
  }
  success(ip) { if (this.guard.fails[ip]) { delete this.guard.fails[ip]; writeJSON('guard.json', this.guard); } }
  blockedList() { const now = Date.now(); return Object.entries(this.guard.blocked).filter(([, u]) => u > now).map(([ip, until]) => ({ ip, until })); }
  unblock(ip) { delete this.guard.blocked[ip]; delete this.guard.fails[ip]; writeJSON('guard.json', this.guard); }
}
