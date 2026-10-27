/* ---------------- icon library (图标素材库) ----------------
   cfg.icons.lib: [{ id, name, svg, mono }]   cfg.icons.map: { entity_id: { off:'b:bulb' | 'l:<id>', on:... } } */
function sanitizeSvg(text){
  if (text.length > 80000) throw new Error('SVG 超过 80 KB，太大了');
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml'), svg = doc.documentElement;
  if (!svg || svg.nodeName.toLowerCase()!=='svg' || doc.getElementsByTagName('parsererror').length) throw new Error('不是有效的 SVG 文件');
  svg.querySelectorAll('script,foreignObject,iframe,object,embed,audio,video,style,image,use[href^="http"]').forEach(n => n.remove());
  for (const el of [svg, ...svg.querySelectorAll('*')]){
    for (const a of [...el.attributes]){
      const n = a.name.toLowerCase(), v = a.value.trim();
      if (n.startsWith('on') || ((n==='href' || n==='xlink:href') && !v.startsWith('#')) || /url\(\s*['"]?(?!#)/i.test(v) || /javascript:/i.test(v)) el.removeAttribute(a.name);
    }
  }
  if (!svg.getAttribute('viewBox')){ const w = parseFloat(svg.getAttribute('width')) || 24, h = parseFloat(svg.getAttribute('height')) || 24; svg.setAttribute('viewBox', `0 0 ${w} ${h}`); }
  svg.removeAttribute('width'); svg.removeAttribute('height'); svg.removeAttribute('class'); svg.removeAttribute('style');
  svg.setAttribute('aria-hidden', 'true');
  return new XMLSerializer().serializeToString(svg);
}
const iconLib = () => S.cfg.icons.lib;
function icoRef(ref, size = 20){
  if (!ref) return '';
  if (ref.startsWith('l:')){ const it = iconLib().find(i => i.id===ref.slice(2)); return it ? `<span class="cico${it.mono ? ' mono' : ''}" style="width:${size}px;height:${size}px">${it.svg}</span>` : ''; }
  return ico(ref.replace(/^b:/, ''), size);
}
function devIconHTML(e, fallback, size = 20){
  const m = S.cfg.icons.map[e.entity_id]; if (!m) return fallback;
  const ref = isOn(e) ? (m.on || m.off) : (m.off || m.on);
  return ref ? icoRef(ref, size) || fallback : fallback;
}
deck.devIcon = (id, fallbackName, size = 18) => { const e = S.entities[id]; return e ? devIconHTML(e, ico(fallbackName, size), size) : ico(fallbackName, size); };

// use custom icons on device cards, 3D hotspots and scene buttons
card = (orig => e => {
  const h = orig(e); if (!S.cfg.icons.map[e.entity_id]) return h;
  const size = /class="card sens/.test(h) ? 16 : 22;
  return h.replace(/(<div class="ic"[^>]*>)[\s\S]*?(<\/div>)/, (x, a, b) => a + devIconHTML(e, '', size) + b);
})(card);
hsHTML = (orig => (e, p3) => {
  const h = orig(e, p3); if (!S.cfg.icons.map[e.entity_id] || !h.includes('class="hd"')) return h;
  return h.replace(/(<span class="hd">)[\s\S]*?(<\/span>)/, (x, a, b) => a + devIconHTML(e, '', 20) + b);
})(hsHTML);
renderScenes = (orig => () => {
  orig();
  document.querySelectorAll('[data-scene]').forEach(b => { const e = S.entities[b.dataset.scene]; if (e && S.cfg.icons.map[e.entity_id]) b.querySelector('.ic').innerHTML = devIconHTML(e, '', 16); });
})(renderScenes);

/* ---------- picker ---------- */
const BUILTIN_ICONS = ['bulb','plug','fan','thermo','drop','bolt','curtain','tv','lock','unlock','motion','door','snow','sun','spark','home','moon','film','out','sofa','bed','pot','book','bath','tree','camera','water','heater','vacuum','washer','fridge','speaker','shirt','humid','alarm','power','cloud','wind','star','shield','monitor','bell','hub','globe','layers','chart','msg','pin','clock','key','cpu','bot','grid'];
function openIconPicker(id){
  const e = S.entities[id]; if (!e) return;
  const two = ['light','switch','fan','input_boolean','lock','cover','media_player','climate','water_heater'].includes(dom(id));
  const cur = { ...(S.cfg.icons.map[id] || {}) };
  let slot = 'off';
  const cell = ref => `<button type="button" class="ip-c" data-ref="${esc(ref)}" aria-label="${esc(ref.startsWith('l:') ? (iconLib().find(i => 'l:' + i.id===ref)?.name || '') : ref.slice(2))}">${icoRef(ref, 26)}</button>`;
  const box = openModal(`<h3 class="m-title">更换图标：${esc(name(e))}</h3>
    ${two ? `<div class="seg" role="tablist"><button type="button" role="tab" data-slot="off" aria-checked="true">关闭时</button><button type="button" role="tab" data-slot="on" aria-checked="false">开启时</button></div>` : ''}
    <div class="ip-prev"><span><small>${two ? '关闭时' : '当前'}</small><i data-prev="off"></i></span>${two ? '<span><small>开启时</small><i data-prev="on"></i></span>' : ''}</div>
    ${iconLib().length ? `<span class="ad-lbl">图标素材库</span><div class="ip-grid">${iconLib().map(i => cell('l:' + i.id)).join('')}</div>` : `<p class="note">素材库还是空的。可以在「设置 → 面板定制 → 图标素材库」里上传 SVG 图标。</p>`}
    <span class="ad-lbl">内置图标</span><div class="ip-grid">${BUILTIN_ICONS.filter(n => P[n]).map(n => cell('b:' + n)).join('')}</div>
    <div class="actions"><button class="primary" type="button" id="ipSave">保存</button><button class="ghost" type="button" id="ipReset">恢复默认图标</button></div>`, 'm-icons');
  const prev = () => {
    box.querySelectorAll('[data-prev]').forEach(el => { const r = cur[el.dataset.prev] || (el.dataset.prev==='on' ? cur.off : cur.on); el.innerHTML = r ? icoRef(r, 30) : ico(devIcon(e), 30); });
    box.querySelectorAll('.ip-c').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.ref===cur[slot])));
  };
  box.addEventListener('click', ev => {
    const t = ev.target.closest('button'); if (!t) return;
    if (t.dataset.slot){ slot = t.dataset.slot; box.querySelectorAll('[data-slot]').forEach(b => b.setAttribute('aria-checked', String(b===t))); prev(); }
    else if (t.dataset.ref){ cur[slot] = t.dataset.ref; prev(); }
    else if (t.id==='ipSave' || t.id==='ipReset'){
      if (t.id==='ipReset' || (!cur.on && !cur.off)) delete S.cfg.icons.map[id]; else S.cfg.icons.map[id] = cur;
      saveCfg(); WN = {}; applyCode(); refreshPlan(); closeModal(); if (!$('#settingsPage').hidden) renderSettings(); toast('图标已更新');
    }
  });
  prev();
}

