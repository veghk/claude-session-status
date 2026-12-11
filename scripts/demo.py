"""Renders media/demo.gif and media/screenshot.png from the real panel.js and panel.css.

Usage: python scripts/demo.py
Needs Pillow and Playwright for Python with Chromium.
"""
import http.server
import json
import shutil
import socketserver
import tempfile
import threading
from functools import partial
from io import BytesIO
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

repo = Path(__file__).resolve().parent.parent
site = Path(tempfile.mkdtemp(prefix='session-status-demo-'))
W, H = 1280, 600
ASK = 'input'
ATTENTION = {'permission', ASK}
ORDER = ['permission', 'input', 'working', 'failed', 'idle', 'done', 'stopped', 'inactive']
MIN = 60_000
BASE = 1_700_000_000_000

SPARK = ('<svg class="spark" viewBox="0 0 16 16"><g stroke="#d97757" stroke-width="1.9" stroke-linecap="round">'
         + ''.join(f'<line x1="8" y1="8" x2="{8 + r * c:.2f}" y2="{8 + r * s:.2f}"/>'
                   for r, c, s in [(6.5, 1, 0), (5.5, .7, .7), (6.5, 0, 1), (5.5, -.7, .7),
                                   (6.5, -1, 0), (5.5, -.7, -.7), (6.5, 0, -1), (5.5, .7, -.7)])
         + '</g></svg>')

PANEL = '''<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">
<style>:root{--vscode-foreground:#cccccc;--vscode-descriptionForeground:#9d9d9d;--vscode-disabledForeground:#8b8b8b;
--vscode-font-family:"Segoe UI",system-ui,sans-serif;--vscode-font-size:13px;--vscode-charts-blue:#3794ff;
--vscode-charts-green:#89d185;--vscode-charts-orange:#d18616;--vscode-charts-red:#f14c4c;
--vscode-list-hoverBackground:#2a2d2e;--vscode-focusBorder:#0078d4;--vscode-button-background:#0078d4;
--vscode-button-foreground:#fff;--vscode-button-hoverBackground:#026ec1;
--vscode-inputValidation-warningBackground:#352a05;--vscode-inputValidation-warningBorder:#b89500}</style>
<link rel="stylesheet" href="panel.css"></head><body>
<div id="banner" class="banner" hidden></div>
<ul id="sessions" class="sessions"></ul>
<p id="empty" class="empty" hidden></p>
<script>window.__now=0;Date.now=()=>window.__now;
window.acquireVsCodeApi=()=>({postMessage(m){if(m.type==='open')parent.__opened=m.id;}});</script>
<script src="panel.js"></script></body></html>'''

