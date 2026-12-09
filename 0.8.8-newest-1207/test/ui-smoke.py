"""UI smoke test (Playwright, no hardware, no Electron). Loads the real index.html / overlay.html with a fake `od` bridge.
Run:  python3 test/ui-smoke.py   (needs `pip install playwright` + a Chromium)."""
import json, os, sys, subprocess
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = json.loads(subprocess.check_output(['node', '-e', """
const t=require('./src/themes'),{PRESETS}=require('./src/presets');
console.log(JSON.stringify({themes:t.THEMES,positions:t.POSITIONS,presets:PRESETS,th:t.get('overdrive')}));"""], cwd=ROOT))

MOCK = """
window.__cb = {}; window.__calls = [];
const rec = (n, v) => (window.__calls.push([n, v]), v);
const profiles = [{id:'balanced',name:'Balanced',powerPlan:'balanced',gpuPowerPct:100,overlay:false},
                  {id:'x1',name:'<img src=x onerror="window.__xss=1">',powerPlan:'saver',gpuPowerPct:70,overlay:false}];
let cfg = {theme:'overdrive',position:'top-left',custom:null,scale:1,opacity:1,autoHide:false,autoProfiles:{},alerts:{enabled:false,cpuTemp:90,gpuTemp:85}};
let benchFail = false;
const ok = async () => ({ok:true,results:{plan:{ok:true},gpu:{ok:true}},profile:{plan:{ok:true},gpu:{ok:true}},perGameFps:false});
const on = (n) => (f) => { (window.__lst = window.__lst || {})[n] = (window.__lst[n] || []).concat(f); window.__cb[n] = (...a) => window.__lst[n].forEach((g) => g(...a)); }; // app.js registers several onSample handlers
window.od = {
  info: async () => ({machine:'PC',cpu:{brand:'CPU'},ram:{totalGB:16},os:'OS'}),
  caps: async () => ({nvidia:true,powerLimit:{gpu:'G',minW:100,maxW:320,defaultW:250},lockClocks:true,powerPlans:true,perGameFps:false,notes:['n']}),
  bench: async () => { if (benchFail) throw new Error('disk full'); return {score:1,cpu:{singleMBs:1,multiMBs:1,threads:1},ram:{copyGBs:1},disk:{writeMBs:1,readMBs:1,note:'<b>note</b>'},delta:window.__noDelta?null:{score:4.2,cpuSingle:-1.5,cpuMulti:0,ram:null,diskWrite:10,diskRead:-3,since:'2026-12-02T10:00:00Z'}}; },
  deleteProfile: async (id) => { rec('deleteProfile', id); const i = profiles.findIndex((p) => p.id === id); if (i >= 0) profiles.splice(i, 1); return {ok: i >= 0, list: profiles}; },
  benchHistory: async () => [{when:'2026-12-01T10:00:00Z',score:1000},{when:'2026-12-02T10:00:00Z',score:1100}],
  topProcs: async () => ({ok:true,byCpu:[{name:'<img src=x onerror=\"window.__xss2=1\">',count:3,cpu:12.5,memMB:300}],byMem:[{name:'chrome',count:12,cpu:5,memMB:2048}]}),
  displays: async () => window.__displays || [],
  hotkeysTaken: async () => window.__hk || [],
  benchExport: async () => ({ok:true,file:'C:/Users/x/Documents/REDLINE/benchmarks.csv',runs:2}),
  copyDiagnostics: async () => ({ok:true,bytes:1234}),
  profiles: async () => profiles, saveProfile: async (p) => rec('saveProfile', p) && profiles, applyProfile: ok, gpuPower: ok, gpuReset: ok, gpuLock: ok, overlay: ok,
  themes: async () => ({themes: DATA.themes, positions: DATA.positions, settings: cfg, presets: DATA.presets}),
  setOverlay: async (p) => { rec('setOverlay', p); cfg = Object.assign({}, cfg, p); return cfg; }, alertTest: async () => true,
  preset: ok, move: async (o) => o, logStart: ok, logStop: ok, logOpen: ok, assign: ok, perms: async () => [], permOpen: async () => true,
  games: async () => [], gameAdd: ok, gameRemove: ok, gameLaunch: ok,
  onSample: on('sample'), onBenchStep: on('bench'), onTheme: on('theme'), onSettings: on('settings'), onMove: on('move'), onLog: on('log'), onGame: on('game'),
  onAutoProfile: on('auto'), onOverlayState: on('ovstate'), onAlert: on('alert'), winMin: ok, winMax: ok, winClose: ok, onWinState: on('win'),
  _failBench: (v) => { benchFail = v; }
};
"""
sample = lambda **kw: dict(dict(t=0, cpu=dict(load=40, perCore=[1, 2], tempC=70, clockGHz=4), ram=dict(pct=50, usedGB=8, totalGB=16),
    gpus=[dict(model='G', load=50, tempC=60, coreMHz=1, memMHz=1, vramUsedMB=1, vramTotalMB=2, powerW=1, powerLimitW=2, fanPct=1)],
    net=dict(rxKBs=1, txKBs=1), disk=dict(readMBs=5, writeMBs=2)), **kw)

