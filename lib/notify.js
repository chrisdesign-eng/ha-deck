// Push channels for security alerts.
import { jsonOrThrow } from './net.js';

export const CHANNEL_NAMES = { ha: 'HA 手机 App', bark: 'Bark', pushplus: 'PushPlus（微信）', ntfy: 'ntfy', telegram: 'Telegram', wecom: '企业微信群机器人' };

export class Notifier {
  constructor(settings, ha, fetchX, bots) { this.settings = settings; this.ha = ha; this.fetch = fetchX; this.bots = bots; }

  async send(msg, only) {
    const ch = this.settings.get().alerts.channels, out = [];
    for (const [k, c] of Object.entries(ch)) {
      if (only ? k !== only : !c.enabled) continue;
      try { await this[k](c, msg); out.push({ channel: k, ok: true }); }
      catch (e) { out.push({ channel: k, ok: false, error: e.message }); }
    }
    return out;
  }

  // HA Companion App: notify.mobile_app_xxx; iOS time-sensitive / critical levels
  async ha(c, { title, body, level, tag }) {
    const services = String(c.services || '').split(/[,，\s]+/).filter(Boolean);
    if (!services.length) throw new Error('没有填写通知服务，例如 notify.mobile_app_iphone');
    const push = level === 'critical' ? { sound: { name: 'default', critical: 1, volume: 1 }, 'interruption-level': 'critical' } : { 'interruption-level': level === 'timeSensitive' ? 'time-sensitive' : 'active' };
    for (const s of services) {
      const [domain, service] = s.includes('.') ? s.split('.') : ['notify', s];
      await this.ha.callService(domain, service, { title, message: body, data: { push, tag, ttl: 0, priority: 'high', channel: '寓控提醒' } });
    }
  }
  async bark(c, { title, body, level }) {
    if (!c.url) throw new Error('没有填写 Bark 地址');
    const u = c.url.replace(/\/$/, '');
    const res = await this.fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ title, body, group: '寓控', level: level === 'critical' ? 'critical' : level === 'timeSensitive' ? 'timeSensitive' : 'active', sound: level === 'critical' ? 'alarm' : undefined }) });
    const d = await jsonOrThrow(res, 'Bark');
    if (d.code && d.code !== 200) throw new Error(d.message || 'Bark 推送失败');
  }
  async pushplus(c, { title, body }) {
    if (!c.token) throw new Error('没有填写 PushPlus token');
    const res = await this.fetch('https://www.pushplus.plus/send', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: c.token, title, content: body, template: 'txt' }) });
    const d = await jsonOrThrow(res, 'PushPlus'); if (d.code !== 200) throw new Error(d.msg || 'PushPlus 推送失败');
  }
  async ntfy(c, { title, body, level }) {
    if (!c.url) throw new Error('没有填写 ntfy 地址');
    // HTTP headers must be ASCII, so the (Chinese) title goes in the query string, which ntfy also accepts
    const u = new URL(c.url); u.searchParams.set('title', title);
    const res = await this.fetch(u.href, { method: 'POST', headers: { Priority: level === 'critical' ? '5' : level === 'timeSensitive' ? '4' : '3', Tags: 'house' }, body });
    await jsonOrThrow(res, 'ntfy');
  }
  async telegram(c, { title, body }) {
    await this.bots.telegramBroadcast(`🔔 ${title}\n${body}`);
  }
  async wecom(c, { title, body }) {
    if (!c.webhook) throw new Error('没有填写企业微信群机器人 Webhook 地址');
    const res = await this.fetch(c.webhook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ msgtype: 'text', text: { content: `${title}\n${body}` } }) });
    const d = await jsonOrThrow(res, '企业微信'); if (d.errcode) throw new Error(d.errmsg);
  }
}
