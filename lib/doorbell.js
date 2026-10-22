// Doorbell: when the trigger entity fires, grab a camera snapshot, keep it on disk,
// pop up live video on every open panel and push a notification.
import fs from 'node:fs';
import path from 'node:path';
import { DATA, log } from './store.js';

const DIR = path.join(DATA, 'snapshots');
const KEEP = 200;
fs.mkdirSync(DIR, { recursive: true });

export class Doorbell {
  constructor(settings, ha, events, notifier, broadcast) {
    this.settings = settings; this.ha = ha; this.events = events; this.notifier = notifier; this.broadcast = broadcast; this.last = 0;
    ha.on('state', (id, n, o) => this.onState(id, n, o));
  }
  cfg() { return this.settings.get().doorbell; }
  triggered(id, n, o) {
    const c = this.cfg(); if (!c.trigger || id !== c.trigger || !n || !o) return false;
    if (['unavailable', 'unknown'].includes(n.state) || ['unavailable', 'unknown'].includes(o.state)) return false;
    const d = id.split('.')[0];
    if (['event', 'button', 'input_button'].includes(d)) return n.state !== o.state;
    return n.state === 'on' && o.state !== 'on';
  }
  onState(id, n, o) { if (this.triggered(id, n, o)) this.ring(false).catch(e => log('门铃处理失败', e.message)); }
  async snapshot() {
    const cam = this.cfg().camera; if (!cam) return null;
    try {
      const r = await this.ha.rest(`/api/camera_proxy/${cam}`, { signal: AbortSignal.timeout(8000) });
      if (!r.ok) return null;
      const name = new Date().toISOString().replace(/[:.]/g, '-') + '.jpg';
      fs.writeFileSync(path.join(DIR, name), Buffer.from(await r.arrayBuffer()));
      const files = fs.readdirSync(DIR).filter(f => f.endsWith('.jpg')).sort();
      for (const f of files.slice(0, Math.max(0, files.length - KEEP))) fs.unlinkSync(path.join(DIR, f));
      return name;
    } catch { return null; }
  }
  async ring(test) {
    if (!test && Date.now() - this.last < 8000) return; // debounce repeated presses
    this.last = Date.now();
    const c = this.cfg(), snap = c.snapshot ? await this.snapshot() : null;
    this.broadcast({ type: 'deck_doorbell', camera: c.camera || null, lock: c.lock || null, snapshot: snap, test: !!test, t: Date.now() });
    this.events.add('doorbell', test ? '门铃测试' : '有人按门铃', snap ? '已保存抓拍照片' : (c.camera ? '没能抓拍照片' : '没有设置摄像头'), { snapshot: snap });
    if (!test && this.settings.get().alerts.enabled) this.notifier.send({ title: '寓控提醒：有人按门铃', body: c.camera ? '打开寓控面板可以查看门口画面' : '门口有访客', level: 'timeSensitive', tag: 'doorbell' }).catch(() => {});
  }
  list(n = 60) { return fs.readdirSync(DIR).filter(f => f.endsWith('.jpg')).sort().reverse().slice(0, n).map(f => ({ file: f, t: Date.parse(f.slice(0, 19).replace(/-(\d\d)-(\d\d)$/, ':$1:$2').replace(/T(\d\d)-/, 'T$1:') + 'Z') || 0 })); }
  remove(name) { const f = this.file(name); if (!f) return false; fs.unlinkSync(f); return true; }
  file(name) { const f = path.join(DIR, path.basename(name)); return fs.existsSync(f) ? f : null; }
}
