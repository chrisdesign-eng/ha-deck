/* ---------------- settings page (设置) ----------------
   Fields bind with data-bind="<scope>:<path>":
     cfg:   shared panel config (all devices)       disp: display settings of the current 显示方案
     srv:   server settings (admin, server mode)    loc:  this device only (localStorage)          */
const ST_SECTIONS = [
  ['display', '显示配置', 'palette', '背景、页面尺寸、字体大小与显示方案'],
  ['panel', '面板定制', 'layout', '楼层与户型、浮动卡片、侧边栏组件、门铃监控、天气、能耗与内嵌页面'],
  ['devices', '设备监控', 'cpu', '常用设备、房间、设备与场景'],
  ['advanced', '高级功能', 'bolt', '性能、屏保、地震预警、推送通知与自定义代码'],
  ['ai', '智能管家', 'bot', 'AI 模型、语音设备接口与消息机器人'],
  ['system', '系统设置', 'gear', '服务器节点、账号与安全、语言、备份与更新']
];
P.gear = '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>';
S.stSec = 'display'; S.adminUnlocked = false; S.draft = null;
const MEMBER_SECTIONS = ['display', 'system'];

function openSettings(sec){
  if (sec) S.stSec = sec;
  if (SRV.on && !isAdmin() && !MEMBER_SECTIONS.includes(S.stSec)) S.stSec = 'display';
  $('#settingsPage').hidden = false; document.documentElement.classList.add('st-open');
  renderSettings(); loadServerSettings();
}
function closeSettings(){ $('#settingsPage').hidden = true; document.documentElement.classList.remove('st-open'); }
function defaultUrl(){ return (location.port==='8123' || location.pathname.startsWith('/local/')) ? location.origin : 'http://homeassistant.local:8123'; }
function showErr(msg){ const e = $('#connErr'); if (e){ e.textContent = msg; e.hidden = false; } if (!e || $('#settingsPage').hidden) toast(msg); }
const devIcon = e => { const k = kindOf(e), dc = e.attributes.device_class;
  return {light:'bulb', switch:'plug', fan:'fan', climate:'thermo', cover:'curtain', media:'tv', lock:'lock'}[k] || ({temperature:'thermo', humidity:'drop', power:'bolt', motion:'motion', occupancy:'motion', door:'door', window:'door'}[dc] || (dom(e.entity_id)==='camera' ? 'camera' : dom(e.entity_id)==='water_heater' ? 'water' : 'spark')); };
const opt = (v, label, cur) => `<option value="${esc(v)}"${String(v)===String(cur) ? ' selected' : ''}>${esc(label)}</option>`;
const fmtSize = n => n > 1048576 ? (n/1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n/1024)) + ' KB';

async function loadServerSettings(force){
  if (!SRV.on || !isAdmin()) return;
  try {
    if (force || !SRV.settings){ const r = await api('GET', 'api/settings'); SRV.settings = r.settings; SRV.presets = r.presets; SRV.channels = r.channels; }
    SRV.status = await api('GET', 'api/status');
    if (!SRV.models) SRV.models = await api('GET', 'api/models');
    if (!$('#settingsPage').hidden && !document.activeElement?.closest?.('#stMain')) renderSettings();
  } catch (e) { toast('读取服务器设置失败：' + e.message); }
}

/* ---------- binding ---------- */
const getP = (o, p) => p.split('.').reduce((a, k) => a == null ? a : a[k], o);
const setP = (o, p, v) => { const ks = p.split('.'), last = ks.pop(); const t = ks.reduce((a, k) => a[k] ??= {}, o); t[last] = v; };
function scopeObj(sc){ return sc==='cfg' ? S.cfg : sc==='disp' ? displayTarget() : sc==='srv' ? SRV.settings : null; }
function bindGet(b){
  const [sc, path] = b.split(/:(.*)/);
  if (sc==='loc') return store.get(path);
  if (sc==='disp'){ const v = getP(displayTarget(), path); return v===undefined ? getP(S.cfg.display, path) : v; }
  return getP(scopeObj(sc) || {}, path);
}
let srvT;
function bindSet(b, v){
  const [sc, path] = b.split(/:(.*)/);
  if (sc==='loc'){ store.set(path, v); return afterBind(sc, path); }
  const o = scopeObj(sc); if (!o) return;
  if (sc==='disp' && path.startsWith('saver.')){ o.saver = { ...(o.saver || displayCfg().saver) }; }
  setP(o, path, v);
  if (sc==='srv'){ clearTimeout(srvT); saveState('saving'); srvT = setTimeout(saveServerSettings, 700); }
  else saveCfg();
  afterBind(sc, path);
}
async function saveServerSettings(){
  try { const r = await api('PUT', 'api/settings', SRV.settings); SRV.settings = r.settings; saveState('saved'); setTimeout(() => loadServerSettings(), 1500); }
  catch (e) { saveState('error'); toast('服务器设置没能保存：' + e.message); }
}
function afterBind(sc, path){
  const top = path.split('.')[0];
  if (sc==='disp' || top==='display') applyDisplay();
  if (sc==='cfg'){
    if (['title','accent','show'].includes(top)) applyLook();
    if (['show','widgets','weather','energy','cameras','fav','roomNames','names','devHidden','roomHidden','sceneHidden','pages'].includes(top)){ WN = {}; applyCode(); }
  }
  if (sc==='loc' && path==='deck_lang') applyLang();
}
function coerce(el){
  const t = el.dataset.type;
  if (el.type==='checkbox') return el.checked;
  if (t==='num') return el.value==='' ? '' : Number(el.value);
  if (t==='list') return el.value.split(/[,，\n]+/).map(x => x.trim()).filter(Boolean);
  return el.value;
}

/* ---------- small builders ---------- */
const G = (icon, title, desc, body, head = '', attrs = '') => `<section class="st-g"${attrs}><div class="st-gh"><span class="st-gi">${ico(icon, 18)}</span><div class="st-gt"><h3>${title}</h3>${desc ? `<p>${desc}</p>` : ''}</div>${head}</div>${body ? `<div class="st-gb">${body}</div>` : ''}</section>`;
const ROW = (label, ctl, hint = '', cls = '') => `<div class="st-row ${cls}"><div class="st-rl"><b>${label}</b>${hint ? `<small>${hint}</small>` : ''}</div><div class="st-rc">${ctl}</div></div>`;
const TG = b => `<label class="tg"><input type="checkbox" data-bind="${b}"${bindGet(b) ? ' checked' : ''}><span aria-hidden="true"></span></label>`;
const TXT = (b, ph = '', extra = '') => `<input type="text" data-bind="${b}" value="${esc(bindGet(b) ?? '')}" placeholder="${esc(ph)}" ${extra}>`;
const SECRET = (b, ph = '') => { const v = bindGet(b); return `<input type="password" data-bind="${b}" data-secret value="" placeholder="${v==='__SET__' ? '已保存（不显示），重新输入可替换' : esc(ph)}" autocomplete="new-password">`; };
const NUM = (b, min, max, step = 1, extra = '') => `<input type="number" data-bind="${b}" data-type="num" value="${esc(bindGet(b) ?? '')}" min="${min}" max="${max}" step="${step}" ${extra}>`;
const RNG = (b, min, max, step, unit) => { const v = bindGet(b); return `<div class="st-range"><input type="range" data-bind="${b}" data-type="num" min="${min}" max="${max}" step="${step}" value="${v}" style="--pct:${(v-min)/(max-min)*100}%;--c:var(--ice)"><output>${v}</output><span>${unit}</span></div>`; };
const SEG = (b, opts) => { const v = bindGet(b); return `<div class="seg" role="radiogroup">${opts.map(([k, l]) => `<button type="button" role="radio" data-seg="${b}" data-v="${esc(k)}" aria-checked="${String(v)===String(k)}">${l}</button>`).join('')}</div>`; };
const SEL = (b, opts, num) => `<select data-bind="${b}"${num ? ' data-type="num"' : ''}>${opts.map(([k, l]) => opt(k, l, bindGet(b))).join('')}</select>`;
const LIST = (b, ph) => `<input type="text" data-bind="${b}" data-type="list" value="${esc((bindGet(b) || []).join('，'))}" placeholder="${esc(ph)}">`;
function entList(domains){
  const id = 'dl-' + domains.join('-');
  let dl = document.getElementById(id);
  if (!dl){ dl = document.createElement('datalist'); dl.id = id; $('#stLists').appendChild(dl); }
  dl.innerHTML = Object.values(S.entities).filter(e => domains.includes(dom(e.entity_id)) || domains.includes('*')).sort((a,b) => a.entity_id.localeCompare(b.entity_id))
    .map(e => `<option value="${esc(e.entity_id)}">${esc(name(e))}</option>`).join('');
  return id;
}
function ENT(b, domains, ph = '选择或输入实体 ID'){
  return `<input type="text" data-bind="${b}" list="${entList(domains)}" value="${esc(bindGet(b) || '')}" placeholder="${esc(ph)}" autocomplete="off" spellcheck="false">`;
}
const needServer = what => `<div class="st-need">${ico('info', 18)}<div><b>${what}需要寓控服务端</b><p>这些功能要一直在后台运行，单个网页做不到。用 Docker 在你的服务器上运行寓控服务端，再通过服务端的地址打开面板，这里就能使用。</p></div></div>`;
const chip = (ok, text) => `<span class="st-chip ${ok===true ? 'ok' : ok===false ? 'bad' : 'warn'}"><i></i>${esc(text)}</span>`;

/* ---------- page ---------- */
function renderSettings(){
  const gated = S.cfg.lockSettings && S.cfg.pin && !S.adminUnlocked;
  const secs = SRV.on && !isAdmin() ? ST_SECTIONS.filter(s => MEMBER_SECTIONS.includes(s[0])) : ST_SECTIONS;
  $('#stNav').innerHTML = gated ? '' : secs.map(([k, l, i]) => `<button type="button" data-st="${k}"${k===S.stSec ? ' aria-current="page"' : ''}>${ico(i, 17)}<span>${l}</span>${k==='system' && SRV.status?.newer ? '<i class="st-dot"></i>' : ''}</button>`).join('');
  $('#stWho').textContent = SRV.on ? `${SRV.user?.name || ''}，${isAdmin() ? '管理员' : '家庭成员'}` : S.live ? '直连 Home Assistant' : '演示模式';
  const m = $('#stMain'), y = m.scrollTop;
  if (gated){ m.innerHTML = `<form class="ad-gate" id="pinForm"><h2>输入设置密码</h2><p class="note">管理员开启了页面安全锁。</p><input type="password" inputmode="numeric" id="pinIn" autocomplete="off" aria-label="设置密码"><button class="primary" type="submit">进入设置</button><p class="err" id="pinErr" hidden>密码不对，再试一次。</p></form>`; $('#pinIn').focus(); return; }
  const [k, title, , sub] = ST_SECTIONS.find(s => s[0]===S.stSec);
  m.innerHTML = `<header class="st-h"><h2>${title}</h2><p>${sub}</p></header>` + ({ display:stDisplay, panel:stPanel, devices:stDevices, advanced:stAdvanced, ai:stAI, system:stSystem })[k]();
  m.scrollTop = y;
  saveState(S.saveState || 'saved');
  if (k==='advanced'){ const lg = $('#codeLog'); if (lg) lg.scrollTop = lg.scrollHeight; }
}