/* ---------- settings: 图标素材库 ---------- */
function stIconLib(){
  const lib = iconLib(), used = {};
  Object.values(S.cfg.icons.map).forEach(m => [m.on, m.off].forEach(r => { if (r && r.startsWith('l:')) used[r.slice(2)] = (used[r.slice(2)] || 0) + 1; }));
  return G('star', '图标素材库', '上传自己的 SVG 图标，再到「设备监控 → 设备」里点设备前面的图标更换。开和关可以用不同的图标。上传时会自动去掉脚本和外部链接。',
    `<div class="ic-lib">${lib.map(i => `<div class="ic-it" data-icid="${esc(i.id)}"><span class="ic-pv">${icoRef('l:' + i.id, 34)}</span>
      <input type="text" data-icname value="${esc(i.name)}" aria-label="图标名称"><label class="ad-chk"><input type="checkbox" data-icmono${i.mono ? ' checked' : ''}>跟随主题色</label>
      <small>${used[i.id] ? `${used[i.id]} 处在用` : '未使用'}</small><button class="mini danger" type="button" data-icdel>删除</button></div>`).join('') || '<p class="note">还没有图标。</p>'}</div>
     <details class="st-det"><summary>粘贴 SVG 代码</summary><div class="st-form"><input type="text" id="icPasteName" placeholder="图标名称，例如 吸顶灯"><textarea class="code sm" id="icPaste" spellcheck="false" placeholder="<svg viewBox=&quot;0 0 24 24&quot;>…</svg>"></textarea><div><button class="ghost" type="button" data-icpaste>添加</button></div></div></details>
     <p class="note">「跟随主题色」会把图标的颜色换成面板当前的文字颜色和点亮颜色，适合单色线条图标；彩色图标请关掉它。</p>`,
    `<button class="primary st-hb" type="button" data-icupload>${ico('plus',15)}上传 SVG 图标</button>`);
}
function addIcons(items){
  let ok = 0, bad = [];
  for (const { name: nm, text } of items){
    try { iconLib().push({ id:'i' + Date.now().toString(36) + Math.random().toString(36).slice(2,5), name:nm.slice(0, 24) || '图标', svg:sanitizeSvg(text), mono:!/fill="#|stroke="#|fill:#|stroke:#/i.test(text) }); ok++; }
    catch (e) { bad.push(`${nm}：${e.message}`); }
  }
  if (ok){ saveCfg(); renderSettings(); }
  toast(ok ? `已添加 ${ok} 个图标${bad.length ? `，${bad.length} 个失败` : ''}` : '没有添加成功：' + bad.join('；'));
}
stMain.addEventListener('click', ev => {
  const t = ev.target.closest('button'); if (!t) return;
  if (t.dataset.icpick){ openIconPicker(t.dataset.icpick); return; }
  if (t.hasAttribute('data-icupload')){
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.svg,image/svg+xml'; inp.multiple = true;
    inp.onchange = async () => addIcons(await Promise.all([...inp.files].map(async f => ({ name:f.name.replace(/\.svg$/i, ''), text:await f.text() }))));
    inp.click(); return;
  }
  if (t.hasAttribute('data-icpaste')){ const text = $('#icPaste').value.trim(); if (!text){ toast('先粘贴 SVG 代码'); return; } addIcons([{ name:$('#icPasteName').value.trim(), text }]); return; }
  const it = t.closest('[data-icid]');
  if (it && t.hasAttribute('data-icdel')){
    if (t.dataset.armed!=='1'){ t.dataset.armed = '1'; t.textContent = '确认删除'; return; }
    const id = it.dataset.icid; S.cfg.icons.lib = iconLib().filter(i => i.id!==id);
    for (const [k, m] of Object.entries(S.cfg.icons.map)){ for (const s of ['on','off']) if (m[s]==='l:' + id) delete m[s]; if (!m.on && !m.off) delete S.cfg.icons.map[k]; }
    saveCfg(); WN = {}; applyCode(); renderSettings();
  }
});
stMain.addEventListener('change', ev => {
  const t = ev.target, it = t.closest('[data-icid]'); if (!it) return;
  const i = iconLib().find(i => i.id===it.dataset.icid); if (!i) return;
  if (t.hasAttribute('data-icname')) i.name = t.value.trim() || i.name;
  if (t.hasAttribute('data-icmono')) i.mono = t.checked;
  saveCfg(); WN = {}; applyCode(); refreshPlan(); if (t.hasAttribute('data-icmono')) renderSettings();
});
