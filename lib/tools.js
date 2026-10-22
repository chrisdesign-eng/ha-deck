// Device tools shared by the AI assistant, MCP and the chat bots.
// Every control call goes through control(), which enforces the safety rules.

export const CONTROL_DOMAINS = ['light', 'switch', 'fan', 'climate', 'cover', 'media_player', 'lock', 'scene', 'script',
  'input_boolean', 'vacuum', 'water_heater', 'humidifier', 'button', 'alarm_control_panel', 'camera'];
const SENSOR_CLASSES = ['temperature', 'humidity', 'power', 'energy', 'pm25', 'co2', 'illuminance', 'battery'];
const BIN_CLASSES = ['door', 'window', 'opening', 'motion', 'occupancy', 'presence', 'moisture', 'smoke', 'gas', 'garage_door'];

export const DOMAIN_NAMES = { light: '灯', switch: '开关', fan: '风扇', climate: '空调', cover: '窗帘', media_player: '影音', lock: '门锁',
  scene: '场景', script: '脚本', input_boolean: '开关', vacuum: '扫地机', water_heater: '热水器', humidifier: '加湿器', button: '按钮',
  alarm_control_panel: '安防', camera: '摄像头', sensor: '传感器', binary_sensor: '传感器' };

const dom = id => id.split('.')[0];

export function relevant(ha, s) {
  if (!s || ha.hiddenEntity(s.entity_id)) return false;
  const d = dom(s.entity_id), dc = s.attributes.device_class;
  if (CONTROL_DOMAINS.includes(d)) return true;
  if (d === 'sensor') return SENSOR_CLASSES.includes(dc);
  if (d === 'binary_sensor') return BIN_CLASSES.includes(dc);
  return ['weather', 'person'].includes(d);
}

export function describe(ha, s) {
  const a = s.attributes, d = dom(s.entity_id), bits = [s.state];
  if (d === 'light' && s.state === 'on' && a.brightness != null) bits.push(`亮度${Math.round(a.brightness / 2.55)}%`);
  if (d === 'climate') { if (a.temperature != null) bits.push(`目标${a.temperature}°C`); if (a.current_temperature != null) bits.push(`室温${a.current_temperature}°C`); }
  if (d === 'cover' && a.current_position != null) bits.push(`开合${a.current_position}%`);
  if (d === 'media_player' && a.volume_level != null) bits.push(`音量${Math.round(a.volume_level * 100)}`);
  if (d === 'fan' && a.percentage != null) bits.push(`风速${a.percentage}%`);
  if (d === 'water_heater' && a.temperature != null) bits.push(`目标${a.temperature}°C`);
  if (['sensor'].includes(d) && a.unit_of_measurement) bits[0] = s.state + a.unit_of_measurement;
  if (d === 'weather' && a.temperature != null) bits.push(`${a.temperature}°C`);
  return bits.join('，');
}

export function deviceList(ha, { area, domain, query } = {}) {
  let list = [...ha.states.values()].filter(s => relevant(ha, s));
  if (domain) list = list.filter(s => dom(s.entity_id) === domain);
  if (area) {
    const q = String(area).trim();
    list = list.filter(s => { const n = ha.areaName(ha.areaOf(s.entity_id)); return n && (n.includes(q) || q.includes(n)); });
  }
  if (query) { const q = String(query).toLowerCase(); list = list.filter(s => ha.name(s).toLowerCase().includes(q) || s.entity_id.includes(q)); }
  return list.map(s => ({ entity_id: s.entity_id, name: ha.name(s), area: ha.areaName(ha.areaOf(s.entity_id)), state: describe(ha, s) }));
}

export function homeSummary(ha, max = 350) {
  const rows = deviceList(ha).slice(0, max).map(d => `${d.entity_id}|${d.name}|${d.area || '-'}|${d.state}`);
  return rows.join('\n');
}

export const ACTIONS = ['turn_on', 'turn_off', 'toggle', 'set_brightness', 'set_temperature', 'set_hvac_mode', 'open', 'close', 'stop',
  'set_position', 'set_volume', 'play', 'pause', 'next', 'lock', 'unlock', 'set_fan_speed', 'press', 'start', 'return_home'];

// map a friendly action onto a Home Assistant service call
function serviceFor(d, action, value, mode) {
  const v = value == null ? undefined : Number(value);
  switch (action) {
    case 'turn_on': if (['scene', 'script'].includes(d)) return [d, 'turn_on', {}]; if (d === 'cover') return ['cover', 'open_cover', {}]; if (d === 'lock') return ['lock', 'lock', {}]; if (d === 'vacuum') return ['vacuum', 'start', {}]; return [d, 'turn_on', {}];
    case 'turn_off': if (d === 'cover') return ['cover', 'close_cover', {}]; if (d === 'media_player') return ['media_player', 'turn_off', {}]; if (d === 'vacuum') return ['vacuum', 'return_to_base', {}]; return [d, 'turn_off', {}];
    case 'toggle': return [d, 'toggle', {}];
    case 'set_brightness': return ['light', 'turn_on', { brightness_pct: Math.max(1, Math.min(100, v)) }];
    case 'set_temperature': return [d === 'water_heater' ? 'water_heater' : 'climate', 'set_temperature', { temperature: v }];
    case 'set_hvac_mode': return ['climate', 'set_hvac_mode', { hvac_mode: mode }];
    case 'open': return ['cover', 'open_cover', {}];
    case 'close': return ['cover', 'close_cover', {}];
    case 'stop': return ['cover', 'stop_cover', {}];
    case 'set_position': return ['cover', 'set_cover_position', { position: Math.max(0, Math.min(100, v)) }];
    case 'set_volume': return ['media_player', 'volume_set', { volume_level: Math.max(0, Math.min(100, v)) / 100 }];
    case 'play': return ['media_player', 'media_play', {}];
    case 'pause': return ['media_player', 'media_pause', {}];
    case 'next': return ['media_player', 'media_next_track', {}];
    case 'lock': return ['lock', 'lock', {}];
    case 'unlock': return ['lock', 'unlock', {}];
    case 'set_fan_speed': return ['fan', 'set_percentage', { percentage: Math.max(0, Math.min(100, v)) }];
    case 'press': return ['button', 'press', {}];
    case 'start': return ['vacuum', 'start', {}];
    case 'return_home': return ['vacuum', 'return_to_base', {}];
  }
  return null;
}