/* ===== 显示配置 ===== */
function stDisplay(){
  const pid = curProfileId(), prof = S.cfg.profiles.find(p => p.id===pid), d = displayCfg();
  const admin = isAdmin();
  const profiles = G('monitor', '显示方案', '每台设备可以使用不同的显示方案，例如墙上平板、手机、客厅大屏各一套。下面的背景、尺寸、字体、性能和屏保设置都保存在方案里。',
    ROW('这台设备使用', `<select id="profSel">${opt('', '共享默认方案', pid)}${S.cfg.profiles.map(p => opt(p.id, p.name, pid)).join('')}</select>`, '只影响这台设备，换设备需要分别选择')
    + (admin ? ROW('正在编辑', `<b>${esc(prof ? prof.name : '共享默认方案')}</b>${prof ? `<button class="mini" type="button" data-prof-rename>重命名</button><button class="mini danger" type="button" data-prof-del>删除</button>` : ''}`) : ''),
    admin ? `<button class="ghost st-hb" type="button" data-prof-new>${ico('plus',15)}新建独立方案</button>` : '');
  if (!admin) return profiles + G('sun', '日夜模式', '', ROW('模式', `<select id="themePref">${opt('auto','跟随日出日落',S.themePref)}${opt('day','始终日间',S.themePref)}${opt('night','始终夜间',S.themePref)}</select>`)) + `<p class="note st-foot-note">其他显示设置由管理员管理。</p>`;
  const bg = G('palette', '全局背景', '默认使用跟随实时天气的动态背景（晴天的阳光、雨雪、雷电、雾）。也可以换成自己的图片。',
    ROW('背景样式', SEG('disp:bg', [['weather', '天气联动'], ['image', '自定义图片'], ['plain', '纯色']]))
    + (d.bg==='image' ? ROW('背景图片', `${d.bgImage ? `<img class="st-thumb" src="${d.bgImage}" alt="当前背景">` : ''}<button class="ghost" type="button" data-bg-upload>${d.bgImage ? '更换图片' : '选择图片'}</button>`, '支持 PNG、JPG、WebP、GIF。GIF 动图在平板上比较耗电。')
      + ROW('背景压暗', RNG('disp:bgDim', 0, .9, .05, '')) : ''));
  const zoomInfo = `<div class="st-pills"><span>当前缩放 <b>×${S.zoom || 1}</b></span><span>实际渲染 <b>${Math.round(innerWidth / (S.zoom || 1))}×${Math.round(innerHeight / (S.zoom || 1))}</b></span></div>`;
  const size = G('expand', '页面尺寸', '平板屏幕比例失调时，可以按设计宽度把整个页面等比缩放到当前窗口。',
    ROW('整页等比缩放', TG('disp:scale'), '只在宽度 1024 以上的屏幕生效') + zoomInfo
    + (d.scale ? ROW('设计宽度', NUM('disp:designWidth', 1024, 3840, 10) + '<span class="st-u">px</span>', '页面按这个宽度排版，再缩放到窗口大小') : '')
    + ROW('页面最大宽度', RNG('disp:maxWidth', 1080, 2560, 10, 'px'), '超过这个宽度时页面居中，两侧留白')
    + ROW('侧边栏位置', SEG('disp:side', [['left', '停靠在左侧'], ['right', '停靠在右侧']]))
    + ROW('侧边栏宽度', RNG('disp:sideWidth', 260, 480, 2, 'px')));
  const font = G('type', '字体大小', '调整整个面板和设置页面的文字与控件大小。', ROW('字号', SEG('disp:font', [['s', '小'], ['m', '中'], ['l', '大']])));
  const sw = [['','默认'],['#5fd4ff','冰蓝'],['#8b7bff','紫罗兰'],['#2fd39a','薄荷'],['#ffb24a','琥珀'],['#ff7aa8','樱粉']];
  const look = G('sun', '外观', '',
    ROW('面板名称', TXT('cfg:title', '寓控中枢', 'maxlength="20"'))
    + ROW('主色', `<div class="swatches">${sw.map(([v,l]) => `<button type="button" class="swatch${v ? '' : ' none'}" data-swatch="${v}" style="${v ? `--c:${v}` : ''}" aria-pressed="${S.cfg.accent===v}" aria-label="${l}" title="${l}"></button>`).join('')}<input type="color" data-accent value="${esc(S.cfg.accent || '#5fd4ff')}" aria-label="自定义颜色"></div>`)
    + ROW('日夜模式', `<select id="themePref">${opt('auto','跟随日出日落',S.themePref)}${opt('day','始终日间',S.themePref)}${opt('night','始终夜间',S.themePref)}</select>`, '只影响这台设备')
    + ROW('时钟显示秒数', TG('cfg:show.seconds')) + ROW('顶部读数', TG('cfg:show.readouts')) + ROW('场景按钮', TG('cfg:show.scenes')) + ROW('3D 户型', TG('cfg:show.plan')));
  return profiles + bg + size + font + look;
}

