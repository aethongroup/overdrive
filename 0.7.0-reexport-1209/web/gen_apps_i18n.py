#!/usr/bin/env python3
# Generate desktop i18n-data.js and Android Tr.kt language additions from mt_cache_apps/.
# ar stays hand-written in both; English is the source (no table).
import json, re, io

WL = "es fr de pt it nl sv da no fi pl cs sk hu ro bg el hr sr sl uk ru be lt lv et tr az ka hy he fa ur ps ku hi bn pa gu mr ta te kn ml si ne zh-CN zh-TW ja ko th vi id ms tl my km lo mn kk uz ky tg sw am ha yo ig zu xh af so sn mg ny rw ht ceb haw sm la eo is ga cy mt sq mk bs ca eu gl lb fy yi sd".split()
K = json.load(open("/tmp/i18n_keys.json", encoding="utf-8"))
desk, andr = K["desk"], K["and"]
CACHE = "/home/sandbox/odweb/mt_cache_apps"

def cache(c):
    return json.load(open(f"{CACHE}/{c}.json", encoding="utf-8"))

# ---- desktop i18n-data.js ----
p = "/home/sandbox/overdrive/src/ui/i18n-data.js"
s = io.open(p, encoding="utf-8").read()
# ar block ends at the first top-level closing brace; anything after it is a previous generation
m = re.search(r"(window\.I18N_DATA = \{\n)(ar: \{.*?\n\})", s, re.S)
assert m, "structure not found"
head = s[:m.start(1)]
ar_block = m.group(2)
out = [head, m.group(1), ar_block]
for c in WL:
    d = cache(c)
    blk = {k: d.get(k, k) for k in desk}
    out.append(",\n" + json.dumps(c) + ": " + json.dumps(blk, ensure_ascii=False, indent=1))
out.append("\n};\n")
io.open(p, "w", encoding="utf-8").write("".join(out))
print("desktop languages written:", 1 + len(WL))

# ---- Android Tr.kt ----
def kesc(s):
    return s.replace("\\", "\\\\").replace('"', '\\"').replace("$", "\\$").replace("\n", "\\n").replace("\t", "\\t")

p = "/home/sandbox/overdrive/android/app/src/main/java/group/aethon/overdrive/Tr.kt"
t = io.open(p, encoding="utf-8").read()
names = {"zh-CN": "ZH_CN", "zh-TW": "zh_TW".upper()}
blocks = []
entries = ['"ar" to AR']
for c in WL:
    d = cache(c)
    var = re.sub(r"[^A-Za-z0-9]", "_", c).upper()
    pairs = ", ".join('"%s" to "%s"' % (kesc(k), kesc(d.get(k, k))) for k in andr)
    blocks.append("\n    private val %s by lazy { mapOf(\n        %s\n    ) }\n" % (var, pairs))
    entries.append('"%s" to %s' % (c, var))
maps = "    private val MAPS = mapOf(%s)" % ", ".join(entries)
if 'private val MAPS = mapOf("ar" to AR)' in t:
    t = t.replace("    private val MAPS = mapOf(\"ar\" to AR)\n}", "".join(blocks) + "\n" + maps + "\n}")
else:
    # already generated once: replace everything from the first generated val to the MAPS line
    # generated vals are `by lazy`; also handle a previous lazy generation
    t = re.sub(r"\n    private val ES (?:= mapOf\(|by lazy \{ mapOf\().*?\n    private val MAPS = mapOf\([^)]*\)",
               lambda _: "".join(blocks) + "\n" + maps, t, flags=re.S)
assert maps in t, "MAPS replacement failed"
t = t.replace("other languages are machine-translated and added in batches. Follows the system locale. */",
              "the other 96 languages are machine-translated (same set as the site). Follows the system locale. */")
io.open(p, "w", encoding="utf-8").write(t)
print("android languages written:", 1 + len(WL))

# ---- AndroidManifest supportsRtl ----
mp = "/home/sandbox/overdrive/android/app/src/main/AndroidManifest.xml"
x = io.open(mp, encoding="utf-8").read()
if "supportsRtl" not in x:
    x = x.replace('<application android:label="REDLINE"',
                  '<application android:supportsRtl="true" android:label="REDLINE"')
    io.open(mp, "w", encoding="utf-8").write(x)
    print("manifest: supportsRtl=true added")
else:
    print("manifest: supportsRtl already set")
