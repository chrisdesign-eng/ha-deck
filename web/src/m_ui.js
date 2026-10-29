/* ---------------- config (v2): display, widgets, energy, cameras, pages … ---------------- */
const DISPLAY0 = () => ({ bg:'weather', bgImage:'', bgDim:.45, scale:false, designWidth:1440, maxWidth:1680, side:'left', sideWidth:340, font:'m', perf:'balanced',
  saver:{ enabled:false, idle:120, mode:'clock', html:'', pos:'bl' }, debug:false, eventWall:false });
const CORE_WIDGETS = ['clock','overview','scenes','rooms'];
const DEFAULT_SIDEBAR = () => [
  { id:'w-clock', type:'clock', place:'sidebar' }, { id:'w-overview', type:'overview', place:'sidebar' },
  { id:'w-weather', type:'weather', place:'sidebar' }, { id:'w-scenes', type:'scenes', place:'sidebar' },
  { id:'w-rooms', type:'rooms', place:'sidebar' }
];
function normCfg2(o, c){
  c = c || {};
  o.display = { ...DISPLAY0(), ...(c.display || {}) }; o.display.saver = { ...DISPLAY0().saver, ...((c.display || {}).saver || {}) };
  o.profiles = Array.isArray(c.profiles) ? c.profiles : [];
  o.weather = { entity:'', aqi:'', air:[], ...(c.weather || {}) };
  if (!Array.isArray(o.weather.air)) o.weather.air = [];
  o.energy = { power:'', today:'', price:0.6, sgcc:'', ...(c.energy || {}) };
  o.cameras = Array.isArray(c.cameras) ? c.cameras : [];
  o.camMode = ['auto','hls','mjpeg','snapshot'].includes(c.camMode) ? c.camMode : 'auto';
  o.doorbell = { trigger:'', lock:'', camera:'', ...(c.doorbell || {}) };
  o.pages = Array.isArray(c.pages) ? c.pages : [];
  o.icons = { lib:[], map:{}, ...(c.icons && typeof c.icons==='object' ? c.icons : {}) };
  if (!Array.isArray(o.icons.lib)) o.icons.lib = []; if (!o.icons.map || typeof o.icons.map!=='object') o.icons.map = {};
  o.fav = c.fav && typeof c.fav==='object' ? c.fav : {};
  o.lockSettings = !!c.lockSettings;
  if (!c.v || c.v < 2){
    // older layouts: every widget was custom code placed on top or in a room
    o.widgets = (o.widgets || []).map(w => ({ ...w, type:w.type || 'code', place:w.place || (w.room && w.room!=='top' ? w.room : 'top') }));
    o.widgets = [...DEFAULT_SIDEBAR(), ...o.widgets];
  }
  o.widgets.forEach(w => { w.type ||= 'code'; w.place ||= 'top'; });
  o.v = 2;
  return o;
}

/* effective display settings for this device: shared defaults + the device's 显示方案 */
const curProfileId = () => store.get('deck_profile') || '';
function displayCfg(){
  const p = S.cfg.profiles.find(p => p.id===curProfileId());
  const d = { ...S.cfg.display, ...(p ? p.display : {}) };
  d.saver = { ...S.cfg.display.saver, ...(p && p.display.saver || {}) };
  return d;
}
function displayTarget(){ const p = S.cfg.profiles.find(p => p.id===curProfileId()); return p ? p.display : S.cfg.display; }

