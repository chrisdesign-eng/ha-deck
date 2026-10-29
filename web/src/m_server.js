/* ---------------- server mode (寓控服务端) ----------------
   When the page is served by ha-deck-server, it logs in with an account, talks to HA through the
   server's relay (the HA token stays on the server) and stores everything on the server. */
const DECK_VERSION = '2.3.0';
const SRV = { on:false, user:null, version:'', deck:null, models:null, status:null };
const isAdmin = () => !SRV.on || SRV.user?.role === 'admin';

async function api(method, path, body, opts = {}){
  const raw = body instanceof Blob || body instanceof ArrayBuffer;
  const r = await fetch(path, { method, credentials:'same-origin', cache:'no-store',
    headers:{ 'X-Deck':'1', ...(body!==undefined && !raw ? { 'Content-Type':'application/json' } : {}), ...(opts.headers || {}) },
    body: body===undefined ? undefined : raw ? body : JSON.stringify(body) });
  const t = await r.text(); let d; try { d = JSON.parse(t); } catch { d = t; }
  if (r.status===401 && d?.code==='login'){ showAuth('login', '登录已过期，请重新登录'); throw new Error('登录已过期'); }
  if (!r.ok) throw new Error((d && d.error) || `请求失败（${r.status}）`);
  return d;
}

function setBanner(msg){
  const b = $('#banner'); if (!b) return;
  b.querySelector('span').innerHTML = msg ? esc(msg) : '当前显示的是<b>演示数据</b>，所有操作只在本页模拟。';
  const btn = b.querySelector('[data-open-settings]');
  btn.textContent = SRV.on ? '打开设置' : '连接 Home Assistant';
  btn.hidden = SRV.on && !isAdmin();
}
function saveState(st){
  S.saveState = st;
  const el = $('#saveState'); if (!el) return;
  el.dataset.st = st;
  el.textContent = st==='saving' ? '正在保存…' : st==='error' ? '保存失败，稍后会重试' : SRV.on ? '已自动保存到服务器' : S.live ? '已自动保存到 Home Assistant' : '已保存在这台设备';
}
function applyRole(){
  const admin = isAdmin();
  document.documentElement.classList.toggle('role-member', !admin);
  document.documentElement.classList.toggle('srv', SRV.on);
  const pe = $('#pEdit'); if (pe) pe.hidden = !admin;
}

/* ---------- login / first-run setup ---------- */
function showAuth(mode, note){
  const a = $('#auth'); a.hidden = false; a.dataset.mode = mode;
  $('#authTitle').textContent = mode==='setup' ? '创建管理员账号' : '登录寓控中枢';
  $('#authNote').textContent = note || (mode==='setup' ? '第一次使用，先创建一个管理员账号。之后可以在设置里给家人添加账号。' : '');
  $('#auSetup').hidden = mode!=='setup';
  $('#auPass').autocomplete = mode==='setup' ? 'new-password' : 'current-password';
  $('#auBtn').textContent = mode==='setup' ? '创建并登录' : '登录';
  $('#auErr').hidden = true;
  setTimeout(() => $('#auName').focus(), 50);
}
function hideAuth(){ $('#auth').hidden = true; }
$('#authForm').addEventListener('submit', async ev => {
  ev.preventDefault();
  const mode = $('#auth').dataset.mode, err = $('#auErr'), btn = $('#auBtn');
  const name = $('#auName').value.trim(), password = $('#auPass').value;
  err.hidden = true;
  if (mode==='setup' && password !== $('#auPass2').value){ err.textContent = '两次输入的密码不一样'; err.hidden = false; return; }
  btn.disabled = true; const label = btn.textContent; btn.textContent = mode==='setup' ? '正在创建…' : '正在登录…';
  try {
    if (mode==='setup'){
      const haUrl = $('#auHa').value.trim();
      await api('POST', 'api/setup', { name, password, haUrl, haToken:$('#auTok').value.trim(), insecure:$('#auInsecure').checked });
    } else await api('POST', 'api/login', { name, password });
    const ss = await api('GET', 'api/session');
    $('#auPass').value = ''; $('#auPass2').value = ''; $('#auTok').value = '';
    afterLogin(ss);
  } catch (e) { err.textContent = e.message; err.hidden = false; }
  finally { btn.disabled = false; btn.textContent = label; }
});

async function startup(){
  let ss = null;
  const serverPage = !!document.querySelector('meta[name="deck-server"]');
  if (serverPage) try {
    const r = await fetch('api/session', { cache:'no-store', credentials:'same-origin' });
    if (r.ok && (r.headers.get('content-type') || '').includes('json')){ const j = await r.json(); if (j && j.server) ss = j; }
  } catch {}
  if (!ss && serverPage){ SRV.on = true; applyRole(); showAuth('login', '暂时连不上寓控服务器，检查服务是否在运行后刷新页面。'); $('#authForm').querySelector('button').disabled = true; return; }
  if (!ss){
    const savedUrl = store.get('ha_url'), savedToken = store.get('ha_token');
    if (savedUrl && savedToken) connect(savedUrl, savedToken, false);
    return;
  }
  SRV.on = true;
  // clear the demo house so nothing fake shows behind the login screen
  S.entities = {}; S.areaNames = {}; S.entArea = {}; S.baseArea = {}; renderAll();
  setStatus('busy', '未登录'); setBanner('正在连接寓控服务器…'); applyRole();
  if (ss.setup) showAuth('setup');
  else if (!ss.user) showAuth('login');
  else afterLogin(ss);
}
function afterLogin(ss){
  SRV.user = ss.user; SRV.version = ss.version; hideAuth(); applyRole();
  setBanner(ss.ha.configured ? '正在连接 Home Assistant…' : '服务器还没有配置 Home Assistant。' + (isAdmin() ? '点右边的按钮去填写。' : '请联系管理员。'));
  setStatus('busy', '连接中…');
  if (isAdmin()) api('GET', 'api/models').then(l => { SRV.models = l; }).catch(() => {});
  api('GET', 'api/events?n=60').then(l => { S.events = l.reverse(); renderBell(); }).catch(() => {});
  if (ss.ha.configured) connect(null, null, true);
}
async function logout(){
  try { await api('POST', 'api/logout', {}); } catch {}
  location.reload();
}

/* ---------- live messages from the server ---------- */
async function onDeckMessage(m){
  if (m.type==='deck_event') addEvent(m.event, true);
  else if (m.type==='deck_eew') showEEW(m.eew);
  else if (m.type==='deck_doorbell') showDoorbell(m);
  else if (m.type==='deck_changed'){
    if (S.edit) return;
    await loadCfgRemote(); applyAreaOverrides(); applyLook(); applyDisplay();
    if (m.what.includes('plan')){ SRV.deck = null; await loadPlan(); }
    applyCode();
    if (!$('#settingsPage').hidden) renderSettings();
    toast(`${m.by || '管理员'} 更新了面板设置`);
  }
}

/* debugging handle (also handy in the browser console) */
window.__deck = { S, SRV, M3 };
