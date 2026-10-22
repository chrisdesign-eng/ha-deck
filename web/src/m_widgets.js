/* ---------------- deck API additions used by widgets and custom code ---------------- */
const WX_ICON = { sunny:'sun', 'clear-night':'moon', partlycloudy:'cloud', cloudy:'cloud', rainy:'rain', pouring:'rain', snowy:'snow', 'snowy-rainy':'snow', fog:'fog', windy:'wind', 'windy-variant':'wind', lightning:'storm', 'lightning-rainy':'storm', hail:'snow', exceptional:'info' };
function demoSeries(hours, base, amp, step = 15){
  const out = [], now = Date.now(), n = Math.round(hours * 60 / step);
  for (let i = 0; i <= n; i++){ const t = now - (n - i) * step * 60e3, h = new Date(t).getHours() + new Date(t).getMinutes()/60;
    out.push({ t, v: Math.max(0, base + amp * (Math.sin((h - 7) / 24 * Math.PI * 2) * .5 + .5) * (h > 18 && h < 23 ? 1.6 : 1) + (Math.sin(i*1.7) + Math.cos(i*.9)) * amp * .08) }); }
  return out;
}
const FC_CACHE = {};
/* China HJ 633-2012 for AQI / PM; indoor guidance for CO₂ / VOC */
const AIR_KINDS = [
  ['aqi', 'AQI', ['aqi'], [50,100,150,200,300], 500],
  ['pm25', 'PM2.5', ['pm25'], [35,75,115,150,250], 300],
  ['pm10', 'PM10', ['pm10'], [50,150,250,350,420], 500],
  ['co2', 'CO₂', ['carbon_dioxide','co2'], [800,1000,1500,2500,5000], 3000],
  ['voc', 'VOC', ['volatile_organic_compounds','volatile_organic_compounds_parts'], null, null],
  ['no2', 'NO₂', ['nitrogen_dioxide'], [40,80,180,280,565], 300],
  ['o3', 'O₃', ['ozone'], [100,160,215,265,800], 300]
];
const AIR_LV = [['优','#4be3a0'],['良','#c8e34b'],['轻度','#ffb24a'],['中度','#ff8a4a'],['重度','#ff5470'],['严重','#b0306a']];
function airLevel(key, v, unit){
  const k = AIR_KINDS.find(x => x[0]===key); if (!k || v == null || isNaN(v)) return null;
  let cuts = k[3], max = k[4];
  if (key==='voc'){ // unit varies by sensor: ppb, µg/m³, mg/m³
    if (/mg/.test(unit || '')) { cuts = [.3,.6,1,3,5]; max = 2; }
    else if (/ppm/.test(unit || '')) { cuts = [.065,.22,.66,2.2,5.5]; max = 1.5; }
    else if (/µg|ug/.test(unit || '')) { cuts = [300,600,1000,3000,5000]; max = 2000; }
    else { cuts = [65,220,660,2200,5500]; max = 1500; }
  }
  const i = cuts.findIndex(c => v <= c), lv = AIR_LV[i < 0 ? 5 : i];
  const names = key==='co2' ? ['清新','良好','偏高','较差','很差','很差'] : null;
  return { level:names ? names[i < 0 ? 5 : i] : lv[0], color:lv[1], pct:Math.max(0, Math.min(1, v / max)) };
}
function airReadings(){
  const out = [], have = new Set();
  const push = (key, value, unit, id, label) => {
    if (have.has(key) || value == null || isNaN(value)) return;
    const k = AIR_KINDS.find(x => x[0]===key); if (!k) return;
    have.add(key); out.push({ key, label:label || k[1], value:+value, unit:unit || (key==='aqi' ? '' : key==='co2' ? 'ppm' : 'µg/m³'), id, ...(airLevel(key, +value, unit) || {}) });
  };
  const fromEnt = e => {
    if (!e || UNAVAIL.has(e.state)) return;
    const k = AIR_KINDS.find(x => x[2].includes(e.attributes.device_class)) || AIR_KINDS.find(x => new RegExp('(^|[._])' + x[0] + '($|[._])').test(e.entity_id));
    if (k) push(k[0], parseFloat(e.state), e.attributes.unit_of_measurement, e.entity_id);
  };
  (S.cfg.weather.air || []).forEach(id => fromEnt(S.entities[id]));
  if (S.cfg.weather.aqi) fromEnt(S.entities[S.cfg.weather.aqi]);
  const sensors = Object.values(S.entities).filter(e => dom(e.entity_id)==='sensor' && !S.cfg.devHidden.includes(e.entity_id));
  // outdoor / provider sensors first (no room, or a weather provider in the id)
  sensors.sort((a, b) => (+!!S.entArea[a.entity_id] - +!!S.entArea[b.entity_id]) || (+!/qweather|hefeng|caiyun|outdoor|室外/i.test(b.entity_id + name(b)) - +!/qweather|hefeng|caiyun|outdoor|室外/i.test(a.entity_id + name(a))));
  sensors.forEach(fromEnt);
  const w = weatherEntity(), wa = w ? w.attributes : {};
  push('aqi', wa.aqi ?? wa.air_quality_index, '', w && w.entity_id);
  push('pm25', wa.pm25 ?? wa.pm2_5, 'µg/m³', w && w.entity_id);
  push('pm10', wa.pm10, 'µg/m³', w && w.entity_id);
  return out;
}
Object.assign(deck, {
  icon: (n, s = 18) => ico(n, s),
  esc,
  cfg: () => S.cfg,
  stateText: id => S.entities[id] ? stateText(S.entities[id]) : '',
  weather(){ return weatherEntity(); },
  weatherIcon: st => WX_ICON[st] || 'cloud',
  weatherText: st => WX[st] || st || '',
  aqi(){
    const id = S.cfg.weather.aqi;
    return (id && S.entities[id]) || Object.values(S.entities).find(e => dom(e.entity_id)==='sensor' && e.attributes.device_class==='aqi' && !UNAVAIL.has(e.state))
      || Object.values(S.entities).find(e => dom(e.entity_id)==='sensor' && e.attributes.device_class==='pm25' && !UNAVAIL.has(e.state)) || null;
  },
  /* air readings: [{ key, label, value, unit, level, color, pct, id }] — manual list first, then auto-detect, then weather attributes */
  air(){ return airReadings(); },
  airLevel: (key, v, unit) => airLevel(key, v, unit),
  sun(){
    const e = S.entities['sun.sun']; if (!e) return null;
    const t = v => v ? new Date(v) : null;
    return { up:e.state==='above_horizon', rise:t(e.attributes.next_rising), set:t(e.attributes.next_setting) };
  },
  windText(bearing, speed, unit){
    const dirs = ['北','东北','东','东南','南','西南','西','西北'];
    const d = bearing == null || isNaN(bearing) ? '' : dirs[Math.round(((+bearing % 360) + 360) % 360 / 45) % 8] + '风';
    if (speed == null || isNaN(speed)) return d;
    const kmh = /m\/s/.test(unit || '') ? speed * 3.6 : /mph/.test(unit || '') ? speed * 1.609 : /kn/.test(unit || '') ? speed * 1.852 : +speed;
    const lv = [1,6,12,20,29,39,50,62,75,89,103,118].findIndex(x => kmh < x);
    return (d || '风力') + ' ' + (lv < 0 ? 12 : lv) + '级';
  },
  uvText: v => v == null ? '' : v < 3 ? '低' : v < 6 ? '中等' : v < 8 ? '高' : v < 11 ? '很高' : '极高',
  async forecast(id, type = 'daily'){
    if (!id) return [];
    const ck = id + '|' + type, hit = FC_CACHE[ck];
    if (hit && Date.now() - hit.t < 10 * 60e3) return hit.v;
    let v = [];
    if (S.live){
      try {
        const r = await send({ type:'call_service', domain:'weather', service:'get_forecasts', service_data:{ type }, target:{ entity_id:id }, return_response:true });
        v = r?.response?.[id]?.forecast || [];
      } catch {}
      if (!v.length && type==='daily') v = S.entities[id]?.attributes.forecast || [];
    } else if (type==='hourly'){
      const h0 = new Date(); h0.setMinutes(0, 0, 0);
      v = Array.from({ length:24 }, (_, i) => { const t = new Date(+h0 + (i + 1) * 3600e3), h = t.getHours(), rain = h >= 15 && h <= 19;
        return { datetime:t.toISOString(), condition:rain ? (h===17 ? 'lightning-rainy' : 'rainy') : h >= 19 || h < 6 ? 'clear-night' : 'partlycloudy', temperature:Math.round(17 + 6 * Math.sin((h - 9) / 24 * Math.PI * 2)), precipitation_probability:rain ? 40 + (h===17 ? 40 : 10) : 5 }; });
    } else {
      const conds = ['sunny','partlycloudy','rainy','cloudy','sunny','lightning-rainy','partlycloudy'];
      v = conds.map((c, i) => ({ datetime:new Date(Date.now() + i*864e5).toISOString(), condition:c, temperature:22 + Math.round(Math.sin(i)*4) + (i===2 ? -3 : 0), templow:15 + Math.round(Math.cos(i)*2), precipitation_probability:/rain/.test(c) ? 70 : 10 }));
    }
    FC_CACHE[ck] = { t:Date.now(), v };
    return v;
  },
  async history(ids, hours = 24){
    const out = {};
    if (S.live){
      try {
        const r = await send({ type:'history/history_during_period', start_time:new Date(Date.now() - hours*3600e3).toISOString(), entity_ids:ids, minimal_response:true, no_attributes:true, significant_changes_only:false });
        for (const id of ids){ let lu = 0; out[id] = (r[id] || []).map(p => { lu = p.lu ?? lu; return { t:(p.lu ?? lu) * 1000, v:parseFloat(p.s) }; }).filter(p => Number.isFinite(p.v)); }
        return out;
      } catch {}
    }
    for (const id of ids){ const e = S.entities[id], dc = e && e.attributes.device_class; out[id] = dc==='energy' ? demoSeries(hours, 0, 0).map((p,i,a) => ({ t:p.t, v:+(1500 + i*.2).toFixed(2) })) : demoSeries(hours, 380, 1100); }
    return out;
  },
  cameraSrc(id, live){
    if (SRV.on) return `api/camera/${encodeURIComponent(id)}${live ? '?live=1' : '?t=' + Date.now()}`;
    const e = S.entities[id];
    if (S.live && e && e.attributes.entity_picture){
      const base = new URL(store.get('ha_url') || location.origin);
      return base.origin + (live ? e.attributes.entity_picture.replace('/camera_proxy/', '/camera_proxy_stream/') : e.attributes.entity_picture + '&t=' + Date.now());
    }
    const t = new Date(), p = n => String(n).padStart(2,'0');
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2a3550"/><stop offset="1" stop-color="#121829"/></linearGradient></defs><rect width="320" height="180" fill="url(#g)"/><path d="M0 140h320v40H0z" fill="#0c111f"/><rect x="118" y="52" width="84" height="98" rx="4" fill="#3b4566"/><circle cx="190" cy="104" r="3" fill="#ffb24a"/><text x="12" y="22" font-family="monospace" font-size="12" fill="#cfd8ff">${name(e || { attributes:{}, entity_id:id })}  ${t.getFullYear()}-${p(t.getMonth()+1)}-${p(t.getDate())} ${p(t.getHours())}:${p(t.getMinutes())}:${p(t.getSeconds())}</text><text x="160" y="172" text-anchor="middle" font-family="sans-serif" font-size="11" fill="#8592ba">演示画面</text></svg>`);
  },
  openCamera: id => openCamera(id),
  openDevice: id => openDevice(id),
  favorites: cat => cat ? (S.cfg.fav[cat] || []) : Object.values(S.cfg.fav).flat(),
  events: () => S.events.slice(),
  fmtTime: t => fmtTime(t),
  isOn: id => S.entities[id] ? isOn(S.entities[id]) : false,
  kind: id => S.entities[id] ? kindOf(S.entities[id]) : ''
});

