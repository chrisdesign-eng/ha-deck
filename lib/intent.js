// Fast path (快速通道): common Chinese commands are matched locally and run immediately,
// without calling a language model. Anything ambiguous returns null and goes to the AI.
import { control, actionText, describe } from './tools.js';

const KEYWORDS = [
  ['灯带', 'light'], ['灯光', 'light'], ['台灯', 'light'], ['吊灯', 'light'], ['灯', 'light'],
  ['空调', 'climate'], ['暖气', 'climate'], ['地暖', 'climate'],
  ['窗帘', 'cover'], ['卷帘', 'cover'], ['百叶', 'cover'],
  ['电视', 'media_player'], ['音箱', 'media_player'], ['音响', 'media_player'],
  ['净化器', 'fan'], ['新风', 'fan'], ['风扇', 'fan'],
  ['插座', 'switch'], ['开关', 'switch'],
  ['门锁', 'lock'], ['热水器', 'water_heater'], ['扫地机', 'vacuum'], ['加湿器', 'humidifier']
];
const ALL_WORDS = /(所有的?|全部的?|全屋的?|家里的?|整个家的?)/;
const FILLER = /[，。！？,.!?\s]|请|麻烦|帮我|帮忙|给我|一下|吧|呢|啊|把|将/g;
const dom = id => id.split('.')[0];

function controllable(ha) {
  return [...ha.states.values()].filter(s => !ha.hiddenEntity(s.entity_id) && !['unavailable'].includes(s.state));
}

// Work out which entities a phrase like 「客厅的灯」「主卧空调」「所有窗帘」 refers to.
export function resolve(ha, phrase) {
  let t = phrase.replace(/的/g, '');
  const all = ALL_WORDS.test(t); t = t.replace(ALL_WORDS, '');
  const areas = [...ha.areas.values()].sort((a, b) => b.name.length - a.name.length);
  const area = areas.find(a => t.includes(a.name));
  const rest = area ? t.replace(area.name, '') : t;
  const pool = controllable(ha).filter(s => !area || ha.areaOf(s.entity_id) === area.area_id);
  // 1) a device name match wins (longest name first)
  const named = pool.map(s => {
    const full = ha.name(s), short = area && full.startsWith(area.name) ? full.slice(area.name.length) : full;
    return { s, full, short };
  }).filter(x => x.full.length > 1 && (t.includes(x.full) || (x.short.length > 1 && rest === x.short) || (x.short.length > 1 && rest.includes(x.short))))
    .sort((a, b) => b.full.length - a.full.length);
  if (named.length) return [named[0].s];
  // 2) a device type word, optionally limited to a room
  const kw = KEYWORDS.find(([w]) => rest.includes(w));
  if (kw && (area || all || !rest.replace(kw[0], ''))) {
    const list = pool.filter(s => dom(s.entity_id) === kw[1] || (kw[1] === 'fan' && dom(s.entity_id) === 'fan'));
    if (list.length && (area || all || list.length <= 3)) return list;
  }
  return null;
}