/* ---------------- display: scale, widths, sidebar side, font, background, performance ---------------- */
const FONT_K = { s:.9, m:1, l:1.12 };
function applyDisplay(){
  const d = displayCfg(), root = document.documentElement, app = $('#app');
  root.style.setProperty('--maxw', d.maxWidth + 'px');
  root.style.setProperty('--sidew', d.sideWidth + 'px');
  root.classList.toggle('side-right', d.side==='right');
  root.dataset.perf = d.perf;
  const k = (d.scale && innerWidth >= 1024 ? innerWidth / d.designWidth : 1) * (FONT_K[d.font] || 1);
  S.zoom = Math.round(k * 1000) / 1000;
  document.body.style.zoom = S.zoom===1 ? '' : S.zoom;
  // background
  const bi = $('#bgimg');
  bi.hidden = d.bg!=='image' || !d.bgImage;
  if (!bi.hidden){ bi.style.backgroundImage = `url("${d.bgImage}")`; bi.style.setProperty('--dim', d.bgDim); }
  root.classList.toggle('bg-image', !bi.hidden);
  startWeatherFx();
  if (M3.renderer){ M3.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, d.perf==='fancy' ? 2 : d.perf==='fast' ? 1 : 1.5)); M3.renderer.shadowMap.enabled = d.perf!=='fast'; if (M3.controls) M3.controls.enableDamping = d.perf!=='fast'; resize3D(); }
  $('#debug').hidden = !d.debug;
  renderEventWall();
  setupSaver();
}
addEventListener('resize', () => { clearTimeout(S.rzT); S.rzT = setTimeout(() => { if (displayCfg().scale) applyDisplay(); mountSidebar(); }, 150); });

/* ---------------- sidebar widget engine ---------------- */
const narrow = () => innerWidth / (S.zoom || 1) < 1024;
function mountSidebar(){
  const side = $('#side'), park = $('#park'), list = S.cfg.widgets.filter(w => w.place==='sidebar');
  const want = [];
  for (const w of list){
    if (CORE_WIDGETS.includes(w.type)){
      const el = park.querySelector(`[data-core="${w.type}"]`) || document.querySelector(`[data-core="${w.type}"]`);
      if (!el) continue;
      if (w.type==='overview') el.hidden = !S.cfg.show.readouts;
      if (narrow() && w.type==='scenes'){ $('#slotScenes').appendChild(el); continue; }
      if (narrow() && w.type==='rooms'){ $('#slotNav').appendChild(el); continue; }
      want.push(el);
    } else want.push(widgetNode(w));
  }
  // core widgets not in the list go back to the parking lot (rooms nav stays reachable on phones)
  for (const t of CORE_WIDGETS){
    if (list.some(w => w.type===t)) continue;
    const el = document.querySelector(`[data-core="${t}"]`);
    if (t==='rooms' && narrow()){ $('#slotNav').appendChild(el); continue; }
    if (el && el.parentElement!==park) park.appendChild(el);
  }
  want.forEach((el, i) => { if (side.children[i]!==el) side.insertBefore(el, side.children[i] || null); });
  while (side.children.length > want.length) { const x = side.lastElementChild; if (x.dataset.core) park.appendChild(x); else x.remove(); }
  side.hidden = !want.length;
  document.documentElement.classList.toggle('no-side', !want.length);
}