/* SVG sparkline/area helper available to widgets */
deck.spark = function(points, opts){
  opts = opts || {};
  var w = opts.w || 300, h = opts.h || 72, pad = 4, vals = points.map(function(p){ return p.v; });
  if (vals.length < 2) return '<svg viewBox="0 0 ' + w + ' ' + h + '" width="100%" height="' + h + '"></svg>';
  var min = opts.min != null ? opts.min : Math.min.apply(null, vals), max = Math.max.apply(null, vals);
  if (max - min < 1e-9) max = min + 1;
  var t0 = points[0].t, t1 = points[points.length - 1].t;
  var xy = points.map(function(p){ return [pad + (p.t - t0) / (t1 - t0 || 1) * (w - pad*2), h - pad - (p.v - min) / (max - min) * (h - pad*2)]; });
  var line = xy.map(function(q, i){ return (i ? 'L' : 'M') + q[0].toFixed(1) + ' ' + q[1].toFixed(1); }).join('');
  var last = xy[xy.length - 1], c = opts.color || 'var(--ice)';
  return '<svg viewBox="0 0 ' + w + ' ' + h + '" width="100%" height="' + h + '" preserveAspectRatio="none" style="display:block;overflow:visible">' +
    [.25,.5,.75].map(function(f){ return '<line x1="0" x2="' + w + '" y1="' + (h*f) + '" y2="' + (h*f) + '" style="stroke:var(--line)" stroke-width="1" vector-effect="non-scaling-stroke"/>'; }).join('') +
    '<path d="' + line + 'L' + last[0] + ' ' + (h - pad) + 'L' + pad + ' ' + (h - pad) + 'Z" style="fill:' + c + ';opacity:.14"/>' +
    '<path d="' + line + '" fill="none" style="stroke:' + c + '" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>' +
    '<circle cx="' + last[0] + '" cy="' + last[1] + '" r="3.5" style="fill:' + c + '"/></svg>';
};