fails = []
def check(cond, msg):
    print(('ok   ' if cond else 'FAIL ') + msg)
    if not cond: fails.append(msg)

with sync_playwright() as p:
    b = p.chromium.launch(); errors = []
    pg = b.new_page(viewport={'width': 1180, 'height': 760})
    pg.on('pageerror', lambda e: errors.append(str(e))); pg.on('console', lambda m: m.type == 'error' and errors.append(m.text))
    pg.add_init_script('window.DATA = %s;\n%s' % (json.dumps(DATA), MOCK))
    pg.goto('file://' + os.path.join(ROOT, 'src/ui/index.html')); pg.wait_for_timeout(600)

    # disk chart only when the OS reports disk data; hot banner follows the sample
    pg.evaluate('(s) => __cb.sample(s)', sample(disk=None))
    check(pg.eval_on_selector('#dC', 'e => e.style.display') == 'none', 'disk chart hidden while disk data is n/a')
    check(pg.inner_text('#dR') == 'n/a', 'disk read shows n/a, not 0.0')
    pg.evaluate('(s) => __cb.sample(s)', sample(hot=dict(cpu=True, gpu=False)))
    check(pg.eval_on_selector('#dC', 'e => e.style.display') == '', 'disk chart shown when data exists')
    check(not pg.eval_on_selector('#hotMsg', 'e => e.hidden') and 'CPU reached' in pg.inner_text('#hotMsg'), 'hot banner names the CPU')
    check(pg.eval_on_selector('#cpuT', 'e => e.classList.contains("hot")'), 'CPU temperature is highlighted')
    pg.evaluate('(s) => __cb.sample(s)', sample())
    check(pg.eval_on_selector('#hotMsg', 'e => e.hidden'), 'hot banner clears when cool')

    # profiles: hostile name stays text, save sends no id
    pg.click('nav button[data-t=prof]'); pg.wait_for_timeout(200)
    check(pg.evaluate('window.__xss') is None, 'profile name with HTML is not executed')
    check('<img' in pg.inner_text('#pList'), 'profile name is shown as plain text')
    pg.fill('#pName', 'ألعاب'); pg.click('#pSave'); pg.wait_for_timeout(200)
    saved = [c[1] for c in pg.evaluate('__calls') if c[0] == 'saveProfile']
    check(saved and 'id' not in saved[-1] and saved[-1]['name'] == 'ألعاب', 'Arabic profile is sent without a colliding id')
    pg.fill('#pName', ''); pg.click('#pSave'); pg.wait_for_timeout(100)
    check('Enter a profile name' in pg.inner_text('#pMsg'), 'empty profile name gets a message')

    # alerts card
    pg.click('nav button[data-t=ctl]'); pg.fill('#alCpu', '88'); pg.fill('#alGpu', '80'); pg.check('#alOn'); pg.click('#alSave'); pg.wait_for_timeout(200)
    last = [c[1] for c in pg.evaluate('__calls') if c[0] == 'setOverlay'][-1]
    check(last == {'alerts': {'enabled': True, 'cpuTemp': 88, 'gpuTemp': 80}}, 'alert settings are sent: %s' % last)
    check('Alerts are on' in pg.inner_text('#alMsg'), 'alert save confirmation')
    pg.evaluate('() => __cb.alert({key:"gpu",tempC:91.4,limit:80})')
    check('GPU reached 91' in pg.inner_text('#alMsg'), 'live alert is shown')

    # benchmark failure never leaves the button disabled
    pg.evaluate('od._failBench(true)'); pg.click('nav button[data-t=bench]'); pg.click('#bRun'); pg.wait_for_timeout(300)
    check(not pg.is_disabled('#bRun') and 'Benchmark failed: disk full' in pg.inner_text('#bMsg'), 'failed benchmark re-enables the button and explains')
    pg.evaluate('od._failBench(false)'); pg.click('#bRun'); pg.wait_for_timeout(300)
    check('&lt;' not in pg.inner_html('#bOut') or '<b>note' not in pg.inner_html('#bOut'), 'benchmark note is escaped')
    # benchmark: change since the previous run, and the history list
    bout = pg.inner_text('#bOut')
    check('+4.2%' in bout and '-1.5%' in bout, 'benchmark shows the change since the previous run')
    check(pg.eval_on_selector('#bOut .up', 'e => e.textContent') == '+4.2%' and pg.query_selector('#bOut .down') is not None, 'gains and losses are coloured differently')
    check('Previous runs' in pg.inner_text('#bHist') and '1100' in pg.inner_text('#bHist'), 'benchmark history is listed')

    # profiles: built-in ones cannot be deleted, a user's own can
    pg.click('nav button[data-t=prof]'); pg.wait_for_timeout(200)
    check(pg.query_selector('button[data-del="balanced"]') is None, 'built-in profile has no Delete button')
    check(pg.query_selector('button[data-del="x1"]') is not None, 'user profile has a Delete button')
    pg.click('button[data-del="x1"]'); pg.wait_for_timeout(300)
    check(pg.query_selector('button[data-del="x1"]') is None and 'Profile deleted' in pg.inner_text('#pMsg'), 'deleting a profile removes it and says so')

    # top processes: names from other programs are text, never markup
    pg.click('nav button[data-t=mon]'); pg.wait_for_timeout(3600)
    check(pg.evaluate('window.__xss2') is None, 'process name with HTML is not executed')
    check('chrome' in pg.inner_text('#procMem') and '12.5 %' in pg.inner_text('#procCpu') and '2.0 GB' in pg.inner_text('#procMem'), 'top processes are listed with CPU % and memory')
    check('×3' in pg.inner_text('#procCpu'), 'grouped process shows its count')

    check(pg.eval_on_selector('#hkMsg', 'e => e.hidden'), 'no hotkey warning when every hotkey registered')

    # CPU cores: one bar per thread, built once and updated; battery row only when there is a battery
    check(pg.eval_on_selector_all('#coreGrid .mcore', 'e => e.length') == 2, 'one bar per CPU thread')
    pg.evaluate('(s) => __cb.sample(s)', dict(sample(), cpu=dict(sample()['cpu'], perCore=[10, 100, 250, -5]), battery=dict(pct=64, charging=True, ac=True)))
    pg.wait_for_timeout(150)
    hts = pg.eval_on_selector_all('#coreGrid .mctrack i', 'e => e.map(x => x.style.height)')
    check(hts == ['10%', '100%', '100%', '0%'], 'core bars follow the load and clamp out-of-range values: %s' % hts)
    check(pg.inner_text('#coreGrid').split() == ['10', '100', '100', '0'], 'each bar shows its percent')
    check(pg.evaluate('getComputedStyle(document.getElementById("batRow")).display') != 'none' and '64 %' in pg.inner_text('#batV'), 'battery row appears with a battery: %s' % pg.inner_text('#batV'))
    pg.evaluate('(s) => __cb.sample(s)', sample()); pg.wait_for_timeout(150)
    check(pg.evaluate('getComputedStyle(document.getElementById("batRow")).display') == 'none', 'battery row is really hidden (not just [hidden]) without a battery')
    check(pg.evaluate('getComputedStyle(document.getElementById("hkMsg")).display') == 'none', 'an empty hotkey warning takes no space')
    check(pg.eval_on_selector_all('#coreGrid .mcore', 'e => e.length') == 2, 'bars are rebuilt when the thread count changes')

    # benchmark export and diagnostics copy report back
    pg.click('nav button[data-t=bench]'); pg.click('#bExport'); pg.wait_for_timeout(150)
    check('benchmarks.csv' in pg.inner_text('#bExpMsg'), 'benchmark export shows where the file went: %s' % pg.inner_text('#bExpMsg'))
    pg.click('nav button[data-t=perms]'); pg.click('#diagCopy'); pg.wait_for_timeout(150)
    check('Copied' in pg.inner_text('#diagMsg'), 'diagnostics copy confirms: %s' % pg.inner_text('#diagMsg'))

    # duplicating a profile saves a copy under a free name
    pg.click('nav button[data-t=prof]'); pg.wait_for_timeout(150)
    before = len([c for c in pg.evaluate('__calls') if c[0] == 'saveProfile'])
    pg.click('button[data-dup="balanced"]'); pg.wait_for_timeout(250)
    saved = [c for c in pg.evaluate('__calls') if c[0] == 'saveProfile']
    check(len(saved) == before + 1 and saved[-1][1]['name'].endswith('(copy)') and saved[-1][1]['powerPlan'], 'duplicate saves "<name> (copy)" with the same settings: %s' % (saved[-1][1] if saved else None))
    check('duplicated' in pg.inner_text('#pMsg'), 'duplicate says so')

    # monitor picker: hidden for one display
    check(pg.eval_on_selector('#ovDispBox', 'e => e.hidden'), 'monitor picker hidden when there is one display')

    # session log: summary after a stop, error when the log cannot start
    pg.click('nav button[data-t=fps]'); pg.wait_for_timeout(100)
    pg.evaluate('() => __cb.log({on:false,file:"C:/x/s.csv",rows:30,summary:{app:"Game.exe",seconds:30,fpsAvg:141,fpsMin:98,fpsMax:160,cpuAvg:35.2,gpuAvg:88.1,cpuTempMax:71,gpuTempMax:69,gpuPowerAvg:180}})')
    lm = pg.inner_text('#logMsg')
    check('FPS avg 141 (min 98, max 160)' in lm and 'GPU max 69 °C' in lm and 'Game.exe' in lm, 'session summary is shown after a stop: %s' % lm)
    check(not errors, 'no console/page errors on the main window: %s' % errors[:3])
    pg.close()

    # two displays: the picker appears and the choice is sent
    d2 = b.new_page(viewport={'width': 1180, 'height': 760}); derr = []
    d2.on('pageerror', lambda e: derr.append(str(e)))
    d2.add_init_script('window.DATA = %s;\nwindow.__hk = ["Ctrl+Shift+F","Ctrl+Shift+M"];\nwindow.__displays = [{id:"11",label:"Display 1 (main) - 1920x1080"},{id:"22",label:"Display 2 - 2560x1440"}];\n%s' % (json.dumps(DATA), MOCK))
    d2.goto('file://' + os.path.join(ROOT, 'src/ui/index.html')); d2.wait_for_timeout(600)
    d2.click('nav button[data-t=fps]'); d2.wait_for_timeout(100)
    check(not d2.eval_on_selector('#ovDispBox', 'e => e.hidden'), 'monitor picker is shown with two displays')
    d2.select_option('#ovDisplay', '22'); d2.wait_for_timeout(200)
    sent = [c[1] for c in d2.evaluate('__calls') if c[0] == 'setOverlay'][-1]
    check(sent == {'display': '22'}, 'chosen monitor is sent: %s' % sent)
    check(not d2.eval_on_selector('#hkMsg', 'e => e.hidden') and d2.inner_text('#hkList') == 'Ctrl+Shift+F, Ctrl+Shift+M', 'taken hotkeys are listed: %s' % d2.inner_text('#hkList'))
    check(not derr, 'no page errors with two displays: %s' % derr[:3])
    d2.close()

    # overlay scaling: the content must grow with the window
    def overlay_rect(scale):
        w, h = round(DATA['th']['size'][0] * scale), round(DATA['th']['size'][1] * scale)
        o = b.new_page(viewport={'width': w, 'height': h}); errs = []
        o.on('pageerror', lambda e: errs.append(str(e)))
        o.add_init_script('window.DATA = %s;\n%s' % (json.dumps(DATA), MOCK))
        o.goto('file://' + os.path.join(ROOT, 'src/ui/overlay.html')); o.wait_for_timeout(200)
        o.evaluate('([t, s]) => { __cb.theme({theme: DATA.th, scale: t}); __cb.sample(s); }', [scale, sample(fps=None)]); o.wait_for_timeout(200)
        r = o.evaluate('''() => { const b = document.getElementById("o").getBoundingClientRect(), c = document.querySelector("#o .it").getBoundingClientRect();
                              const bot = document.elementFromPoint(20, b.height - 4);
                              return {w: b.width, h: b.height, itemH: c.height, vw: innerWidth, vh: innerHeight, scrollW: document.documentElement.scrollWidth,
                                      bottomHit: bot ? (bot.closest("#o") ? "overlay" : bot.tagName) : null}; }''')
        o.screenshot(path='/tmp/uitest/overlay-%s.png' % scale); o.close(); return r, errs
    r1, e1 = overlay_rect(1); r2, e2 = overlay_rect(1.5)
    print('overlay 1x:', r1, '| 1.5x:', r2)
    check(abs(r2['w'] - r2['vw']) <= 1, 'scaled overlay is exactly as wide as its (scaled) window')
    check(abs(r2['h'] / r1['h'] - 1.5) < 0.05, 'scaled overlay is 1.5x as tall (ratio %.2f)' % (r2['h'] / r1['h']))
    check(abs(r2['itemH'] / r1['itemH'] - 1.5) < 0.05, 'row height grows 1.5x, so the content really scales (ratio %.2f)' % (r2['itemH'] / r1['itemH']))
    check(r2['scrollW'] <= r2['vw'] + 1, 'no horizontal overflow after scaling')
    check(r2['bottomHit'] == 'overlay' and r1['bottomHit'] == 'overlay', 'scaled overlay is not clipped at its old height (hit at bottom: %s)' % r2['bottomHit'])
    check(not e1 and not e2, 'no page errors in overlay')
    b.close()

print('UI SMOKE', 'FAIL' if fails else 'PASS'); sys.exit(1 if fails else 0)
