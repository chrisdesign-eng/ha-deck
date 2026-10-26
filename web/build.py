# Build the panel from web/src/:
#   web/ha-deck.html            preview (libraries from CDN, not committed)
#   standalone/ha-deck.html     single-file version for HA www/ (libraries inlined, works offline)
#   public/index.html           page served by the server (libraries served from public/vendor/)
# Needs Python 3 and Node.js; run `npm install` in web/tools/s2t once (OpenCC, for 繁體中文).
import base64, json, pathlib, re, shutil, sys

ROOT = pathlib.Path(__file__).resolve().parent
REPO = ROOT.parent
VENDOR = REPO / 'public' / 'vendor'          # three.js, hls.js, sample model and icon live here once
SRC = ROOT / 'src'
MODS = ['server', 'ui', 'settings', 'icons', 'widgets', 'features', 'i18n', 'theme']   # src/m_<name>.{css,html,js}

def icon_png():
    f = VENDOR / 'icon.png'
    if f.exists(): return f.read_bytes()
    from playwright.sync_api import sync_playwright
    svg = '''<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180" viewBox="0 0 180 180">
<defs><radialGradient id="g" cx="30%" cy="15%" r="90%"><stop offset="0" stop-color="#1c2b52"/><stop offset="1" stop-color="#080c19"/></radialGradient>
<filter id="b"><feGaussianBlur stdDeviation="6"/></filter></defs>
<rect width="180" height="180" fill="url(#g)"/>
<path d="M44 86 90 50l46 36v46a6 6 0 0 1-6 6H50a6 6 0 0 1-6-6z" fill="none" stroke="#5fd4ff" stroke-width="9" stroke-linejoin="round"/>
<circle cx="90" cy="108" r="13" fill="#ffb24a" filter="url(#b)"/><circle cx="90" cy="108" r="9" fill="#ffd08a"/></svg>'''
    with sync_playwright() as p:
        b = p.chromium.launch(); pg = b.new_page(viewport={'width': 180, 'height': 180})
        pg.set_content(f'<style>html,body{{margin:0}}</style>{svg}'); png = pg.screenshot(); b.close()
    f.write_bytes(png); return png

def assemble():
    s = (SRC / 'deck.html').read_text()
    parts = {'css': [], 'html': [], 'js': []}
    for m in MODS:
        for ext in parts:
            f = SRC / f'm_{m}.{ext}'
            if f.exists(): parts[ext].append(f'/* ==== {m} ==== */\n' if ext != 'html' else f'<!-- ==== {m} ==== -->\n'); parts[ext].append(f.read_text())
    s = s.replace('/*@@CSS@@*/', '\n'.join(parts['css'])).replace('<!--@@HTML@@-->', '\n'.join(parts['html'])).replace('//@@JS@@', '\n'.join(parts['js']))
    pre = s.replace(s[s.index('const S2T_CHARS'):s.index('function s2t(')], '') if 'const S2T_CHARS' in s else s
    # 简→繁 maps for the characters and phrases on this page
    import subprocess
    text = re.sub(r'<script type="text/x-glb"[^>]*>[^<]*</script>', '', s)
    out = json.loads(subprocess.run(['node', 'gen.js'], input=text.encode(), capture_output=True, check=True, cwd=ROOT / 'tools' / 's2t').stdout)
    s = s.replace('/*@@S2T_CHARS@@*/{}', json.dumps(out['chars'], ensure_ascii=False)).replace('/*@@S2T_PHRASES@@*/{}', json.dumps(out['phrases'], ensure_ascii=False))
    # English dictionary (src/en.tsv: 中文 ⇒ English); ASCII quotes become curly quotes
    en = {}
    for ln in (SRC / 'en.tsv').read_text().splitlines():
        if ' ⇒' not in ln: continue
        k, _, v = ln.partition(' ⇒'); v = v.strip()
        v = re.sub(r'(^|[\s(])"', '\\1“', v).replace('"', '”')
        en[k.strip()] = v
    s = s.replace('/*@@EN@@*/{}', json.dumps(en, ensure_ascii=False))
    RUN = re.compile(r'[\u4e00-\u9fff\u3000-\u303f\uff01-\uff5e“”‘’…—·][\u4e00-\u9fff\u3000-\u303f\uff01-\uff5e“”‘’…—·A-Za-z0-9 .%/+\-:]*[\u4e00-\u9fff\u3000-\u303f\uff01-\uff5e“”‘’…—·]|[\u4e00-\u9fff]')
    body = re.sub(r'(?m)^[ \t]*/\*[\s\S]*?\*/', '', re.sub(r'<script type="text/x-glb"[^>]*>[^<]*</script>', '', pre))
    body = re.sub(r'(?m)^\s*//.*$', '', body)
    miss = sorted({m.group(0).strip() for m in RUN.finditer(body)} - set(en))
    miss = [m for m in miss if re.search(r'[\u4e00-\u9fff]', m) and '-' not in m and m != '日 星期']
    if miss: print('EN missing', len(miss), ' | '.join(miss[:40]))
    for mk in ['/*@@CSS@@*/', '<!--@@HTML@@-->', '//@@JS@@', '@@S2T', '@@EN@@']: assert mk not in s, 'unreplaced marker ' + mk
    return s

def head(icon, extra=''):
    manifest = {'name': '寓控中枢', 'short_name': '寓控', 'display': 'standalone', 'background_color': '#080c19', 'theme_color': '#080c19', 'start_url': '.',
                'icons': [{'src': icon, 'sizes': '180x180', 'type': 'image/png'}]}
    return f'''<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#080c19">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="寓控">
<link rel="apple-touch-icon" href="{icon}">
<link rel="icon" type="image/png" href="{icon}">
<link rel="manifest" href="data:application/manifest+json;base64,{base64.b64encode(json.dumps(manifest).encode()).decode()}">
<style>html,body{{margin:0}}:root{{padding-top:env(safe-area-inset-top,0px)}}</style>
{extra}'''

LIBS = [('lib-three', 'three.min.js'), ('lib-gltf', 'GLTFLoader.js'), ('lib-orbit', 'OrbitControls.js'), ('lib-draco', 'DRACOLoader.js'), ('lib-env', 'RoomEnvironment.js'), ('lib-hls', 'hls.light.min.js')]

def main():
    src = assemble()
    (ROOT / 'ha-deck.html').write_text(src)
    icon = 'data:image/png;base64,' + base64.b64encode(icon_png()).decode()
    # standalone: inline libraries
    st = src
    for lid, fn in LIBS:
        code = (VENDOR / fn).read_text().replace('</script', '<\\/script')
        tag = f'<script type="text/x-lib" id="{lid}"></script>'
        assert tag in st, tag
        st = st.replace(tag, f'<script type="text/x-lib" id="{lid}">{code}</script>')
    (REPO / 'standalone').mkdir(exist_ok=True)
    (REPO / 'standalone' / 'ha-deck.html').write_text(head(icon) + st + '\n</html>\n')
    # server page: libraries and the sample model are separate cached files
    sv = re.sub(r'(<script type="text/x-glb" id="lib-model">)[^<]*(</script>)', r'\1\2', src)
    pub = REPO / 'public'
    (pub / 'index.html').write_text(head(icon, '<meta name="deck-server" content="1">\n') + sv + '\n</html>\n')
    for _, fn in LIBS: assert (VENDOR / fn).exists(), fn
    print('built', len(src), 'artifact /', (REPO / 'standalone' / 'ha-deck.html').stat().st_size, 'standalone /', (pub / 'index.html').stat().st_size, 'server page')

main()
