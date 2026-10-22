/* ---------------- 繁體中文 ----------------
   The maps below are generated at build time with OpenCC (简→繁) from the characters and
   phrases this page actually uses. Text from Home Assistant is converted character by character. */
const S2T_CHARS = /*@@S2T_CHARS@@*/{};
const S2T_PHRASES = /*@@S2T_PHRASES@@*/{};
const S2T_RE = Object.keys(S2T_PHRASES).length ? new RegExp(Object.keys(S2T_PHRASES).sort((a, b) => b.length - a.length).join('|'), 'g') : null;
function s2t(str){
  if (!str || !/[\u4e00-\u9fff]/.test(str)) return str;
  if (S2T_RE) str = str.replace(S2T_RE, m => S2T_PHRASES[m]);
  let out = '';
  for (const ch of str) out += S2T_CHARS[ch] || ch;
  return out;
}
function trNode(n){
  const v = n.nodeValue; let t = tr(v); if (t===v) return;
  // English needs spaces where Chinese text ran straight into a neighbouring element
  if (LANG()==='en'){
    if (/[A-Za-z0-9]$/.test(t) && n.nextSibling && n.nextSibling.nodeType===1 && /^[\sA-Za-z0-9\u4e00-\u9fff]/.test(n.nextSibling.textContent)) t += ' ';
    if (/^[A-Za-z]/.test(t) && n.previousSibling && n.previousSibling.nodeType===1) t = ' ' + t;
  }
  n.nodeValue = t;
}
const SKIP_TAGS = new Set(['SCRIPT','STYLE','TEXTAREA','CODE','PRE','INPUT','svg']);
/* ---------------- English ----------------
   EN maps every Chinese phrase this page uses (src/en.tsv) to English. Text is split into Chinese runs;
   a run is translated only when dictionary phrases cover it completely, so Home Assistant names that
   aren't in the dictionary stay as they are instead of becoming half-translated. */