/* ---------------- weather-linked animated background ---------------- */
const WXFX = { raf:0, parts:[], kind:'', last:0, flash:0 };
function weatherEntity(){
  const id = S.cfg.weather.entity;
  if (id && S.entities[id]) return S.entities[id];
  // prefer Chinese providers (和风 / 彩云) when several weather integrations exist
  const all = Object.values(S.entities).filter(e => dom(e.entity_id)==='weather' && !UNAVAIL.has(e.state));
  return all.find(e => /qweather|hefeng|heweather|caiyun|colorfulclouds/i.test(e.entity_id + ' ' + (e.attributes.attribution || ''))) || all[0]
    || Object.values(S.entities).find(e => dom(e.entity_id)==='weather') || null;
}
function wxKind(){
  const w = weatherEntity(), st = w ? w.state : 'sunny';
  if (/lightning/.test(st)) return 'storm';
  if (/pouring/.test(st)) return 'pour';
  if (/rain/.test(st)) return 'rain';
  if (/snow|hail/.test(st)) return 'snow';
  if (/fog/.test(st)) return 'fog';
  if (/wind/.test(st)) return 'wind';
  if (/cloudy|partly/.test(st)) return 'cloud';
  return S.mode==='night' ? 'stars' : 'sun';
}
function startWeatherFx(){
  const d = displayCfg(), c = $('#wxfx');
  cancelAnimationFrame(WXFX.raf);
  const on = d.bg==='weather';
  c.hidden = !on; if (!on) return;
  const kind = wxKind(), dpr = Math.min(devicePixelRatio || 1, 1.5);
  c.width = innerWidth * dpr; c.height = innerHeight * dpr;
  const g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const W = innerWidth, H = innerHeight, rnd = Math.random;
  const n = { rain:140, pour:260, storm:220, snow:110, cloud:7, fog:5, wind:40, stars:120, sun:1 }[kind] || 0;
  WXFX.kind = kind;
  WXFX.parts = Array.from({ length:n }, () => ({ x:rnd()*W, y:rnd()*H, v:rnd(), s:rnd(), p:rnd()*Math.PI*2 }));
  const fps = d.perf==='fancy' ? 60 : 30, still = d.perf==='fast' || matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ink = S.mode==='day' ? '30,70,130' : '170,205,255', puffInk = S.mode==='day' ? '255,255,255' : ink;
  // pre-rendered sprites: each frame only copies images, which stays cheap on older tablets
  const sprite = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); return c; };
  const puff = sprite(256, 128, (x, w, h) => { const gr = x.createRadialGradient(w/2, h/2, 0, w/2, h/2, h/2); gr.addColorStop(0, `rgba(${puffInk},${kind==='fog' ? .5 : .45})`); gr.addColorStop(1, `rgba(${puffInk},0)`); x.setTransform(2, 0, 0, 1, 0, 0); x.fillStyle = gr; x.fillRect(0, 0, w/2, h); });
  const glow = kind==='sun' ? sprite(512, 512, (x, w, h) => { const r = x.createRadialGradient(w/2, h/2, 4, w/2, h/2, w/2); r.addColorStop(0, 'rgba(255,214,140,.30)'); r.addColorStop(.35, 'rgba(255,214,140,.08)'); r.addColorStop(1, 'rgba(255,214,140,0)'); x.fillStyle = r; x.fillRect(0, 0, w, h); }) : null;
  const rays = kind==='sun' ? sprite(512, 512, (x, w, h) => { x.translate(w/2, h/2); for (let i = 0; i < 12; i++){ x.rotate(Math.PI/6); x.fillStyle = 'rgba(255,220,160,.05)'; x.beginPath(); x.moveTo(0,0); x.lineTo(-12, h/2); x.lineTo(12, h/2); x.fill(); } }) : null;
  const frame = t => {
    if (!still) WXFX.raf = requestAnimationFrame(frame);
    if (!still && t - WXFX.last < 1000/fps - 2) return;
    const dt = Math.min(50, t - (WXFX.last || t)) / 16.7; WXFX.last = t;
    g.clearRect(0, 0, W, H);
    if (document.hidden) return;
    if (kind==='sun'){
      const R = Math.max(W, H) * 1.4;
      g.drawImage(glow, W*.82 - R/2, -40 - R/2, R, R);
      g.save(); g.translate(W*.82, -40); g.rotate(t/40000); g.drawImage(rays, -R, -R, R*2, R*2); g.restore();
    } else if (kind==='stars'){
      for (const s of WXFX.parts){ const a = .25 + .55 * Math.abs(Math.sin(t/1400 + s.p)); g.fillStyle = `rgba(220,230,255,${a*(.4+.6*s.s)})`; g.fillRect(s.x, s.y*.7, 1.2+s.s, 1.2+s.s); }
    } else if (kind==='cloud' || kind==='fog'){
      for (const s of WXFX.parts){
        s.x += (.15 + s.v*.25) * dt; if (s.x > W + 300) s.x = -300;
        const R = kind==='fog' ? 380 + s.s*200 : 160 + s.s*140, y = kind==='fog' ? H*(.3+s.y/H*.6) : s.y*.45;
        g.globalAlpha = kind==='fog' ? .22 : .2; g.drawImage(puff, s.x - R*1.6, y - R*.6, R*3.2, R*1.2); g.globalAlpha = 1;
      }
    } else if (kind==='snow'){
      g.fillStyle = S.mode==='day' ? 'rgba(120,150,190,.55)' : 'rgba(235,242,255,.8)';
      for (const s of WXFX.parts){ s.y += (.5 + s.v*1.2) * dt; s.x += Math.sin(t/1200 + s.p) * .4 * dt; if (s.y > H) { s.y = -6; s.x = rnd()*W; } g.beginPath(); g.arc(s.x, s.y, 1 + s.s*2.2, 0, 7); g.fill(); }
    } else if (kind==='wind'){
      g.strokeStyle = `rgba(${ink},.16)`; g.lineWidth = 1.2;
      for (const s of WXFX.parts){ s.x += (6 + s.v*8) * dt; if (s.x > W + 120) { s.x = -120; s.y = rnd()*H; } g.beginPath(); g.moveTo(s.x, s.y); g.quadraticCurveTo(s.x + 40, s.y - 6, s.x + 80 + s.s*60, s.y); g.stroke(); }
    } else {
      const sp = kind==='pour' || kind==='storm' ? 1.6 : 1;
      g.strokeStyle = `rgba(${ink},${kind==='rain' ? .28 : .34})`; g.lineWidth = 1.1; g.beginPath();
      for (const s of WXFX.parts){ const L = (10 + s.s*14) * sp; s.y += (9 + s.v*7) * sp * dt; s.x -= 1.2 * dt; if (s.y > H) { s.y = -L; s.x = rnd()*(W + 100); } g.moveTo(s.x, s.y); g.lineTo(s.x - 2.5, s.y + L); }
      g.stroke();
      if (kind==='storm'){
        if (WXFX.flash <= 0 && rnd() < .004 * dt) WXFX.flash = 1;
        if (WXFX.flash > 0){ g.fillStyle = `rgba(220,230,255,${WXFX.flash*.35})`; g.fillRect(0, 0, W, H); WXFX.flash -= .06 * dt; }
      }
    }
  };
  WXFX.last = 0; frame(performance.now());
}
addEventListener('resize', () => { clearTimeout(WXFX.rt); WXFX.rt = setTimeout(startWeatherFx, 300); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) startWeatherFx(); });

