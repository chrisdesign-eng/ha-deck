// JSON files in the data directory, written atomically with a .bak copy.
// A corrupted file is repaired from its backup on read (配置自愈).
import fs from 'node:fs';
import path from 'node:path';

export const DATA = path.resolve(process.env.DATA_DIR || './data');
fs.mkdirSync(DATA, { recursive: true });

export function log(...a) {
  const t = new Date().toLocaleString('zh-CN', { hour12: false });
  console.log(`[${t}]`, ...a);
}

export function readJSON(name, def) {
  const f = path.join(DATA, name);
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return structuredClone(def);
    log(`配置文件 ${name} 损坏（${e.message}），尝试从备份恢复`);
    try {
      const b = JSON.parse(fs.readFileSync(f + '.bak', 'utf8'));
      fs.renameSync(f, `${f}.broken-${Date.now()}`);
      writeJSON(name, b);
      log(`已从备份恢复 ${name}`);
      return b;
    } catch {
      try { fs.renameSync(f, `${f}.broken-${Date.now()}`); } catch {}
      log(`${name} 没有可用的备份，已重置为默认值`);
      return structuredClone(def);
    }
  }
}

export function writeJSON(name, obj) {
  const f = path.join(DATA, name), tmp = `${f}.tmp`;
  const text = JSON.stringify(obj, null, 2);
  fs.writeFileSync(tmp, text, { mode: 0o600 });
  fs.renameSync(tmp, f);
  // .bak always holds the last good write, so a damaged file can be restored
  try { fs.writeFileSync(f + '.bak', text, { mode: 0o600 }); } catch {}
}

// debounce writes for files that change often (sessions, events)
const timers = new Map();
export function writeLater(name, getObj, ms = 2000) {
  clearTimeout(timers.get(name));
  timers.set(name, setTimeout(() => { timers.delete(name); writeJSON(name, getObj()); }, ms));
}

export function deepMerge(base, patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return patch === undefined ? base : patch;
  const out = Array.isArray(base) || typeof base !== 'object' || !base ? {} : { ...base };
  for (const [k, v] of Object.entries(patch)) {
    out[k] = v && typeof v === 'object' && !Array.isArray(v) ? deepMerge(out[k], v) : v;
  }
  return out;
}
