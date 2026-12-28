#!/usr/bin/env python3
"""Shared readers, writers and refusals for REDLINE's three i18n surfaces.

Surfaces:
  web      web/i18n/<code>.json            {"English": "translation"}
  desktop  src/ui/i18n-data.js             window.I18N_DATA = {"ar": {"English": "translation"}}
  android  android/.../Tr.kt               private val AR = mapOf("English" to "translation")

A string counts as translated only when it is present and is not byte-identical to
the English. Brand names and bare file extensions are identical in every language on
purpose and are not counted as gaps.
"""
import json
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
WEB_DIR = os.path.join(ROOT, "web", "i18n")
DESKTOP = os.path.join(ROOT, "src", "ui", "i18n-data.js")
ANDROID = os.path.join(ROOT, "android", "app", "src", "main", "java", "group", "aethon", "overdrive", "Tr.kt")

BRANDS = ["REDLINE", "NVIDIA", "AppImage", "PresentMon", "SmartScreen",
          # the product names, which stay Latin in every language
          "CORTEX", "PRISM", "EON", "ORION", "SENTRIX", "LUCID", "FORGE", "DATUM", "IDENT",
          # platform and vendor names a German, Arabic or Japanese sentence keeps as they are
          "Android", "Linux", "Windows", "macOS", "Debian", "Ubuntu", "Fedora", "Intel", "AMD",
          "Apple silicon", "Apple Silicon", "Ethernet",
          # the display servers and the driver surfaces REDLINE names in its own text. A pack that translated X11
          # or Wayland would be naming something else, and the capability table is the only place they appear.
          "X11", "Wayland"]

# Technical words that are the same word in every language we ship. Stripped whole-word only: a
# substring strip would turn "ALARM" into a gap the gate can no longer see, and a hidden gap is
# worse than a translated acronym.
TECH = ["CPU", "GPU", "VRAM", "RAM", "SSD", "HDD", "APK", "FPS", "MHz", "GHz", "USB", "BIOS",
        "UEFI", "ARM", "x86", "x64", "DirectX", "Vulkan", "OpenGL", "Benchmark", "Chip",
        # Wi-Fi is written in Latin letters in every language we ship, Cyrillic and Greek included, so it is
        # a fixed label rather than a gap. Sending it out got it back unchanged and then refused for script.
        "Wi-Fi"]
ANDROID_SRC_DIR = os.path.dirname(ANDROID)

# ---------------------------------------------------------------- languages

def web_languages():
    names = [f[:-5] for f in os.listdir(WEB_DIR) if f.endswith(".json")]
    return sorted(n for n in names if n not in ("en", "index"))


def android_name_by_tag(src):
    return {tag: name for name, tag in android_tag_map(src).items()}


def android_tag_map(src):
    m = re.search(r"private val MAPS = mapOf\((.*)", src, re.S)
    pairs = re.findall(r'"([^"]+)"\s*to\s+([A-Z][A-Za-z0-9_]*)', m.group(1)) if m else []
    return {name: tag for tag, name in pairs}


# ---------------------------------------------------------------- readers

def load_web():
    en = json.load(open(os.path.join(WEB_DIR, "en.json"), encoding="utf-8"))
    tables = {}
    for lang in web_languages():
        tables[lang] = json.load(open(os.path.join(WEB_DIR, lang + ".json"), encoding="utf-8"))
    return en, tables


def _json_unesc(s):
    return json.loads('"' + s + '"')


def _kotlin_unesc(s):
    out, i = [], 0
    while i < len(s):
        if s[i] == "\\" and i + 1 < len(s):
            out.append({"n": "\n", "t": "\t", "\\": "\\", '"': '"', "$": "$"}.get(s[i + 1], s[i + 1]))
            i += 2
        else:
            out.append(s[i])
            i += 1
    return "".join(out)


def parse_json_pairs(body):
    return {_json_unesc(k): _json_unesc(v) for k, v in PAIR.findall(body)}


def parse_kotlin_pairs(body):
    return {_kotlin_unesc(k): _kotlin_unesc(v) for k, v in KPAIR.findall(body)}