const EN = /*@@EN@@*/{};
const EN_PUNCT = { '，':', ', '。':'. ', '：':': ', '；':'; ', '、':', ', '！':'! ', '？':'? ', '（':' (', '）':') ', '「':'“', '」':'”', '『':'“', '』':'”', '“':'“', '”':'”', '～':'–', '…':'…', '—':'—', '·':'·', '　':' ', '／':'/', '％':'%', '＋':'+' };
const EN_RUN = /[一-鿿　-〿！-～“”‘’…—·]+/g;
let EN_MIXED, EN_MAX = 1;
const EN_CACHE = new Map();
function enInit(){
  const keys = Object.keys(EN), mixed = keys.filter(k => /[\x20-\x7e]/.test(k));
  EN_MIXED = mixed.length ? new RegExp(mixed.sort((a, b) => b.length - a.length).map(k => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g') : null;
  for (const k of keys) if (k.length > EN_MAX) EN_MAX = k.length;
}
function enCover(run){
  const n = run.length, best = new Array(n + 1).fill(null); best[0] = [];
  for (let i = 0; i < n; i++){
    if (!best[i]) continue;
    for (let L = Math.min(EN_MAX, n - i); L >= 1; L--){
      const s = run.substr(i, L); let v = EN[s];
      if (v == null && L===1) v = EN_PUNCT[s];
      if (v == null) continue;
      if (!best[i + L] || best[i + L].length > best[i].length + 1) best[i + L] = best[i].concat([v]);
    }
  }
  return best[n];
}
function enJoin(toks){
  let out = '';
  for (let i = 0; i < toks.length; i++){
    const t = toks[i], prev = toks[i - 1];
    if (!t.s) continue;
    if (prev && (prev.tr || t.tr) && out){
      if (/[A-Za-z0-9%°)\]”']$/.test(out) && /^[A-Za-z0-9(“[]/.test(t.s)) out += ' ';
      else if (prev.tr && /[,;:!?]$/.test(out) && /^[A-Za-z0-9“(]/.test(t.s)) out += ' ';
    }
    out += t.s;
  }
  return out.replace(/ {2,}/g, ' ').replace(/ +([,.;:!?)”])/g, '$1').replace(/([(“]) +/g, '$1');
}
function en(str){
  if (!str || !/[一-鿿]/.test(str)) return str;
  const hit = EN_CACHE.get(str); if (hit != null) return hit;
  const lead = str.match(/^\s*/)[0], trail = str.match(/\s*$/)[0], core = str.trim();
  let res;
  if (EN[core] != null) res = EN[core];
  else {
    // phrases that contain spaces or Latin text first, then the remaining Chinese runs
    let toks = [{ s:core, tr:false }];
    if (EN_MIXED) toks = toks.flatMap(t => { const out = []; let last = 0; core.replace(EN_MIXED, (m, off) => { out.push({ s:core.slice(last, off), tr:false }, { s:EN[m], tr:true }); last = off + m.length; }); out.push({ s:core.slice(last), tr:false }); return out; });
    toks = toks.flatMap(t => {
      if (t.tr) return [t];
      const out = []; let last = 0;
      t.s.replace(EN_RUN, (run, off) => {
        const p = /[一-鿿]/.test(run) ? enCover(run) : run.split('').map(c => EN_PUNCT[c] ?? c);
        out.push({ s:t.s.slice(last, off), tr:false });
        if (p) p.forEach(x => out.push({ s:x, tr:true })); else out.push({ s:run, tr:false });
        last = off + run.length;
      });
      out.push({ s:t.s.slice(last), tr:false });
      return out;
    });
    res = enJoin(toks).trim();
  }
  res = lead + res + trail;
  if (EN_CACHE.size > 5000) EN_CACHE.clear();
  EN_CACHE.set(str, res);
  return res;
}
const LANG = () => store.get('deck_lang') || 'zh-CN';
const tr = str => LANG()==='en' ? en(str) : s2t(str);
function convertTree(root){
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: n => n.parentElement && (SKIP_TAGS.has(n.parentElement.tagName) || n.parentElement.closest('.code,.codelog,[contenteditable]') && !n.parentElement.closest('.log-empty')) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
  const nodes = []; while (walk.nextNode()) nodes.push(walk.currentNode);
  for (const n of nodes) trNode(n);
  const els = root.querySelectorAll ? [root, ...root.querySelectorAll('[placeholder],[title],[aria-label],[alt]')] : [];
  for (const el of els) for (const a of ['placeholder','title','aria-label','alt']){ const v = el.getAttribute && el.getAttribute(a); if (v){ const t = tr(v); if (t!==v) el.setAttribute(a, t); } }
}
function applyLang(){
  const lang = LANG();
  if (lang!=='zh-TW' && lang!=='en'){ if (S.langObs){ S.langObs.disconnect(); S.langObs = null; location.reload(); } document.documentElement.lang = 'zh-CN'; return; }
  if (S.langObs && S.langCur!==lang){ S.langObs.disconnect(); S.langObs = null; location.reload(); return; }
  if (lang==='en' && EN_MIXED===undefined) enInit();
  document.documentElement.lang = lang;
  document.title = tr(document.title);
  convertTree(document.body);
  if (S.langObs) return;
  S.langCur = lang;
  S.langObs = new MutationObserver(muts => {
    for (const m of muts){
      if (m.type==='characterData'){ const p = m.target.parentElement; if (p && !SKIP_TAGS.has(p.tagName) && !p.closest('.code,.codelog,[contenteditable]')) trNode(m.target); }
      else if (m.type==='attributes'){ const v = m.target.getAttribute(m.attributeName); if (v){ const t = tr(v); if (t!==v) m.target.setAttribute(m.attributeName, t); } }
      else for (const n of m.addedNodes){ if (n.nodeType===1) convertTree(n); else if (n.nodeType===3 && n.parentElement && !SKIP_TAGS.has(n.parentElement.tagName) && !n.parentElement.closest('.code,.codelog,[contenteditable]')) trNode(n); }
    }
  });
  S.langObs.observe(document.body, { subtree:true, childList:true, characterData:true, attributes:true, attributeFilter:['placeholder','title','aria-label','alt'] });
}
deck.t = str => tr(str);