/* ===== 面板定制 ===== */
const SIDE_TYPES = ['clock','overview','weather','air','forecast','energy','cameras','quick','events','scenes','rooms','code'];
const wName = w => w.type==='code' ? (w.title || '自定义代码') : (WIDGETS[w.type]?.name || w.type);
function stPanel(){
  const st = SRV.on ? SRV.status : null, n = Object.keys(S.entities).length;
  const node = G('db', '服务器节点', '', ROW(SRV.on ? '寓控服务端' : 'Home Assistant', `${chip(S.live, S.live ? `已连接，${n} 个实体` : '未连接')}<button class="mini" type="button" data-goto="system">去配置</button>`));
  const edit = G('edit', '开发者编辑模式', '在户型图上拖动设备点位、房间标签和浮动卡片。完成后点户型图上的「完成」。',
    ROW('编辑布局', `<button class="primary" type="button" data-edit-layout>${S.edit ? '回到户型图继续编辑' : '进入编辑模式'}</button>`));
  // floors
  const haF = S.haFloors || [];
  const floors = G('layers', '楼层管理', '每层可以有自己的 3D 模型、效果图和设备布局。房间按 HA 的楼层划分，也可以手动指定。',
    S.floors.map((f, i) => `<div class="st-card" data-floor-i="${i}">
      <div class="st-row"><div class="st-rl"><b>楼层</b></div><div class="st-rc"><input type="text" data-fl="name" value="${esc(f.name)}" aria-label="楼层名称" style="max-width:160px">
        <button class="mini" type="button" data-fl-edit>编辑这层户型</button>${S.floors.length > 1 ? `<button class="mini danger" type="button" data-fl-del>删除这层</button>` : ''}</div></div>
      ${ROW('户型', `<span class="st-v">${esc(f.plan.model ? (f.plan.model.name || (f.plan.model.src==='builtin' ? '示例 3D 户型' : '3D 模型')) : f.plan.image ? '户型效果图' : '简易模型')}</span>`)}
      ${haF.length ? ROW('对应 HA 楼层', `<select data-fl="haFloor">${opt('', '不使用', f.haFloor || '')}${haF.map(x => opt(x.floor_id, x.name, f.haFloor || '')).join('')}</select>`, '这层只显示该楼层里的房间') : ''}
      <details class="st-det"><summary>手动指定房间（${f.areas.length ? f.areas.length + ' 个' : '未指定'}）</summary><div class="st-checks">${Object.entries(S.areaNames).map(([k, l]) => `<label class="ad-chk"><input type="checkbox" data-fl-area="${esc(k)}"${f.areas.includes(k) ? ' checked' : ''}>${esc(S.cfg.roomNames[k] || l)}</label>`).join('') || '<span class="note">还没有房间</span>'}</div></details>
      <details class="st-det"><summary>楼层统计实体（可选，留空自动统计）</summary><div class="st-grid4">${[['lights','灯光统计'],['climate','温控统计'],['power','电量监控'],['alarm','异常监控']].map(([k, l]) => `<label><span class="ad-lbl">${l}</span><input type="text" data-fl-stat="${k}" value="${esc(f.stats[k] || '')}" list="dl-sensor" placeholder="sensor.xxx"></label>`).join('')}</div></details>
    </div>`).join(''),
    `<div class="st-hbs">${haF.length ? `<button class="ghost st-hb" type="button" data-fl-import>从 HA 导入楼层</button>` : ''}<button class="ghost st-hb" type="button" data-fl-add>${ico('plus',15)}新增楼层</button></div>`);
  entList(['sensor']);
  // model library
  const P = S.plan, cur = modelKey(P.model), lib = modelLib();
  const mrow = (key, ic, title, meta, btns) => `<div class="ad-row"><span class="ad-ic">${ico(ic,16)}</span><div class="ad-col"><b style="font-weight:500">${esc(title)}</b><small>${esc(meta)}</small></div>${key===cur ? '<span class="ad-meta" style="color:var(--ice)">当前楼层正在使用</span>' : btns}</div>`;
  const assets = G('globe', '户型素材库', `给当前楼层（${esc(S.floors.find(f => f.id===S.floorId)?.name || '')}）选择户型。支持 .glb（推荐）和单文件 .gltf 3D 模型，也支持户型效果图。${SRV.on ? '上传的模型保存在服务器上，所有设备共用。' : ''}`,
    `<div class="actions"><button class="primary" type="button" id="mUpload">${ico('plus',15)}上传 3D 模型</button><button class="ghost" type="button" id="mImg">上传户型效果图</button></div>
     ${SRV.on ? '' : `<div class="field"><label for="mUrl">或者从 HA 加载（所有设备共用）</label><div class="actions"><input id="mUrl" type="text" placeholder="/local/apartment.glb" style="flex:1 1 220px"><button class="ghost" type="button" id="mUrlGo">加载</button></div></div>`}
     <div class="ad-list">${hasSampleModel() ? mrow('builtin', 'home', '示例 3D 户型', '随面板附带', `<button class="mini" type="button" data-muse="builtin">使用</button>`) : ''}
     ${P.model && P.model.src==='url' ? mrow(cur, 'out', P.model.name || P.model.url, P.model.url, '') : ''}
     ${lib.map(m => mrow((SRV.on ? 'srv:' : 'idb:') + m.id, 'grid', m.name, `${fmtSize(m.size)}，${new Date(m.t).toLocaleDateString('zh-CN')} 上传${SRV.on ? '' : '，保存在这台设备'}`, `<button class="mini" type="button" data-muse="${esc(m.id)}">使用</button><button class="mini danger" type="button" data-mdel="${esc(m.id)}">删除</button>`)).join('')}
     ${mrow(P.model || P.image ? '' : 'simple', 'grid', '简易模型', '按房间自动生成的方块户型，不需要模型文件', `<button class="mini" type="button" data-muse="simple">使用</button>`)}</div>
     <p class="note">SketchUp、Blender、3ds Max、酷家乐都能导出 glTF/GLB。导出前尽量减面、压缩贴图，平板上会更流畅。</p>`);
  // floating cards
  const fl = S.cfg.widgets.filter(w => w.place==='float');
  const floating = G('hub', '浮动图层', '叠加在户型图上的卡片，用来钉住关键信息或场景按钮。在编辑模式下可以拖动位置。',
    fl.length ? `<div class="ad-list">${fl.map(w => `<div class="ad-row"><span class="ad-ic">${ico(w.type==='code' ? 'code' : WIDGETS[w.type]?.icon || 'grid',16)}</span><div class="ad-col"><b style="font-weight:500">${esc(wName(w))}</b><small>${esc(S.floors.find(f => f.id===w.floor)?.name || '所有楼层')}，位置 X ${w.x ?? 70}% / Y ${w.y ?? 70}%</small></div><button class="mini" type="button" data-wedit="${esc(w.id)}">编辑</button><button class="mini danger" type="button" data-wdel="${esc(w.id)}">删除</button></div>`).join('')}</div>` : '<p class="note">还没有浮动卡片。</p>',
    `<div class="st-hbs"><select id="floatType" aria-label="卡片类型">${['code','weather','air','forecast','energy','quick','cameras','events'].map(t => opt(t, t==='code' ? '自定义卡片（HTML）' : WIDGETS[t].name, 'code')).join('')}</select><button class="primary st-hb" type="button" data-float-add>${ico('plus',15)}添加浮动卡片</button></div>`);
  // sidebar widgets
  const side = S.cfg.widgets.filter(w => w.place==='sidebar');
  const used = new Set(side.map(w => w.type));
  const sidebar = G('layout', '侧边栏组件', '侧边栏由组件组成，可以调整顺序。内置组件可以「转为自定义代码」，得到它的完整源码自己修改。同一个组件可以添加多次。',
    `<div class="ad-list">${side.map((w, i) => `<div class="ad-row"><span class="ad-ic">${ico(w.type==='code' ? 'code' : WIDGETS[w.type]?.icon || 'grid',16)}</span><div class="ad-col"><b style="font-weight:500">${esc(wName(w))}</b>${w.type==='code' ? '<small>自定义代码</small>' : ''}</div>
      ${w.type==='code' ? `<button class="mini" type="button" data-wedit="${esc(w.id)}">${ico('edit',13)}编辑代码</button>` : (WIDGETS[w.type]?.fn || WIDGETS[w.type]?.eject) ? `<button class="mini warn-b" type="button" data-weject="${esc(w.id)}">${ico('code',13)}转为自定义代码</button>` : ''}
      <button class="mini" type="button" data-wmove="${esc(w.id)}" data-dir="-1" aria-label="上移"${i ? '' : ' disabled'}>${ico('up2',14)}</button><button class="mini" type="button" data-wmove="${esc(w.id)}" data-dir="1" aria-label="下移"${i < side.length-1 ? '' : ' disabled'}>${ico('down2',14)}</button>
      <button class="mini danger" type="button" data-wdel="${esc(w.id)}" aria-label="删除">${ico('trash',14)}</button></div>`).join('') || '<p class="note">侧边栏是空的，页面会占满宽度。</p>'}</div>`,
    `<div class="st-hbs"><select id="sideType" aria-label="组件类型">${SIDE_TYPES.filter(t => t==='code' || !WIDGETS[t].core || !used.has(t)).map(t => opt(t, t==='code' ? '纯代码组件' : WIDGETS[t].name, '')).join('')}</select><button class="primary st-hb" type="button" data-side-add>${ico('plus',15)}添加组件</button></div>`);
  // doorbell & cameras
  const db = SRV.on ? 'srv:doorbell' : 'cfg:doorbell';
  const cams = S.cfg.cameras;
  const doorbell = G('bell', '智能门铃、门锁与监控', '门铃被按下时，所有打开的面板都会弹出门口实时画面，可以滑动开门。' + (SRV.on ? '服务端会同时抓拍照片并推送通知。' : ''),
    (SRV.on && !isAdmin() ? '' : `<div class="st-grid3"><label><span class="ad-lbl">触发实体</span>${ENT(db + '.trigger', ['event','binary_sensor','input_boolean','button','input_button'], 'event.doorbell')}</label>
      <label><span class="ad-lbl">门锁实体</span>${ENT(db + '.lock', ['lock'], 'lock.front_door')}</label><label><span class="ad-lbl">门口摄像头</span>${ENT(db + '.camera', ['camera'], 'camera.front_door')}</label></div>`)
    + (SRV.on ? ROW('门铃响时抓拍照片', TG('srv:doorbell.snapshot'), '保存在服务器上，保留最近 200 张') + ROW('测试', `<button class="ghost" type="button" data-bell-test>模拟按门铃</button>`) : ROW('测试', `<button class="ghost" type="button" data-bell-local>模拟按门铃</button>`))
    + `<h4 class="st-sub">安防监控组</h4><div class="ad-list">${cams.map((c, i) => `<div class="ad-row"><span class="ad-ic">${ico('camera',16)}</span><div class="ad-col"><b style="font-weight:500">${esc(S.entities[c.entity] ? name(S.entities[c.entity]) : c.entity)}</b><small>${esc(c.entity)}</small></div><label class="ad-chk"><input type="checkbox" data-cam-focus="${i}"${c.focus ? ' checked' : ''}>关注</label><button class="mini danger" type="button" data-cam-del="${i}">删除</button></div>`).join('') || '<p class="note">没有添加摄像头时，监控组件会自动显示前 4 个。</p>'}</div>
      <div class="actions">${ENT('loc:_camPick', ['camera'], '选择摄像头')}<button class="ghost" type="button" data-cam-add>${ico('plus',15)}添加监控画面</button></div>
      ${ROW('实时画面方式', SEG('cfg:camMode', [['auto', '自动'], ['hls', 'HLS 视频'], ['mjpeg', 'MJPEG'], ['snapshot', '快照刷新']]), '自动：摄像头支持视频流时用 HLS（画质好、省流量），否则用 MJPEG。HLS 首次打开要等 2～5 秒；画面卡住时会自动改用 MJPEG。')}
      ${ROW('监控墙', `<button class="ghost" type="button" data-cam-wall>${ico('grid',15)}打开监控墙</button>${SRV.on ? `<button class="ghost" type="button" data-snaps>${ico('clock',15)}门铃抓拍记录</button>` : ''}`, '1 / 4 / 9 画面，可以翻页，点画面放大')}
      <p class="note">标记为「关注」的摄像头排在最前面。</p>`);
  // weather
  const weather = G('cloud', '天气与空气', '面板本身不提供气象数据，而是读取 HA 里天气集成（例如和风天气、彩云天气、Met.no）产生的实体，再用于天气组件、7 天趋势和动态背景。',
    `<div class="st-grid3"><label><span class="ad-lbl">天气实体</span>${ENT('cfg:weather.entity', ['weather'], '自动选择（优先和风、彩云）')}</label><label><span class="ad-lbl">主要空气指标（可选）</span>${ENT('cfg:weather.aqi', ['sensor'], '自动查找 AQI 或 PM2.5')}</label></div>
     <label><span class="ad-lbl">空气质量组件显示的传感器（可选，用逗号分隔，按顺序显示）</span>${LIST('cfg:weather.air', '留空自动查找：AQI、PM2.5、PM10、二氧化碳、VOC')}</label>
     ${(() => { const r = deck.air(); return r.length ? `<p class="note">当前识别到：${r.map(x => `${esc(x.label)} ${Math.round(x.value)}${esc(x.unit)}（${esc(x.level || '')}）`).join('，')}</p>` : '<p class="note">当前没有识别到空气质量数据。</p>'; })()}
     <p class="note">日出日落读取 HA 自带的 sun.sun；紫外线、气压、能见度、逐小时预报取决于天气集成本身是否提供。</p>`);
  // energy
  const sgN = S.cfg.energy.sgcc ? Object.keys(S.entities).filter(id => id.startsWith('sensor.') && id.includes(String(S.cfg.energy.sgcc).toLowerCase())).length : 0;
  const energy = G('bolt', '能耗统计', '可以接国家电网的数据，也可以接自己的电表。',
    `<h4 class="st-sub">国家电网</h4>${ROW('户号', TXT('cfg:energy.sgcc', '例如 5100000000000'), S.cfg.energy.sgcc ? `找到 ${sgN} 个相关传感器` : '需要先在 HA 里安装国家电网集成（例如 sgcc_electricity），面板会自动找出余额、昨日和本月用电')}
     <h4 class="st-sub">自建电表</h4><div class="st-grid3"><label><span class="ad-lbl">实时总功率</span>${ENT('cfg:energy.power', ['sensor'], 'sensor.total_power')}</label><label><span class="ad-lbl">今日累计用电</span>${ENT('cfg:energy.today', ['sensor'], 'sensor.total_energy_today')}</label><label><span class="ad-lbl">电价（元/度）</span>${NUM('cfg:energy.price', 0, 10, .01)}</label></div>
     <p class="note">没有「今日累计用电」传感器时，会用功率历史估算。</p>`);
  // pages
  const pages = G('globe', '内嵌第三方页面', '把 NAS 管理页、路由器后台或任何网页作为标签页放进面板顶部。有些网站禁止被嵌入，会显示空白。',
    `<div class="ad-list">${S.cfg.pages.map((p, i) => `<div class="ad-row"><span class="ad-ic">${ico('globe',16)}</span><input type="text" data-page-name="${i}" value="${esc(p.name)}" aria-label="标签名称" style="flex:0 1 140px"><input type="text" data-page-url="${i}" value="${esc(p.url)}" aria-label="网址" placeholder="http://192.168.1.2:5000"><button class="mini danger" type="button" data-page-del="${i}">删除</button></div>`).join('') || '<p class="note">还没有页面。</p>'}</div>`,
    `<button class="ghost st-hb" type="button" data-page-add>${ico('plus',15)}添加页面</button>`);
  return node + edit + floors + assets + stIconLib() + sidebar + floating + doorbell + weather + energy + pages;
}

/* ===== 设备监控 ===== */
const FAV_CATS = [['light','智能灯光','bulb',['light']],['climate','空调温控','thermo',['climate','water_heater','humidifier']],['switch','开关插座','bolt',['switch','fan']],
  ['func','功能开关与场景','spark',['scene','script','input_boolean','button']],['sensor','环境传感','wind',['sensor','binary_sensor']],['media','媒体播放器','tv',['media_player']],['other','其他实体','eye',['*']]];
function stDevices(){
  const fav = G('star', '常用设备', '勾选最常用的设备，它们会出现在「常用设备」组件里，一点就能控制。',
    `<div class="ad-list">${FAV_CATS.map(([k, l, ic]) => `<div class="ad-row"><span class="ad-ic">${ico(ic,16)}</span><div class="ad-col"><b style="font-weight:500">${l}</b><small>已选 ${(S.cfg.fav[k] || []).length} 个</small></div><button class="primary mini-p" type="button" data-fav="${k}">点击配置</button></div>`).join('')}</div>`);
  const list = rooms(true), c = S.cfg;
  const roomsG = G('home', '房间', '调整显示顺序和名称。隐藏的房间不会出现在设备列表和房间导航里。改名只影响面板，不会改动 HA。',
    `<div class="ad-list">${list.map((r, i) => `<div class="ad-row"><span class="ad-ic">${ico(roomIcon(r.name),16)}</span>
      <input type="text" data-room-name="${esc(r.key)}" value="${esc(c.roomNames[r.key] || '')}" placeholder="${esc(r.key==='_none' ? '其他设备' : S.areaNames[r.key] || r.key)}" aria-label="房间名称">
      <span class="ad-meta">${r.controls.length} 个设备</span>
      <button class="mini" type="button" data-move="${esc(r.key)}" data-dir="-1" aria-label="上移"${i ? '' : ' disabled'}>${ico('up2',14)}</button>
      <button class="mini" type="button" data-move="${esc(r.key)}" data-dir="1" aria-label="下移"${i<list.length-1 ? '' : ' disabled'}>${ico('down2',14)}</button>
      <label class="ad-chk"><input type="checkbox" data-room-hide="${esc(r.key)}"${c.roomHidden.includes(r.key) ? ' checked' : ''}>隐藏</label></div>`).join('')}</div>`);
  const areas = Object.entries(S.areaNames), all = Object.values(S.entities).filter(baseShown), groups = {};
  all.forEach(e => { (groups[S.entArea[e.entity_id] || '_none'] ||= []).push(e); });
  const ord = list.map(r => r.key).concat(Object.keys(groups)).filter((k,i,a) => a.indexOf(k)===i && groups[k]);
  const devs = G('cpu', '设备', '改名、隐藏或换个房间显示。这些只影响面板，不会改动 HA。',
    `<input type="search" id="devSearch" placeholder="搜索名称或实体 ID" aria-label="搜索设备">
    <div class="ad-list" id="devList">${ord.map(k => `<div class="ad-group">${esc(roomLabel(k))}</div>` + groups[k].sort((a,b) => name(a).localeCompare(name(b),'zh')).map(e => {
      const id = e.entity_id, orig = e.attributes.friendly_name || id;
      return `<div class="ad-row" data-search="${esc((orig + ' ' + (c.names[id]||'') + ' ' + id).toLowerCase())}"><button type="button" class="ad-ic ic-pick" data-icpick="${esc(id)}" title="更换图标" aria-label="更换${esc(name(e))}的图标">${devIconHTML(e, ico(devIcon(e),16), 16)}</button>
        <div class="ad-col"><input type="text" data-dev-name="${esc(id)}" value="${esc(c.names[id] || '')}" placeholder="${esc(orig)}" aria-label="显示名称"><small>${esc(id)}</small></div>
        <select data-dev-area="${esc(id)}" aria-label="显示在哪个房间">${opt('', '默认：' + roomLabel((S.baseArea||{})[id] || '_none'), c.devArea[id] || '')}${areas.map(([k,l]) => opt(k, c.roomNames[k] || l, c.devArea[id] || '')).join('')}</select>
        <label class="ad-chk"><input type="checkbox" data-dev-hide="${esc(id)}"${c.devHidden.includes(id) ? ' checked' : ''}>隐藏</label></div>`; }).join('')).join('')}</div>`);
  const sc = Object.values(S.entities).filter(e => dom(e.entity_id)==='scene');
  const scenes = G('spark', '场景按钮', '选择要显示在面板上的场景。',
    `<div class="ad-list">${sc.length ? sc.map(e => `<label class="ad-row ad-chk" style="color:var(--ink)"><input type="checkbox" data-scene-show="${esc(e.entity_id)}"${c.sceneHidden.includes(e.entity_id) ? '' : ' checked'}>${esc(name(e))}<span class="spacer"></span><small class="ad-meta">${esc(e.entity_id)}</small></label>`).join('') : '<p class="note">HA 里还没有场景。</p>'}</div>`);
  return fav + roomsG + devs + scenes;
}
function openFavPicker(cat){
  const [k, l, , domains] = FAV_CATS.find(c => c[0]===cat);
  const cur = new Set(S.cfg.fav[k] || []);
  const list = Object.values(S.entities).filter(e => baseShown(e) || domains.includes(dom(e.entity_id)))
    .filter(e => domains.includes('*') ? !FAV_CATS.slice(0, -1).some(c => c[3].includes(dom(e.entity_id))) : domains.includes(dom(e.entity_id)))
    .sort((a,b) => name(a).localeCompare(name(b),'zh'));
  const box = openModal(`<h3 class="m-title">${esc(l)}</h3><input type="search" id="favQ" placeholder="搜索" aria-label="搜索">
    <div class="ad-list fav-list">${list.map(e => `<label class="ad-row ad-chk" style="color:var(--ink)" data-q="${esc((name(e) + ' ' + e.entity_id).toLowerCase())}"><input type="checkbox" value="${esc(e.entity_id)}"${cur.has(e.entity_id) ? ' checked' : ''}>${esc(name(e))}<span class="spacer"></span><small class="ad-meta">${esc(roomLabel(S.entArea[e.entity_id] || '_none'))}</small></label>`).join('') || '<p class="note">没有这类设备。</p>'}</div>
    <div class="actions"><button class="primary" type="button" id="favSave">保存</button></div>`, 'm-fav');
  box.querySelector('#favQ').addEventListener('input', ev => { const q = ev.target.value.trim().toLowerCase(); box.querySelectorAll('[data-q]').forEach(r => r.hidden = q && !r.dataset.q.includes(q)); });
  box.querySelector('#favSave').addEventListener('click', () => {
    S.cfg.fav[k] = [...box.querySelectorAll('input[type=checkbox]:checked')].map(i => i.value);
    saveCfg(); WN = {}; applyCode(); closeModal(); renderSettings(); toast(`已保存 ${S.cfg.fav[k].length} 个常用设备`);
  });
}