/* ---------------- top bar ---------------- */
$('#aiBtn').innerHTML = ico('bot', 18);
$('#bellBtn').insertAdjacentHTML('afterbegin', ico('bell', 18));
$('#saverBtn').innerHTML = ico('monitor', 18);
$('#openAdmin').innerHTML = ico('gear', 18);
function syncFs(){ $('#fsBtn').innerHTML = ico(document.fullscreenElement ? 'shrink' : 'expand', 18); }
syncFs(); document.addEventListener('fullscreenchange', syncFs);
$('#fsBtn').addEventListener('click', () => {
  const p = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.();
  Promise.resolve(p).catch(() => toast('这个浏览器不支持全屏。iPad 和 iPhone 上可以用「添加到主屏幕」获得全屏效果'));
});
$('#saverBtn').addEventListener('click', () => enterSaver());
$('#openAdmin').addEventListener('click', () => openSettings());

/* embedded pages (内嵌第三方页面) */
S.page = 'home';
function renderPages(){
  const pages = S.cfg.pages || [], nav = $('#pages');
  nav.hidden = !pages.length;
  nav.innerHTML = pages.length ? [`<button type="button" data-page="home" aria-pressed="${S.page==='home'}">${ico('home',14)}首页</button>`]
    .concat(pages.map(p => `<button type="button" data-page="${esc(p.id)}" aria-pressed="${S.page===p.id}">${ico('globe',14)}${esc(p.name || '页面')}</button>`)).join('') : '';
}
function showPage(id){
  const pg = (S.cfg.pages || []).find(p => p.id===id);
  S.page = pg ? id : 'home';
  const pv = $('#pageview');
  pv.hidden = !pg; $('#app').hidden = !!pg;
  if (pg && pv.dataset.id!==pg.id){
    pv.dataset.id = pg.id;
    pv.innerHTML = `<iframe src="${esc(pg.url)}" title="${esc(pg.name)}" referrerpolicy="no-referrer" allow="fullscreen"></iframe>
      <p class="pv-note">如果这里一片空白，说明这个网站不允许被嵌入。可以<a href="${esc(pg.url)}" target="_blank" rel="noopener">在新标签页打开</a>。</p>`;
  }
  renderPages();
}
$('#pages').addEventListener('click', ev => { const b = ev.target.closest('[data-page]'); if (b) showPage(b.dataset.page); });

