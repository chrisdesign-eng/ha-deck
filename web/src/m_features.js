/* ---------------- extra device cards: water heater gauge, cameras ---------------- */
CONTROL.push('water_heater', 'camera', 'vacuum', 'humidifier');
Object.assign(order, { water_heater:2, camera:3, vacuum:4, humidifier:6 });
const VAC = { cleaning:'正在清扫', docked:'在充电座', returning:'正在回充', paused:'已暂停', idle:'待命', error:'出错了，请检查机器' };
const WH_MODE = { eco:'节能', electric:'电加热', performance:'高性能', high_demand:'大水量', heat_pump:'热泵', gas:'燃气', off:'关闭' };
function cardExtra(e){
  const d = dom(e.entity_id), a = e.attributes, id = esc(e.entity_id), nm = esc(name(e)), un = UNAVAIL.has(e.state) ? ' unavail' : '';
  if (d==='water_heater'){
    const min = a.min_temp ?? 35, max = a.max_temp ?? 75, cur = a.current_temperature, tgt = a.temperature ?? min;
    const pc = v => clamp((v - min) / (max - min), 0, 1) * 100, on = e.state!=='off';
    const modes = (a.operation_list || []).slice(0, 5), mode = a.operation_mode || e.state;
    return `<article class="card wh${on ? ' on' : ''}${un}" data-id="${id}">
      <div class="top"><div class="ic">${ico('water')}</div><div class="meta"><div class="nm">${nm}</div><div class="st">${esc(WH_MODE[mode] || mode)}${cur!=null ? `，水温 ${cur}°C` : ''}</div></div></div>
      <div class="wh-body">
        <div class="tank" aria-hidden="true"><div class="fill" style="height:${cur!=null ? pc(cur) : 0}%"></div>
          <div class="tick" style="bottom:${pc(tgt)}%"><span>${tgt}°</span></div></div>
        <div class="wh-ctl"><div class="wh-t">${cur ?? '—'}<small>°C</small></div><div class="st">目标 ${tgt}°C</div>
          <div class="steps"><button class="step" type="button" data-wh="down" aria-label="降低水温">−</button><button class="step" type="button" data-wh="up" aria-label="升高水温">+</button></div></div>
      </div>
      ${modes.length ? `<div class="chips">${modes.map(m => `<button class="chip" type="button" data-wh-mode="${esc(m)}" aria-pressed="${m===mode}">${esc(WH_MODE[m] || m)}</button>`).join('')}</div>` : ''}
    </article>`;
  }
  if (d==='vacuum'){
    const st = e.state, on = ['cleaning','returning'].includes(st), bat = a.battery_level;
    const speeds = (a.fan_speed_list || []).slice(0, 4);
    return `<article class="card vac${on ? ' on' : ''}${st==='error' ? ' alert' : ''}${un}" data-id="${id}">
      <div class="top"><div class="ic">${ico(typeIcon(e))}</div><div class="meta"><div class="nm">${nm}</div><div class="st">${esc(VAC[st] || stateText(e))}${bat!=null ? `，电量 ${Math.round(bat)}%` : ''}</div></div></div>
      ${bat!=null ? `<div class="vac-bat" role="img" aria-label="电量 ${Math.round(bat)}%"><i style="--b:${clamp(bat,0,100)/100}"></i></div>` : ''}
      <div class="btns">${st==='cleaning' ? `<button class="btn" type="button" data-vac="pause">暂停</button>` : `<button class="btn" type="button" data-vac="start">开始清扫</button>`}<button class="btn" type="button" data-vac="return_to_base"${['docked','returning'].includes(st) ? ' disabled' : ''}>回充</button></div>
      ${speeds.length ? `<div class="chips">${speeds.map(x => `<button class="chip" type="button" data-vac-speed="${esc(x)}" aria-pressed="${x===a.fan_speed}">${esc(x)}</button>`).join('')}</div>` : ''}
    </article>`;
  }
  if (d==='humidifier'){
    const on = e.state==='on', min = a.min_humidity ?? 30, max = a.max_humidity ?? 80, t = a.humidity ?? 50, cur = a.current_humidity;
    const modes = (a.available_modes || []).slice(0, 4), pct = (t - min) / (max - min) * 100;
    return `<article class="card humid tap${on ? ' on' : ''}${un}" data-id="${id}">
      <div class="top" data-act="toggle"><div class="ic">${ico(typeIcon(e))}</div><div class="meta"><div class="nm">${nm}</div><div class="st">${on ? `目标 ${t}%` : '关闭'}${cur!=null ? `，室内 ${cur}%` : ''}</div></div><div class="sw" aria-hidden="true"></div></div>
      <div class="rng"><input id="r-${id}" type="range" min="${min}" max="${max}" step="1" value="${t}" data-act="humid" aria-label="${nm} 目标湿度" style="--pct:${pct}%;--c:var(--ice)"${on ? '' : ' disabled'}><span class="val">${t}%</span></div>
      ${modes.length && on ? `<div class="chips">${modes.map(x => `<button class="chip" type="button" data-hum-mode="${esc(x)}" aria-pressed="${x===a.mode}">${esc(x)}</button>`).join('')}</div>` : ''}
    </article>`;
  }
  if (d==='camera'){
    return `<article class="card camcard wide${un}" data-id="${id}">
      <button type="button" class="cam big" data-cam="${id}"><img alt="${nm}" src="${esc(deck.cameraSrc(e.entity_id, false))}"><span>${nm}</span><i class="live">${ico('eye',14)}实时</i></button>
    </article>`;
  }
  return null;
}
setInterval(() => { if (document.hidden) return; document.querySelectorAll('.camcard [data-cam] img').forEach(img => { img.src = deck.cameraSrc(img.closest('[data-cam]').dataset.cam, false); }); }, 10000);
document.addEventListener('click', ev => {
  const cam = ev.target.closest('[data-cam]'); if (cam && !cam.closest('.w-body')){ openCamera(cam.dataset.cam); return; }
  const v = ev.target.closest('[data-vac],[data-vac-speed],[data-hum-mode]');
  if (v){
    const vid = v.closest('.card').dataset.id, ve = S.entities[vid]; if (!ve) return;
    if (UNAVAIL.has(ve.state)) { toast('设备离线'); return; }
    if (v.dataset.vac) call('vacuum', v.dataset.vac, {}, vid);
    else if (v.dataset.vacSpeed) call('vacuum', 'set_fan_speed', { fan_speed:v.dataset.vacSpeed }, vid);
    else call('humidifier', 'set_mode', { mode:v.dataset.humMode }, vid);
    return;
  }
  const b = ev.target.closest('[data-wh],[data-wh-mode]'); if (!b) return;
  const id = b.closest('.card').dataset.id, e = S.entities[id]; if (!e) return;
  if (b.dataset.whMode) { call('water_heater', 'set_operation_mode', { operation_mode:b.dataset.whMode }, id); return; }
  const a = e.attributes, t = clamp((a.temperature ?? 50) + (b.dataset.wh==='up' ? 1 : -1) * (a.target_temp_step || 1), a.min_temp ?? 35, a.max_temp ?? 75);
  a.temperature = t; updateEntity(id);
  clearTimeout(tempTimers[id]); tempTimers[id] = setTimeout(() => call('water_heater', 'set_temperature', { temperature:t }, id), 500);
});