# The desktop file indents every table one space under window.I18N_DATA, so a pattern anchored on a line
# that starts exactly with the quote matched nothing at all: load_desktop() returned no tables, and the gate
# then reported all 97 picker languages as having no desktop table (the 291 failures of 2026-12-20). Leading
# whitespace is part of the file, so it is part of the pattern.
DESKTOP_BLOCK = re.compile(r'\n\s*("([A-Za-z_-]+)": \{)(.*?)\n\s*\}', re.S)
PAIR = re.compile(r'"((?:[^"\\]|\\.)*)":\s*"((?:[^"\\]|\\.)*)"')


def load_desktop():
    src = open(DESKTOP, encoding="utf-8").read()
    tables, spans = {}, {}
    for m in DESKTOP_BLOCK.finditer(src):
        lang = m.group(2)
        body = m.group(3)
        tables[lang] = parse_json_pairs(body)
        spans[lang] = (m.start(3), m.end(3))
    return src, tables, spans


ANDROID_BLOCK = re.compile(r"(private val ([A-Z][A-Za-z0-9_]*) (?:= |by lazy \{ )mapOf\()(.*?)(\n    \))", re.S)
KPAIR = re.compile(r'"((?:[^"\\]|\\.)*)"\s*to\s*"((?:[^"\\]|\\.)*)"', re.S)


def strip_kotlin_comments(body):
    return re.sub(r"//[^\n]*", "", body)


def load_android():
    src = open(ANDROID, encoding="utf-8").read()
    tables, spans = {}, {}
    for m in ANDROID_BLOCK.finditer(src):
        name = m.group(2)
        body = m.group(3)
        tables[name] = parse_kotlin_pairs(strip_kotlin_comments(body))
        spans[name] = (m.start(3), m.end(3))
    return src, tables, spans


# gauge(card, key, label): its second argument is an internal key ("bat", "therm"), not a word anyone reads, so the
# gauge call is not read here. Its labels are already in the tables.
UI_HELPERS = ("title", "card", "btn")


def _call_strings(text, name):
    """String literals handed to one UI helper, read with balanced parentheses so a nested call cannot cut it short."""
    out = []
    for m in re.finditer(r"(?<![\w.])%s\s*\(" % re.escape(name), text):
        i, depth, j, in_str = m.end(), 1, m.end(), False
        while j < len(text) and depth:
            ch = text[j]
            if in_str:
                if ch == "\\":
                    j += 2
                    continue
                if ch == '"':
                    in_str = False
            elif ch == '"':
                in_str = True
            elif ch == "(":
                depth += 1
            elif ch == ")":
                depth -= 1
            j += 1
        out += [s.group(1) for s in re.finditer(r'"((?:[^"\\]|\\.)*)"', text[i:j - 1])]
    return out


def android_ui_strings():
    """Every display string the phone can show, not only the ones written inside a tr("...") call.

    Most of the app's labels are handed to a helper that translates them itself: title(c, "Profiles"),
    card("Battery", "Level", ...), btn("Hide overlay"), gauge(c, "bat", "CHARGE"), and the tab bar's names come from
    Tabs.ORDER. The gate counted only tr("...") literals, so the tab names and the panel titles had never been
    translated and read English in all 97 languages while the gate stayed green. This reads the helper call sites
    and Tabs.ORDER as well.
    """
    keys = set()
    for f in sorted(os.listdir(ANDROID_SRC_DIR)):
        if not f.endswith(".kt"):
            continue
        text = strip_kotlin_comments(open(os.path.join(ANDROID_SRC_DIR, f), encoding="utf-8").read())
        for helper in UI_HELPERS:
            keys |= set(_call_strings(text, helper))
    tabs = strip_kotlin_comments(open(os.path.join(ANDROID_SRC_DIR, "Tabs.kt"), encoding="utf-8").read())
    keys |= {m.group(2) for m in re.finditer(r'"([^"]+)"\s+to\s+"([^"]+)"', tabs)}
    return keys


def android_universe(tables):
    """English source set: every key any table carries, every tr("...") literal, and every string a UI helper draws."""
    keys = set()
    for t in tables.values():
        keys |= set(t)
    for f in sorted(os.listdir(ANDROID_SRC_DIR)):
        if not f.endswith(".kt"):
            continue
        text = strip_kotlin_comments(open(os.path.join(ANDROID_SRC_DIR, f), encoding="utf-8").read())
        keys |= {m.group(1) for m in re.finditer(r'\btr\(\s*"((?:[^"\\]|\\.)*)"\s*\)', text, re.S)}
    keys |= android_ui_strings()
    return sorted(keys)