/* ---------------- floors ---------------- */
function floorAreas(f){
  if (!f) return null;
  if (f.areas && f.areas.length) return new Set(f.areas);
  if (f.haFloor && S.areaFloor) return new Set(Object.entries(S.areaFloor).filter(([,fl]) => fl===f.haFloor).map(([a]) => a));
  return null;
}
function curFloorAreas(){ return S.floors && S.floors.length > 1 ? floorAreas(S.floors.find(f => f.id===S.floorId)) : null; }
function floorStats(f){
  const set = floorAreas(f), inF = id => !set || set.has(S.entArea[id]);
  const all = Object.values(S.entities).filter(e => shown(e) && inF(e.entity_id));
  const st = f.stats || {}, val = id => S.entities[id] ? S.entities[id].state : null;
  const lights = all.filter(e => dom(e.entity_id)==='light');
  const temps = all.filter(e => isRoomTemp(e) && !isNaN(+e.state));
  const alarms = all.filter(e => dom(e.entity_id)==='binary_sensor' && e.state==='on' && ['door','window','opening','moisture','smoke','gas'].includes(e.attributes.device_class)).length;
  return {
    lights: st.lights && val(st.lights)!=null ? val(st.lights) : `${lights.filter(l => l.state==='on').length}/${lights.length}`,
    temp: st.climate && val(st.climate)!=null ? val(st.climate) : temps.length ? (temps.reduce((s,e) => s + +e.state, 0)/temps.length).toFixed(1) : null,
    power: st.power && val(st.power)!=null ? val(st.power) + (S.entities[st.power].attributes.unit_of_measurement || '') : null,
    alarm: st.alarm && val(st.alarm)!=null ? val(st.alarm) : alarms
  };
}
function renderFloors(){
  const bar = $('#floorBar'); if (!bar || !S.floors) return;
  bar.hidden = S.floors.length < 2;
  if (bar.hidden) return;
  bar.innerHTML = S.floors.map(f => {
    const s = floorStats(f);
    return `<button type="button" class="fl" data-floor-id="${esc(f.id)}" aria-pressed="${f.id===S.floorId}"><b>${esc(f.name)}</b>
      <span>${ico('bulb',12)}${esc(s.lights)}</span>${s.temp!=null ? `<span>${ico('thermo',12)}${esc(s.temp)}°</span>` : ''}${s.power ? `<span>${ico('bolt',12)}${esc(s.power)}</span>` : ''}${+s.alarm ? `<span class="al">${ico('shield',12)}${esc(s.alarm)}</span>` : ''}</button>`;
  }).join('');
}
document.addEventListener('click', ev => { const b = ev.target.closest('[data-floor-id]'); if (b) switchFloor(b.dataset.floorId); });

