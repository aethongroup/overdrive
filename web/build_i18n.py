#!/usr/bin/env python3
# Builds i18n/<code>.json for the REDLINE page. Keys are English source strings;
# missing keys fall back to English in the engine, so only real text needs translating.
import json, os

AR = {
"(coming soon)": "(قريبًا)",
"58 overlay styles": "58 نمطًا للتراكب",
"A value a system cannot report shows \"n/a\", never a guess. GPU fan control is not supported. Installers are not code-signed: Windows SmartScreen may warn (\"More info\", then \"Run anyway\"). On macOS, right-click the app and choose Open the first time. Per-game FPS has not been tested on every GPU.": "أي قيمة لا يستطيع النظام الإبلاغ عنها تظهر \"n/a\"، وليست تخمينًا أبدًا. التحكم في مروحة كرت الشاشة غير مدعوم. ملفات التثبيت غير موقّعة رقميًا: قد يحذّرك Windows SmartScreen (اضغط \"More info\" ثم \"Run anyway\"). على macOS، اضغط بزر الفأرة الأيمن على التطبيق واختر Open أول مرة. لم يُختبر FPS لكل لعبة على كل كروت الشاشة.",
"All releases": "كل الإصدارات",
"Android": "أندرويد",
"Android app, running on an emulator (a real phone shows its own chip and sensors).": "تطبيق أندرويد يعمل على محاكٍ (الهاتف الحقيقي يعرض شريحته ومستشعراته الخاصة).",
"Assign a power profile to a game and it applies when the game starts.": "عيّن ملف طاقة للعبة وسيُطبَّق عند بدء تشغيلها.",
"Battery temperature and thermal state": "حرارة البطارية والحالة الحرارية",
"Benchmark": "اختبار الأداء",
"CPU single and multi thread, memory and disk speed in about 25 seconds.": "اختبار المعالج بخيط واحد وبعدة خيوط، وسرعة الذاكرة والقرص في حوالي 25 ثانية.",
"CPU temperature": "حرارة المعالج",
"CPU, RAM, disk, network": "المعالج والذاكرة والقرص والشبكة",
"Competitive, Streaming, Benchmarking, Find stutter, Laptop battery, Everyday.": "تنافسي، بث مباشر، اختبار أداء، اكتشاف التقطيع، بطارية اللابتوب، استخدام يومي.",
"English and Arabic are written by hand. Other languages are machine-translated, so some wording may be off.": "الإنجليزية والعربية مكتوبتان يدويًا. اللغات الأخرى مترجمة آليًا، لذا قد تكون بعض الصياغات غير دقيقة.",
"FPS and frame-time graph": "FPS ورسم زمن الإطار",
"Frame stats": "إحصاءات الإطارات",
"Frame-time graph, average, min and max FPS, 1% and 0.1% lows.": "رسم زمن الإطار، ومتوسط وأدنى وأقصى FPS، وأدنى 1% و0.1%.",
"GPU power limit, power plans": "حد طاقة كرت الشاشة وخطط الطاقة",
"GPU readings": "قراءات كرت الشاشة",
"If sensors exist": "إذا وُجدت مستشعرات",
"If the PC exposes it": "إذا كان الجهاز يوفّرها",
"Installer .exe": "ملف تثبيت .exe",
"Know what your machine is really doing.": "اعرف ما يفعله جهازك حقًا.",
"Latest version:": "أحدث إصدار:",
"Limited": "محدود",
"Linux": "لينكس",
"Linux (Debian/Ubuntu)": "لينكس (ديبيان/أوبونتو)",
"Live CPU, GPU, RAM, disk and network readings, an FPS overlay with 58 ready-made styles, a benchmark and one-click profiles. Free.": "قراءات مباشرة للمعالج وكرت الشاشة والذاكرة والقرص والشبكة، وتراكب FPS بـ58 نمطًا جاهزًا، واختبار أداء وملفات بنقرة واحدة. مجانًا.",
"Live telemetry / no fake numbers": "بيانات حية / بلا أرقام مزيفة",
"Loading latest version...": "جارٍ تحميل أحدث إصدار...",
"NVIDIA + admin": "NVIDIA + صلاحيات المسؤول",
"NVIDIA full; others limited": "NVIDIA كاملة؛ غيرها محدود",
"Neon, glass, retro, esports, streamer and more. Pick one and it is on screen.": "نيون، زجاجي، كلاسيكي، رياضات إلكترونية، ستريمر وغيرها. اختر واحدًا وسيظهر على الشاشة.",
"No": "لا",
"Not available": "غير متاح",
"One-click presets": "إعدادات جاهزة بنقرة واحدة",
"Overlay": "التراكب",
"Per-game profiles": "ملفات لكل لعبة",
"RAM, storage, network. CPU load is blocked by Android on most phones.": "الذاكرة والتخزين والشبكة. حمل المعالج محجوب من أندرويد على معظم الهواتف.",
"REDLINE: live PC and phone monitor with an FPS overlay, 58 ready-made styles, benchmark and profiles. Free.": "REDLINE: مراقب مباشر للكمبيوتر والهاتف مع تراكب FPS و58 نمطًا جاهزًا واختبار أداء وملفات. مجانًا.",
"REDLINE Android app": "تطبيق REDLINE لأندرويد",
"REDLINE Android permissions": "أذونات REDLINE على أندرويد",
"REDLINE FPS overlay tab": "تبويب تراكب FPS في REDLINE",
"REDLINE desktop app monitor tab": "تبويب المراقبة في تطبيق REDLINE للكمبيوتر",
"REDLINE overlay on screen": "تراكب REDLINE على الشاشة",
"Real screenshots of the running app. The PC has no GPU, so GPU and FPS read n/a. Nothing is faked.": "لقطات حقيقية من التطبيق أثناء عمله. الجهاز بلا كرت شاشة، لذا تظهر قراءات كرت الشاشة وFPS كـ n/a. لا شيء مزيف.",
"Record a CSV of FPS, temperatures, load and power. Hotkeys for everything.": "سجّل ملف CSV لـ FPS والحرارات والحمل والطاقة. اختصارات لوحة مفاتيح لكل شيء.",
"See the releases page for downloads.": "راجع صفحة الإصدارات للتحميل.",
"Session logs": "سجلات الجلسات",
"Source and releases": "المصدر والإصدارات",
"What works on each system": "ما يعمل على كل نظام",
"What you get": "ما ستحصل عليه",
"Windows": "ويندوز",
"Yes": "نعم",
"Yes (borderless or windowed games)": "نعم (الألعاب بلا حدود أو في نافذة)",
"Yes on X11, limited on Wayland": "نعم على X11، ومحدود على Wayland",
"Yes, over other apps with permission": "نعم، فوق التطبيقات الأخرى بإذن",
"Yes, with PresentMon (bundled)": "نعم، عبر PresentMon (مرفق)",
"macOS": "macOS",
"macOS (Apple silicon)": "macOS (معالجات Apple)",
"macOS (Intel)": "macOS (إنتل)",
}

LANGS = {"ar": AR}

def main():
    en = json.load(open("i18n/en.json", encoding="utf-8"))
    global sorted_langs
    sorted_langs = sorted(LANGS.keys())
    for code, d in LANGS.items():
        out = {k: d.get(k, k) for k in en}
        with open(f"i18n/{code}.json", "w", encoding="utf-8") as f:
            json.dump(out, f, ensure_ascii=False, indent=1)
        missing = [k for k in en if k not in d]
        print(code, "ok", len(out), "fallback:", len(missing))

    av = ["en"] + sorted_langs
    with open("i18n/index.json", "w", encoding="utf-8") as f:
        json.dump(av, f)

if __name__ == "__main__":
    main()