document.addEventListener('change', ev => {
  const r = ev.target; if (r.dataset.act!=='humid') return;
  call('humidifier', 'set_humidity', { humidity:Number(r.value) }, r.closest('.card').dataset.id);
});

/* ---------------- modal ---------------- */
function openModal(html, cls = ''){
  const m = $('#modal'); m.className = 'scrim modal ' + cls; m.querySelector('.mbox').innerHTML = `<button class="dock-x m-x" type="button" data-modal-close aria-label="关闭" data-kbd="Esc">×</button>` + html;
  m.hidden = false; return m.querySelector('.mbox');
}
function closeModal(){ const m = $('#modal'); m.hidden = true; m.querySelector('.mbox').innerHTML = ''; clearTimeout(S.modalT); }
$('#modal').addEventListener('click', ev => { if (ev.target.id==='modal' || ev.target.closest('[data-modal-close]')) closeModal(); });
document.addEventListener('keydown', ev => { if (ev.key==='Escape' && !$('#modal').hidden) closeModal(); });
function openDevice(id){ const e = S.entities[id]; if (!e) return; openModal(card(e), 'm-device'); }
function liveImg(img, id){
  let fallback = false;
  img.onerror = () => { if (fallback) return; fallback = true; const t = setInterval(() => { if (!img.isConnected) return clearInterval(t); img.src = deck.cameraSrc(id, false); }, 1000); img.src = deck.cameraSrc(id, false); };
  img.src = deck.cameraSrc(id, true);
  if (img.src.startsWith('data:')) img.onerror();
}