/* ---------------- floating cards on the floor plan (浮动图层) ---------------- */
function renderFloating(){
  const L = $('#floatLayer'); if (!L) return;
  const list = S.cfg.widgets.filter(w => w.place==='float' && (!w.floor || w.floor===S.floorId));
  [...L.children].forEach(c => { if (!list.some(w => w.id===c.dataset.widget)) c.remove(); });
  for (const w of list){
    const n = widgetNode(w);
    n.classList.add('floating');
    n.style.left = (w.x ?? 70) + '%'; n.style.top = (w.y ?? 70) + '%'; n.style.width = (w.w || 240) + 'px';
    if (n.parentElement!==L) L.appendChild(n);
  }
  L.classList.toggle('editing', !!S.edit);
}
(() => {
  let drag = null;
  document.addEventListener('pointerdown', ev => {
    const n = ev.target.closest('#floatLayer .widget'); if (!n || !S.edit) return;
    ev.stopPropagation(); ev.preventDefault();
    const r = $('#stage').getBoundingClientRect(), w = S.cfg.widgets.find(w => w.id===n.dataset.widget);
    drag = { n, w, r, x0:ev.clientX, y0:ev.clientY, sx:w.x ?? 70, sy:w.y ?? 70 };
    n.setPointerCapture(ev.pointerId);
  }, true);
  document.addEventListener('pointermove', ev => {
    if (!drag) return;
    const { n, w, r } = drag;
    w.x = clamp(drag.sx + (ev.clientX - drag.x0) / r.width * 100, 0, 96); w.y = clamp(drag.sy + (ev.clientY - drag.y0) / r.height * 100, 0, 94);
    n.style.left = w.x + '%'; n.style.top = w.y + '%';
  });
  document.addEventListener('pointerup', () => { if (drag){ drag.w.x = Math.round(drag.w.x*10)/10; drag.w.y = Math.round(drag.w.y*10)/10; saveCfg(); drag = null; } });
})();

/* ---------------- notifications (消息) ---------------- */
S.events = []; S.unread = 0;
const EV_ICON = { alert:'shield', eew:'quake', doorbell:'bell', guard:'key', login:'users', ai:'bot', mcp:'bot', system:'info', state:'spark' };
function addEvent(ev, live){
  S.events.push(ev); if (S.events.length > 200) S.events.shift();
  if (live && ['alert','eew','doorbell','guard'].includes(ev.kind)){ S.unread++; toast(ev.title); }
  renderBell();
}
function renderBell(){
  $('#bellDot').hidden = !S.unread;
  $('#bellDot').textContent = S.unread > 9 ? '9+' : S.unread || '';
  const d = $('#bellDrawer'); if (d && !d.hidden) renderBellList();
  renderEventWall();
}
const fmtTime = t => { const d = new Date(t), p = n => String(n).padStart(2,'0'), today = new Date().toDateString()===d.toDateString(); return (today ? '' : `${d.getMonth()+1}/${d.getDate()} `) + `${p(d.getHours())}:${p(d.getMinutes())}`; };
function renderBellList(){
  const list = S.events.slice().reverse().slice(0, 80);
  $('#bellList').innerHTML = list.length ? list.map(e => `<li class="ev k-${esc(e.kind)}"><span class="ev-ic">${ico(EV_ICON[e.kind] || 'info', 15)}</span><div><b>${esc(e.title)}</b>${e.detail ? `<p>${esc(e.detail)}</p>` : ''}${e.snapshot ? `<img src="api/doorbell/snapshots/${encodeURIComponent(e.snapshot)}" alt="门铃抓拍" loading="lazy">` : ''}</div><time>${fmtTime(e.t)}</time></li>`).join('')
    : `<li class="ev-empty">${SRV.on ? '还没有消息。安防提醒、门铃、地震预警和登录记录会显示在这里。' : '还没有消息。设备状态变化会显示在这里；安防提醒和地震预警需要寓控服务端。'}</li>`;
}
$('#bellBtn').addEventListener('click', () => {
  const d = $('#bellDrawer'); d.hidden = !d.hidden;
  if (!d.hidden){ S.unread = 0; renderBell(); renderBellList(); }
});
document.addEventListener('click', ev => { const d = $('#bellDrawer'); if (!d.hidden && !ev.target.closest('#bellDrawer,#bellBtn')) d.hidden = true; });
$('#bellClear').addEventListener('click', () => { S.events = []; S.unread = 0; renderBell(); renderBellList(); });