export async function control(ctx, { entity_id, action, value, mode }) {
  const { ha, settings } = ctx;
  const s = ha.states.get(entity_id);
  if (!s) throw new Error(`找不到设备 ${entity_id}`);
  const d = dom(entity_id);
  if (!CONTROL_DOMAINS.includes(d)) throw new Error(`${ha.name(s)} 不是可控制的设备`);
  const allow = settings.get().ai.allowLocks;
  if (!allow && ((d === 'lock' && ['unlock', 'toggle', 'turn_off'].includes(action)) || d === 'alarm_control_panel'))
    throw new Error('出于安全考虑，助手不能开门锁或解除安防。需要的话请在面板上手动操作，或由管理员在后台开启');
  const svc = serviceFor(d, action, value, mode);
  if (!svc) throw new Error(`不支持的操作：${action}`);
  await ha.callService(svc[0], svc[1], svc[2], entity_id);
  return { entity_id, name: ha.name(s), action, value };
}

const ACTION_TEXT = { turn_on: '打开', turn_off: '关闭', toggle: '切换', set_brightness: '亮度调到', set_temperature: '温度设为', set_hvac_mode: '模式切换为',
  open: '打开', close: '关闭', stop: '停止', set_position: '开合度调到', set_volume: '音量调到', play: '播放', pause: '暂停', next: '下一个',
  lock: '锁上', unlock: '打开门锁', set_fan_speed: '风速调到', press: '按下', start: '开始', return_home: '回充' };
export const actionText = (a, v) => `${ACTION_TEXT[a] || a}${v != null && v !== '' ? ' ' + v : ''}`;

// Tool definitions in a neutral shape; converted per provider / MCP.
export const TOOLS = [
  { name: 'list_devices', description: '列出家里的设备和当前状态。可以按房间名、设备类型或名称关键字筛选。', schema: { type: 'object', properties: {
    area: { type: 'string', description: '房间名，例如 客厅' }, domain: { type: 'string', enum: [...CONTROL_DOMAINS, 'sensor', 'binary_sensor'], description: '设备类型' },
    query: { type: 'string', description: '名称关键字' } } } },
  { name: 'get_state', description: '查询一个设备的详细状态和属性。', schema: { type: 'object', properties: { entity_id: { type: 'string' } }, required: ['entity_id'] } },
  { name: 'control_device', description: '控制一个设备。value 用于亮度(1-100)、温度(°C)、开合度(0-100)、音量(0-100)、风速(0-100)；mode 用于空调模式 off/cool/heat/auto/dry/fan_only。', schema: { type: 'object', properties: {
    entity_id: { type: 'string' }, action: { type: 'string', enum: ACTIONS }, value: { type: 'number' }, mode: { type: 'string' } }, required: ['entity_id', 'action'] } },
  { name: 'activate_scene', description: '执行一个场景，例如 回家、离家、观影、睡眠。', schema: { type: 'object', properties: { name: { type: 'string', description: '场景名称或实体 ID' } }, required: ['name'] } }
];

export async function runTool(ctx, name, args = {}) {
  const { ha } = ctx;
  if (!ha.connected) throw new Error('服务器还没有连上 Home Assistant');
  if (name === 'list_devices') {
    const list = deviceList(ha, args);
    if (!list.length) return '没有找到符合条件的设备';
    return list.slice(0, 200).map(d => `${d.entity_id}｜${d.name}｜${d.area || '未分配房间'}｜${d.state}`).join('\n');
  }
  if (name === 'get_state') {
    const s = ha.states.get(args.entity_id); if (!s) throw new Error(`找不到设备 ${args.entity_id}`);
    const attrs = Object.fromEntries(Object.entries(s.attributes).filter(([k]) => !['entity_picture', 'access_token', 'supported_features', 'icon'].includes(k)));
    return JSON.stringify({ entity_id: s.entity_id, name: ha.name(s), area: ha.areaName(ha.areaOf(s.entity_id)), state: s.state, attributes: attrs, last_changed: s.last_changed });
  }
  if (name === 'control_device') {
    const r = await control(ctx, args);
    ctx.actions?.push(r);
    return `已${actionText(r.action, r.value)}：${r.name}`;
  }
  if (name === 'activate_scene') {
    const q = String(args.name || '');
    const sc = [...ha.states.values()].filter(s => s.entity_id.startsWith('scene.') || s.entity_id.startsWith('script.'))
      .find(s => s.entity_id === q || ha.name(s) === q) || [...ha.states.values()].filter(s => s.entity_id.startsWith('scene.')).find(s => ha.name(s).includes(q) || q.includes(ha.name(s)));
    if (!sc) throw new Error(`没有找到场景「${q}」`);
    await ha.callService(dom(sc.entity_id), 'turn_on', {}, sc.entity_id);
    ctx.actions?.push({ entity_id: sc.entity_id, name: ha.name(sc), action: 'turn_on' });
    return `已执行场景：${ha.name(sc)}`;
  }
  throw new Error(`未知工具 ${name}`);
}