DESKTOP_HTML = os.path.join(ROOT, "src", "ui", "index.html")


def _html_strings(path):
    """Text nodes and the attributes the engines rewrite, read off a page."""
    import html as htmlmod
    text = open(path, encoding="utf-8").read()
    text = re.sub(r"<script.*?</script>", "", text, flags=re.S)
    text = re.sub(r"<style.*?</style>", "", text, flags=re.S)
    found = re.findall(r">([^<>]+)<", text) + re.findall(r'(?:title|placeholder|aria-label|alt)="([^"]+)"', text)
    out = set()
    for t in found:
        t = re.sub(r"\s+", " ", htmlmod.unescape(t)).strip()
        if len(t) < 2 or re.fullmatch(r"[\d\s.,:%°+\-–—/×]+", t):
            continue
        out.add(t)
    return out


def desktop_dom_strings():
    """The strings the desktop engine will translate: text nodes and the attributes it rewrites.

    The desktop has no English table - i18n.js translates whatever text is on the page - so a
    string that was never added to i18n-data.js renders in English in every language. Reading
    the page is the only way to see it.
    """
    return _html_strings(DESKTOP_HTML)


WEB_HTML = os.path.join(ROOT, "web", "index.html")


def web_dom_strings():
    """The strings the site's page shows, which the web gate never read.

    asked_web() asked only whether every language carries every key of en.json. That is coverage of the table, not
    coverage of the page: a string on the page that nobody added to en.json renders English in all 97 languages and
    the gate stays green, which is the same blind spot the Android helper calls had. The page is read here so a
    string on it has to be in the English table before any language can be asked for it.
    """
    return _html_strings(WEB_HTML)


DESKTOP_UI_DIR = os.path.join(ROOT, "src", "ui")
JS_SKIP = ("i18n-data.js", "i18n.js")


def _plain(s):
    """A literal that can be looked up as it stands: no interpolation, no CSS, no number-only label.

    The engine normalises whitespace before it looks a string up, so the key is the trimmed text: ' thread' and
    'threads' are looked up as 'thread' and 'threads'. A value assigned as text that is really a style ('var(--ok)',
    a hex colour) is not a word anyone reads and is left out.
    """
    if not s:
        return False
    s = s.strip()
    if not s or "${" in s or "{" in s or "}" in s:
        return False
    if re.match(r"(var\(|#[0-9a-fA-F]{3,8}$|rgba?\()", s):
        return False
    if not re.search(r"[A-Za-z]{2}", s):
        return False
    return True


def desktop_js_strings():
    """Visible text the desktop sets from JavaScript, which reading index.html cannot see.

    The desktop engine translates whatever text reaches the DOM, so a label assigned in app.js is translated at
    runtime - but only when the dictionary already carries it. The gate read the page and nothing else, so the
    labels the app builds itself were in no table in any language: "No GPU detected", "Clock lock", "Power plans",
    "Per-game FPS stopped:" and the capability list the Control tab draws all read English in all 97 languages while
    the gate stayed green. This reads the literals the app assigns as text, the first element of the label arrays it
    renders, and both sides of the short ternaries it picks a word from.
    """
    out = set()
    for f in sorted(os.listdir(DESKTOP_UI_DIR)):
        if not f.endswith(".js") or f in JS_SKIP:
            continue
        text = open(os.path.join(DESKTOP_UI_DIR, f), encoding="utf-8").read()
        text = re.sub(r"^\s*//[^\n]*", "", text, flags=re.M)
        for m in re.finditer(r"""(?:textContent|innerText)\s*=\s*(['"`])((?:[^'"`\\]|\\.)*?)\1""", text):
            if _plain(m.group(2)):
                out.add(m.group(2).strip())
        for m in re.finditer(r"\[\s*['\"]([A-Z][^'\"]{2,})['\"]\s*,", text):
            if _plain(m.group(1)):
                out.add(m.group(1).strip())
        for m in re.finditer(r"\?\s*['\"]([^'\"]{2,})['\"]\s*:\s*['\"]([^'\"]{2,})['\"]", text):
            for g in (m.group(1), m.group(2)):
                if _plain(g):
                    out.add(g.strip())
    return out


