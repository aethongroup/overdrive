#!/usr/bin/env python3
# Machine-translate i18n/en.json keys into the remaining WL languages (free gtx
# endpoint), concurrently. Resumable via mt_cache/. en/ar hand-written, untouched.
import json, os, threading, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor

WL = "es fr de pt it nl sv da no fi pl cs sk hu ro bg el hr sr sl uk ru be lt lv et tr az ka hy he fa ur ps ku hi bn pa gu mr ta te kn ml si ne zh-CN zh-TW ja ko th vi id ms tl my km lo mn kk uz ky tg sw am ha yo ig zu xh af so sn mg ny rw ht ceb haw sm la eo is ga cy mt sq mk bs ca eu gl lb fy yi sd".split()
KEEP = ["REDLINE", "NVIDIA", "PresentMon", "AppImage", "SmartScreen"]
SKIP = {"REDLINE", "NVIDIA", "AppImage", ".apk", ".dmg", ".deb package", "Language", "Language / اللغة"}

en = json.load(open("i18n/en.json", encoding="utf-8"))
os.makedirs("mt_cache", exist_ok=True)
locks = {}
state = {}

def load(code):
    cache = f"mt_cache/{code}.json"
    state[code] = json.load(open(cache, encoding="utf-8")) if os.path.exists(cache) else {}
    locks[code] = threading.Lock()

def save(code):
    json.dump(state[code], open(f"mt_cache/{code}.json", "w", encoding="utf-8"), ensure_ascii=False)

def tr(text, tl):
    prot = {}
    src = text
    for i, k in enumerate(KEEP):
        if k in src:
            ph = f"ZX{i}QZ"
            prot[ph] = k
            src = src.replace(k, ph)
    q = urllib.parse.urlencode({"client": "gtx", "sl": "en", "tl": tl, "dt": "t", "q": src})
    req = urllib.request.Request("https://translate.googleapis.com/translate_a/single?" + q,
                                 headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=25) as r:
        data = json.loads(r.read())
    out = "".join(seg[0] for seg in data[0] if seg[0])
    for ph, k in prot.items():
        out = out.replace(ph, k).replace(ph.lower(), k).replace(ph.title(), k)
    return out

def work(args):
    code, k = args
    for attempt in range(4):
        try:
            v = tr(k, code)
            break
        except Exception:
            if attempt == 3:
                return 0
            else:
                time.sleep(1.5 * (attempt + 1))
    with locks[code]:
        state[code][k] = v
        n = len(state[code])
        if n % 15 == 0:
            save(code)
    return 1

for c in WL:
    load(c)
tasks = []
for c in WL:
    for k in en:
        if k in SKIP:
            state[c][k] = k
        elif k not in state[c] or (state[c][k] == k and k not in SKIP):
            tasks.append((c, k))
print("missing:", len(tasks), flush=True)
done = 0
with ThreadPoolExecutor(max_workers=8) as ex:
    for _ in ex.map(work, tasks):
        done += 1
        if done % 300 == 0:
            print("progress", done, flush=True)
for c in WL:
    save(c)
    json.dump({k: state[c].get(k, k) for k in en}, open(f"i18n/{c}.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
langs = sorted(f[:-5] for f in os.listdir("i18n") if f.endswith(".json") and f != "en.json")
json.dump(["en"] + langs, open("i18n/index.json", "w", encoding="utf-8"))
print("manifest:", len(langs) + 1, flush=True)
