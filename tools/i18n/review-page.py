#!/usr/bin/env python3
"""Build one locale's review page: English | draft | structural screens | back-translation | red/green.

A draft is never verification. This page is what a reader of the language signs: every cell of the locale's
open gap list, its draft beside the English, the screens that ran on the draft, and one click per cell. The
page takes the drafts as an INPUT FILE - it does not read the packs, so it is the same page before and after
a fill lands, and it is rebuilt only when a new draft is written.

  python3 tools/i18n/review-page.py --lang zh-CN --drafts /tmp/zh-cn-drafts.json --out /tmp/zh-cn-review.html
  python3 tools/i18n/review-page.py --lang zh-CN --drafts d.json --back b.json --out page.html

drafts.json  {"<English>": "<draft>"}          - the fill's answers, any subset
back.json    {"<English>": {"back": "...", "flag": true|false}}   - optional, back-translation of the draft

The page is self-contained: no network, no build step. Clicking a cell writes nothing to disk; the Export
button prints the decisions as JSON for the reviewer to hand back.
"""
import argparse
import html
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gate  # noqa: E402
import i18nlib  # noqa: E402


def cells_for(lang):
    """Every open cell for this locale, from the gate's own source of truth (the same keys it fails on)."""
    src = gate.english_sources()
    allowed = gate.identical_list()
    exc = json.load(open(gate.EXCEPTIONS, encoding="utf-8"))["exceptions"]

    def excepted(surface, key):
        return any(e["surface"] == surface and e["key"] == key and e.get("lang") in ("*", lang) for e in exc)

    out = []
    for surface in ("desktop", "web", "android"):
        data = src[surface]
        table = data["tables"].get(lang)
        if table is None:
            continue
        for key in data["keys"]:
            if i18nlib.invariant(key):
                continue
            have = table.get(key)
            if not have:
                if not excepted(surface, key):
                    out.append({"surface": surface, "key": key, "kind": "missing"})
            elif have == key:
                if excepted(surface, key):
                    continue
                if gate.identical_verdict(surface, lang, key, allowed):
                    out.append({"surface": surface, "key": key, "kind": "identical"})
    # one row per string: a key can be open on more than one surface
    merged = {}
    for c in out:
        m = merged.setdefault(c["key"], {"key": c["key"], "kind": c["kind"], "surfaces": []})
        m["surfaces"].append(c["surface"])
        if c["kind"] == "missing":
            m["kind"] = "missing"
    return [merged[k] for k in sorted(merged, key=lambda x: (merged[x]["kind"] != "missing", x))]


def screens(lang, source, draft):
    """The structural screens, computed the way the pipeline's own validate() does."""
    if not draft:
        return [{"name": "draft", "ok": False, "detail": "no draft yet"}]
    reasons = i18nlib.validate(lang, source, draft)
    checks = [{"name": "validate", "ok": not reasons, "detail": ", ".join(reasons) if reasons else "all pass"}]
    # the bare-token guard known-wrong.md says the pipeline is missing: an answer that is just a word of
    # the English is not a translation, even when the English happens to contain that word
    words = [w for w in source.replace("%s", " ").split() if len(w) > 1]
    toks = [w.strip(".,;:!?").lower() for w in words]
    bare = draft.strip().lower() in toks and draft.strip().lower() != source.strip().lower()
    checks.append({"name": "bare-token", "ok": not bare,
                   "detail": "draft is a bare word of the English" if bare else "not a bare token"})
    return checks


def build(lang, drafts, back, out_path):
    cells = cells_for(lang)
    rows = []
    for c in cells:
        d = drafts.get(c["key"], "")
        rows.append({
            "key": c["key"],
            "kind": c["kind"],
            "surfaces": c["surfaces"],
            "draft": d,
            "screens": screens(lang, c["key"], d),
            "back": (back.get(c["key"]) or {}).get("back") or "",
            "flag": bool((back.get(c["key"]) or {}).get("flag")),
        })
    data = {"lang": lang, "rows": rows}
    payload = json.dumps(data, ensure_ascii=False).replace("</", "<\\/")
    page = PAGE.replace("__DATA__", payload).replace("__LANG__", html.escape(lang))
    open(out_path, "w", encoding="utf-8").write(page)
    return len(rows)