def desktop_universe(tables):
    """Every key any table carries, plus every string the page itself shows."""
    keys = set(desktop_dom_strings()) | set(desktop_js_strings())
    for t in tables.values():
        keys |= set(t)
    return sorted(keys)


# ---------------------------------------------------------------- gaps

# Keys that are identical in every language on purpose.
EXEMPT = {"Language / اللغة",  # the language picker's bilingual tooltip, hardcoded in index.html
          "°C", "n/a"}          # a unit and a placeholder for a missing reading


def invariant(english):
    """True when the string is a brand name, a bare file extension, or a fixed bilingual label."""
    if english in EXEMPT:
        return True
    t = english
    for b in BRANDS:
        t = t.replace(b, "")
    for w in TECH:
        t = re.sub(r"(?<![A-Za-z0-9])" + re.escape(w) + r"(?![A-Za-z0-9])", "", t)
    t = re.sub(r"\.[a-z]{2,4}\b", "", t)
    return not re.search(r"[A-Za-z\u00c0-\u024f]", t)


def exceptions():
    """The recorded, dated gaps. A gap that is written down here is not a failure; a gap that is not, is."""
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "exceptions.json")
    return json.load(open(path, encoding="utf-8"))["exceptions"]


def excepted(surface, lang, key):
    """True when this exact gap is recorded, for this surface and this language (a "*" covers all)."""
    for e in exceptions():
        if e.get("key") != key:
            continue
        if e.get("surface") not in (surface, "*"):
            continue
        if e.get("lang") not in (lang, "*"):
            continue
        return True
    return False


def gaps(english_keys, table):
    """Leftover entries: missing, or present but byte-identical to the English."""
    out = []
    for k in english_keys:
        v = table.get(k)
        if not v:
            out.append({"key": k, "en": k, "cur": None, "why": "missing", "invariant": invariant(k)})
        elif v == k:
            out.append({"key": k, "en": k, "cur": v, "why": "identical", "invariant": invariant(k)})
    return out


def inventory():
    en, web = load_web()
    _, desk, _ = load_desktop()
    _, andr, _ = load_android()
    dkeys, akeys = desktop_universe(desk), android_universe(andr)
    tag = android_tag_map(open(ANDROID, encoding="utf-8").read())
    result = {
        "web": {"keys": len(en), "languages": {L: gaps(list(en), web[L]) for L in web}},
        "desktop": {"keys": len(dkeys), "languages": {L: gaps(dkeys, desk[L]) for L in desk}},
        "android": {"keys": len(akeys), "languages": {tag.get(n, n): gaps(akeys, andr[n]) for n in andr}},
    }
    for surf in result.values():
        surf["raw"] = sum(len(v) for v in surf["languages"].values())
        surf["real"] = sum(1 for v in surf["languages"].values() for e in v if not e["invariant"])
    return result


# ---------------------------------------------------------------- refusals

