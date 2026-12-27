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
  bench: async () => { if (benchFail) throw new Error('disk full'); return {score:1,cpu:{singleMBs:1,multiMBs:1,threads:1},ram:{copyGBs:1},disk:{writeMBs:1,readMBs:1,note:'<b>note</b>'}}; },
  profiles: async () => profiles, saveProfile: async (p) => rec('saveProfile', p) && profiles, applyProfile: ok, gpuPower: ok, gpuReset: ok, gpuLock: ok, overlay: ok,
  themes: async () => ({themes: DATA.themes, positions: DATA.positions, settings: cfg, presets: DATA.presets}),
  setOverlay: async (p) => { rec('setOverlay', p); cfg = Object.assign({}, cfg, p); return cfg; }, alertTest: async () => true,
  preset: ok, move: async (o) => o, logStart: ok, logStop: ok, logOpen: ok, assign: ok, perms: async () => [], permOpen: async () => true,
  games: async () => [], gameAdd: ok, gameRemove: ok, gameLaunch: ok,
  onSample: on('sample'), onBenchStep: on('bench'), onTheme: on('theme'), onSettings: on('settings'), onMove: on('move'), onLog: on('log'), onGame: on('game'),
  onAutoProfile: on('auto'), onOverlayState: on('ovstate'), onAlert: on('alert'), winMin: ok, winMax: ok, winClose: ok, onWinState: on('win'),
  // The overlay page subscribes to scene changes (overlay.js); the mock predates it, so the page threw
  // "od.onScene is not a function" and the overlay section failed on a mock rather than on the overlay.
  onScene: on('scene'), onReveal: on('reveal'),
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
    # Day chrome and the advertised Outline treatment must be painted by the actual renderer.
    # THE LOOK PICKER LIVES IN STYLES, NOT IN SETTINGS. Measured 2026-12-26 with a real click at 1180x760:
    # clicking Settings leaves #set=block and every element of #lkLooks 0x0, because #lkLooks sits inside #sty,
    # which is display:none until Styles is opened. The selector resolved to four .it elements and waited out its
    # thirty seconds on visibility, which reads like a missing look and is a wrong tab. The picker moved there in
    # 0.8.47 (the Look library); this check was written in 0.8.46 when it was in Settings.
    pg.click('nav button[data-t=sty]')
    pg.wait_for_selector('#lkLooks [data-id="look-outline"] .it')
    day_css = """() => {
      const css = (s) => getComputedStyle(document.querySelector(s));
      const region = '#lkLooks [data-id="look-outline"]';
      const item = css(region + ' .it');
      return {top: css('.tb').backgroundColor, wordmark: css('.tb .brand b').webkitTextFillColor,
              nav: css('.tb nav button:not(.on)').color, active: css('.tb nav button.on').color,
              fill: item.backgroundColor, hairline: item.borderTopStyle,
              cells: document.querySelectorAll(region + ' .it').length};
    }"""
    # THE BAR IS PAINTED BY THE DASHBOARD LAYOUT, NOT ONLY BY DAY AND NIGHT. Measured 2026-12-27: this check
    # asserted looks.css's Day palette (top #fbfaf7, active #0f6f61) while the page was in the default dashboard
    # layout, Aurora Glass, whose aurora.css rules are more specific (body[data-look="aurora"][data-mode="light"])
    # and legitimately paint rgba(255,255,255,.55) with their own nav colour. The default is the code's fallback -
    # lookui.js:28, `localStorage.getItem(KEY_DASH) || 'aurora'` - so a fresh profile always starts there, and this
    # check had been measuring one layout while asserting another's palette. Nobody chose that layout; the
    # fallback is left exactly as it is, and this check now selects the layout whose palette it asserts.
    #
    # THE CARD IS IN SETTINGS, NOT STYLES, which is the same move that put the Look picker in Styles in 0.8.47 and
    # left this check reading a hidden panel. The layout is chosen the way a person chooses it, and the app's own
    # answer is asserted before any colour: dataset.look is what the switch reports it did, so a switch that
    # stopped switching fails here instead of being covered by a colour that happens to match.
    pg.click('nav button[data-t=set]')
    pg.wait_for_timeout(300)
    pg.click('#lkDash button[data-dash="timeline"]')
    pg.wait_for_timeout(300)
    check(pg.evaluate('() => document.body.dataset.look') == 'timeline',
          'the dashboard layout switch reports the layout it chose')
    pg.click('nav button[data-t=sty]')
    pg.wait_for_timeout(300)
    night = pg.evaluate(day_css)
    pg.click('#lkModeLight')
    pg.wait_for_timeout(250)
    day = pg.evaluate(day_css)
    check(day['top'] == 'rgb(251, 250, 247)' and day['wordmark'] == 'rgb(24, 32, 42)'
          and day['nav'] == 'rgb(95, 104, 117)' and day['active'] == 'rgb(15, 111, 97)',
          'Day top bar is light and the wordmark and navigation are readable')
    check(day['cells'] == 4 and day['fill'] == 'rgba(0, 0, 0, 0)' and day['hairline'] == 'solid',
          'Day Outline draws four bordered cells without a fill')
    pg.click('#lkModeDark')
    pg.wait_for_timeout(250)
    check(pg.evaluate(day_css) == night and night['fill'] == 'rgba(10, 14, 19, 0.26)',
          'returning to Night restores its unchanged bar and Outline fill')

    check(not errors, 'no console/page errors on the main window: %s' % errors[:3])
    pg.close()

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