PAGE = r"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>REDLINE · __LANG__ · review</title>
<style>
:root{--bg:#f4f5f7;--card:#fff;--line:#dde1e6;--tx:#15181d;--mute:#5b6572;--ok:#1c7c4a;--bad:#b3261e;--amber:#8a6d1a}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--tx);font:14px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
.wrap{max-width:1180px;margin:0 auto;padding:22px 16px 70px}
h1{font-size:22px;margin:0 0 2px;letter-spacing:-.01em}
.sub{color:var(--mute);font-size:13px;margin:0 0 14px}
.bar{display:flex;align-items:center;gap:14px;background:var(--card);border:1px solid var(--line);border-radius:10px;padding:10px 14px;margin:0 0 14px;position:sticky;top:0;z-index:5}
.meter{flex:1;height:18px;background:#eceff3;border:1px solid #d5dae1;border-radius:99px;overflow:hidden;position:relative}
.meter i{display:block;height:100%;width:0;background:var(--ok)}
.meter span{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:11px;color:var(--mute)}
.count{font-size:13px;color:var(--mute);white-space:nowrap}.count b{color:var(--tx)}
table{width:100%;border-collapse:collapse;background:var(--card);border:1px solid var(--line);border-radius:10px;overflow:hidden}
table{table-layout:fixed}
th,td{padding:8px 9px;border-bottom:1px solid var(--line);vertical-align:top;text-align:left}
th{font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:var(--mute);background:#fafbfc}
td.n{width:38px;font-size:11.5px;color:var(--mute)}
td.en{width:29%;font-size:13px}
td.dr{width:29%}
td.scr{width:104px}
td.back{width:17%}
td.btns{width:108px}
textarea{width:100%;min-height:52px;resize:vertical;font:13px/1.45 inherit;padding:6px 8px;border:1px solid var(--line);border-radius:6px;color:var(--tx);background:#fff}
.chip{display:block;width:fit-content}
textarea:focus{outline:2px solid #9ec5ff;border-color:#6aa4ff}
.chip{display:inline-block;font-size:11.5px;padding:1px 6px;border-radius:5px;margin:0 4px 3px 0;border:1px solid transparent}
.chip.ok{background:#e7f4ec;color:var(--ok);border-color:#bfe0cc}
.chip.bad{background:#fbe9e7;color:var(--bad);border-color:#f3c4bf}
.chip.flag{background:#fdf3dc;color:var(--amber);border-color:#eedaa6}
.chip.neutral{background:#eef1f5;color:var(--mute);border-color:#dfe3e8}
.small{font-size:11.5px;color:var(--mute)}
.back{font-size:12.5px;color:var(--mute)}
.btns{white-space:nowrap;width:128px}
button.act{font:inherit;font-size:13px;padding:5px 10px;border-radius:7px;border:1px solid var(--line);background:#fff;cursor:pointer}
button.green{border-color:#bfe0cc;color:var(--ok)}button.green.on{background:var(--ok);color:#fff;border-color:var(--ok)}
button.red{border-color:#f3c4bf;color:var(--bad)}button.red.on{background:var(--bad);color:#fff;border-color:var(--bad)}
tr.done-green{background:#f6fbf8}tr.done-red{background:#fdf6f5}
.foot{margin:16px 0 0;display:flex;gap:10px;align-items:center}
#out{width:100%;min-height:70px;margin:10px 0 0;font:12px ui-monospace,Menlo,Consolas,monospace}
</style></head><body><div class="wrap">
<h1>REDLINE · __LANG__ · review</h1>
<p class="sub">Every open cell of this locale, its English, and the draft the fill produced. A cell is verified only when a reader of the language marks it green. The screens are a filter, not a verdict.</p>
<div class="bar"><div class="meter"><i id="fill"></i><span id="pct">0% checked</span></div><div class="count" id="count"></div></div>
<table><thead><tr><th>#</th><th>English</th><th>Draft (edit it if it is wrong)</th><th>Screens on the draft</th><th>Back-translation</th><th>Reader</th></tr></thead>
<tbody id="rows"></tbody></table>
<div class="foot"><button class="act" id="exp">Export decisions</button><span class="small" id="hint">Decisions stay in this browser until you export them.</span></div>
<textarea id="out" readonly hidden></textarea>
</div>
<script>
const DATA = __DATA__;
const KEY = 'redline-review-__LANG__';
let state = {};
try { state = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { state = {}; }

const CJK = /[\u4e00-\u9fff\u3400-\u4dbf]/;
const HAN = ['zh-CN', 'zh-TW'];

function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])); }

// The structural screens, run live on whatever is in the box. Same rules as tools/i18n/i18nlib.validate.
function screen(row, text) {
  const src = row.key, out = [];
  const t = (text || '').trim();
  if (!t) { out.push(['bad', 'empty']); return out; }
  if (t === src.trim()) out.push(['bad', 'echo of English']);
  const ph = (s) => (s.match(/%\d*\$?[sd]|\{\w+\}|<\w+\/?>|\$\{\w+\}/g) || []).sort().join(',');
  if (ph(src) !== ph(t)) out.push(['bad', 'placeholder set ' + (ph(t) || 'none')]);
  for (const name of ['REDLINE', 'NVIDIA', 'PresentMon', 'AppImage']) {
    if (new RegExp('(^|[^A-Za-z0-9])' + name + '([^A-Za-z0-9]|$)').test(src) && t.indexOf(name) < 0) out.push(['bad', 'name dropped: ' + name]);
  }
  if (/\d/.test(src) && !/\d/.test(t)) out.push(['bad', 'digit dropped']);
  if (/[\ufffd]/.test(t) || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(t)) out.push(['bad', 'control character']);
  if (HAN.includes(DATA.lang)) {
    const han = (t.match(new RegExp(CJK.source, 'g')) || []).length;
    if (han === 0) out.push(['bad', 'wrong script (no Chinese characters)']);
    else if (han * 4 < t.replace(/\s/g, '').length) out.push(['bad', 'mostly Latin']);
  }
  const words = src.replace('%s', ' ').split(/\s+/).filter((w) => w.length > 1).map((w) => w.replace(/[.,;:!?]/g, '').toLowerCase());
  if (words.includes(t.toLowerCase()) && t.toLowerCase() !== src.trim().toLowerCase()) out.push(['bad', 'bare token of the English']);
  if (!out.length) out.push(['ok', 'screens pass']);
  return out;
}

function render() {
  const tb = document.getElementById('rows');
  tb.innerHTML = '';
  DATA.rows.forEach((row, i) => {
    const st = state[row.key] || '';
    const tr = document.createElement('tr');
    if (st === 'green') tr.className = 'done-green';
    if (st === 'red') tr.className = 'done-red';
    const scr = screen(row, row.draft);
    tr.innerHTML =
      '<td class="n">' + (i + 1) + '<br>' + esc(row.kind) + '</td>' +
      '<td class="en">' + esc(row.key) + '</td>' +
      '<td class="dr"><textarea data-i="' + i + '">' + esc(row.draft) + '</textarea></td>' +
      '<td class="scr">' + scr.map(([k, v]) => '<span class="chip ' + k + '">' + esc(v) + '</span>').join('') + '</td>' +
      '<td class="back">' + (row.back ? esc(row.back) + (row.flag ? ' <span class="chip flag">back ≠ English</span>' : ' <span class="chip ok">back ✓</span>') : '<span class="small">not run</span>') + '</td>' +
      '<td class="btns"><button class="act green' + (st === 'green' ? ' on' : '') + '" data-k="' + esc(row.key) + '" data-v="green">✓ good</button> ' +
      '<button class="act red' + (st === 'red' ? ' on' : '') + '" data-k="' + esc(row.key) + '" data-v="red">✗ fix</button></td>';
    tb.appendChild(tr);
  });
  tb.querySelectorAll('button').forEach((b) => b.onclick = () => {
    state[b.dataset.k] = (state[b.dataset.k] === b.dataset.v) ? '' : b.dataset.v;
    localStorage.setItem(KEY, JSON.stringify(state));
    render();
  });
  tb.querySelectorAll('textarea').forEach((ta) => { ta.style.height = 'auto'; ta.style.height = Math.max(52, ta.scrollHeight + 2) + 'px'; });
  tb.querySelectorAll('textarea').forEach((ta) => ta.oninput = () => {
    ta.style.height = 'auto'; ta.style.height = Math.max(52, ta.scrollHeight + 2) + 'px';
    const row = DATA.rows[+ta.dataset.i];
    row.draft = ta.value;
    const td = ta.closest('tr').querySelector('.scr');
    td.innerHTML = screen(row, ta.value).map(([k, v]) => '<span class="chip ' + k + '">' + esc(v) + '</span>').join('');
  });
  const g = DATA.rows.filter((r) => state[r.key] === 'green').length;
  const rd = DATA.rows.filter((r) => state[r.key] === 'red').length;
  document.getElementById('count').innerHTML = '<b>' + g + '</b> green · <b>' + rd + '</b> red · <b>' + (DATA.rows.length - g - rd) + '</b> to check';
  document.getElementById('fill').style.width = (DATA.rows.length ? g * 100 / DATA.rows.length : 0) + '%';
  document.getElementById('pct').textContent = (DATA.rows.length ? Math.round(g * 100 / DATA.rows.length) : 0) + '% checked';
}

document.getElementById('exp').onclick = () => {
  const out = document.getElementById('out');
  out.hidden = false;
  out.value = JSON.stringify({lang: DATA.lang, decisions: DATA.rows.map((r) => ({key: r.key, draft: r.draft, decision: state[r.key] || ''}))}, null, 1);
  out.select();
};
render();
</script></body></html>
"""


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--lang", required=True)
    ap.add_argument("--drafts", required=True)
    ap.add_argument("--back")
    ap.add_argument("--out", required=True)
    args = ap.parse_args()
    drafts = json.load(open(args.drafts, encoding="utf-8"))
    back = json.load(open(args.back, encoding="utf-8")) if args.back else {}
    n = build(args.lang, drafts, back, args.out)
    print("%s: %d cell(s) -> %s" % (args.lang, n, args.out))


if __name__ == "__main__":
    main()