SCRIPTS = {
    "ru": "CYRILLIC", "uk": "CYRILLIC", "bg": "CYRILLIC", "be": "CYRILLIC", "sr": "CYRILLIC", "mk": "CYRILLIC",
    "kk": "CYRILLIC", "ky": "CYRILLIC", "tg": "CYRILLIC", "mn": "CYRILLIC",
    "ar": "ARABIC", "fa": "ARABIC", "ur": "ARABIC", "ps": "ARABIC", "sd": "ARABIC", "ku": "ARABIC",
    "he": "HEBREW", "yi": "HEBREW",
    "el": "GREEK", "ka": "GEORGIAN", "hy": "ARMENIAN",
    "hi": "DEVANAGARI", "mr": "DEVANAGARI", "ne": "DEVANAGARI",
    "bn": "BENGALI", "pa": "GURMUKHI", "gu": "GUJARATI", "ta": "TAMIL", "te": "TELUGU",
    "kn": "KANNADA", "ml": "MALAYALAM", "si": "SINHALA", "th": "THAI", "lo": "LAO",
    "my": "MYANMAR", "km": "KHMER", "am": "ETHIOPIC",
    "zh-CN": "HAN", "zh-TW": "HAN", "ja": ("HAN", "KANA"), "ko": "HANGUL",
}
SCRIPT_RANGES = {
    "CYRILLIC": [(0x0400, 0x04FF)], "ARABIC": [(0x0600, 0x06FF), (0x0750, 0x077F), (0xFB50, 0xFDFF), (0xFE70, 0xFEFF)],
    "HEBREW": [(0x0590, 0x05FF)], "GREEK": [(0x0370, 0x03FF), (0x1F00, 0x1FFF)], "GEORGIAN": [(0x10A0, 0x10FF)],
    "ARMENIAN": [(0x0530, 0x058F)], "DEVANAGARI": [(0x0900, 0x097F)], "BENGALI": [(0x0980, 0x09FF)],
    "GURMUKHI": [(0x0A00, 0x0A7F)], "GUJARATI": [(0x0A80, 0x0AFF)], "TAMIL": [(0x0B80, 0x0BFF)],
    "TELUGU": [(0x0C00, 0x0C7F)], "KANNADA": [(0x0C80, 0x0CFF)], "MALAYALAM": [(0x0D00, 0x0D7F)],
    "SINHALA": [(0x0D80, 0x0DFF)], "THAI": [(0x0E00, 0x0E7F)], "LAO": [(0x0E80, 0x0EFF)],
    "MYANMAR": [(0x1000, 0x109F)], "KHMER": [(0x1780, 0x17FF)], "ETHIOPIC": [(0x1200, 0x137F)],
    "HAN": [(0x4E00, 0x9FFF), (0x3400, 0x4DBF)], "HANGUL": [(0xAC00, 0xD7AF), (0x1100, 0x11FF)],
    "KANA": [(0x3040, 0x30FF)],
}
PLACEHOLDER = re.compile(r"%\d*\$?[sd]|\{\w+\}|<\w+/?>|\$\{\w+\}")
# A file extension is a code value, not a word: ".deb package" came back as "paketë deb" and ".deb" was gone.
EXTENSION = re.compile(r"\.[a-z]{2,4}\b")
# A leftover code marker is upper case. Matching case-insensitively refused a Spanish sentence for the word
# "todo" ("for everything") and would refuse a German "null" for zero, so the marker list is case-sensitive.
MARKERS = re.compile(r"\b(TODO|TBD|FIXME|XXX)\b")
# A code token the source itself carries has to survive; one the source does not carry proves nothing.
CODE_TOKENS = re.compile(r"\b(undefined|null|NaN)\b")


def script_chars(text, scripts):
    if isinstance(scripts, str):
        scripts = (scripts,)
    ranges = [r for sc in scripts for r in SCRIPT_RANGES.get(sc, [])]
    return sum(1 for ch in text if any(a <= ord(ch) <= b for a, b in ranges))


def known_languages():
    return set(web_languages()) | set(android_tag_map(open(ANDROID, encoding="utf-8").read()).keys()) | {"en"}


def restore_edge_space(source, target):
    """Put back a leading or trailing space the source has and the target lost.

    This is not a translation decision: the app joins these strings with numbers, so the space is part of
    the label's shape, not its words. A language that legitimately does not want the space gets it back and
    a reviewer can still change it on the sheet.
    """
    if not isinstance(target, str):
        return target
    if source[:1] == " " and target[:1] != " ":
        target = " " + target.lstrip(" ")
    if source[-1:] == " " and target[-1:] != " ":
        target = target.rstrip(" ") + " "
    return target


def _unpinned(text):
    """The text with the product names taken out, for comparing a phrase against its translation.

    A pinned name is expected to come back verbatim, so it must not count as evidence of an echo:
    "NVIDIA + admin" is "NVIDIA + administrador" in Spanish, and that is a translation, not a repeat.
    """
    out = text
    for b in BRANDS:
        out = out.replace(b, "")
    return out.strip()


# A technical label that is the same words in the target language. Named here so the rule can be read and
# reviewed, instead of "identical is always wrong", which refused correct output ("Min / Avg / Max" in
# Frisian) and would still wave English prose through the moment a model echoed a whole sentence.
ECHO_TOKENS = {"FPS", "GPU", "CPU", "RAM", "VRAM", "SSD", "HDD", "APK", "MHz", "GHz", "USB", "BIOS",
               "UEFI", "ARM", "x86", "x64", "DirectX", "Vulkan", "OpenGL", "Wi-Fi", "Benchmark",
               "Chip", "Overlay", "Min", "Avg", "Max"}


def echo_allowed(english):
    """True when every word of the string is one of the named technical tokens, so identical is correct."""
    words = [w for w in re.split(r"[^0-9A-Za-z\u00c0-\u024f]+", english) if w]
    return bool(words) and all(w in ECHO_TOKENS for w in words)