PAGE = '''<!DOCTYPE html><html><head><meta charset="UTF-8"><style>
*{box-sizing:border-box}
body{margin:0;width:%dpx;height:%dpx;background:#1f1f1f;color:#cccccc;font:13px "Segoe UI",system-ui,sans-serif;overflow:hidden;position:relative}
#groups{display:flex;height:calc(100%% - 22px)}
.group{display:flex;flex-direction:column;border-right:1px solid #2b2b2b;min-width:0}
.tabs{display:flex;height:35px;background:#181818;border-bottom:1px solid #2b2b2b;flex:none}
.tab{display:flex;align-items:center;gap:6px;padding:0 10px 0 10px;color:#8f8f8f;border-right:1px solid #2b2b2b;max-width:220px;white-space:nowrap;min-width:0}
.tab span{overflow:hidden;text-overflow:ellipsis}
.tab .x{color:transparent;font-size:15px;margin-left:4px}
.tab.active{background:#1f1f1f;color:#cfcfcf;margin-bottom:-1px}
.group.focused .tab.active{color:#fff;box-shadow:inset 0 1px 0 #0078d4}
.group.focused .tab.active .x{color:#cccccc}
.tab img,.spark{width:15px;height:15px;flex:none}
.body{flex:1;min-height:0;display:flex;flex-direction:column}
iframe{border:0;width:100%%;flex:1;background:transparent}
.head{height:38px;flex:none;display:flex;align-items:center;padding:0 14px;font-weight:600;color:#e0e0e0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.msgs{flex:1;min-height:0;overflow:hidden;display:flex;flex-direction:column;justify-content:flex-end;gap:9px;padding:6px 14px 10px}
.user{background:#262626;border:1px solid #333;border-radius:6px;padding:7px 10px;color:#e6e6e6}
.line{position:relative;padding-left:16px;line-height:1.45}
.line:before{content:"";position:absolute;left:2px;top:7px;width:6px;height:6px;border-radius:50%%;background:#8b8b8b}
.line.ok:before{background:#89d185}
.line b{color:#e6e6e6}
.out{color:#9d9d9d;padding-left:16px;font:12px Consolas,monospace}
code{font:12px Consolas,monospace;color:#d7ba7d}
.spin{color:#d97757;display:flex;align-items:center;gap:6px}.spin .spark{display:block}
.box{border:1px solid #454545;background:#232323;border-radius:6px;padding:9px 10px}
.box .q{color:#e6e6e6;margin-bottom:7px}
.box pre{margin:0 0 8px;padding:6px 8px;background:#1a1a1a;border-radius:4px;font:12px Consolas,monospace;color:#d7ba7d;white-space:pre-wrap}
.opt{padding:5px 8px;border-radius:4px;color:#cccccc}
.opt .n{color:#7a7a7a;margin-right:8px}
.opt.hot{background:#04395e;color:#fff}
.input{flex:none;margin:0 10px 10px;border:1px solid #3c3c3c;border-radius:6px;padding:9px 10px;color:#6f6f6f;height:58px;font-size:12.5px}
.focused .input{border-color:#4a4a4a}
#status{position:absolute;left:0;right:0;bottom:0;height:22px;background:#181818;border-top:1px solid #2b2b2b;display:flex;justify-content:flex-end;font-size:12px}
#sb{display:flex;align-items:center;gap:12px;padding:0 10px}
#sb.warn{background:#cca700;color:#1f1f1f}
#sb svg{width:13px;height:13px;vertical-align:-2px;margin-right:4px}
#cursor{position:absolute;left:0;top:0;width:20px;height:22px;pointer-events:none;z-index:9}
#ring{position:absolute;width:26px;height:26px;margin:-13px 0 0 -13px;border-radius:50%%;border:2px solid #d97757;opacity:0;pointer-events:none;z-index:8}
</style></head><body>
<div id="groups"></div>
<div id="status"><div id="sb"></div></div>
<div id="ring"></div>
<svg id="cursor" viewBox="0 0 20 22"><path d="M2 1v17l4.5-4.2 3 6.6 2.6-1.2-3-6.4H15z" fill="#fff" stroke="#000" stroke-width="1.2" stroke-linejoin="round"/></svg>
<script>
const SPARK = %s;
const BELL='<svg viewBox="0 0 16 16" fill="currentColor"><path d="M8 1.5a4 4 0 0 0-4 4v3L2.5 11v1h11v-1L12 8.5v-3a4 4 0 0 0-4-4zM6.5 13a1.5 1.5 0 0 0 3 0z"/></svg>';
const SPIN='<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M8 2a6 6 0 1 1-6 6"/></svg>';
const esc=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;');
let built=false;
function item(sid,it,hot){
  if(it.k==='user')return `<div class="user">${esc(it.t)}</div>`;
  if(it.k==='line')return `<div class="line${it.ok?' ok':''}">${it.t}</div>`;
  if(it.k==='out')return `<div class="out">⎿ ${esc(it.t)}</div>`;
  if(it.k==='spin')return `<div class="spin"><span style="display:inline-block;transform:rotate(${it.r}deg)">${SPARK}</span> Working…</div>`;
  const opts=it.opts.map((o,i)=>`<div class="opt${hot===sid+':'+i?' hot':''}" data-opt="${sid}:${i}"><span class="n">${i+1}</span>${esc(o)}</div>`).join('');
  return `<div class="box"><div class="q">${esc(it.q)}</div>${it.cmd?`<pre>${esc(it.cmd)}</pre>`:''}${opts}</div>`;
}
window.render=function(v){
  const root=document.getElementById('groups');
  if(!built){
    root.innerHTML=v.groups.map((g,i)=>`<div class="group" id="g${i}" style="width:${g.w}px"></div>`).join('');
    const g0=document.getElementById('g0');
    g0.innerHTML=`<div class="tabs"><div class="tab active"><img src="tab-icon.svg"><span id="ptitle"></span><span class="x">×</span></div></div><div class="body"><iframe src="panel.html"></iframe></div>`;
    built=true;
  }
  v.groups.forEach((g,i)=>{
    const el=document.getElementById('g'+i);
    el.classList.toggle('focused',v.focused===i);
    if(i===0)return;
    const s=v.chats[g.active];
    const tabs=g.tabs.map(t=>`<div class="tab${t.id===g.active?' active':''}">${SPARK}<span>${esc(t.title)}</span><span class="x">×</span></div>`).join('');
    el.innerHTML=`<div class="tabs">${tabs}</div><div class="body"><div class="head">${esc(s.title)}</div>
      <div class="msgs">${s.items.map(it=>item(g.active,it,v.hot)).join('')}</div>
      <div class="input">${s.working?'Queue another message…':'Reply to Claude…'}</div></div>`;
  });
  document.getElementById('ptitle').textContent=v.panelTitle;
  const sb=document.getElementById('sb');
  sb.innerHTML=[v.waiting?`<span>${BELL}${v.waiting} waiting</span>`:'',v.working?`<span>${SPIN}${v.working} working</span>`:''].join(' ');
  sb.className=v.waiting?'warn':'';
};
window.updatePanel=function(now,sessions){
  const w=document.querySelector('iframe').contentWindow;
  w.__now=now;
  w.postMessage({type:'update',sessions},'*');
};
window.setCursor=function(x,y,ring){
  const c=document.getElementById('cursor');c.style.left=x+'px';c.style.top=y+'px';
  const r=document.getElementById('ring');r.style.left=x+'px';r.style.top=y+'px';r.style.opacity=ring?1:0;
};
</script></body></html>''' % (W, H, json.dumps(SPARK))


