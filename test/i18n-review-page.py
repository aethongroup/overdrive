#!/usr/bin/env python3
"""FIXTURE: the review page carries the gate's own cells and runs the screens on the draft.

A review page that lists the wrong cells, or shows a screen result that is not the pipeline's, would be a
second opinion with a table around it. This fixture proves both directions:

  1. the page's row count equals the cells the gate itself fails on for that locale (one source of truth)
  2. a good draft passes the screens; an echo, a lost placeholder and a bare token of the English do not
  3. a draft that is not in the drafts file is shown as "no draft yet", not invented

    python3 test/i18n-review-page.py
"""
import importlib.util
import json
import os
import pathlib
import sys
import tempfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools" / "i18n"))
spec = importlib.util.spec_from_file_location("review_page", ROOT / "tools" / "i18n" / "review-page.py")
rp = importlib.util.module_from_spec(spec)
spec.loader.exec_module(rp)

fails = []
lang = "zh-CN"
cells = rp.cells_for(lang)
if not cells:
    fails.append("no cells for %s: the fixture locale must have at least one open cell" % lang)

# 1: the screens answer both ways.
def names(source, draft):
    return [c["name"] for c in rp.screens(lang, source, draft) if not c["ok"]]

if names("Find the game first.", "先找到游戏。"):
    fails.append("a good Chinese draft is refused: %r" % names("Find the game first.", "先找到游戏。"))
if "validate" not in names("Find the game first.", "Find the game first."):
    fails.append("an echo of the English passes validate")
if "validate" not in names("Power limit applied and read back from the card: %s W.", "功率限制已应用 W。"):
    fails.append("a draft that dropped %s passes validate")
if "bare-token" not in names("New profile", "profile"):
    fails.append("a bare token of the English passes the bare-token screen")
if names("min", "分钟") and "bare-token" in names("min", "分钟"):
    fails.append("a translated word is called a bare token")
if not [c for c in rp.screens(lang, "min", "") if not c["ok"]]:
    fails.append("an empty draft is shown as passing")

# 2: the page is built from the gate's cells, and a missing draft is not invented.
with tempfile.TemporaryDirectory() as td:
    d = os.path.join(td, "drafts.json")
    out = os.path.join(td, "page.html")
    json.dump({cells[0]["key"]: "draft-text"}, open(d, "w", encoding="utf-8"), ensure_ascii=False)
    n = rp.build(lang, json.load(open(d, encoding="utf-8")), {}, out)
    if n != len(cells):
        fails.append("page has %d rows, the gate has %d cells" % (n, len(cells)))
    page = open(out, encoding="utf-8").read()
    if '"lang": "zh-CN"' not in page:
        fails.append("page does not carry the locale")
    if "no draft yet" not in page:
        fails.append("a cell without a draft is not shown as 'no draft yet'")

if fails:
    print("FAIL i18n review page:")
    for f in fails:
        print("  " + f)
    sys.exit(1)
print("PASS i18n review page: rows are the gate's cells, good draft passes, echo/placeholder/bare-token/empty are refused")