/* ---------------- cameras: HLS video, MJPEG fallback, multi-view wall, snapshot history ---------------- */
const HLS_CDN = 'https://cdn.jsdelivr.net/npm/hls.js@1.5.17/dist/hls.light.min.js';
let hlsLoading = null;
function loadHls(){
  if (window.Hls) return Promise.resolve(window.Hls);
  return hlsLoading ||= loadScript(SRV.on ? 'vendor/hls.light.min.js' : HLS_CDN, inlineLib('lib-hls')).then(() => window.Hls).catch(e => { hlsLoading = null; throw e; });
}
const camMode = () => S.cfg.camMode || 'auto';
const canStream = e => !!(e && (e.attributes.supported_features & 2));   // CameraEntityFeature.STREAM
async function hlsUrl(id){
  if (SRV.on) return (await api('POST', `api/camera/${encodeURIComponent(id)}/hls`)).url;
  const r = await send({ type:'camera/stream', entity_id:id, format:'hls' });
  return new URL(r.url, store.get('ha_url') || location.origin).href;
}
function camList(){
  const l = S.cfg.cameras.map(c => c.entity).filter(id => S.entities[id]);
  return l.length ? l : Object.keys(S.entities).filter(id => dom(id)==='camera');
}
/* Put a live view of camera `id` into `box`. opt.still: refresh snapshots instead of streaming. Returns a stop function (also box._stop). */
function mountLive(box, id, opt = {}){
  if (box._stop) box._stop();
  const e = S.entities[id], mode = opt.mode || camMode();
  let stopped = false, hls = null, timer = null;
  box.innerHTML = ''; box.dataset.live = id;
  const badge = t => { let b = box.querySelector('.lv-badge'); if (!b){ b = document.createElement('span'); b.className = 'lv-badge'; box.appendChild(b); } b.textContent = t; };
  const mkImg = () => { const i = document.createElement('img'); i.alt = (e ? name(e) : id) + ' 实时画面'; box.prepend(i); return i; };
  const still = (ms = 3000) => { const img = mkImg(); const tick = () => { if (stopped || !box.isConnected) return stop(); img.src = deck.cameraSrc(id, false); }; tick(); timer = setInterval(tick, ms); badge('快照'); };
  const mjpeg = () => { box.querySelectorAll('video').forEach(killVideo); liveImg(mkImg(), id); badge(S.live || SRV.on ? 'MJPEG' : '演示'); };
  const killVideo = v => { try { v.pause(); v.removeAttribute('src'); v.load(); } catch {} v.remove(); };
  async function video(){
    const url = await hlsUrl(id); if (stopped) return;
    const v = document.createElement('video'); v.muted = true; v.autoplay = true; v.playsInline = true; v.setAttribute('playsinline', ''); box.prepend(v);
    const fail = () => { if (stopped || v._failed) return; v._failed = true; if (hls){ hls.destroy(); hls = null; } mjpeg(); };
    const Hls = v.canPlayType('application/vnd.apple.mpegurl') ? null : await loadHls().catch(() => null);
    if (stopped) return;
    if (Hls && Hls.isSupported()){
      hls = new Hls({ lowLatencyMode:true, backBufferLength:10, liveSyncDurationCount:2, manifestLoadingMaxRetry:2, xhrSetup:x => { x.withCredentials = !!SRV.on; } });
      hls.on(Hls.Events.ERROR, (_, d) => { if (d.fatal) fail(); });
      hls.loadSource(url); hls.attachMedia(v);
    } else if (v.canPlayType('application/vnd.apple.mpegurl')){ v.src = url; v.onerror = fail; }
    else throw new Error('浏览器不支持 HLS');
    v.play().catch(() => {});
    // nothing decoded after 12 s → fall back so the tile is never stuck on black
    setTimeout(() => { if (!stopped && v.isConnected && !v._failed && v.readyState < 2) fail(); }, 12000);
    badge('HLS');
  }
  if (opt.still || mode==='snapshot') still(opt.interval);
  else if (!(S.live || SRV.on) || mode==='mjpeg' || (mode==='auto' && !canStream(e))) mjpeg();
  else video().catch(() => { if (!stopped) mjpeg(); });
  function stop(){
    stopped = true; clearInterval(timer);
    if (hls){ hls.destroy(); hls = null; }
    box.querySelectorAll('video').forEach(killVideo);
    box.querySelectorAll('img').forEach(i => { i.onerror = null; i.removeAttribute('src'); });
    box._stop = null;
  }
  box._stop = stop;
  return stop;
}
const stopLives = root => root.querySelectorAll('[data-live]').forEach(b => b._stop && b._stop());
closeModal = (orig => () => { stopLives($('#modal')); orig(); })(closeModal);
const fsBtn = `<button class="ghost mini" type="button" data-cam-fs>${ico('expand',14)}全屏</button>`;
function goFull(el){ (el.requestFullscreen || el.webkitRequestFullscreen || el.webkitEnterFullscreen || (() => {})).call(el); }