export function parse(ha, raw) {
  const text = String(raw || '').replace(FILLER, '');
  if (!text || text.length > 40) return null;
  let m;
  // scenes: 「回家模式」「执行观影」
  const scenes = [...ha.states.values()].filter(s => s.entity_id.startsWith('scene.'));
  const sceneName = text.replace(/^(执行|启动|开启|打开|切换到|进入|开始)/, '').replace(/(模式|场景)$/, '');
  const sc = scenes.find(s => ha.name(s) === sceneName || ha.name(s) === text);
  if (sc) return { kind: 'scene', entities: [sc] };
  // set a value: 「客厅空调调到24度」「卧室灯亮度调到30%」
  if ((m = text.match(/^(.+?)(?:亮度|温度|音量|风速|开合度)?(?:调到|调成|调至|设置成|设置为|设为|开到)(\d+(?:\.\d+)?)(度|%|％|档)?$/))) {
    const ents = resolve(ha, m[1]); if (!ents) return null;
    return { kind: 'set', entities: ents, value: Number(m[2]), unit: m[3] || '' };
  }
  // relative brightness
  if ((m = text.match(/^(.+?)(调亮|亮一点|亮一些|调暗|暗一点|暗一些)$/))) {
    const ents = resolve(ha, m[1]); if (!ents) return null;
    return { kind: 'dim', entities: ents.filter(s => dom(s.entity_id) === 'light'), delta: /亮/.test(m[2]) ? 20 : -20 };
  }
  // questions: 「客厅温度多少」「门锁锁了吗」
  if ((m = text.match(/^(.+?)(多少度|几度|温度多少|温度|湿度|什么状态|状态|开着吗|关了吗|锁了吗|开了吗)$/))) {
    const q = m[1];
    if (/温度|度/.test(m[2]) || /湿度/.test(m[2])) {
      const area = [...ha.areas.values()].find(a => q.includes(a.name));
      const dc = /湿度/.test(m[2]) ? 'humidity' : 'temperature';
      const s = [...ha.states.values()].find(s => s.entity_id.startsWith('sensor.') && s.attributes.device_class === dc && (!area || ha.areaOf(s.entity_id) === area.area_id));
      if (s) return { kind: 'ask', entities: [s] };
    }
    const ents = resolve(ha, q); if (!ents) return null;
    return { kind: 'ask', entities: ents };
  }
  // on / off: 「打开客厅灯」「客厅灯关掉」
  if ((m = text.match(/^(打开|开启|开)(.+)$/)) || (m = text.match(/^(.+?)(打开|开启|开开)$/))) {
    const phrase = /^(打开|开启|开)$/.test(m[1]) ? m[2] : m[1];
    const ents = resolve(ha, phrase); if (!ents) return null;
    return { kind: 'on', entities: ents };
  }
  if ((m = text.match(/^(关闭|关掉|关上|关)(.+)$/)) || (m = text.match(/^(.+?)(关闭|关掉|关上)$/))) {
    const phrase = /^(关闭|关掉|关上|关)$/.test(m[1]) ? m[2] : m[1];
    const ents = resolve(ha, phrase); if (!ents) return null;
    return { kind: 'off', entities: ents };
  }
  return null;
}

export async function fastPath(ctx, text) {
  const { ha } = ctx;
  if (!ha.connected) return null;
  const p = parse(ha, text);
  if (!p || !p.entities?.length) return null;
  const actions = []; ctx.actions = actions;
  const done = [], failed = [];
  const run = async (s, args) => {
    try { const r = await control(ctx, { entity_id: s.entity_id, ...args }); actions.push(r); done.push(ha.name(s)); }
    catch (e) { failed.push(`${ha.name(s)}：${e.message}`); }
  };
  if (p.kind === 'ask') {
    return { reply: p.entities.slice(0, 6).map(s => `${ha.name(s)}：${describe(ha, s)}`).join('\n'), actions: [] };
  }
  let verb = '';
  for (const s of p.entities) {
    const d = dom(s.entity_id);
    if (p.kind === 'scene') { await ha.callService('scene', 'turn_on', {}, s.entity_id); actions.push({ entity_id: s.entity_id, name: ha.name(s), action: 'turn_on' }); done.push(ha.name(s)); verb = '已执行场景'; continue; }
    // for locks 「打开」 means unlock and 「关上」 means lock
    if (p.kind === 'on') { await run(s, { action: d === 'lock' ? 'unlock' : 'turn_on' }); verb = '已打开'; }
    else if (p.kind === 'off') { await run(s, { action: d === 'lock' ? 'lock' : 'turn_off' }); verb = d === 'lock' ? '已锁上' : '已关闭'; }
    else if (p.kind === 'dim') {
      const cur = s.state === 'on' ? Math.round((s.attributes.brightness ?? 255) / 2.55) : 0;
      const v = Math.max(5, Math.min(100, cur + p.delta)); await run(s, { action: 'set_brightness', value: v }); verb = `亮度调到 ${v}%`;
    } else if (p.kind === 'set') {
      const action = d === 'climate' || d === 'water_heater' ? 'set_temperature' : d === 'light' ? 'set_brightness' : d === 'cover' ? 'set_position'
        : d === 'media_player' ? 'set_volume' : d === 'fan' ? 'set_fan_speed' : null;
      if (!action) { failed.push(`${ha.name(s)}：不能设置数值`); continue; }
      await run(s, { action, value: p.value }); verb = actionText(action, p.value + (action === 'set_temperature' ? '°C' : '%'));
    }
  }
  if (!done.length && !failed.length) return null;
  const reply = (done.length ? `${verb}：${done.join('、')}` : '') + (failed.length ? (done.length ? '\n' : '') + `没能完成：${failed.join('；')}` : '');
  return { reply, actions };
}