/* ---------------- built-in widgets ----------------
   Every fn(el, deck, opts) uses only the deck API, so "转为自定义代码" copies its real source. */
const WIDGETS = {
  clock:{ title:'', name:'数字时钟与日期', icon:'clock', core:true,
    eject:{ html:'<div class="clock"></div><div class="date"></div>', js:
`// 数字时钟与日期（可以随意修改）
var WEEK = ['日','一','二','三','四','五','六'];
function pad(n){ return String(n).padStart(2, '0'); }
function draw(){
  var d = new Date();
  el.querySelector('.clock').innerHTML = pad(d.getHours()) + ':' + pad(d.getMinutes()) + '<span class="sec">' + pad(d.getSeconds()) + '</span>';
  el.querySelector('.date').textContent = (d.getMonth() + 1) + '月' + d.getDate() + '日 星期' + WEEK[d.getDay()];
}
draw(); deck.every(1000, draw);` } },
  overview:{ name:'概览读数', icon:'chart', core:true },
  scenes:{ name:'场景按钮', icon:'spark', core:true },
  rooms:{ name:'房间导航', icon:'home', core:true },

  weather:{ title:'', name:'实时天气与空气指数', icon:'cloud', fn:function(el, deck){
    function hm(d){ return d ? String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') : '—'; }
    function draw(){
      var w = deck.weather();
      if (!w){ el.innerHTML = '<p class="note" style="margin:0">没有找到天气实体。在 HA 里添加天气集成（例如和风天气），再到「设置 → 面板定制 → 天气与空气」里选择。</p>'; return; }
      var a = w.attributes, air = deck.air(), main = air[0], sun = deck.sun();
      var cells = [];
      if (a.humidity != null) cells.push(['drop', '湿度', Math.round(a.humidity) + '%']);
      if (a.wind_speed != null || a.wind_bearing != null) cells.push(['wind', '风', deck.windText(a.wind_bearing, a.wind_speed, a.wind_speed_unit).replace('风 ', ' ')]);
      if (a.uv_index != null) cells.push(['sun', '紫外线', Math.round(a.uv_index) + ' ' + deck.uvText(a.uv_index)]);
      if (a.pressure != null) cells.push(['chart', '气压', Math.round(a.pressure) + ' ' + (a.pressure_unit || 'hPa')]);
      if (a.visibility != null) cells.push(['globe', '能见度', a.visibility + ' ' + (a.visibility_unit || 'km')]);
      if (sun) cells.push([sun.up ? 'moon' : 'sun', sun.up ? '日落' : '日出', hm(sun.up ? sun.set : sun.rise)]);
      el.innerHTML = '<div class="wx"><div class="wx-ic">' + deck.icon(deck.weatherIcon(w.state), 40) + '</div>' +
        '<div style="flex:1;min-width:0"><div class="wx-t">' + (a.temperature != null ? Math.round(a.temperature) : '—') + '<small>' + (a.temperature_unit || '°C') + '</small></div><div class="wx-s">' + deck.esc(deck.weatherText(w.state)) + (a.apparent_temperature != null ? '，体感 ' + Math.round(a.apparent_temperature) + '°' : '') + '</div></div>' +
        (main && main.level ? '<span class="aqi" style="--q:' + main.color + '" title="' + deck.esc(main.label) + '">' + main.label + ' ' + Math.round(main.value) + ' · ' + main.level + '</span>' : '') + '</div>' +
        (cells.length ? '<div class="wx-grid">' + cells.map(function(c){ return '<div>' + deck.icon(c[0], 14) + '<small>' + c[1] + '</small><b>' + deck.esc(c[2]) + '</b></div>'; }).join('') + '</div>' : '');
    }
    draw(); deck.on('state', function(id){ if (id.indexOf('weather.') === 0 || id.indexOf('sensor.') === 0 || id === 'sun.sun') draw(); });
  }},

  air:{ title:'空气质量', name:'空气质量', icon:'wind', fn:function(el, deck){
    function ring(r){
      var R = 34, C = 2 * Math.PI * R, f = r.pct || 0;
      return '<svg viewBox="0 0 84 84" width="84" height="84" class="aq-ring"><circle cx="42" cy="42" r="' + R + '" fill="none" style="stroke:var(--line)" stroke-width="7" stroke-dasharray="' + (C * .75) + ' ' + C + '" transform="rotate(135 42 42)" stroke-linecap="round"/>' +
        '<circle cx="42" cy="42" r="' + R + '" fill="none" stroke="' + r.color + '" stroke-width="7" stroke-dasharray="' + (C * .75 * f) + ' ' + C + '" transform="rotate(135 42 42)" stroke-linecap="round"/>' +
        '<text x="42" y="44" text-anchor="middle" font-size="20" font-weight="600" style="fill:var(--ink)">' + Math.round(r.value) + '</text><text x="42" y="60" text-anchor="middle" font-size="10" style="fill:var(--mute)">' + r.label + '</text></svg>';
    }
    function draw(){
      var list = deck.air();
      if (!list.length){ el.innerHTML = '<p class="note" style="margin:0">没有找到空气质量数据。可以接入和风天气、彩云天气的空气质量传感器，或家里的 PM2.5、二氧化碳传感器。</p>'; return; }
      var m = list[0], rest = list.slice(1);
      el.innerHTML = '<div class="aq"><button type="button" class="aq-main"' + (m.id ? ' data-dev="' + deck.esc(m.id) + '"' : '') + '>' + ring(m) + '</button>' +
        '<div class="aq-side"><b style="color:' + m.color + '">' + m.level + '</b><small>' + (m.key === 'aqi' ? '空气质量指数' : m.label) + '</small></div></div>' +
        (rest.length ? '<div class="aq-list">' + rest.map(function(r){
          return '<button type="button" class="aq-it"' + (r.id ? ' data-dev="' + deck.esc(r.id) + '"' : '') + '><i style="background:' + r.color + '"></i><span>' + r.label + '</span><b>' + (r.value < 10 && r.value % 1 ? r.value.toFixed(2) : Math.round(r.value)) + '<small>' + deck.esc(r.unit) + '</small></b><em style="color:' + r.color + '">' + r.level + '</em></button>';
        }).join('') + '</div>' : '');
    }
    el.addEventListener('click', function(ev){ var b = ev.target.closest('[data-dev]'); if (b && b.dataset.dev.indexOf('sensor.') === 0) deck.openDevice(b.dataset.dev); });
    draw(); deck.on('state', function(id){ if (id.indexOf('sensor.') === 0 || id.indexOf('weather.') === 0) draw(); });
  }},

  forecast:{ title:'气象趋势', name:'气象趋势', icon:'chart', fn:function(el, deck){
    var mode = 'daily', WK = ['日','一','二','三','四','五','六'];
    el.innerHTML = '<div class="seg fc-tabs" role="tablist"><button type="button" role="tab" data-fc="daily" aria-checked="true">7 天</button><button type="button" role="tab" data-fc="hourly" aria-checked="false">24 小时</button></div><div class="fc-body"><p class="note" style="margin:0">正在读取预报…</p></div>';
    var body = el.querySelector('.fc-body');
    el.addEventListener('click', function(ev){
      var b = ev.target.closest('[data-fc]'); if (!b) return;
      mode = b.dataset.fc; el.querySelectorAll('[data-fc]').forEach(function(x){ x.setAttribute('aria-checked', String(x === b)); }); draw();
    });
    function chart(list, hi, lo, labels){
      var all = hi.concat(lo || []), max = Math.max.apply(null, all) + 1, min = Math.min.apply(null, all) - 1, W = 280, H = 96, n = list.length, top = 14, bot = 22;
      function x(i){ return 12 + i * (W - 24) / Math.max(1, n - 1); }
      function y(v){ return top + (max - v) / (max - min) * (H - top - bot); }
      function path(arr){ return arr.map(function(v, i){ return (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1); }).join(''); }
      var bars = list.map(function(f, i){ var p = f.precipitation_probability; if (!p) return ''; var bw = Math.max(3, (W - 24) / n * .55), bh = p / 100 * 18;
        return '<rect x="' + (x(i) - bw / 2) + '" y="' + (H - bh) + '" width="' + bw + '" height="' + bh + '" rx="1.5" style="fill:var(--ice);opacity:' + (.25 + p / 160) + '"/>'; }).join('');
      var every = n > 12 ? 3 : 1;
      return '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" height="' + H + '" style="display:block;overflow:visible">' + bars +
        '<path d="' + path(hi) + '" fill="none" style="stroke:var(--heat)" stroke-width="2" stroke-linejoin="round"/>' + (lo ? '<path d="' + path(lo) + '" fill="none" style="stroke:var(--ice)" stroke-width="2" stroke-linejoin="round"/>' : '') +
        hi.map(function(v, i){ return i % every ? '' : '<circle cx="' + x(i) + '" cy="' + y(v) + '" r="2.5" style="fill:var(--heat)"/><text x="' + x(i) + '" y="' + (y(v) - 6) + '" text-anchor="middle" font-size="10" style="fill:var(--ink)">' + Math.round(v) + '°</text>'; }).join('') +
        (lo ? lo.map(function(v, i){ return '<circle cx="' + x(i) + '" cy="' + y(v) + '" r="2.5" style="fill:var(--ice)"/><text x="' + x(i) + '" y="' + (y(v) + 13) + '" text-anchor="middle" font-size="10" style="fill:var(--mute)">' + Math.round(v) + '°</text>'; }).join('') : '') +
        '</svg>';
    }
    function draw(){
      var w = deck.weather(); if (!w){ body.innerHTML = '<p class="note" style="margin:0">没有天气实体</p>'; return; }
      var m = mode;
      deck.forecast(w.entity_id, m).then(function(list){
        if (m !== mode) return;
        list = list.slice(0, m === 'daily' ? 7 : 24);
        if (!list.length){ body.innerHTML = '<p class="note" style="margin:0">' + (m === 'hourly' ? '这个天气实体没有提供逐小时预报' : '这个天气实体没有提供预报') + '</p>'; return; }
        var hi = list.map(function(f){ return f.temperature; });
        var lo = m === 'daily' ? list.map(function(f){ return f.templow != null ? f.templow : f.temperature - 6; }) : null;
        var cols = m === 'daily' ? list : list.filter(function(f, i){ return i % 3 === 0; });
        var rainy = list.some(function(f){ return f.precipitation_probability >= 20; });
        body.innerHTML = '<div class="fc-days" style="grid-template-columns:repeat(' + cols.length + ',1fr)">' + cols.map(function(f, i){
            var d = new Date(f.datetime), lbl = m === 'daily' ? (i ? '周' + WK[d.getDay()] : '今天') : String(d.getHours()).padStart(2, '0') + '时';
            return '<div><b>' + lbl + '</b>' + deck.icon(deck.weatherIcon(f.condition), 18) + (f.precipitation_probability >= 20 ? '<em>' + Math.round(f.precipitation_probability) + '%</em>' : '<em></em>') + '</div>'; }).join('') + '</div>' +
          chart(list, hi, lo) + (rainy ? '<p class="fc-note">' + deck.icon('drop', 12) + '柱状为降水概率</p>' : '');
      });
    }
    draw(); deck.every(30 * 60 * 1000, draw);
  }},

  energy:{ title:'能耗', name:'能耗统计', icon:'bolt', fn:function(el, deck){
    var c = deck.cfg().energy;
    function find(dc, unit){ var all = Object.values(deck.states); return all.find(function(e){ return e.entity_id.indexOf('sensor.') === 0 && e.attributes.device_class === dc && (!unit || e.attributes.unit_of_measurement === unit); }); }
    var pw = c.power ? deck.state(c.power) : find('power'), today = c.today ? deck.state(c.today) : null;
    var sg = [];
    if (c.sgcc){ sg = Object.values(deck.states).filter(function(e){ return e.entity_id.indexOf('sensor.') === 0 && e.entity_id.indexOf(String(c.sgcc).toLowerCase()) >= 0; }); }
    var pick = function(re){ return sg.find(function(e){ return re.test(e.entity_id) || re.test(e.attributes.friendly_name || ''); }); };
    var bal = pick(/balance|余额/), last = pick(/last_electricity_usage|daily|昨日|日用电/), month = pick(/month_electricity_usage|本月|月用电/), year = pick(/year(ly)?_electricity_usage|年用电/);
    el.innerHTML = '<div class="en-top"><div><small>实时功率</small><b class="en-p">—</b></div><div><small>今日用电</small><b class="en-t">—</b></div><div><small>今日电费</small><b class="en-c">—</b></div></div><div class="en-chart"></div>' +
      (sg.length ? '<div class="en-sg">' + [[bal,'账户余额','元'],[last,'昨日用电','kWh'],[month,'本月用电','kWh'],[year,'今年用电','kWh']].filter(function(x){ return x[0]; }).map(function(x){ return '<span><small>' + x[1] + '</small><b>' + deck.esc(x[0].state) + '</b> ' + x[2] + '</span>'; }).join('') + '</div>' : '');
    function num(e){ return e ? parseFloat(e.state) * (e.attributes.unit_of_measurement === 'kW' ? 1000 : 1) : NaN; }
    function drawNow(){
      var p = num(pw ? deck.state(pw.entity_id) : null);
      el.querySelector('.en-p').innerHTML = isNaN(p) ? '—' : (p >= 1000 ? (p/1000).toFixed(2) + '<i>kW</i>' : Math.round(p) + '<i>W</i>');
      if (today){ var t = parseFloat(deck.state(today.entity_id).state); el.querySelector('.en-t').innerHTML = t.toFixed(2) + '<i>kWh</i>'; el.querySelector('.en-c').innerHTML = (t * (+c.price || 0)).toFixed(2) + '<i>元</i>'; }
    }
    function chart(){
      if (!pw) { el.querySelector('.en-chart').innerHTML = '<p class="note" style="margin:0">没有找到功率传感器，在「设置 → 面板定制 → 能耗」里选择。</p>'; return; }
      deck.history([pw.entity_id], 24).then(function(h){
        var pts = (h[pw.entity_id] || []).filter(function(p){ return isFinite(p.v); });
        el.querySelector('.en-chart').innerHTML = deck.spark(pts, { h:64, min:0, color:'var(--amber)' }) + '<div class="en-ax"><span>24 小时前</span><span>现在</span></div>';
        if (!today && pts.length > 1){
          var kwh = 0; for (var i = 1; i < pts.length; i++){ if (new Date(pts[i].t).toDateString() === new Date().toDateString()) kwh += pts[i-1].v * (pts[i].t - pts[i-1].t) / 3.6e9; }
          el.querySelector('.en-t').innerHTML = kwh.toFixed(2) + '<i>kWh</i>'; el.querySelector('.en-c').innerHTML = (kwh * (+c.price || 0)).toFixed(2) + '<i>元</i>';
        }
      });
    }
    drawNow(); chart();
    deck.on('state', function(id){ if ((pw && id === pw.entity_id) || (today && id === today.entity_id)) drawNow(); });
    deck.every(5 * 60 * 1000, chart);
  }},

  cameras:{ title:'监控', name:'安防监控', icon:'camera', fn:function(el, deck){
    var list = deck.cfg().cameras.map(function(c){ return c.entity; }).filter(function(id){ return deck.state(id); });
    if (!list.length) list = Object.keys(deck.states).filter(function(id){ return id.indexOf('camera.') === 0; }).slice(0, 4);
    if (!list.length){ el.innerHTML = '<p class="note" style="margin:0">没有摄像头。在 HA 里接入摄像头后，到「设置 → 面板定制 → 安防监控」里添加。</p>'; return; }
    el.innerHTML = '<div class="cams">' + list.map(function(id){ return '<button type="button" class="cam" data-cam="' + deck.esc(id) + '"><img alt="" loading="lazy"><span>' + deck.esc(deck.name(id)) + '</span></button>'; }).join('') + '</div>' +
      (list.length > 1 && deck.openCameraWall ? '<button type="button" class="ghost mini cams-wall" data-wall>' + deck.icon('grid', 14) + '监控墙</button>' : '');
    function refresh(){ el.querySelectorAll('[data-cam]').forEach(function(b){ b.querySelector('img').src = deck.cameraSrc(b.dataset.cam, false); }); }
    el.addEventListener('click', function(ev){ var b = ev.target.closest('[data-cam]'); if (b) deck.openCamera(b.dataset.cam); else if (ev.target.closest('[data-wall]')) deck.openCameraWall(); });
    refresh(); deck.every(10000, refresh);
  }},

  quick:{ title:'常用设备', name:'常用设备快捷控制', icon:'star', fn:function(el, deck){
    function draw(){
      var ids = deck.favorites().filter(function(id){ return deck.state(id); });
      if (!ids.length){ el.innerHTML = '<p class="note" style="margin:0">在「设置 → 设备监控 → 常用设备」里勾选设备，就会出现在这里。</p>'; return; }
      el.innerHTML = '<div class="qk">' + ids.map(function(id){
        var on = deck.isOn(id), k = deck.kind(id), ic = { light:'bulb', switch:'plug', fan:'fan', climate:'thermo', cover:'curtain', media:'tv', lock:'lock' }[k] || (id.indexOf('scene.') === 0 ? 'spark' : id.indexOf('sensor') === 0 ? 'chart' : 'dot');
        return '<button type="button" class="qk-b' + (on ? ' on' : '') + '" data-q="' + deck.esc(id) + '">' + (deck.devIcon ? deck.devIcon(id, ic, 16) : deck.icon(ic, 16)) + '<span><b>' + deck.esc(deck.name(id)) + '</b><small>' + deck.esc(deck.stateText(id)) + '</small></span></button>';
      }).join('') + '</div>';
    }
    el.addEventListener('click', function(ev){
      var b = ev.target.closest('[data-q]'); if (!b) return;
      var id = b.dataset.q, d = id.split('.')[0];
      if (['light','switch','fan','input_boolean'].indexOf(d) >= 0) deck.toggle(id);
      else if (d === 'scene' || d === 'script') deck.call(d, 'turn_on', {}, id);
      else deck.openDevice(id);
    });
    draw(); deck.on('state', function(id){ if (deck.favorites().indexOf(id) >= 0) draw(); }); deck.on('render', draw);
  }},

  events:{ title:'最新消息', name:'消息动态', icon:'bell', fn:function(el, deck){
    function draw(){
      var list = deck.events().slice(-5).reverse();
      el.innerHTML = list.length ? '<ul class="mini-ev">' + list.map(function(e){ return '<li><time>' + deck.fmtTime(e.t) + '</time>' + deck.esc(e.title) + '</li>'; }).join('') + '</ul>' : '<p class="note" style="margin:0">暂时没有消息</p>';
    }
    draw(); deck.every(5000, draw);
  }}
};
/* show the source of a built-in widget as an editable custom-code widget */
function ejectWidget(w){
  const def = WIDGETS[w.type]; if (!def) return null;
  if (def.eject) return { html:def.eject.html, js:def.eject.js };
  if (!def.fn) return null;
  const src = def.fn.toString(), body = src.slice(src.indexOf('{') + 1, src.lastIndexOf('}'));
  return { html:'', js:`// 由「${def.name}」转换而来，可以自由修改\nvar opts = {};\n` + body.replace(/^\n/, '').replace(/^    /gm, '') };
}
Object.assign(window.__deck, { deck, saveCfg, refreshWidgets(){ WN = {}; applyCode(); } });