def hand_written_script(lang):
    """A locale whose script a person writes. Named by script, never by language: the refusal that said "ar"
    let Pashto and Sindhi through in the same week, because a rule that lists one language is a rule the next
    pack in that script walks past."""
    sc = SCRIPTS.get(lang)
    return "ARABIC" in (sc if isinstance(sc, tuple) else (sc,))


def validate(lang, source, target):
    """Return a list of refusal reasons; empty means the pair is acceptable."""
    bad = []
    if hand_written_script(lang):
        return ["arabic-hand-written"]
    if lang not in known_languages():
        return ["unknown-language"]
    if not isinstance(target, str) or not target.strip():
        return ["empty"]
    if target.strip() == source.strip() and echo_allowed(source):
        return bad                                  # a label made only of named technical tokens
    if target.strip() == source.strip():
        bad.append("echo")
    elif len(_unpinned(source)) >= 12 and len(_unpinned(source).split()) >= 3 and _unpinned(source) in _unpinned(target):
        # A phrase that reappears verbatim inside its own translation is the model failing. A single word
        # that happens to be a prefix of the target is a cognate: "Calendar" is "Calendario" in Spanish and
        # "Monitor" is "Monitorización", and neither is an echo.
        bad.append("echo-prefix")
    # The app builds some labels by concatenation ("Overlay refresh: " + seconds + " s"), so a space at
    # either edge of the source is load bearing. A target that drops it glues the number to the word.
    if source != source.strip() and target == target.strip():
        bad.append("edge-space")
    # A product name that vanishes is the bug the JavaScript guard caught and this one did not: four German
    # strings shipped without REDLINE in them and the build went red. A name in the source must be in the
    # target, in the same script it was written in.
    for name in BRANDS:
        if re.search(r"(?<![A-Za-z0-9])" + re.escape(name) + r"(?![A-Za-z0-9])", source) and name not in target:
            bad.append("name-dropped:" + name)
            break

    # A number that vanishes is not a translation ("58 overlay styles" came back as "Überlagerungsstile").
    # Only a total drop is refused, so a language that writes its digits natively still passes.
    if re.search(r"\d", source) and not re.search(r"\d", target):
        bad.append("digit-dropped")
    if "\ufffd" in target:
        bad.append("replacement-char")
    if any(ord(c) < 32 and c not in "\n\t" for c in target):
        bad.append("control-char")
    if MARKERS.search(target):
        bad.append("marker")
    for token in CODE_TOKENS.findall(source):
        if token not in target:
            bad.append("code-token-dropped:" + token)
            break
    if sorted(PLACEHOLDER.findall(source)) != sorted(PLACEHOLDER.findall(target)):
        bad.append("placeholder-set")
    for ext in EXTENSION.findall(source):
        if ext not in target:
            bad.append("extension-dropped:" + ext)
            break
    script = SCRIPTS.get(lang)
    if script:
        if script_chars(target, script) == 0:
            bad.append("wrong-script")
        elif "HAN" not in (script if isinstance(script, tuple) else (script,)) \
                and script_chars(target, script) * 4 < len(target.replace(" ", "")):
            bad.append("mostly-latin")
    return bad


# ---------------------------------------------------------------- writers

def save_web(lang, table):
    """Write a language table, keeping the file's own indent and trailing newline."""
    path = os.path.join(WEB_DIR, lang + ".json")
    indent, newline = 1, False
    if os.path.exists(path):
        old = open(path, encoding="utf-8").read()
        m = re.match(r"\{\n( +)", old)
        if m:
            indent = len(m.group(1))
        newline = old.endswith("\n")
    text = json.dumps(table, ensure_ascii=False, indent=indent)
    open(path, "w", encoding="utf-8").write(text + ("\n" if newline else ""))


def _desk_escape(v):
    return json.dumps(v, ensure_ascii=False)