/* floating event wall (即时消息墙) shows live device changes on the floor plan */
S.wall = [];
function pushWall(id, e, old){
  if (!e || !old || e.state===old.state || !shown(e)) return;
  const d = dom(id); if (d==='sensor') return;
  S.wall.unshift({ t:Date.now(), text:`${name(e)} ${stateText(e)}` }); S.wall.length = Math.min(S.wall.length, 6);
  if (!SRV.on) addEvent({ t:Date.now(), kind:'state', title:`${name(e)}：${stateText(e)}` }, false);
  renderEventWall();
}
function renderEventWall(){
  const w = $('#eventWall'); if (!w) return;
  const on = S.cfg && displayCfg().eventWall; w.hidden = !on || !S.wall.length;
  if (on) w.innerHTML = S.wall.map(x => `<li><time>${fmtTime(x.t)}</time>${esc(x.text)}</li>`).join('');
}

/* ---------------- tooltips for icon-only buttons ----------------
   Any button whose only content is an icon (or a single −/+/× glyph) gets a tooltip on mouse hover and
   on keyboard focus. The text is the button's data-tip, or else its aria-label; data-kbd adds a shortcut.
   The tooltip is linked with aria-describedby while it is shown; the accessible name stays on the button. */
const TIP = Object.assign(document.createElement('div'), { id:'tip', role:'tooltip', hidden:true });
TIP.setAttribute('role', 'tooltip'); document.body.appendChild(TIP);
let tipFor = null, tipT = 0;
const canHover = matchMedia('(hover: hover)');
function tipTarget(el){
  const b = el && el.closest && el.closest('button,[role="button"]'); if (!b || b.disabled) return null;
  if (b.dataset.tip) return b;
  const txt = (b.innerText || '').trim();
  return b.getAttribute('aria-label') && (!txt || /^[×−+]$/.test(txt)) ? b : null;
}
function showTip(b){
  const label = b.dataset.tip || b.getAttribute('aria-label'); if (!label) return;
  TIP.innerHTML = esc(label) + (b.dataset.kbd ? `<kbd>${esc(b.dataset.kbd)}</kbd>` : '');
  TIP.hidden = false; tipFor = b; b.setAttribute('aria-describedby', 'tip');
  const r = b.getBoundingClientRect(), t = TIP.getBoundingClientRect(), pad = 8;
  let x = r.left + r.width/2 - t.width/2, y = r.top - t.height - 8;
  if (y < pad + 8) y = r.bottom + 8;                                           // no room above: show below
  x = Math.max(pad, Math.min(innerWidth - t.width - pad, x));
  TIP.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`;
}
function hideTip(){ clearTimeout(tipT); if (tipFor){ tipFor.removeAttribute('aria-describedby'); tipFor = null; } TIP.hidden = true; }
document.addEventListener('pointerover', ev => {
  if (ev.pointerType!=='mouse' || !canHover.matches) return;
  const b = tipTarget(ev.target); if (b===tipFor) return;
  hideTip(); if (b) tipT = setTimeout(() => showTip(b), 150);
});
document.addEventListener('pointerout', ev => { if (tipFor && !tipFor.contains(ev.relatedTarget)) hideTip(); else if (!tipFor) clearTimeout(tipT); });
document.addEventListener('focusin', ev => { const b = tipTarget(ev.target); hideTip(); if (b && b.matches(':focus-visible')) showTip(b); });
document.addEventListener('focusout', hideTip);
document.addEventListener('pointerdown', hideTip, true);
addEventListener('scroll', hideTip, { passive:true, capture:true });
document.addEventListener('keydown', ev => { if (ev.key==='Escape' && tipFor) hideTip(); });