/* ===== 高级功能 ===== */
function stAdvanced(){
  const d = displayCfg(), sv = d.saver;
  const perf = G('bolt', '显示与性能', '根据设备性能选择。设置保存在当前显示方案里。',
    `<div class="perf">${[['fancy','华丽模式','60 帧动态天气，高清 3D 阴影'],['balanced','均衡模式','30 帧动态天气，适合大多数平板'],['fast','极速模式','静态背景，关闭阴影和毛玻璃，最省电']].map(([k,l,s]) => `<button type="button" data-seg="disp:perf" data-v="${k}" aria-checked="${d.perf===k}">${ico(k==='fancy' ? 'spark' : k==='fast' ? 'bolt' : 'monitor', 20)}<b>${l}</b><small>${s}</small></button>`).join('')}</div>`
    + ROW('调试信息', TG('disp:debug'), '在屏幕角落显示帧率、实体数、缩放和 3D 面数')
    + ROW('即时消息墙', TG('disp:eventWall'), '在户型图上滚动显示最近的设备状态变化'));
  const saver = G('monitor', '屏保', '一段时间没有操作后进入屏保，碰一下屏幕就回来（这一下不会误触按钮）。',
    ROW('启用屏保', TG('disp:saver.enabled')) + ROW('无操作多久后进入', RNG('disp:saver.idle', 10, 600, 10, '秒'))
    + ROW('屏保样式', `<div class="st-radios">${[['clock','时钟与缩小的户型','隐藏所有面板，显示大时钟，户型图缩到角落'],['plan','户型图全屏','只保留户型图，全屏显示'],['custom','自定义','只显示天气背景和你写的内容']].map(([k,l,s]) => `<label class="st-radio"><input type="radio" name="svmode" data-bind="disp:saver.mode" value="${k}"${sv.mode===k ? ' checked' : ''}><span><b>${l}</b><small>${s}</small></span></label>`).join('')}</div>`)
    + (sv.mode==='custom' ? ROW('自定义内容', `<textarea class="code sm" data-bind="disp:saver.html" spellcheck="false" placeholder="<div class=&quot;sv-time&quot;>{{TIME}}</div>">${esc(sv.html)}</textarea>`, '可用占位符：{{TIME}} {{SECONDS}} {{DATE}} {{WEATHER_STATE}} {{WEATHER_TEMP}} {{INDOOR_TEMP}}，留空使用默认样式') : '')
    + ROW('文字位置', SEG('disp:saver.pos', [['tl','左上'],['tr','右上'],['bl','左下'],['br','右下'],['c','居中']]))
    + ROW('预览', `<button class="ghost" type="button" data-saver-try>立即进入屏保</button>`));
  let eew;
  if (!SRV.on) eew = G('quake', '地震预警', '', needServer('地震预警'));
  else { const e = SRV.settings?.eew || {}, es = SRV.status?.eew || {};
    eew = G('quake', '地震预警', '服务端实时接收四川、福建、重庆地震局和中国地震台网的预警（数据来自 Wolfx），按你家的位置估算烈度和到达时间。达到条件时所有面板全屏倒计时并语音播报，同时推送手机。',
      SRV.settings ? ROW('启用', TG('srv:eew.enabled'))
      + `<div class="st-grid3"><label><span class="ad-lbl">家庭纬度</span>${TXT('srv:eew.lat', es.home ? String(es.home.lat) : '例如 30.66')}</label><label><span class="ad-lbl">家庭经度</span>${TXT('srv:eew.lon', es.home ? String(es.home.lon) : '例如 104.06')}</label></div><p class="note">${es.home ? `当前使用：${es.home.lat.toFixed(4)}, ${es.home.lon.toFixed(4)}（${es.home.from==='ha' ? '来自 HA 的家庭位置' : '手动填写'}）。` : ''}留空则使用 HA 里设置的家庭位置。</p>`
      + `<div class="st-grid3"><label><span class="ad-lbl">最低震级</span>${SEL('srv:eew.minMag', [2,3,4,5,6].map(v => [v, 'M' + v + ' 级']), true)}</label><label><span class="ad-lbl">最大距离</span>${SEL('srv:eew.maxDist', [100,200,300,500,1000,2000,3000].map(v => [v, v + ' 公里']), true)}</label><label><span class="ad-lbl">最低预估烈度</span>${SEL('srv:eew.minIntensity', [1,1.5,2,3,4,5,6].map(v => [v, v + ' 度']), true)}</label></div>
         <p class="note">烈度低于设定值的地震基本感觉不到，不会报警。中国地震烈度：3 度少数人有感，4 度室内多数人有感，5 度室外多数人有感。</p>`
      + ROW('语音播报', TG('srv:eew.tts'), '用浏览器的语音朗读预警内容') + ROW('推送到手机', TG('srv:eew.push'), '使用「推送通知」里启用的通道，紧急级别')
      + ROW('数据来源', `<div class="st-checks">${[['sc_eew','四川'],['cenc_eew','中国地震台网'],['fj_eew','福建'],['cq_eew','重庆'],['usgs','USGS 全球']].map(([k,l]) => `<label class="ad-chk"><input type="checkbox" data-bind="srv:eew.sources.${k}"${e.sources?.[k] ? ' checked' : ''}>${l}</label>`).join('')}</div>`)
      + ROW('模拟测试', `<select id="eewSecs">${[10,20,30,60].map(v => opt(v, v + ' 秒倒计时', 30)).join('')}</select><button class="primary warn-p" type="button" data-eew-test>${ico('quake',15)}模拟地震预警</button>`, '3 秒后所有面板会弹出一条测试预警')
      + `<h4 class="st-sub">数据连接状态</h4><div class="st-status">${Object.entries(es.status || {}).map(([k, v]) => `<div>${chip(v.state==='已连接' || v.state==='正常' ? true : /失败|断开/.test(v.state) ? false : null, (es.sources?.[k] || k) + '：' + v.state)}<small>${v.last ? '最近数据 ' + fmtTime(v.last) : ''}</small></div>`).join('') || '<p class="note">未启用</p>'}</div>`
      + (es.lastFiltered ? `<div class="st-filtered">${ico('info',14)}最近过滤：${esc(es.lastFiltered.place)} M${es.lastFiltered.mag}，距离 ${es.lastFiltered.distance} 公里，预估烈度 ${es.lastFiltered.intensity} 度（${({ magnitude_below_min:'震级不足', distance_exceeds_max:'距离太远', intensity_below_min:'烈度不足' })[es.lastFiltered.reason] || es.lastFiltered.reason}）</div>` : '')
      + `<div class="actions"><button class="ghost" type="button" data-eew-recent>${ico('quake',15)}查询近期地震</button></div><div id="eewRecent"></div>` : '<p class="note">正在读取…</p>'); }
  let push;
  if (!SRV.on) push = G('bell', '推送通知', '', needServer('推送通知'));
  else if (!SRV.settings) push = G('bell', '推送通知', '', '<p class="note">正在读取…</p>');
  else { const ch = SRV.settings.alerts.channels;
    const chRow = (k, fields) => `<div class="st-card"><div class="st-row"><div class="st-rl"><b>${esc(SRV.channels?.[k] || k)}</b></div><div class="st-rc">${TG('srv:alerts.channels.' + k + '.enabled')}<button class="mini" type="button" data-push-test="${k}">发送测试</button></div></div>${fields}</div>`;
    push = G('bell', '推送通知', '门窗、漏水、烟雾、门锁、门铃和地震预警会通过下面启用的通道推送到手机。',
      ROW('启用安防提醒', TG('srv:alerts.enabled'))
      + chRow('ha', ROW('通知服务', TXT('srv:alerts.channels.ha.services', 'notify.mobile_app_iphone'), '在 HA 开发者工具里搜索 notify.mobile_app_ 开头的服务，多个用逗号分隔。iOS 支持时效性和紧急通知'))
      + chRow('bark', ROW('Bark 推送地址', SECRET('srv:alerts.channels.bark.url', 'https://api.day.app/你的key')))
      + chRow('pushplus', ROW('PushPlus token', SECRET('srv:alerts.channels.pushplus.token', '微信公众号 PushPlus 里获取')))
      + chRow('ntfy', ROW('ntfy 主题地址', TXT('srv:alerts.channels.ntfy.url', 'https://ntfy.sh/你的主题')))
      + chRow('wecom', ROW('企业微信群机器人 Webhook', SECRET('srv:alerts.channels.wecom.webhook', 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=…')))
      + chRow('telegram', '<p class="note">使用「智能管家 → 消息渠道」里配置的 Telegram 机器人，推送给允许列表里的所有人。</p>')
      + `<h4 class="st-sub">提醒规则</h4><div class="rules">${SRV.settings.alerts.rules.map((r, i) => `<div class="rule"><label class="ad-chk"><input type="checkbox" data-bind="srv:alerts.rules.${i}.enabled"${r.enabled ? ' checked' : ''}><b>${esc(r.name)}</b></label>
        ${SEL(`srv:alerts.rules.${i}.when`, [['always','任何时候'],['night','仅夜间'],['away','仅全家离开时'],['night_or_away','夜间或全家离开时']])}
        <label><span class="ad-lbl">持续</span>${NUM(`srv:alerts.rules.${i}.forMin`, 0, 240)}<span class="st-u">分钟</span></label>
        <label><span class="ad-lbl">冷却</span>${NUM(`srv:alerts.rules.${i}.cooldownMin`, 0, 1440)}<span class="st-u">分钟</span></label>
        ${SEL(`srv:alerts.rules.${i}.level`, [['active','普通'],['timeSensitive','时效性'],['critical','紧急（iOS 静音也会响）']])}</div>`).join('')}</div>
        <p class="note">「全家离开」根据 HA 里 person 实体的状态判断。「持续」表示状态保持多久才提醒，例如门开着超过 15 分钟。</p>`); }
  // custom code
  const D = S.draft ||= JSON.parse(JSON.stringify({ css:S.cfg.css, js:S.cfg.js }));
  const exb = k => EX[k].map((x,i) => `<button type="button" data-ex="${k}:${i}">${esc(x.name)}</button>`).join('');
  const codeW = S.cfg.widgets.filter(w => w.type==='code');
  const placeName = w => w.place==='sidebar' ? '侧边栏' : w.place==='top' ? '页面顶部' : w.place==='float' ? '浮动图层' : '房间：' + roomLabel(w.place);
  const code = G('code', '自定义代码', '用 CSS 改样式，用 JavaScript 通过 deck 接口读取状态、控制设备、做特效，或者写自己的卡片。',
    (EVAL_OK ? '' : '<div class="warn">当前预览环境禁止运行自定义脚本，自定义样式仍然生效。部署后脚本和小组件就能运行。</div>')
    + `<h4 class="st-sub">自定义样式</h4><div class="ex">插入示例 ${exb('css')}</div><textarea class="code" id="cssEd" spellcheck="false" aria-label="自定义样式" placeholder="/* 例如：.clock { font-size: 96px; } */">${esc(D.css)}</textarea>
     <h4 class="st-sub">自定义脚本</h4><div class="warn">脚本能读取这个页面里的一切${SRV.on ? '，并以你的账号控制设备' : '，包括你的 HA 访问令牌'}。只粘贴你看得懂或来源可信的代码。</div><div class="ex">插入示例 ${exb('js')}</div>
     <textarea class="code" id="jsEd" spellcheck="false" aria-label="自定义脚本" placeholder="// 用 deck 读取状态、控制设备，接口说明在下方">${esc(D.js)}</textarea>
     <div class="actions"><button class="primary" type="button" id="codeApply">应用并保存</button><button class="ghost" type="button" id="codeRevert">放弃修改</button><span class="note" id="codeState"></span></div>
     <h4 class="st-sub">代码组件</h4><div class="ad-list">${codeW.map(w => `<div class="ad-row"><span class="ad-ic">${ico('code',16)}</span><div class="ad-col"><b style="font-weight:500">${esc(w.title || '未命名组件')}</b><small>${esc(placeName(w))}</small></div><button class="mini" type="button" data-wedit="${esc(w.id)}">编辑</button><button class="mini danger" type="button" data-wdel="${esc(w.id)}">删除</button></div>`).join('') || '<p class="note">还没有代码组件。</p>'}</div>
     <div class="ex"><button type="button" data-wnew="top">新建空白组件</button>或从示例开始 ${exb('widget')}</div>
     <h4 class="st-sub">运行日志</h4><pre class="codelog" id="codeLog">${logHTML()}</pre>
     <details class="api"><summary>deck 接口说明</summary><dl>${API_DOC.map(([k,v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl></details>`);
  return perf + saver + eew + push + code;
}
const dirtyCode = () => S.draft && (S.draft.css!==S.cfg.css || S.draft.js!==S.cfg.js);
function syncCodeState(){ const el = $('#codeState'); if (el) el.textContent = dirtyCode() ? '有未保存的修改' : ''; }

/* code widget editor */
function editWidget(id){
  const w = S.cfg.widgets.find(w => w.id===id); if (!w) return;
  const places = [['sidebar','侧边栏'],['top','页面顶部'],['float','浮动图层（户型图上）'], ...rooms(true).filter(r => r.key!=='_none').map(r => [r.key, '房间：' + r.name])];
  const box = openModal(`<h3 class="m-title">${ico('code',18)}编辑组件</h3>
    <div class="st-grid3"><label><span class="ad-lbl">标题</span><input type="text" id="weTitle" value="${esc(w.title || '')}" placeholder="可以留空"></label>
      <label><span class="ad-lbl">位置</span><select id="wePlace">${places.map(([k,l]) => opt(k, l, w.place)).join('')}</select></label>
      <label><span class="ad-lbl">宽度</span><select id="weSize">${opt('','标准宽度',w.size || '')}${opt('wide','双倍宽度',w.size || '')}</select></label></div>
    <span class="ad-lbl">HTML</span><textarea class="code sm" id="weHtml" spellcheck="false">${esc(w.html || '')}</textarea>
    <span class="ad-lbl">脚本（el 是这张卡片的内容区，deck 是接口）</span><textarea class="code" id="weJs" spellcheck="false">${esc(w.js || '')}</textarea>
    <div class="actions"><button class="primary" type="button" id="weSave">保存并应用</button><button class="ghost" type="button" data-modal-close>取消</button></div>`, 'm-code');
  box.querySelector('#weSave').addEventListener('click', () => {
    Object.assign(w, { title:box.querySelector('#weTitle').value.trim(), place:box.querySelector('#wePlace').value, size:box.querySelector('#weSize').value, html:box.querySelector('#weHtml').value, js:box.querySelector('#weJs').value });
    if (w.place==='float'){ w.x ??= 70; w.y ??= 70; w.floor ??= S.floorId; }
    saveCfg(); WN = {}; applyCode(); closeModal(); renderSettings(); toast('组件已保存');
  });
}

/* ===== 智能管家 ===== */
function stAI(){
  if (!SRV.on) return G('bot', '智能管家', '', needServer('智能管家、语音设备接口和消息机器人'));
  if (!SRV.settings) return '<p class="note">正在读取服务器设置…</p>';
  const a = SRV.settings.ai, configured = !!(a.apiKey || /127\.0\.0\.1|localhost|ollama/.test(a.baseUrl));
  const model = G('cpu', '模型配置', '选择 AI 大模型服务商，接口地址会自动填好。像「打开客厅灯」这样的简单指令走本地快速通道，不消耗额度；复杂的话才交给模型。',
    ROW('状态', S.aiTest ? chip(S.aiTest.ok, S.aiTest.ok ? `正常，${S.aiTest.ms} 毫秒` : '连接失败：' + S.aiTest.error) : chip(configured ? true : null, configured ? '已配置' : '未配置，只能用快速通道'))
    + ROW('服务商', `<select id="aiPreset">${opt('', '自定义', '')}${(SRV.presets || []).map(p => opt(p.id, p.name, '')).join('')}</select>`, '选择后自动填入下面的接口地址和模型')
    + `<div class="st-grid3"><label><span class="ad-lbl">接口类型</span>${SEL('srv:ai.provider', [['openai','OpenAI 兼容'],['anthropic','Claude']])}</label><label><span class="ad-lbl">接口地址</span>${TXT('srv:ai.baseUrl', 'https://api.deepseek.com')}</label><label><span class="ad-lbl">模型名称</span>${TXT('srv:ai.model', 'deepseek-chat')}</label></div>`
    + ROW('API Key', SECRET('srv:ai.apiKey', 'sk-…'))
    + ROW('通过代理访问', TG('srv:ai.useProxy'), '访问 OpenAI、Claude 等海外服务时使用「系统设置 → 网络代理」')
    + ROW('允许开门锁和解除安防', TG('srv:ai.allowLocks'), '默认关闭。开启后可以用语音或聊天开门，请谨慎')
    + ROW('补充说明', `<textarea class="code sm" data-bind="srv:ai.extraPrompt" placeholder="例如：家里有老人，晚上 10 点后灯光不要太亮">${esc(a.extraPrompt || '')}</textarea>`, '会附加在给模型的说明里')
    + `<div class="actions"><button class="primary" type="button" data-ai-test>测试连接</button></div>`);
  const st = SRV.status || {}, mcpUrl = new URL('api/v1/mcp', location.href).href;
  const mcp = G('mic', '语音设备与 MCP', '小智 AI、ESP32 语音硬件或其他支持 MCP 的 AI 客户端，可以通过这里控制家里的设备。',
    ROW('MCP 地址', `<code class="st-code">${esc(mcpUrl)}</code><button class="mini" type="button" data-copy="${esc(mcpUrl)}">复制</button>`)
    + ROW('MCP 密钥', `<code class="st-code">${esc(st.mcpKey || '')}</code><button class="mini" type="button" data-copy="${esc(st.mcpKey || '')}">复制</button><button class="mini danger" type="button" data-mcp-regen>重新生成</button>`, '请求头写 Authorization: Bearer 密钥。重新生成后旧密钥立即失效')
    + ROW('小智接入点', TXT('srv:mcp.xiaozhiUrl', 'wss://api.xiaozhi.me/mcp/?token=…'), '在小智控制台的「MCP 接入点」里复制。服务端会主动连过去，不需要公网端口')
    + ROW('小智连接状态', chip(st.xiaozhi==='已连接' ? true : st.xiaozhi==='未配置' ? null : false, st.xiaozhi || '未配置')));
  const tg = SRV.settings.bots.telegram, wx = SRV.settings.bots.wecom;
  const cbUrl = new URL('api/wecom', location.href).href;
  const bots = G('msg', '消息渠道', '在 Telegram 或企业微信里给管家发消息就能控制设备，也能收到安防提醒。',
    `<div class="st-card"><div class="st-row"><div class="st-rl"><b>Telegram 机器人</b><small>找 @BotFather 创建机器人并获取 Token</small></div><div class="st-rc">${chip(st.telegram==='运行中' ? true : st.telegram==='未启用' ? null : false, st.telegram || '未启用')}${TG('srv:bots.telegram.enabled')}</div></div>
      ${ROW('Bot Token', SECRET('srv:bots.telegram.token', '123456:ABC…'))}${ROW('允许的 Chat ID', LIST('srv:bots.telegram.chatIds', '多个用逗号分隔'), '先给机器人发一条消息，它会回复你的 Chat ID')}${ROW('通过代理访问', TG('srv:bots.telegram.useProxy'))}</div>
     <div class="st-card"><div class="st-row"><div class="st-rl"><b>企业微信自建应用</b><small>在企业微信管理后台创建应用，接收消息的回调地址填下面这个</small></div><div class="st-rc">${chip(/运行|验证/.test(st.wecom) ? true : st.wecom==='未启用' ? null : false, st.wecom || '未启用')}${TG('srv:bots.wecom.enabled')}</div></div>
      ${ROW('回调地址', `<code class="st-code">${esc(cbUrl)}</code><button class="mini" type="button" data-copy="${esc(cbUrl)}">复制</button>`, '需要能从公网访问')}
      <div class="st-grid3"><label><span class="ad-lbl">企业 ID</span>${TXT('srv:bots.wecom.corpId')}</label><label><span class="ad-lbl">AgentId</span>${TXT('srv:bots.wecom.agentId')}</label><label><span class="ad-lbl">Secret</span>${SECRET('srv:bots.wecom.secret')}</label>
      <label><span class="ad-lbl">Token</span>${SECRET('srv:bots.wecom.token')}</label><label><span class="ad-lbl">EncodingAESKey</span>${SECRET('srv:bots.wecom.aesKey')}</label><label><span class="ad-lbl">允许的成员账号</span>${TXT('srv:bots.wecom.users', '留空表示全部成员')}</label></div></div>`);
  return model + mcp + bots;
}

/* ===== 系统设置 ===== */
function stSystem(){
  const admin = isAdmin(), out = [];
  if (SRV.on && admin && SRV.settings){
    const h = SRV.settings.ha, st = SRV.status;
    out.push(G('db', '服务器节点', 'Home Assistant 的连接凭证保存在服务器上，浏览器和手机拿不到令牌。',
      ROW('状态', st ? chip(st.ha.connected, st.ha.connected ? `已连接 HA ${st.ha.version}，${st.ha.entities} 个实体，${st.panels} 个面板在线` : st.ha.error || '未连接') : '')
      + `<div class="st-grid3"><label><span class="ad-lbl">HA 地址</span>${TXT('srv:ha.url', 'http://192.168.1.10:8123')}</label><label><span class="ad-lbl">长期访问令牌</span>${SECRET('srv:ha.token', '在 HA 个人资料的「安全」页创建')}</label></div>`
      + ROW('HA 使用自签名证书', TG('srv:ha.insecure')) + `<div class="actions"><button class="ghost" type="button" data-ha-test>测试连接</button><span class="note" id="haTestOut"></span></div>`));
  } else if (!SRV.on){
    out.push(G('db', '连接 Home Assistant', '浏览器直接连接 HA。令牌只保存在这个浏览器里。想多设备共用、加登录和后台功能，可以部署寓控服务端。',
      `<form id="connForm" autocomplete="off" class="st-form">${ROW('状态', chip(S.live, S.live ? `已连接，${Object.keys(S.entities).length} 个实体` : '未连接，正在显示演示数据'))}
       <div class="st-grid3"><label><span class="ad-lbl">HA 地址</span><input id="haUrl" value="${esc(store.get('ha_url') || defaultUrl())}" placeholder="http://homeassistant.local:8123" required></label>
       <label><span class="ad-lbl">长期访问令牌</span><input id="haToken" type="password" value="${esc(store.get('ha_token') || '')}" placeholder="在 HA 个人资料的「安全」页创建" required></label></div>
       <p class="note">把本文件放进 HA 配置目录的 <code>www/</code> 文件夹，用 <code>http://你的HA地址:8123/local/ha-deck.html</code> 打开，连接最稳定。</p>
       <div class="err" id="connErr" hidden></div><div class="actions"><button class="primary" type="submit">连接</button><button class="ghost" type="button" id="useDemo">使用演示数据</button></div></form>`));
  }
  if (admin) out.push(G('lock', '页面安全锁', '开启后，进入设置前需要输入密码，防止墙上的平板被误改。这不是严格的安全措施。',
    ROW('启用', TG('cfg:lockSettings')) + ROW('密码', `<input type="password" inputmode="numeric" data-bind="cfg:pin" value="${esc(S.cfg.pin)}" maxlength="12" autocomplete="new-password" aria-label="设置密码" style="max-width:180px">`, '4 到 6 位数字')));
  out.push(G('globe', '语言', '只影响这台设备。', ROW('界面语言', `<select data-bind="loc:deck_lang">${opt('zh-CN', '简体中文', store.get('deck_lang') || 'zh-CN')}${opt('zh-TW', '繁體中文', store.get('deck_lang') || 'zh-CN')}${opt('en', 'English', store.get('deck_lang') || 'zh-CN')}</select>`)));
  if (SRV.on){
    out.push(G('key', '我的账号', `${esc(SRV.user?.name || '')}，${admin ? '管理员' : '家庭成员'}。修改密码后，这个账号在其他设备上的登录会失效。`,
      `<form id="pwForm" class="st-grid3" autocomplete="on"><input type="text" name="username" value="${esc(SRV.user?.name || '')}" autocomplete="username" hidden>
        <label><span class="ad-lbl">当前密码</span><input type="password" id="pwCur" autocomplete="current-password" required></label>
        <label><span class="ad-lbl">新密码</span><input type="password" id="pwNew" autocomplete="new-password" minlength="6" required></label>
        <label><span class="ad-lbl">&nbsp;</span><button class="primary" type="submit">修改密码</button></label></form>`,
      `<button class="ghost st-hb danger" type="button" data-logout>${ico('logout',15)}退出登录</button>`));
    if (admin){
      out.push(G('users', '家庭成员账号', '家庭成员可以控制设备、查看监控，但不能修改设置和 HA 配置。',
        `<div class="ad-list" id="userList"><p class="note">正在读取…</p></div>
         <form id="userForm" class="st-grid4"><label><span class="ad-lbl">用户名</span><input id="nuName" required maxlength="32"></label><label><span class="ad-lbl">密码</span><input id="nuPass" type="password" minlength="6" required autocomplete="new-password"></label>
          <label><span class="ad-lbl">角色</span><select id="nuRole">${opt('member','家庭成员','member')}${opt('admin','管理员','member')}</select></label><label><span class="ad-lbl">&nbsp;</span><button class="primary" type="submit">添加账号</button></label></form>`));
      loadUsers();
      const g = SRV.settings?.guard;
      if (g) out.push(G('shield', '登录保护', '短时间内多次输错密码的网络地址会被封禁。被封后也可以在服务器上运行 node server.js unblock 解除。',
        `<div class="st-grid3"><label><span class="ad-lbl">最多尝试</span>${NUM('srv:guard.maxFails', 1, 20)}</label><label><span class="ad-lbl">统计时间（分钟）</span>${NUM('srv:guard.windowMin', 1, 1440)}</label><label><span class="ad-lbl">封禁（小时）</span>${NUM('srv:guard.blockHours', 1, 720)}</label></div>`
        + ROW('白名单', LIST('srv:guard.whitelist', '例如 192.168.1.*'), '这些地址不会被封禁') + `<h4 class="st-sub">已封禁</h4><div class="ad-list" id="blockList"><p class="note">正在读取…</p></div>`));
      if (SRV.settings) out.push(G('wind', '网络代理', '访问 Telegram、OpenAI、Claude 等海外服务时使用的 HTTP 代理。', ROW('代理地址', TXT('srv:net.proxy', 'http://192.168.1.2:7890'))));
      loadGuard();
    }
  }
  if (admin) out.push(G('db', '备份与还原', SRV.on ? '导出全部设置、户型、模型和账号。改动较大、迁移服务器或升级前，建议先下载一份。' : '导出这台设备上的面板设置，可以在别的设备上导入。',
    SRV.on ? `<div class="st-checks"><label class="ad-chk"><input type="checkbox" id="bkModels" checked>包含 3D 模型</label><label class="ad-chk"><input type="checkbox" id="bkSecrets">包含密钥（HA 令牌、API Key 等）</label></div>
      <div class="actions"><a class="primary st-a" id="bkLink" href="api/backup" download>${ico('down2',15)}下载完整备份</a><button class="ghost" type="button" data-restore>${ico('up2',15)}从备份文件还原</button><input type="file" id="restoreFile" accept=".json,application/json" hidden></div>
      <p class="note">不包含密钥的备份还原后，需要重新填写 HA 令牌和各种 Key（服务器上已有的值会保留）。</p>`
    : `<label class="ad-chk"><input type="checkbox" id="bkPlan">同时包含户型布局（含效果图，文本会比较长）</label><textarea class="code" id="bkText" spellcheck="false" style="min-height:200px" aria-label="设置文本"></textarea>
      <div class="actions"><button class="primary" type="button" id="bkCopy">复制</button><button class="ghost" type="button" id="bkImport">导入文本中的设置</button><button class="ghost danger" type="button" id="bkReset">恢复默认设置</button></div>`));
  const ver = SRV.on ? (SRV.status?.version || SRV.version) : null;
  out.push(G('refresh', '帮助与更新', '',
    ROW('当前版本', `<b>面板 ${DECK_VERSION}</b>${ver ? `<span class="st-v">服务端 ${esc(ver)}</span>` : ''}`)
    + (SRV.on && admin && SRV.settings ? ROW('GitHub 仓库', TXT('srv:update.repo', '例如 yourname/ha-deck'), '服务端代码所在的仓库，用来检查新版本')
      + ROW('访问令牌', SECRET('srv:update.token', '私有仓库需要，公开仓库留空'), '在 GitHub「Settings → Developer settings → Fine-grained tokens」创建，只给这个仓库的 Contents 只读权限')
      + `<div class="actions"><button class="ghost" type="button" data-update>检查更新</button><span class="note" id="updOut"></span></div><div id="updNotes"></div>
      <h4 class="st-sub">升级方法</h4><p class="note">在服务器上进入项目目录，运行：</p><pre class="codelog st-pre">./update.sh</pre>
      <p class="note">它会先把 data 目录备份到 backups/，再拉取 GitHub 上的新代码并重新构建，有新版本才会更新。想每天凌晨 4 点自动更新，运行一次 <code>./update.sh --cron</code>。数据保存在 data 目录里，升级不会丢失。</p>` : '')
    + (SRV.on ? '' : `<p class="note">单文件版本：用新的 ha-deck.html 替换 HA www 目录里的旧文件即可。</p>`)));
  return out.join('');
}
async function loadUsers(){
  try {
    const list = await api('GET', 'api/users'), el = $('#userList'); if (!el) return;
    el.innerHTML = list.map(u => `<div class="ad-row" data-uid="${esc(u.id)}"><span class="ad-ic">${ico('users',16)}</span><div class="ad-col"><b style="font-weight:500">${esc(u.name)}${u.id===SRV.user?.id ? '（我）' : ''}</b><small>${new Date(u.created).toLocaleDateString('zh-CN')} 创建</small></div>
      <select data-urole aria-label="角色"${u.id===SRV.user?.id ? ' disabled' : ''}>${opt('member','家庭成员',u.role)}${opt('admin','管理员',u.role)}</select>
      <button class="mini" type="button" data-upw>重置密码</button>${u.id===SRV.user?.id ? '' : '<button class="mini danger" type="button" data-udel>删除</button>'}</div>`).join('');
  } catch {}
}
async function loadGuard(){
  try {
    const g = await api('GET', 'api/guard'), el = $('#blockList'); if (!el) return;
    el.innerHTML = g.blocked.length ? g.blocked.map(b => `<div class="ad-row"><span class="ad-ic">${ico('shield',16)}</span><div class="ad-col"><b style="font-weight:500">${esc(b.ip)}</b><small>${new Date(b.until).toLocaleString('zh-CN', { hour12:false })} 解除</small></div><button class="mini" type="button" data-unblock="${esc(b.ip)}">立即解除</button></div>`).join('') : '<p class="note">没有被封禁的地址。</p>';
  } catch {}
}
function fillBackup(){ const t = $('#bkText'); if (!t) return; const inc = $('#bkPlan') && $('#bkPlan').checked; t.value = JSON.stringify(inc ? { cfg:S.cfg, floors:S.floors } : { cfg:S.cfg }, null, 2); }

/* ---------- events ---------- */
const stMain = $('#stMain');
$('#stNav').addEventListener('click', ev => { const b = ev.target.closest('[data-st]'); if (b){ S.stSec = b.dataset.st; renderSettings(); stMain.scrollTop = 0; if (S.stSec==='system') fillBackup(); } });
$('#stClose').addEventListener('click', closeSettings);
stMain.addEventListener('input', ev => {
  const t = ev.target;
  if (t.dataset.bind && t.type!=='checkbox' && t.type!=='radio' && t.tagName!=='SELECT'){
    if (t.type==='range'){ t.style.setProperty('--pct', (t.value - t.min) / (t.max - t.min) * 100 + '%'); const o = t.parentElement.querySelector('output'); if (o) o.textContent = t.value; }
    if (t.dataset.secret!==undefined && !t.value) return;
    bindSet(t.dataset.bind, coerce(t)); return;
  }
  if (t.matches('[data-accent]')){ S.cfg.accent = t.value; saveCfg(); applyLook(); return; }
  if (t.dataset.roomName!=null){ const k = t.dataset.roomName; t.value.trim() ? S.cfg.roomNames[k] = t.value.trim() : delete S.cfg.roomNames[k]; saveCfg(); rerender(); return; }
  if (t.dataset.devName!=null){ const k = t.dataset.devName; t.value.trim() ? S.cfg.names[k] = t.value.trim() : delete S.cfg.names[k]; saveCfg(); rerender(); return; }
  if (t.id==='devSearch'){
    const q = t.value.trim().toLowerCase(); let head = null, any = false;
    const close = () => { if (head) head.hidden = !any; };
    [...$('#devList').children].forEach(el => { if (el.classList.contains('ad-group')){ close(); head = el; any = false; } else { el.hidden = !!q && !el.dataset.search.includes(q); any = any || !el.hidden; } });
    close(); return;
  }
  if (t.id==='cssEd'){ S.draft.css = t.value; syncCodeState(); return; }
  if (t.id==='jsEd'){ S.draft.js = t.value; syncCodeState(); return; }
  const fc = t.closest('[data-floor-i]');
  if (fc && t.dataset.fl==='name'){ S.floors[+fc.dataset.floorI].name = t.value; savePlan(); renderFloors(); return; }
  if (fc && t.dataset.flStat){ S.floors[+fc.dataset.floorI].stats[t.dataset.flStat] = t.value.trim(); savePlan(); renderFloors(); return; }
  if (t.dataset.pageName!=null){ S.cfg.pages[+t.dataset.pageName].name = t.value; saveCfg(); renderPages(); return; }
  if (t.dataset.pageUrl!=null){ S.cfg.pages[+t.dataset.pageUrl].url = t.value.trim(); saveCfg(); return; }
});
stMain.addEventListener('change', ev => {
  const t = ev.target, c = S.cfg;
  const tog = (arr, v, on) => { const i = arr.indexOf(v); if (on && i<0) arr.push(v); if (!on && i>=0) arr.splice(i,1); };
  if (t.dataset.bind && (t.type==='checkbox' || t.type==='radio' || t.tagName==='SELECT')){
    bindSet(t.dataset.bind, t.type==='radio' ? t.value : coerce(t));
    if (/saver\.mode|disp:bg|disp:scale/.test(t.dataset.bind) || t.dataset.bind==='loc:deck_lang') renderSettings();
    return;
  }
  if (t.id==='profSel'){ store.set('deck_profile', t.value); applyDisplay(); renderSettings(); return; }
  if (t.id==='themePref'){ S.themePref = t.value; store.set('aura_theme', t.value); resolveMode(); return; }
  if (t.id==='aiPreset' && t.value){ const p = SRV.presets.find(p => p.id===t.value); Object.assign(SRV.settings.ai, { provider:p.provider, baseUrl:p.baseUrl, ...(p.model ? { model:p.model } : {}) }); S.aiTest = null; saveServerSettings(); renderSettings(); return; }
  if (t.dataset.roomHide!=null){ tog(c.roomHidden, t.dataset.roomHide, t.checked); saveCfg(); renderAll(); return; }
  if (t.dataset.devHide!=null){ tog(c.devHidden, t.dataset.devHide, t.checked); saveCfg(); renderAll(); return; }
  if (t.dataset.devArea!=null){ t.value ? c.devArea[t.dataset.devArea] = t.value : delete c.devArea[t.dataset.devArea]; saveCfg(); applyAreaOverrides(); renderAll(); return; }
  if (t.dataset.sceneShow!=null){ tog(c.sceneHidden, t.dataset.sceneShow, !t.checked); saveCfg(); renderScenes(); return; }
  if (t.dataset.camFocus!=null){ c.cameras[+t.dataset.camFocus].focus = t.checked; c.cameras.sort((a,b) => (b.focus?1:0) - (a.focus?1:0)); saveCfg(); WN = {}; applyCode(); renderSettings(); return; }
  const fc = t.closest('[data-floor-i]');
  if (fc && t.dataset.fl==='haFloor'){ S.floors[+fc.dataset.floorI].haFloor = t.value; savePlan(); renderAll(); renderFloors(); return; }
  if (fc && t.dataset.flArea){ tog(S.floors[+fc.dataset.floorI].areas, t.dataset.flArea, t.checked); savePlan(); renderAll(); renderFloors(); return; }
  if (t.id==='bkPlan') fillBackup();
  if (t.id==='bkModels' || t.id==='bkSecrets') $('#bkLink').href = `api/backup?models=${$('#bkModels').checked ? 1 : 0}&secrets=${$('#bkSecrets').checked ? 1 : 0}`;
  if (t.id==='restoreFile' && t.files[0]) restoreBackup(t.files[0]);
  if (t.dataset.urole!==undefined){ const id = t.closest('[data-uid]').dataset.uid; api('PUT', 'api/users/' + id, { role:t.value }).then(() => toast('角色已修改'), e => { toast(e.message); loadUsers(); }); }
});
stMain.addEventListener('keydown', ev => {
  if (ev.key==='Tab' && ev.target.matches('textarea.code') && !ev.shiftKey && !ev.metaKey && !ev.ctrlKey){
    ev.preventDefault(); const t = ev.target; t.setRangeText('  ', t.selectionStart, t.selectionEnd, 'end'); t.dispatchEvent(new Event('input', { bubbles:true }));
  }
});
stMain.addEventListener('submit', async ev => {
  ev.preventDefault(); const f = ev.target;
  if (f.id==='pinForm'){ if ($('#pinIn').value===S.cfg.pin){ S.adminUnlocked = true; renderSettings(); } else { $('#pinErr').hidden = false; $('#pinIn').select(); } }
  else if (f.id==='connForm'){ const url = $('#haUrl').value.trim(), token = $('#haToken').value.trim(); store.set('ha_url', url); store.set('ha_token', token); $('#connErr').hidden = true; connect(url, token, true); }
  else if (f.id==='pwForm'){ try { await api('POST', 'api/me/password', { current:$('#pwCur').value, password:$('#pwNew').value }); f.reset(); toast('密码已修改'); } catch (e) { toast(e.message); } }
  else if (f.id==='userForm'){ try { await api('POST', 'api/users', { name:$('#nuName').value.trim(), password:$('#nuPass').value, role:$('#nuRole').value }); f.reset(); loadUsers(); toast('账号已添加'); } catch (e) { toast(e.message); } }
});
let resetArm = 0;
stMain.addEventListener('click', async ev => {
  const t = ev.target.closest('button,a[data-copy]'); if (!t) return;
  const c = S.cfg, d = t.dataset;
  if (d.seg){ bindSet(d.seg, isNaN(+d.v) || d.v==='' ? d.v : (typeof bindGet(d.seg)==='number' ? +d.v : d.v)); renderSettings(); return; }
  if (d.swatch!=null){ c.accent = d.swatch; saveCfg(); applyLook(); renderSettings(); return; }
  if (d.goto){ S.stSec = d.goto; renderSettings(); stMain.scrollTop = 0; return; }
  if (d.copy!=null){ navigator.clipboard?.writeText(d.copy).then(() => toast('已复制'), () => toast('复制失败，请手动选中复制')); return; }
  if (t.hasAttribute('data-prof-new')){ const p = { id:'p' + Date.now().toString(36), name:'方案 ' + (c.profiles.length + 1), display:JSON.parse(JSON.stringify(displayCfg())) }; c.profiles.push(p); store.set('deck_profile', p.id); saveCfg(); applyDisplay(); renderSettings(); toast(`已新建「${p.name}」，这台设备正在使用它`); return; }
  if (t.hasAttribute('data-prof-rename')){ const p = c.profiles.find(p => p.id===curProfileId()); const row = t.parentElement; row.innerHTML = `<input type="text" id="profName" value="${esc(p.name)}" maxlength="20" aria-label="方案名称"><button class="mini" type="button" data-prof-ok>确定</button>`; $('#profName').focus(); return; }
  if (t.hasAttribute('data-prof-ok')){ const p = c.profiles.find(p => p.id===curProfileId()); p.name = $('#profName').value.trim() || p.name; saveCfg(); renderSettings(); return; }
  if (t.hasAttribute('data-prof-del')){ if (t.dataset.armed!=='1'){ t.dataset.armed = '1'; t.textContent = '确认删除'; return; } c.profiles = c.profiles.filter(p => p.id!==curProfileId()); store.set('deck_profile', ''); saveCfg(); applyDisplay(); renderSettings(); return; }
  if (t.hasAttribute('data-bg-upload')){ pickImage(1920, url => { displayTarget().bgImage = url; saveCfg(); applyDisplay(); renderSettings(); }); return; }
  if (t.hasAttribute('data-edit-layout')){ closeSettings(); if (!S.edit) setEdit(true); $('#planwrap').scrollIntoView({ block:'start', behavior:'smooth' }); return; }
  // floors
  if (t.hasAttribute('data-fl-add')){ S.floors.push(newFloor((S.floors.length + 1) + 'F')); savePlan(); renderFloors(); renderSettings(); return; }
  if (t.hasAttribute('data-fl-import')){
    const known = new Set(S.floors.map(f => f.haFloor));
    S.haFloors.forEach(h => { if (!known.has(h.floor_id)){ const f = newFloor(h.name); f.haFloor = h.floor_id; S.floors.push(f); } });
    if (S.floors.length > S.haFloors.length && !S.floors[0].haFloor && S.floors[0].id==='f1') S.floors[0].haFloor = '';
    savePlan(); renderAll(); renderFloors(); renderSettings(); toast('已按 HA 的楼层创建'); return;
  }
  const fc = t.closest('[data-floor-i]');
  if (fc && t.hasAttribute('data-fl-edit')){ switchFloor(S.floors[+fc.dataset.floorI].id); closeSettings(); if (!S.edit) setEdit(true); $('#planwrap').scrollIntoView({ block:'start', behavior:'smooth' }); return; }
  if (fc && t.hasAttribute('data-fl-del')){ if (d.armed!=='1'){ d.armed = '1'; t.textContent = '确认删除'; return; } const f = S.floors.splice(+fc.dataset.floorI, 1)[0]; if (f.id===S.floorId){ S.floorId = S.floors[0].id; S.plan = S.floors[0].plan; buildPlan(); } savePlan(); renderAll(); renderFloors(); renderSettings(); return; }
  // models
  if (t.id==='mUpload'){ $('#modelFile').click(); return; }
  if (t.id==='mImg'){ $('#planFile').click(); return; }
  if (t.id==='mUrlGo'){ const u = $('#mUrl').value.trim(); if (!u){ toast('先填写模型地址，例如 /local/apartment.glb'); return; } useModel({ src:'url', url:u, name:u.split('/').pop(), up:'auto' }); renderSettings(); return; }
  if (d.muse){
    if (d.muse==='simple') $('#pClearImg').click();
    else if (d.muse==='builtin') useModel({ src:'builtin', up:'auto' });
    else { const m = modelLib().find(m => m.id===d.muse); if (m) useModel({ src:SRV.on ? 'srv' : 'idb', id:m.id, name:m.name, up:'auto' }); }
    renderSettings(); toast('已切换户型'); return;
  }
  if (d.mdel){ if (d.armed!=='1'){ d.armed = '1'; t.textContent = '确认删除'; return; } try { await deleteModel(d.mdel); toast('模型已删除'); } catch (e) { toast(e.message); } renderSettings(); return; }
  // widgets
  if (t.hasAttribute('data-side-add')){
    const type = $('#sideType').value, w = { id:'w' + Date.now().toString(36), type, place:'sidebar' };
    if (type==='code') Object.assign(w, { title:'我的组件', html:'<p>你好</p>', js:'' });
    c.widgets.push(w); saveCfg(); WN = {}; applyCode(); renderSettings(); if (type==='code') editWidget(w.id); return;
  }
  if (t.hasAttribute('data-float-add')){
    const type = $('#floatType').value, w = { id:'w' + Date.now().toString(36), type, place:'float', x:72, y:72, floor:S.floorId, w:type==='code' ? 220 : 280 };
    if (type==='code') Object.assign(w, { title:'', html:'<div style="display:flex;gap:8px;align-items:center"><b style="font-size:22px">欢迎回家</b></div>', js:'' });
    c.widgets.push(w); saveCfg(); WN = {}; applyCode(); renderSettings(); if (type==='code') editWidget(w.id); else toast('已添加，在编辑模式下可以拖动位置'); return;
  }
  if (d.wedit){ editWidget(d.wedit); return; }
  if (d.weject){ const w = c.widgets.find(w => w.id===d.weject), code = ejectWidget(w); if (!code) return; Object.assign(w, { type:'code', title:WIDGETS[w.type].title ?? '', html:code.html, js:code.js }); saveCfg(); WN = {}; applyCode(); renderSettings(); editWidget(w.id); toast('已转为自定义代码，可以自由修改'); return; }
  if (d.wdel){ if (d.armed!=='1'){ d.armed = '1'; t.innerHTML = '确认删除'; return; } c.widgets = c.widgets.filter(w => w.id!==d.wdel); saveCfg(); WN = {}; applyCode(); renderSettings(); return; }
  if (d.wmove){
    const side = c.widgets.filter(w => w.place==='sidebar'), i = side.findIndex(w => w.id===d.wmove), j = i + +d.dir; if (j<0 || j>=side.length) return;
    const a = c.widgets.indexOf(side[i]), b = c.widgets.indexOf(side[j]); [c.widgets[a], c.widgets[b]] = [c.widgets[b], c.widgets[a]];
    saveCfg(); mountSidebar(); renderSettings(); return;
  }
  if (d.wnew){ const w = { id:'w' + Date.now().toString(36), type:'code', place:d.wnew, title:'', html:'<p>你好</p>', js:'' }; c.widgets.push(w); saveCfg(); WN = {}; applyCode(); renderSettings(); editWidget(w.id); return; }
  if (d.ex){
    const [k, i] = d.ex.split(':'), x = EX[k][+i];
    if (k==='widget'){ const w = { id:'w' + Date.now().toString(36), type:'code', place:x.w.room || 'top', ...JSON.parse(JSON.stringify(x.w)) }; delete w.room; c.widgets.push(w); saveCfg(); WN = {}; applyCode(); renderSettings(); toast(`已添加「${x.name}」`); return; }
    const ed = $(k==='css' ? '#cssEd' : '#jsEd'); ed.value = (ed.value.trim() ? ed.value.replace(/\s*$/, '\n\n') : '') + x.code + '\n'; ed.dispatchEvent(new Event('input', { bubbles:true })); ed.focus(); return;
  }
  if (t.id==='codeApply'){ c.css = S.draft.css; c.js = S.draft.js; saveCfg(); applyCode(); syncCodeState(); toast('代码已应用并保存'); return; }
  if (t.id==='codeRevert'){ S.draft = null; renderSettings(); return; }
  // devices
  if (d.fav){ openFavPicker(d.fav); return; }
  if (d.move){
    const keys = rooms(true).map(r => r.key), i = keys.indexOf(d.move), j = i + +d.dir; if (j<0 || j>=keys.length) return;
    [keys[i], keys[j]] = [keys[j], keys[i]]; c.roomOrder = keys; saveCfg(); renderAll(); renderSettings(); return;
  }
  if (t.hasAttribute('data-cam-add')){ const id = (bindGet('loc:_camPick') || '').trim(); if (!S.entities[id]){ toast('先选择一个摄像头'); return; } if (!c.cameras.some(x => x.entity===id)) c.cameras.push({ entity:id, focus:false }); store.set('_camPick', ''); saveCfg(); WN = {}; applyCode(); renderSettings(); return; }
  if (d.camDel!=null){ c.cameras.splice(+d.camDel, 1); saveCfg(); WN = {}; applyCode(); renderSettings(); return; }
  if (t.hasAttribute('data-page-add')){ c.pages.push({ id:'pg' + Date.now().toString(36), name:'新页面', url:'' }); saveCfg(); renderPages(); renderSettings(); return; }
  if (d.pageDel!=null){ c.pages.splice(+d.pageDel, 1); saveCfg(); showPage('home'); renderSettings(); return; }
  // tests
  if (t.hasAttribute('data-bell-test')){ try { await api('POST', 'api/doorbell/test', {}); } catch (e) { toast(e.message); } return; }
  if (t.hasAttribute('data-bell-local')){ showDoorbell({ camera:c.doorbell.camera, lock:c.doorbell.lock, test:true, t:Date.now() }); return; }
  if (t.hasAttribute('data-saver-try')){ closeSettings(); enterSaver(); return; }
  if (t.hasAttribute('data-eew-test')){ try { await api('POST', 'api/eew/test', { seconds:+$('#eewSecs').value }); toast('3 秒后弹出测试预警'); closeSettings(); } catch (e) { toast(e.message); } return; }
  if (t.hasAttribute('data-eew-recent')){
    const el = $('#eewRecent'); el.innerHTML = '<p class="note">正在查询…</p>';
    try { const r = await api('GET', 'api/eew/recent'); el.innerHTML = r.error ? `<p class="err">${esc(r.error)}</p>` : `<div class="ad-list">${r.list.map(q => `<div class="ad-row"><span class="ad-ic">${ico('quake',16)}</span><div class="ad-col"><b style="font-weight:500">${esc(q.place)} M${q.mag}</b><small>${new Date(q.origin).toLocaleString('zh-CN', { hour12:false })}，${esc(q.srcName)}${q.distance!=null ? `，距离 ${q.distance} 公里，预估烈度 ${q.intensity} 度` : ''}</small></div></div>`).join('')}</div>`; }
    catch (e) { el.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
    return;
  }
  if (d.pushTest){ t.disabled = true; try { const r = await api('POST', 'api/alerts/test', { channel:d.pushTest }); toast(r.ok ? '测试消息已发送' : '发送失败：' + r.error); } catch (e) { toast(e.message); } t.disabled = false; return; }
  if (t.hasAttribute('data-ai-test')){ t.disabled = true; t.textContent = '正在测试…'; try { S.aiTest = await api('POST', 'api/settings/test-ai', {}); } catch (e) { S.aiTest = { ok:false, error:e.message }; } renderSettings(); return; }
  if (t.hasAttribute('data-mcp-regen')){ if (d.armed!=='1'){ d.armed = '1'; t.textContent = '确认重新生成'; return; } SRV.settings.mcp.key = Array.from(crypto.getRandomValues(new Uint8Array(18)), b => b.toString(36).padStart(2,'0')).join('').slice(0, 24); await saveServerSettings(); await loadServerSettings(); renderSettings(); return; }
  if (t.hasAttribute('data-ha-test')){ const out = $('#haTestOut'); out.textContent = '正在测试…'; const h = SRV.settings.ha; try { const r = await api('POST', 'api/settings/test-ha', { url:h.url, token:h.token, insecure:h.insecure }); out.textContent = r.ok ? `连接成功，HA ${r.version}` : '连接失败：' + r.message; } catch (e) { out.textContent = e.message; } return; }
  if (t.hasAttribute('data-update')){
    const out = $('#updOut'), notes = $('#updNotes'); out.textContent = '正在检查…'; notes.innerHTML = '';
    try {
      const r = await api('GET', 'api/update');
      out.textContent = r.latest ? (r.newer ? `有新版本 ${r.latest}（当前 ${r.current}）` : `已是最新版本（${r.latest}）`) : r.message;
      if (r.newer && r.notes) notes.innerHTML = `<h4 class="st-sub">${esc(r.latest)} 更新内容</h4><pre class="codelog st-pre upd-notes">${esc(r.notes)}</pre>${r.url ? `<p class="note"><a href="${esc(r.url)}" target="_blank" rel="noopener">在 GitHub 查看</a></p>` : ''}`;
    } catch (e) { out.textContent = e.message; }
    return;
  }
  if (t.hasAttribute('data-restore')){ $('#restoreFile').click(); return; }
  if (t.hasAttribute('data-logout')){ logout(); return; }
  if (t.closest('[data-uid]')){
    const id = t.closest('[data-uid]').dataset.uid;
    if (t.hasAttribute('data-udel')){ if (d.armed!=='1'){ d.armed = '1'; t.textContent = '确认删除'; return; } try { await api('DELETE', 'api/users/' + id); loadUsers(); } catch (e) { toast(e.message); } return; }
    if (t.hasAttribute('data-upw')){ const row = t.closest('.ad-row'); row.insertAdjacentHTML('beforeend', `<input type="password" placeholder="新密码，至少 6 位" class="upw-in" autocomplete="new-password"><button class="mini" type="button" data-upw-ok>确定</button>`); t.remove(); row.querySelector('.upw-in').focus(); return; }
    if (t.hasAttribute('data-upw-ok')){ const v = t.closest('.ad-row').querySelector('.upw-in').value; try { await api('PUT', 'api/users/' + id, { password:v }); toast('密码已重置'); loadUsers(); } catch (e) { toast(e.message); } return; }
  }
  if (d.unblock){ try { await api('DELETE', 'api/guard/' + encodeURIComponent(d.unblock)); loadGuard(); toast('已解除'); } catch (e) { toast(e.message); } return; }
  // standalone backup
  if (t.id==='useDemo'){ S.wantLive = false; S.live = false; try { S.ws && S.ws.close(); } catch {} S.ws = null; store.del('ha_token'); demoData(); demoPower(); S.room = 'all'; loadPlan(); resolveMode(); setStatus('demo','演示模式'); $('#banner').hidden = false; setBanner(); closeSettings(); renderAll(); return; }
  if (t.id==='bkCopy'){ const ta = $('#bkText'); navigator.clipboard?.writeText(ta.value).then(() => toast('已复制'), () => { ta.select(); toast('请按 Ctrl+C 或长按复制已选中的文本'); }); return; }
  if (t.id==='bkImport'){
    let o; try { o = JSON.parse($('#bkText').value); } catch { toast('文本格式不对，需要是这里导出的内容'); return; }
    if (o.cfg){ S.cfg = normCfg(o.cfg); saveCfg(); applyAreaOverrides(); applyLook(); applyDisplay(); applyCode(); }
    if (Array.isArray(o.floors)){ S.floors = o.floors; S.floorId = o.floors[0].id; S.plan = o.floors[0].plan; savePlan(); buildPlan(); renderFloors(); }
    else if (o.plan && Array.isArray(o.plan.rooms)){ S.floors = [{ id:'f1', name:'1F', areas:[], stats:{}, plan:normPlan(o.plan) }]; S.floorId = 'f1'; S.plan = S.floors[0].plan; savePlan(); buildPlan(); }
    S.draft = null; renderAll(); renderSettings(); toast('设置已导入'); return;
  }
  if (t.id==='bkReset'){
    if (Date.now() - resetArm > 3000){ resetArm = Date.now(); t.textContent = '再点一次确认恢复'; setTimeout(() => { if (t.isConnected) t.textContent = '恢复默认设置'; }, 3000); return; }
    S.cfg = normCfg(null); S.draft = null; saveCfg(); applyAreaOverrides(); applyLook(); applyDisplay(); applyCode(); renderSettings(); toast('已恢复默认设置'); return;
  }
});
async function restoreBackup(file){
  let b; try { b = JSON.parse(await file.text()); } catch { toast('这不是有效的备份文件'); return; }
  try { await api('POST', 'api/restore', b); toast('已还原，正在重新载入'); setTimeout(() => location.reload(), 1200); } catch (e) { toast('还原失败：' + e.message); }
}
function pickImage(maxSide, done){
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
  inp.onchange = async () => {
    const f = inp.files[0]; if (!f) return;
    if (f.type==='image/gif'){ if (f.size > 4e6){ toast('GIF 超过 4 MB，太大了'); return; } const r = new FileReader(); r.onload = () => done(r.result); r.readAsDataURL(f); return; }
    const img = new Image(); img.onload = () => {
      const k = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src); done(c.toDataURL('image/jpeg', .84));
    };
    img.onerror = () => toast('这张图片无法读取'); img.src = URL.createObjectURL(f);
  };
  inp.click();
}
