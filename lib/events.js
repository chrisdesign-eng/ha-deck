// Event log: alerts, AI actions, logins, guard blocks. Kept as a ring buffer on disk
// and pushed live to every open panel.
import { EventEmitter } from 'node:events';
import crypto from 'node:crypto';
import { readJSON, writeLater } from './store.js';

const MAX = 500;

export class EventLog extends EventEmitter {
  constructor() {
    super();
    this.items = readJSON('events.json', []);
  }
  add(kind, title, detail = '', extra = {}) {
    const ev = { id: crypto.randomBytes(6).toString('hex'), t: Date.now(), kind, title, detail, ...extra };
    this.items.push(ev);
    if (this.items.length > MAX) this.items.splice(0, this.items.length - MAX);
    writeLater('events.json', () => this.items, 3000);
    this.emit('event', ev);
    return ev;
  }
  recent(n = 100) { return this.items.slice(-n).reverse(); }
}