class Demo:
    def __init__(self, page):
        self.page = page
        self.frames, self.durations = [], []
        self.minute = 0
        self.spin = 0
        self.hot = None
        self.cursor = (1150, 560)
        self.focused = 1
        self.s = {}
        self.groups = [
            {'w': 380, 'tabs': [], 'active': None},
            {'w': 300, 'tabs': ['lead'], 'active': 'lead'},
            {'w': 300, 'tabs': ['mig'], 'active': 'mig'},
            {'w': 300, 'tabs': ['tests', 'docs'], 'active': 'tests'},
        ]

    def add(self, sid, title, cwd, prompt, state='working'):
        self.s[sid] = {'title': title, 'cwd': cwd, 'state': state, 'since': self.now(), 'items': [{'k': 'user', 't': prompt}]}

    def now(self):
        return BASE + self.minute * MIN

    def state(self, sid, state):
        if self.s[sid]['state'] != state:
            self.s[sid]['since'] = self.now()
        self.s[sid]['state'] = state

    def say(self, sid, **it):
        self.s[sid]['items'].append(it)

    def drop_box(self, sid):
        self.s[sid]['items'] = [i for i in self.s[sid]['items'] if i['k'] not in ('perm', 'ask')]

    def view(self):
        chats = {}
        for sid, s in self.s.items():
            items = list(s['items'])
            if s['state'] == 'working':
                items.append({'k': 'spin', 'r': self.spin * 30 % 360})
            chats[sid] = {'title': s['title'], 'items': items, 'working': s['state'] == 'working'}
        waiting = sum(s['state'] in ATTENTION for s in self.s.values())
        working = sum(s['state'] == 'working' for s in self.s.values())
        chats.update({sid: {'title': s['title'], 'items': [], 'working': False} for sid, s in self.s.items() if s['state'] == 'inactive'})
        return {
            'groups': [{'w': g['w'], 'active': g['active'], 'tabs': [{'id': t, 'title': self.s[t]['title']} for t in g['tabs']]} for g in self.groups],
            'focused': self.focused, 'chats': chats, 'hot': self.hot,
            'panelTitle': f'Claude Sessions ({waiting})' if waiting else 'Claude Sessions',
            'waiting': waiting, 'working': working,
        }

    def panel_rows(self):
        rows = [{'id': k, 'title': s['title'], 'cwd': 'C:/' + s['cwd'], 'state': s['state'], 'since': s['since'], 'tabOnly': s['state'] == 'inactive'} for k, s in self.s.items()]
        rows.sort(key=lambda r: (ORDER.index(r['state']), r['since'] if r['state'] in ATTENTION else -r['since']))
        return rows

    def snap(self, ms, ring=False):
        self.spin += 1
        self.page.evaluate('v => render(v)', self.view())
        if not self.frames:
            self.page.frame_locator('iframe').locator('#sessions').wait_for(state='attached')
            self.page.wait_for_timeout(300)
        self.page.evaluate('([n, r]) => updatePanel(n, r)', [self.now(), self.panel_rows()])
        self.page.evaluate('([x, y, r]) => setCursor(x, y, r)', [*self.cursor, ring])
        self.page.wait_for_timeout(60)
        self.frames.append(Image.open(BytesIO(self.page.screenshot())).convert('RGB'))
        self.durations.append(ms)
        if len(self.frames) % 10 == 0:
            print(f'{len(self.frames)} frames', flush=True)

    def move(self, x, y, steps=9):
        x0, y0 = self.cursor
        for i in range(1, steps + 1):
            t = i / steps
            e = t * t * (3 - 2 * t)
            self.cursor = (round(x0 + (x - x0) * e), round(y0 + (y - y0) * e))
            self.page.mouse.move(*self.cursor)
            self.snap(35)

    def target(self, box):
        return box['x'] + min(60, box['width'] / 3), box['y'] + box['height'] / 2

    def click_row(self, sid):
        box = self.page.frame_locator('iframe').locator(f'li[data-id="{sid}"]').bounding_box()
        x, y = self.target(box)
        self.move(x, y)
        self.snap(300)
        self.page.evaluate('window.__opened = null')
        self.page.mouse.click(x, y)
        opened = self.page.evaluate('window.__opened')
        assert opened == sid, opened
        for i, g in enumerate(self.groups):
            if sid in g['tabs']:
                g['active'] = sid
                self.focused = i
        self.snap(120, ring=True)
        self.snap(450)

    def click_opt(self, sid, n):
        self.page.evaluate('v => render(v)', self.view())
        box = self.page.locator(f'[data-opt="{sid}:{n}"]').bounding_box()
        x, y = self.target(box)
        self.move(x, y, steps=8)
        self.hot = f'{sid}:{n}'
        self.snap(350)
        self.page.mouse.click(x, y)
        self.snap(120, ring=True)
        self.hot = None