def apply_desktop(changes, write):
    """changes: {lang: {key: value}}. Surgical edit, existing keys replaced in place."""
    src, tables, spans = load_desktop()
    out = src
    for lang, pairs in changes.items():
        if lang not in spans:
            raise SystemExit(f"desktop: no table for {lang}")
        start, end = spans[lang]
        body = out[start:end]
        inserts = []
        for key, val in pairs.items():
            old = tables[lang].get(key)
            if old is None:
                inserts.append(' "{}": {},\n'.format(_desk_escape(key)[1:-1], _desk_escape(val)))
            else:
                body = body.replace('"{}": {}'.format(_desk_escape(key)[1:-1], _desk_escape(old)),
                                    '"{}": {}'.format(_desk_escape(key)[1:-1], _desk_escape(val)), 1)
        if inserts:
            nl = body.index("\n") + 1
            body = body[:nl] + "".join(inserts) + body[nl:]
        out = out[:start] + body + out[end:]
        # spans shift; recompute for the next language
        _, _, spans = load_desktop_from(out)
    if write:
        open(DESKTOP, "w", encoding="utf-8").write(out)
    return out


def load_desktop_from(src):
    tables, spans = {}, {}
    for m in DESKTOP_BLOCK.finditer(src):
        tables[m.group(2)] = parse_json_pairs(m.group(3))
        spans[m.group(2)] = (m.start(3), m.end(3))
    return src, tables, spans


def _kotlin_escape(v):
    return v.replace("\\", "\\\\").replace('"', '\\"').replace("$", "\\$")


def apply_android(changes, write):
    """changes: {tag: {key: value}} keyed by language tag (e.g. zh-CN)."""
    src = open(ANDROID, encoding="utf-8").read()
    tag2name = android_name_by_tag(src)
    out = src
    for tag, pairs in changes.items():
        name = tag2name.get(tag)
        if name is None:
            raise SystemExit(f"android: no table for {tag}")
        m = None
        for cand in ANDROID_BLOCK.finditer(out):
            if cand.group(2) == name:
                m = cand
                break
        if m is None:
            raise SystemExit(f"android: block {name} not found")
        body = out[m.start(3):m.end(3)]
        inserts = []
        for key, val in pairs.items():
            kq, vq = _kotlin_escape(key), _kotlin_escape(val)
            old = parse_kotlin_pairs(strip_kotlin_comments(body)).get(key)
            if old is None:
                inserts.append('        "{}" to "{}",\n'.format(kq, vq))
            else:
                body = body.replace('"{}" to "{}"'.format(kq, old), '"{}" to "{}"'.format(kq, vq), 1)
        if inserts:
            head_end = body.index("\n") + 1
            body = body[:head_end] + "".join(inserts) + body[head_end:]
        out = out[:m.start(3)] + body + out[m.end(3):]
    if write:
        open(ANDROID, "w", encoding="utf-8").write(out)
    return out


def verify(changes, surfaces):
    """Re-read the files from disk and confirm every pair landed and is not English."""
    problems = []
    if "web" in surfaces:
        _, web = load_web()
        for lang, pairs in changes.items():
            for k, v in pairs.items():
                if web.get(lang, {}).get(k) != v:
                    problems.append(f"web {lang}: {k[:40]}")
    if "desktop" in surfaces:
        _, desk, _ = load_desktop()
        for lang, pairs in changes.items():
            for k, v in pairs.items():
                if desk.get(lang, {}).get(k) != v:
                    problems.append(f"desktop {lang}: {k[:40]}")
    if "android" in surfaces:
        _, andr, _ = load_android()
        tag2name = android_name_by_tag(open(ANDROID, encoding="utf-8").read())
        for lang, pairs in changes.items():
            name = tag2name.get(lang)
            for k, v in pairs.items():
                if andr.get(name, {}).get(k) != v:
                    problems.append(f"android {lang}: {k[:40]}")
    return problems

# ---------------------------------------------------------------- the English-fallback switch
# One flag, in one file, read by both gates: tools/i18n/fallback.json. Off means a language short of a
# string fails the build, which is the state the product ships in today. On means the string shows English
# and the gate prints the count instead of failing. It changes no translation, so the two states differ
# only in whether the build publishes, never in what the phone displays.
FALLBACK_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "fallback.json")


def english_fallback_allowed():
    env = os.environ.get("I18N_ALLOW_ENGLISH_FALLBACK", "").strip().lower()
    if env in ("1", "true", "yes", "on"):
        return True
    if env in ("0", "false", "no", "off"):
        return False
    try:
        return bool(json.load(open(FALLBACK_FILE, encoding="utf-8")).get("allow_english_fallback"))
    except Exception:
        return False
