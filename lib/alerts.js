// Security alert rules: watch HA state changes and push notifications.
const WHEN = { always: () => true, night: ha => ha.isNight(), away: ha => ha.isAway(), night_or_away: ha => ha.isNight() || ha.isAway() };
export const WHEN_TEXT = { always: '任何时候', night: '仅夜间', away: '仅全家离开时', night_or_away: '夜间或全家离开时' };
const STATE_TEXT = { door: ['打开了', '关上了'], window: ['打开了', '关上了'], opening: ['打开了', '关上了'], garage_door: ['打开了', '关上了'],
  motion: ['检测到有人', '无人'], occupancy: ['检测到有人', '无人'], presence: ['检测到有人', '无人'], moisture: ['检测到漏水', '恢复正常'],
  smoke: ['检测到烟雾', '恢复正常'], gas: ['检测到燃气泄漏', '恢复正常'], carbon_monoxide: ['检测到一氧化碳', '恢复正常'] };

export class Alerts {
  constructor(settings, ha, events, notifier) {
    this.settings = settings; this.ha = ha; this.events = events; this.notifier = notifier;
    this.timers = new Map(); this.last = new Map();
    ha.on('state', (id, n, o) => this.onState(id, n, o));
  }
  rules() { return this.settings.get().alerts.rules || []; }
  matches(rule, s) {
    const d = s.entity_id.split('.')[0], dc = s.attributes.device_class;
    if (rule.entities?.length) return rule.entities.includes(s.entity_id);
    if (rule.domains?.includes(d)) return true;
    if (rule.classes?.includes(dc) && ['binary_sensor', 'event'].includes(d)) return true;
    return false;
  }
  onState(id, n, o) {
    if (!this.settings.get().alerts.enabled || !n) return;
    if (['unavailable', 'unknown'].includes(n.state) || !o || ['unavailable', 'unknown'].includes(o.state)) return;
    const bell = this.settings.get().doorbell?.trigger;
    for (const rule of this.rules()) {
      if (!rule.enabled || !this.matches(rule, n)) continue;
      if (rule.id === 'doorbell' && id === bell) continue; // the doorbell module handles its own trigger
      const key = rule.id + '|' + id;
      const hit = rule.to === '*' ? n.state !== o.state : n.state === rule.to && o.state !== rule.to;
      const left = rule.to !== '*' && n.state !== rule.to;
      if (left && this.timers.has(key)) { clearTimeout(this.timers.get(key)); this.timers.delete(key); }
      if (!hit) continue;
      if (rule.forMin > 0) {
        clearTimeout(this.timers.get(key));
        this.timers.set(key, setTimeout(() => { this.timers.delete(key); const cur = this.ha.states.get(id); if (cur && cur.state === rule.to) this.fire(rule, cur); }, rule.forMin * 60e3));
      } else this.fire(rule, n);
    }
  }
  async fire(rule, s, force = false) {
    if (!force && !(WHEN[rule.when] || WHEN.always)(this.ha)) return;
    const key = rule.id + '|' + s.entity_id;
    if (!force && Date.now() - (this.last.get(key) || 0) < (rule.cooldownMin || 0) * 60e3) return;
    this.last.set(key, Date.now());
    const name = this.ha.name(s), area = this.ha.areaName(this.ha.areaOf(s.entity_id)), dc = s.attributes.device_class;
    let what = STATE_TEXT[dc]?.[0] || '状态变为 ' + s.state;
    if (s.entity_id.startsWith('lock.')) what = `已经 ${rule.forMin} 分钟没有上锁`;
    else if (rule.forMin > 0) what = `已经 ${rule.forMin} 分钟没有关`;
    if (rule.id === 'doorbell' || dc === 'doorbell') what = '有人按门铃';
    const ctx = this.ha.isAway() ? '（全家都不在家）' : this.ha.isNight() && rule.when !== 'always' ? '（夜间）' : '';
    const title = `寓控提醒：${rule.name}`;
    const body = `${area ? area + ' ' : ''}${name}${what}${ctx}`;
    const sent = await this.notifier.send({ title, body, level: rule.level, tag: key });
    const failed = sent.filter(r => !r.ok);
    this.events.add('alert', `${rule.name}：${area ? area + ' ' : ''}${name}`, body + (failed.length ? `\n推送失败：${failed.map(f => f.channel + ' ' + f.error).join('；')}` : ''),
      { entity: s.entity_id, level: rule.level, doorbell: rule.id === 'doorbell' || dc === 'doorbell' });
  }
}