def serve():
    handler = partial(http.server.SimpleHTTPRequestHandler, directory=str(site))
    handler.log_message = lambda *a: None
    httpd = socketserver.TCPServer(('127.0.0.1', 0), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd


def script(d):
    d.add('lead', 'Ship the CSV export', 'dev/webshop', 'Plan the CSV export and split it across the agents')
    d.add('mig', 'Exports table migration', 'webshop-wt/migration', 'Add an exports table for the CSV jobs')
    d.add('tests', 'CSV serializer tests', 'webshop-wt/csv-tests', 'Write tests for the CSV serializer')
    d.add('docs', 'Export API docs', 'webshop-wt/docs', 'Document the export endpoint')
    d.say('lead', k='line', t='<b>Read</b> orders/models.py, orders/api.py')
    d.say('mig', k='line', t='<b>Read</b> orders/models.py')
    d.say('tests', k='line', t='<b>Read</b> orders/csv.py')
    d.say('docs', k='line', t='<b>Read</b> orders/api.py')
    for _ in range(4):
        d.snap(260)

    d.minute = 1
    d.say('lead', k='line', t='Three tasks: migration, serializer tests, API docs. Waiting for the agents.')
    d.say('mig', k='line', t='<b>Write</b> orders/migrations/0042_exports.py')
    d.say('docs', k='line', t='<b>Write</b> docs/api/export.md')
    for _ in range(3):
        d.snap(260)

    d.minute = 2
    d.say('mig', k='perm', q='Allow Claude to run this command?', cmd='python manage.py migrate', opts=['Yes', "Yes, and don't ask again", 'No'])
    d.state('mig', 'permission')
    d.say('docs', k='line', ok=True, t='Added request and response examples.')
    d.state('docs', 'done')
    for _ in range(4):
        d.snap(300)

    d.minute = 3
    d.say('tests', k='ask', q='Which delimiter should the export use?', opts=['Comma (,)', 'Semicolon (;)', 'Tab'])
    d.state('tests', ASK)
    for _ in range(4):
        d.snap(300)

    d.click_row('mig')
    d.click_opt('mig', 0)
    d.drop_box('mig')
    d.say('mig', k='line', t='<b>Bash</b> <code>python manage.py migrate</code>')
    d.say('mig', k='out', t='Applying orders.0042_exports... OK')
    d.state('mig', 'working')
    d.snap(400)

    d.click_row('tests')
    d.click_opt('tests', 1)
    d.drop_box('tests')
    d.say('tests', k='line', t='<b>Write</b> tests/test_csv.py (14 tests)')
    d.state('tests', 'working')
    for _ in range(3):
        d.snap(260)

    d.minute = 5
    d.say('mig', k='line', ok=True, t='Migration applied, the exports table is ready.')
    d.state('mig', 'done')
    d.say('tests', k='line', t='<b>Bash</b> <code>pytest tests/test_csv.py</code>')
    for _ in range(3):
        d.snap(260)

    d.minute = 6
    d.say('tests', k='out', t='14 passed in 0.8s')
    d.say('tests', k='line', ok=True, t='All 14 tests pass with the ; delimiter.')
    d.state('tests', 'done')
    d.say('lead', k='ask', q='All three agents are done. Ship it as one PR or three?', opts=['One PR', 'Three PRs'])
    d.state('lead', ASK)
    for _ in range(4):
        d.snap(300)

    d.click_row('lead')
    d.click_opt('lead', 0)
    d.drop_box('lead')
    d.say('lead', k='line', t='<b>Bash</b> <code>gh pr create --fill</code>')
    d.state('lead', 'working')
    for _ in range(3):
        d.snap(260)

    d.minute = 7
    d.say('lead', k='line', ok=True, t='Opened PR #42: CSV export for orders.')
    d.state('lead', 'done')
    d.snap(500)

    d.click_row('docs')
    d.move(1150, 560, steps=8)
    d.snap(2600)


def still(d):
    d.minute = 0
    d.add('lead', 'Ship the CSV export', 'dev/webshop', 'Plan the CSV export and split it across the agents')
    d.add('mig', 'Exports table migration', 'webshop-wt/migration', 'Add an exports table for the CSV jobs')
    d.add('tests', 'CSV serializer tests', 'webshop-wt/csv-tests', 'Write tests for the CSV serializer')
    d.add('docs', 'Export API docs', 'webshop-wt/docs', 'Document the export endpoint')
    d.add('notes', 'Release notes for 2.3', 'dev/webshop', 'Draft the release notes', state='idle')
    d.add('perf', 'Speed up the order list', 'dev/webshop', '', state='inactive')
    d.groups[3]['tabs'].append('perf')
    d.say('lead', k='line', t='<b>Read</b> orders/models.py, orders/api.py')
    d.say('lead', k='line', t='Three tasks: migration, serializer tests, API docs. Waiting for the agents.')
    d.say('mig', k='line', t='<b>Read</b> orders/models.py')
    d.say('mig', k='line', t='<b>Write</b> orders/migrations/0042_exports.py')
    d.say('tests', k='line', t='<b>Read</b> orders/csv.py')
    d.say('docs', k='line', t='<b>Read</b> orders/api.py')
    d.say('docs', k='line', t='<b>Write</b> docs/api/export.md')
    d.minute = 3
    d.say('docs', k='line', ok=True, t='Added request and response examples.')
    d.state('docs', 'done')
    d.minute = 4
    d.say('mig', k='perm', q='Allow Claude to run this command?', cmd='python manage.py migrate', opts=['Yes', "Yes, and don't ask again", 'No'])
    d.state('mig', 'permission')
    d.minute = 6
    d.say('tests', k='ask', q='Which delimiter should the export use?', opts=['Comma (,)', 'Semicolon (;)', 'Tab'])
    d.state('tests', ASK)
    d.minute = 7
    d.focused = 0
    d.cursor = (-40, -40)
    d.snap(0)
    return d.frames[-1]


def save_gif(frames, durations, out):
    sample = frames[::4] + [frames[-1]]
    sheet = Image.new('RGB', (W, H * len(sample)))
    for n, f in enumerate(sample):
        sheet.paste(f, (0, n * H))
    palette = sheet.quantize(colors=200, method=Image.Quantize.MEDIANCUT)
    q = [f.quantize(palette=palette, dither=Image.Dither.NONE) for f in frames]
    q[0].save(out, save_all=True, append_images=q[1:], duration=durations, loop=0, optimize=False)
    print(out, len(frames), 'frames', round(sum(durations) / 1000, 1), 's', out.stat().st_size // 1024, 'KB')


def record(browser, url, scene):
    page = browser.new_page(viewport={'width': W, 'height': H}, device_scale_factor=1)
    page.goto(url)
    d = Demo(page)
    page.mouse.move(*d.cursor)
    result = scene(d)
    page.close()
    return d, result


def main():
    for f in ('panel.js', 'panel.css', 'tab-icon.svg'):
        shutil.copy(repo / 'media' / f, site / f)
    (site / 'panel.html').write_text(PANEL, encoding='utf-8')
    (site / 'index.html').write_text(PAGE, encoding='utf-8')
    httpd = serve()
    with sync_playwright() as p:
        browser = p.chromium.launch()
        url = f'http://127.0.0.1:{httpd.server_address[1]}/index.html'
        _, frame = record(browser, url, still)
        frame.save(repo / 'media' / 'screenshot.png', optimize=True)
        print(repo / 'media' / 'screenshot.png')
        d, _ = record(browser, url, script)
        browser.close()
    httpd.shutdown()
    shutil.rmtree(site, ignore_errors=True)
    save_gif(d.frames, d.durations, repo / 'media' / 'demo.gif')


main()