function openCamera(id){
  const e = S.entities[id]; if (!e) return;
  const many = camList().length > 1;
  const box = openModal(`<h3 class="m-title">${ico('camera',18)}${esc(name(e))}</h3><div class="live-view"></div>
    <div class="cam-bar"><span class="note">实时画面通过${SRV.on ? '寓控服务器' : ' Home Assistant'}转发</span><span class="cam-acts">${fsBtn}${many ? `<button class="ghost mini" type="button" data-cam-wall>${ico('grid',14)}监控墙</button>` : ''}${SRV.on ? `<button class="ghost mini" type="button" data-snaps>${ico('clock',14)}抓拍记录</button>` : ''}</span></div>`, 'm-camera');
  mountLive(box.querySelector('.live-view'), id);
}

function openCameraWall(focusId){
  const list = camList(); if (!list.length){ toast('没有摄像头'); return; }
  let n = +store.get('cam_grid') || (list.length > 4 ? 9 : list.length > 1 ? 4 : 1), page = 0, solo = focusId || null;
  const box = openModal(`<div class="cw-h"><h3 class="m-title">${ico('grid',18)}监控墙</h3>
    <div class="seg" role="tablist">${[1,4,9].map(k => `<button type="button" role="tab" data-grid="${k}">${k} 画面</button>`).join('')}</div>
    <div class="cw-pg"><button class="ghost mini" type="button" data-pg="-1" aria-label="上一页">‹</button><span></span><button class="ghost mini" type="button" data-pg="1" aria-label="下一页">›</button></div>
    <span class="cam-acts">${fsBtn}</span></div><div class="cw-grid"></div>
    <p class="note m-note">点画面放大，再点一次回到多画面。9 画面时用每 3 秒刷新的快照，省流量。</p>`, 'm-wall');
  const grid = box.querySelector('.cw-grid');
  const draw = () => {
    stopLives(grid);
    const k = solo ? 1 : n, pages = Math.max(1, Math.ceil(list.length / n)); page = Math.min(page, pages - 1);
    const ids = solo ? [solo] : list.slice(page * n, page * n + n);
    grid.style.setProperty('--cols', Math.sqrt(k));
    grid.innerHTML = ids.map(id => `<button type="button" class="cw-t" data-solo="${esc(id)}"><div class="live-view"></div><span class="cw-n">${esc(name(S.entities[id]))}</span></button>`).join('')
      + (!solo && ids.length < k ? '<div class="cw-t cw-empty"></div>'.repeat(k - ids.length) : '');
    grid.querySelectorAll('[data-solo]').forEach(b => mountLive(b.querySelector('.live-view'), b.dataset.solo, { still: k===9 && camMode()!=='hls', interval:3000 }));
    box.querySelectorAll('[data-grid]').forEach(b => b.setAttribute('aria-checked', String(!solo && +b.dataset.grid===n)));
    box.querySelector('.cw-pg').hidden = !!solo || pages < 2;
    box.querySelector('.cw-pg span').textContent = `${page + 1} / ${pages}`;
  };
  box.addEventListener('click', ev => {
    const t = ev.target.closest('button'); if (!t) return;
    if (t.dataset.grid){ n = +t.dataset.grid; solo = null; page = 0; store.set('cam_grid', String(n)); draw(); }
    else if (t.dataset.pg){ const pages = Math.ceil(list.length / n); page = (page + +t.dataset.pg + pages) % pages; draw(); }
    else if (t.dataset.solo){ solo = solo ? null : t.dataset.solo; draw(); }
  });
  draw();
}

