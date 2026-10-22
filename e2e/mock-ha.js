import fs from 'node:fs';
import path from 'node:path';
// A small fake Home Assistant for testing: WebSocket API + camera REST.
import http from 'node:http';
import { WebSocketServer } from 'ws';
const TOKEN = process.env.MOCK_TOKEN || 'test-token';
const PORT = Number(process.env.MOCK_PORT || 18123);
const now = () => new Date().toISOString();
const S = {};
const add = (id, state, attributes, area) => { S[id] = { entity_id: id, state, attributes, last_changed: now(), last_updated: now(), context: {} }; REG.push({ entity_id: id, area_id: area || null, device_id: null }); };
const REG = [];
const AREAS = [['living', '客厅', 'f1'], ['bedroom', '主卧', 'f1'], ['kitchen', '厨房', 'f1'], ['study', '书房', 'f1'], ['entry', '玄关', 'f1'], ['bath', '卫生间', 'f1']];
add('light.living_main', 'on', { friendly_name: '客厅主灯', brightness: 204, color_temp_kelvin: 3800, supported_color_modes: ['color_temp'] }, 'living');
add('light.living_strip', 'off', { friendly_name: '客厅氛围灯带', supported_color_modes: ['rgb'] }, 'living');
add('climate.living_ac', 'cool', { friendly_name: '客厅空调', temperature: 24, current_temperature: 26.5, hvac_modes: ['off', 'cool', 'heat', 'auto'], min_temp: 16, max_temp: 30 }, 'living');
add('cover.living_curtain', 'open', { friendly_name: '客厅窗帘', current_position: 70, supported_features: 15 }, 'living');
add('media_player.living_tv', 'paused', { friendly_name: '客厅电视', volume_level: 0.3 }, 'living');
add('sensor.living_temp', '26.5', { friendly_name: '客厅温度', device_class: 'temperature', unit_of_measurement: '°C' }, 'living');
add('light.bedroom_ceiling', 'off', { friendly_name: '主卧吸顶灯', supported_color_modes: ['brightness'] }, 'bedroom');
add('light.bedside', 'on', { friendly_name: '床头灯', brightness: 80, supported_color_modes: ['brightness'] }, 'bedroom');
add('climate.bedroom_ac', 'off', { friendly_name: '主卧空调', temperature: 26, current_temperature: 25.1, hvac_modes: ['off', 'cool', 'heat'] }, 'bedroom');
add('light.kitchen', 'off', { friendly_name: '厨房灯', supported_color_modes: ['brightness'] }, 'kitchen');
add('switch.kettle', 'off', { friendly_name: '电水壶' }, 'kitchen');
add('lock.front_door', 'locked', { friendly_name: '入户门锁' }, 'entry');
add('binary_sensor.front_door', 'off', { friendly_name: '入户门磁', device_class: 'door' }, 'entry');
add('binary_sensor.entry_motion', 'off', { friendly_name: '玄关人体', device_class: 'motion' }, 'entry');
add('binary_sensor.bath_leak', 'off', { friendly_name: '卫生间漏水', device_class: 'moisture' }, 'bath');
add('event.doorbell', '2026-10-22T00:00:00+00:00', { friendly_name: '门铃', device_class: 'doorbell', event_type: 'ring' }, 'entry');
add('camera.front_door', 'idle', { friendly_name: '门口摄像头', access_token: 'cam', supported_features: 2 }, 'entry');
add('camera.garage', 'idle', { friendly_name: '车库摄像头', access_token: 'cam2' }, 'entry');
add('water_heater.bath', 'eco', { friendly_name: '热水器', temperature: 50, current_temperature: 46, min_temp: 35, max_temp: 75, operation_list: ['eco', 'electric', 'performance', 'off'], operation_mode: 'eco' }, 'bath');
add('sensor.home_power', '1240', { friendly_name: '全屋功率', device_class: 'power', unit_of_measurement: 'W', state_class: 'measurement' }, null);
add('sensor.home_energy', '1523.4', { friendly_name: '全屋用电', device_class: 'energy', unit_of_measurement: 'kWh', state_class: 'total_increasing' }, null);
add('scene.movie', 'scening', { friendly_name: '观影' }, null);
add('scene.sleep', 'scening', { friendly_name: '睡眠' }, null);
add('person.me', 'home', { friendly_name: '我' }, null);
add('sun.sun', 'above_horizon', { friendly_name: '太阳' }, null);
add('weather.home', 'rainy', { friendly_name: '天气', temperature: 19, humidity: 82 }, null);
export const calls = [];
const subs = new Set();
const userData = {};
export function setState(id, state, attrs = {}) {
  const old = S[id]; const n = { ...old, state, attributes: { ...old.attributes, ...attrs }, last_changed: now(), last_updated: now() }; S[id] = n;
  for (const [ws, sid] of subs) if (ws.readyState === 1) ws.send(JSON.stringify({ id: sid, type: 'event', event: { event_type: 'state_changed', data: { entity_id: id, old_state: old, new_state: n } } }));
}
function service(domain, svc, data, target) {
  const ids = [].concat(target?.entity_id || data.entity_id || []);
  calls.push({ domain, svc, data, ids });
  for (const id of ids) {
    const s = S[id]; if (!s) continue;
    if (svc === 'turn_on') setState(id, domain === 'climate' ? 'cool' : domain === 'scene' ? 'scening' : 'on', data.brightness_pct ? { brightness: Math.round(data.brightness_pct * 2.55) } : {});
    else if (svc === 'turn_off') setState(id, 'off');
    else if (svc === 'toggle') setState(id, s.state === 'on' ? 'off' : 'on');
    else if (svc === 'set_temperature') setState(id, s.state, { temperature: data.temperature });
    else if (svc === 'open_cover') setState(id, 'open', { current_position: 100 });
    else if (svc === 'close_cover') setState(id, 'closed', { current_position: 0 });
    else if (svc === 'lock') setState(id, 'locked');
    else if (svc === 'unlock') setState(id, 'unlocked');
    else if (svc === 'set_cover_position') setState(id, data.position ? 'open' : 'closed', { current_position: data.position });
  }
}
const JPEG = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64');
export function startMock() {
  const server = http.createServer((req, res) => {
    // HLS is authorised by the token in the path, like real HA
    const hm = /^\/api\/hls\/tok123\/([\w.-]+)/.exec(req.url);
    if (hm) {
      const f = path.join(process.env.MOCK_HLS_DIR || '/nonexistent', hm[1]);
      if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': f.endsWith('.m3u8') ? 'application/vnd.apple.mpegurl' : 'video/mp4', 'Access-Control-Allow-Origin': '*' });
      return fs.createReadStream(f).pipe(res);
    }
    if ((req.headers.authorization || '') !== 'Bearer ' + TOKEN) { res.writeHead(401); return res.end(); }
    if (req.url.startsWith('/api/camera_proxy')) { res.writeHead(200, { 'Content-Type': 'image/jpeg' }); return res.end(JPEG); }
    res.writeHead(404); res.end();
  });
  const wss = new WebSocketServer({ server, path: '/api/websocket' });
  wss.on('connection', ws => {
    let authed = false;
    ws.send(JSON.stringify({ type: 'auth_required', ha_version: '2026.10.0' }));
    ws.on('message', d => {
      const m = JSON.parse(d);
      if (!authed) {
        if (m.type === 'auth' && m.access_token === TOKEN) { authed = true; ws.send(JSON.stringify({ type: 'auth_ok', ha_version: '2026.10.0' })); }
        else { ws.send(JSON.stringify({ type: 'auth_invalid', message: 'bad' })); ws.close(); }
        return;
      }
      const ok = result => ws.send(JSON.stringify({ id: m.id, type: 'result', success: true, result }));
      switch (m.type) {
        case 'get_states': return ok(Object.values(S));
        case 'get_config': return ok({ latitude: 30.66, longitude: 104.06, location_name: '家', time_zone: 'Asia/Shanghai', version: '2026.10.0' });
        case 'config/area_registry/list': return ok(AREAS.map(([area_id, name, floor_id]) => ({ area_id, name, floor_id })));
        case 'config/floor_registry/list': return ok([{ floor_id: 'f1', name: '一楼', level: 1 }]);
        case 'config/entity_registry/list': return ok(REG);
        case 'config/device_registry/list': return ok([]);
        case 'subscribe_events': if (m.event_type === 'state_changed') subs.add([ws, m.id]); return ok(null);
        case 'camera/stream': return ok({ url: '/api/hls/tok123/master_playlist.m3u8' });
        case 'call_service': service(m.domain, m.service, m.service_data || {}, m.target); return ok({ context: {} });
        case 'frontend/get_user_data': return ok({ value: userData[m.key] ?? null });
        case 'frontend/set_user_data': userData[m.key] = m.value; return ok(null);
        case 'history/history_during_period': {
          const out = {}; const t0 = new Date(m.start_time).getTime();
          for (const id of m.entity_ids || []) { const arr = []; for (let i = 0; i <= 96; i++) arr.push({ s: String(id.includes('energy') ? (1500 + i * 0.25).toFixed(2) : Math.round(600 + 500 * Math.sin(i / 8) + Math.random() * 200)), lu: (t0 + i * 15 * 60e3) / 1000 }); out[id] = arr; }
          return ok(out);
        }
        default: return ws.send(JSON.stringify({ id: m.id, type: 'result', success: false, error: { code: 'unknown_command', message: 'unknown ' + m.type } }));
      }
    });
    ws.on('close', () => { for (const x of subs) if (x[0] === ws) subs.delete(x); });
  });
  return new Promise(r => server.listen(PORT, () => r(server)));
}
if (process.argv[1]?.endsWith('mock-ha.js')) startMock().then(() => console.log('mock HA on', PORT));