/* doorbell snapshot history (server only) */
async function openSnapHistory(){
  if (!SRV.on) return;
  const box = openModal(`<h3 class="m-title">${ico('clock',18)}门铃抓拍记录</h3><div class="sh-days"></div><div class="sh-grid"><p class="note">正在读取…</p></div>`, 'm-snaps');
  let list = [];
  try { list = await api('GET', 'api/doorbell/snapshots?all=1'); } catch (e) { box.querySelector('.sh-grid').innerHTML = `<p class="note">${esc(e.message)}</p>`; return; }
  const dayOf = t => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  let day = null;
  const draw = () => {
    const days = [...new Set(list.map(s => dayOf(s.t)))];
    if (!days.includes(day)) day = days[0] || null;
    const today = dayOf(Date.now()), yest = dayOf(Date.now() - 864e5);
    box.querySelector('.sh-days').innerHTML = days.map(d => `<button type="button" class="chipbtn${d===day ? ' on' : ''}" data-day="${d}">${d===today ? '今天' : d===yest ? '昨天' : d.slice(5).replace('-', '月') + '日'}<small>${list.filter(s => dayOf(s.t)===d).length}</small></button>`).join('');
    const items = list.filter(s => dayOf(s.t)===day);
    box.querySelector('.sh-grid').innerHTML = items.length ? items.map(s => { const u = 'api/doorbell/snapshots/' + encodeURIComponent(s.file), d = new Date(s.t);
      return `<figure class="sh-it"><a href="${u}" target="_blank" rel="noopener"><img src="${u}" alt="${esc(fmtTime(s.t))} 抓拍" loading="lazy"></a><figcaption>${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}
        <span><a class="mini ghost" href="${u}" download="${esc(s.file)}">下载</a>${isAdmin() ? `<button class="mini danger" type="button" data-snap-del="${esc(s.file)}">删除</button>` : ''}</span></figcaption></figure>`; }).join('')
      : '<p class="note">还没有抓拍照片。在「设置 → 面板定制 → 智能门铃」里打开「门铃响时抓拍照片」。</p>';
  };
  box.addEventListener('click', async ev => {
    const t = ev.target.closest('button'); if (!t) return;
    if (t.dataset.day){ day = t.dataset.day; draw(); }
    else if (t.dataset.snapDel){
      if (t.dataset.armed!=='1'){ t.dataset.armed = '1'; t.textContent = '确认删除'; return; }
      try { await api('DELETE', 'api/doorbell/snapshots/' + encodeURIComponent(t.dataset.snapDel)); list = list.filter(s => s.file!==t.dataset.snapDel); draw(); toast('已删除'); } catch (e) { toast(e.message); }
    }
  });
  draw();
}
document.addEventListener('click', ev => {
  const t = ev.target.closest('[data-cam-wall],[data-cam-fs],[data-snaps]'); if (!t) return;
  if (t.hasAttribute('data-cam-wall')) openCameraWall();
  else if (t.hasAttribute('data-snaps')) openSnapHistory();
  else { const v = t.closest('.mbox').querySelector('.cw-grid, .live-view'); if (v) goFull(v); }
});
deck.openCameraWall = id => openCameraWall(id);
deck.openSnapshots = () => openSnapHistory();

/* ---------------- doorbell (智能门铃) ---------------- */
function watchDoorbell(id, n, o){
  if (SRV.on) return;                       // the server handles it and broadcasts deck_doorbell
  const c = S.cfg.doorbell; if (!c.trigger || id!==c.trigger || !n || !o) return;
  const d = dom(id), hit = ['event','button','input_button'].includes(d) ? n.state!==o.state : n.state==='on' && o.state!=='on';
  if (hit && !UNAVAIL.has(n.state)) showDoorbell({ camera:c.camera, lock:c.lock, t:Date.now() });
}
function chime(){
  try {
    const ac = S.ac ||= new (window.AudioContext || window.webkitAudioContext)();
    [[659, 0], [523, .45]].forEach(([f, t]) => { const o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = f; o.connect(g); g.connect(ac.destination);
      g.gain.setValueAtTime(.0001, ac.currentTime + t); g.gain.exponentialRampToValueAtTime(.3, ac.currentTime + t + .02); g.gain.exponentialRampToValueAtTime(.0001, ac.currentTime + t + .9); o.start(ac.currentTime + t); o.stop(ac.currentTime + t + 1); });
  } catch {}
}
function showDoorbell(m){
  exitSaver(true);
  const camera = m.camera, lock = m.lock;
  const box = openModal(`<div class="bell-h"><span class="bell-ic">${ico('bell',22)}</span><div><h3>${m.test ? '门铃测试' : '有人按门铃'}</h3><p class="note">${fmtTime(m.t || Date.now())}</p></div></div>
    ${camera ? `<div class="live-view"><img alt="门口实时画面"></div>` : `<p class="note">没有设置门口摄像头。可以在「设置 → 面板定制 → 智能门铃」里选择。</p>`}
    ${lock ? `<div class="swipe" id="swipe"><div class="sw-track"><span class="sw-text">向右滑动开门</span><div class="sw-thumb" role="slider" aria-label="向右滑动开门" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" tabindex="0">${ico('unlock',20)}</div></div></div>` : ''}
    ${SRV.on ? `<div class="snaps" id="snaps"></div>` : ''}`, 'm-bell');
  if (camera) liveImg(box.querySelector('.live-view img'), camera);
  if (lock) swipeToUnlock(box.querySelector('#swipe'), lock);
  if (SRV.on) api('GET', 'api/doorbell/snapshots').then(l => {
    const el = box.querySelector('#snaps'); if (!el || !l.length) return;
    el.innerHTML = `<span class="ad-lbl sh-lbl">最近抓拍<button class="ghost mini" type="button" data-snaps>全部记录</button></span><div class="snap-row">${l.slice(0, 12).map(s => `<a href="api/doorbell/snapshots/${encodeURIComponent(s.file)}" target="_blank" rel="noopener"><img src="api/doorbell/snapshots/${encodeURIComponent(s.file)}" alt="${esc(fmtTime(s.t))} 抓拍" loading="lazy"></a>`).join('')}</div>`;
  }).catch(() => {});
  chime(); clearTimeout(S.modalT); S.modalT = setTimeout(closeModal, 90e3);
}
function swipeToUnlock(root, lock){
  const thumb = root.querySelector('.sw-thumb'), track = root.querySelector('.sw-track');
  let x0 = null, max = 0, done = false;
  const set = x => { thumb.style.transform = `translateX(${x}px)`; root.style.setProperty('--p', (x / max).toFixed(3)); thumb.setAttribute('aria-valuenow', Math.round(x / max * 100)); };
  const unlock = async () => {
    done = true; root.classList.add('ok'); root.querySelector('.sw-text').textContent = '正在开门…';
    try {
      if (SRV.on) await api('POST', 'api/doorbell/unlock', {}); else await call('lock', 'unlock', {}, lock);
      root.querySelector('.sw-text').textContent = '门已打开'; thumb.innerHTML = ico('unlock', 20);
      setTimeout(closeModal, 2500);
    } catch (e) { root.classList.remove('ok'); done = false; set(0); root.querySelector('.sw-text').textContent = '开门失败：' + e.message; }
  };
  thumb.addEventListener('pointerdown', ev => { if (done) return; x0 = ev.clientX; max = track.clientWidth - thumb.offsetWidth - 8; thumb.setPointerCapture(ev.pointerId); thumb.style.transition = 'none'; });
  thumb.addEventListener('pointermove', ev => { if (x0==null) return; set(clamp(ev.clientX - x0, 0, max)); });
  thumb.addEventListener('pointerup', ev => { if (x0==null) return; const x = clamp(ev.clientX - x0, 0, max); x0 = null; thumb.style.transition = ''; if (x > max * .9) { set(max); unlock(); } else set(0); });
  thumb.addEventListener('keydown', ev => { if ((ev.key==='Enter' || ev.key==='ArrowRight') && !done){ max = track.clientWidth - thumb.offsetWidth - 8; set(max); unlock(); } });
}

/* ---------------- earthquake early warning overlay (地震预警) ---------------- */
function speak(text){ try { const u = new SpeechSynthesisUtterance(text); u.lang = 'zh-CN'; u.rate = 1.05; speechSynthesis.cancel(); speechSynthesis.speak(u); } catch {} }
function beep(f = 880, d = .12){ try { const ac = S.ac ||= new (window.AudioContext || window.webkitAudioContext)(); const o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = f; o.connect(g); g.connect(ac.destination); g.gain.value = .25; o.start(); o.stop(ac.currentTime + d); } catch {} }
function showEEW(e){
  exitSaver(true);
  const ov = $('#eew'); ov.hidden = false; ov.classList.toggle('test', !!e.test);
  clearInterval(S.eewT);
  const level = e.intensity >= 5 ? '强烈' : e.intensity >= 3 ? '明显' : '轻微';
  ov.innerHTML = `<div class="eew-box" role="alertdialog" aria-labelledby="eewT">
    <div class="eew-h"><span class="eew-badge">${ico('quake',18)}${e.test ? '模拟测试' : '地震预警'}</span>${e.test ? '' : `<span class="eew-src">来源：${esc(e.srcName || '')}</span>`}</div>
    <h2 id="eewT">${esc(e.place)} <b>${Number(e.mag).toFixed(1)}</b> 级</h2>
    <div class="eew-cd"><span id="eewSec">--</span><small id="eewUnit">秒后横波到达</small></div>
    <div class="eew-grid"><div><small>预估本地烈度</small><b>${e.intensity ?? '—'}<i>度</i></b><span>${level}震感</span></div><div><small>距离你家</small><b>${e.distance ?? '—'}<i>公里</i></b></div><div><small>震源深度</small><b>${e.depth ?? '—'}<i>公里</i></b></div></div>
    <p class="eew-tip">${e.intensity >= 4 ? '立即躲到坚固的桌子下或承重墙角，护住头颈，远离窗户和吊灯。不要乘电梯。' : '保持冷静。震感可能比较明显，远离窗户和悬挂物。'}</p>
    <p class="note eew-note">烈度和到达时间是根据震级和距离估算的，仅供参考，以官方发布为准。</p>
    <button class="primary" type="button" id="eewClose">我知道了</button></div>`;
  $('#eewClose').addEventListener('click', () => { ov.hidden = true; clearInterval(S.eewT); try { speechSynthesis.cancel(); } catch {} });
  const secs0 = Math.round((e.arrive - Date.now()) / 1000);
  if (e.tts !== false) speak(`${e.test ? '测试，' : ''}地震预警。${e.place}发生${Number(e.mag).toFixed(1)}级地震，${secs0 > 0 ? `预计${secs0}秒后到达` : '地震波已到达'}，预估烈度${e.intensity}度。`);
  const tickEEW = () => {
    const s = Math.round((e.arrive - Date.now()) / 1000);
    $('#eewSec').textContent = s > 0 ? s : '已到达'; $('#eewUnit').textContent = s > 0 ? '秒后横波到达' : '注意防护';
    ov.classList.toggle('arrived', s <= 0);
    if (s > 0 && s <= 10) beep(s <= 3 ? 1200 : 880);
    if (s < -120){ ov.hidden = true; clearInterval(S.eewT); }
  };
  tickEEW(); S.eewT = setInterval(tickEEW, 1000);
}

/* ---------------- AI assistant (智能管家) ---------------- */
S.chat = [];
$('#aiDrawer .ad-ic').innerHTML = ico('bot', 16);
function renderChat(){
  const list = $('#aiList');
  list.innerHTML = S.chat.length ? S.chat.map(m => `<li class="msg ${m.role}${m.pending ? ' pending' : ''}"><p>${esc(m.content)}</p>${m.actions?.length ? `<small>${ico('spark',12)}执行了 ${m.actions.length} 个操作${m.via==='fast' ? '（快速通道）' : ''}</small>` : ''}</li>`).join('')
    : `<li class="ai-empty"><b>想做什么，直接说</b><p>${SRV.on ? '例如「打开客厅灯」「空调调到 26 度」「我要睡觉了」。简单指令走本地快速通道，不消耗 AI 额度。' : '智能管家需要寓控服务端。用 Docker 部署服务端后，这里就能用文字或语音控制全屋设备。'}</p></li>`;
  list.scrollTop = list.scrollHeight;
  $('#aiSug').hidden = S.chat.length > 0 || !SRV.on;
}
async function askAI(text){
  text = text.trim(); if (!text) return;
  if (!SRV.on){ toast('智能管家需要寓控服务端'); return; }
  S.chat.push({ role:'user', content:text }); const pend = { role:'assistant', content:'正在思考…', pending:true }; S.chat.push(pend); renderChat();
  try {
    const r = await api('POST', 'api/ai/chat', { messages:S.chat.filter(m => !m.pending).slice(-10).map(m => ({ role:m.role, content:m.content })) });
    Object.assign(pend, { content:r.reply, actions:r.actions, via:r.via, pending:false });
    if (r.reply && S.speakReplies) speak(r.reply);
  } catch (e) { Object.assign(pend, { content:'出错了：' + e.message, pending:false }); }
  renderChat();
}
$('#aiBtn').addEventListener('click', () => { const d = $('#aiDrawer'); d.hidden = !d.hidden; if (!d.hidden){ renderChat(); setTimeout(() => $('#aiIn').focus(), 50); } });
$('#aiForm').addEventListener('submit', ev => { ev.preventDefault(); const t = $('#aiIn').value; $('#aiIn').value = ''; askAI(t); });
$('#aiSug').addEventListener('click', ev => { const b = ev.target.closest('button'); if (b) askAI(b.textContent); });
$('#aiClose').addEventListener('click', () => { $('#aiDrawer').hidden = true; });
(() => {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition, mic = $('#aiMic');
  mic.innerHTML = ico('mic', 18);
  if (!SR){ mic.hidden = true; return; }
  let rec = null;
  mic.addEventListener('click', () => {
    if (rec){ rec.stop(); return; }
    rec = new SR(); rec.lang = 'zh-CN'; rec.interimResults = true;
    mic.classList.add('rec'); $('#aiIn').placeholder = '正在听…';
    rec.onresult = ev => { const t = [...ev.results].map(r => r[0].transcript).join(''); $('#aiIn').value = t; if (ev.results[ev.results.length-1].isFinal){ S.speakReplies = true; $('#aiIn').value = ''; askAI(t); } };
    rec.onerror = ev => { if (ev.error!=='aborted') toast(ev.error==='not-allowed' ? '浏览器没有允许使用麦克风' : '语音识别不可用：' + ev.error); };
    rec.onend = () => { rec = null; mic.classList.remove('rec'); $('#aiIn').placeholder = '说点什么，例如：把客厅灯调暗一点'; };
    rec.start();
  });
})();

/* ---------------- screensaver (屏保) ---------------- */
let idleT = 0;
function setupSaver(){
  const sv = displayCfg().saver;
  clearTimeout(idleT);
  if (!sv.enabled) return;
  const arm = () => { clearTimeout(idleT); idleT = setTimeout(() => enterSaver(), Math.max(10, sv.idle) * 1000); };
  if (!S.saverArmed){ S.saverArmed = true; ['pointerdown','keydown','wheel','touchstart'].forEach(t => addEventListener(t, () => { if (displayCfg().saver.enabled && !S.saver) arm(); }, { passive:true, capture:true })); }
  arm();
}
function enterSaver(mode){
  if (S.saver) return;
  const sv = displayCfg().saver; mode = mode || sv.mode;
  if (S.dock) closeDock(); closeModal(); $('#bellDrawer').hidden = true; $('#aiDrawer').hidden = true;
  if (S.page!=='home') showPage('home');
  S.saver = mode; S.saverAt = Date.now();
  document.documentElement.classList.add('saver', 'saver-' + mode);
  $('#saver').hidden = false; $('#saver').dataset.pos = sv.pos || 'bl';
  saverTick(new Date());
  if (mode==='plan' || mode==='clock'){ S.room = 'all'; M3.focusKey = null; setTimeout(() => { resize3D(); applyView(true); homeView(true); }, 60); }
}
function exitSaver(silent){
  if (!S.saver) return;
  document.documentElement.classList.remove('saver', 'saver-' + S.saver);
  S.saver = null; $('#saver').hidden = true;
  setTimeout(() => { resize3D(); applyView(true); }, 60);
  if (!silent) setupSaver();
}
// any touch wakes the screen and is not passed on to the controls underneath
['pointerdown','keydown'].forEach(t => addEventListener(t, ev => {
  if (!S.saver || Date.now() - S.saverAt < 600) return;
  ev.preventDefault(); ev.stopPropagation(); exitSaver();
  addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); }, { capture:true, once:true });
}, { capture:true }));
function saverTick(d){
  if (!S.saver) return;
  const p = n => String(n).padStart(2,'0'), sv = displayCfg().saver, w = weatherEntity();
  const temps = Object.values(S.entities).filter(e => isRoomTemp(e) && !isNaN(+e.state));
  const vars = { TIME:`${p(d.getHours())}:${p(d.getMinutes())}`, SECONDS:p(d.getSeconds()), DATE:`${d.getMonth()+1}月${d.getDate()}日 星期${WEEK[d.getDay()]}`,
    WEATHER_STATE: w ? (WX[w.state] || w.state) : '', WEATHER_TEMP: w ? Math.round(w.attributes.temperature) + '°' : '',
    INDOOR_TEMP: temps.length ? (temps.reduce((s,e) => s + +e.state, 0)/temps.length).toFixed(1) + '°' : '' };
  const tpl = S.saver==='custom' && sv.html.trim() ? sv.html
    : `<div class="sv-time">{{TIME}}<span>{{SECONDS}}</span></div><div class="sv-date">{{DATE}}</div><div class="sv-wx">{{WEATHER_STATE}} {{WEATHER_TEMP}}<span>室内 {{INDOOR_TEMP}}</span></div>`;
  $('#saver').innerHTML = tpl.replace(/\{\{\s*(\w+)\s*\}\}/g, (m, k) => esc(vars[k] ?? ''));
}

/* ---------------- debug overlay ---------------- */
(() => {
  let frames = 0, last = performance.now(), fps = 0;
  const loop = t => {
    requestAnimationFrame(loop); frames++;
    if (t - last < 1000) return;
    fps = frames; frames = 0; last = t;
    const el = $('#debug'); if (el.hidden) return;
    const tri = M3.renderer ? M3.renderer.info.render.triangles : 0;
    el.textContent = `FPS ${fps}   消息 ${S.msgCount || 0}/s\n实体 ${Object.keys(S.entities).length}   模式 ${SRV.on ? '服务端' : S.live ? '直连 HA' : '演示'}\n缩放 ×${S.zoom || 1}   性能 ${displayCfg().perf}\n3D ${M3.root ? tri + ' 三角面' : '未使用'}   视口 ${innerWidth}×${innerHeight}`;
    S.msgCount = 0;
  };
  requestAnimationFrame(loop);
})();
