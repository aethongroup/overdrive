package group.aethon.overdrive

import java.util.Locale

/** UI translations. English is the source (fallback); Arabic is hand-written;
 *  other languages are machine-translated and added in batches. Follows the system locale. */
object Tr {
    var lang: String = Locale.getDefault().language

    fun t(s: String): String = (MAPS[lang]?.get(s) ?: s)

    private val AR = mapOf(
        // titles and labels
        "Battery" to "البطارية", "Processor" to "المعالج", "Memory and storage" to "الذاكرة والتخزين",
        "Network" to "الشبكة", "Display" to "الشاشة", "Foreground app" to "التطبيق في المقدمة", "Permissions" to "الأذونات",
        "Level" to "المستوى", "Health" to "الصحة", "Temperature" to "الحرارة", "Power" to "الطاقة",
        "Current" to "التيار", "Voltage" to "الجهد", "Charging" to "الشحن", "Time to full" to "الوقت حتى الاكتمال",
        "Chip" to "الشريحة", "CPU cores" to "أنوية المعالج", "CPU load" to "حمل المعالج", "CPU clock" to "تردد المعالج",
        "Thermal state" to "الحالة الحرارية", "Thermal load" to "الحمل الحراري",
        "RAM used" to "الذاكرة المستخدمة", "Storage used" to "التخزين المستخدم",
        "Connection" to "الاتصال", "Link speed" to "سرعة الرابط", "Download" to "التنزيل", "Upload" to "الرفع",
        "Refresh rate" to "معدل التحديث", "Resolution" to "الدقة", "Front app" to "التطبيق الأمامي",
        "CHARGE" to "الشحن", "THERMAL LOAD / THROTTLE LIMIT" to "الحمل الحراري / حد الخنق", "RAM" to "الذاكرة", "STORAGE" to "التخزين",
        // buttons and overlay controls
        "Show overlay over other apps" to "إظهار التراكب فوق التطبيقات", "Hide overlay" to "إخفاء التراكب",
        "Overlay style: " to "نمط التراكب: ", "Overlay refresh: " to "تحديث التراكب: ",
        " s (longer saves battery)" to " ث (الأطول يوفر البطارية)",
        // dynamic values
        "Not reported" to "غير مُبلَّغ", "Hidden by Android" to "محجوب من أندرويد",
        "Yes" to "نعم", "No" to "لا", "Not charging" to "لا يشحن", "Calculating" to "جارٍ الحساب",
        "min" to "دقيقة", "of throttle limit" to "من حد الخنق", "of limit" to "من الحد",
        "None seen in the last minute" to "لا شيء في الدقيقة الأخيرة", "Needs usage access" to "يحتاج إذن الوصول للاستخدام",
        // permission rows (on / off)
        "Notifications allowed" to "الإشعارات مسموحة", "Allow notifications" to "السماح بالإشعارات",
        "Display over apps allowed" to "العرض فوق التطبيقات مسموح", "Allow display over apps" to "السماح بالعرض فوق التطبيقات",
        "Battery optimisation off" to "تحسين البطارية متوقف", "Keep alive: ignore battery limits" to "البقاء نشطًا: تجاهل حدود البطارية",
        "Usage access allowed (shows front app)" to "الوصول للاستخدام مسموح (يعرض التطبيق الأمامي)", "Allow usage access (shows front app)" to "السماح بالوصول للاستخدام (يعرض التطبيق الأمامي)",
        "Notification access allowed" to "الوصول للإشعارات مسموح", "Allow notification access" to "السماح بالوصول للإشعارات",
        "All files access allowed" to "الوصول لكل الملفات مسموح", "Allow all files access" to "السماح بالوصول لكل الملفات",
        "Photos, videos and audio allowed" to "الصور والفيديو والصوت مسموحة", "Allow photos, videos and audio" to "السماح بالصور والفيديو والصوت",
        "Camera allowed" to "الكاميرا مسموحة", "Allow camera" to "السماح بالكاميرا",
        "Microphone allowed" to "الميكروفون مسموح", "Allow microphone" to "السماح بالميكروفون",
        "Location allowed" to "الموقع مسموح", "Allow location" to "السماح بالموقع",
        "Contacts allowed" to "جهات الاتصال مسموحة", "Allow contacts" to "السماح بجهات الاتصال",
        "Calendar allowed" to "التقويم مسموح", "Allow calendar" to "السماح بالتقويم",
        "Phone state allowed" to "حالة الهاتف مسموحة", "Allow phone state" to "السماح بحالة الهاتف",
        "SMS allowed" to "الرسائل مسموحة", "Allow SMS" to "السماح بالرسائل",
        "Nearby Bluetooth allowed" to "بلوتوث القريب مسموح", "Allow nearby Bluetooth" to "السماح ببلوتوث القريب",
        "Nearby Wi-Fi allowed" to "واي فاي القريب مسموح", "Allow nearby Wi-Fi" to "السماح بواي فاي القريب",
        "Modify system settings allowed" to "تعديل إعدادات النظام مسموح", "Allow modify system settings" to "السماح بتعديل إعدادات النظام",
        "Do Not Disturb access allowed" to "الوصول لعدم الإزعاج مسموح", "Allow Do Not Disturb access" to "السماح بالوصول لعدم الإزعاج",
        "Exact alarms allowed" to "التنبيهات الدقيقة مسموحة", "Allow exact alarms" to "السماح بالتنبيهات الدقيقة",
        "Install unknown apps allowed" to "تثبيت التطبيقات المجهولة مسموح", "Allow install unknown apps" to "السماح بتثبيت التطبيقات المجهولة",
        "Default home app: REDLINE" to "تطبيق الشاشة الرئيسية: REDLINE", "Set as default home app" to "تعيين كشاشة رئيسية افتراضية",
        // toasts
        "Notifications are already allowed" to "الإشعارات مسموحة بالفعل",
        "Android will not ask again. Open Settings, then Notifications, and turn them on." to "لن يسأل أندرويد مجددًا. افتح الإعدادات ثم الإشعارات وفعّلها.",
        "Android will not ask again. Open Settings, then Permissions, and turn it on." to "لن يسأل أندرويد مجددًا. افتح الإعدادات ثم الأذونات وفعّله.",
        "Allowed" to "مسموح",
        "Not allowed. Tap the button again to retry, or open Settings." to "غير مسموح. اضغط الزر مجددًا للمحاولة أو افتح الإعدادات.",
        "Notifications are off. The overlay still runs, but its Turn off button is hidden. Tap the button again to retry." to "الإشعارات متوقفة. التراكب يعمل، لكن زر الإيقاف مخفي. اضغط الزر مجددًا للمحاولة.",
        "Display over other apps is already allowed" to "العرض فوق التطبيقات مسموح بالفعل",
        "Turn on 'Allow display over other apps' for REDLINE, then come back" to "فعّل 'السماح بالعرض فوق التطبيقات' لـ REDLINE ثم عد",
        "Battery optimisation is already off for REDLINE" to "تحسين البطارية متوقف بالفعل لـ REDLINE",
        "Usage access is already allowed" to "الوصول للاستخدام مسموح بالفعل",
        "Find REDLINE in the list and turn on 'Permit usage access'" to "ابحث عن REDLINE في القائمة وفعّل 'السماح بالوصول للاستخدام'",
        "Find REDLINE in the list and turn it on, then come back" to "ابحث عن REDLINE في القائمة وفعّله ثم عد",
        "Open Settings and look for REDLINE" to "افتح الإعدادات وابحث عن REDLINE",
        "REDLINE is already the home app" to "REDLINE هو تطبيق الشاشة الرئيسية بالفعل",
        "This is already on." to "هذا مفعّل بالفعل.",
        // note
        "Android hides CPU load, per-core clocks and GPU data from apps on most phones, so those say Hidden by Android. Nothing here is estimated. Link speed is the figure the network reports, not a speed test. Storage readings need no permission. FPS of other apps is not available on Android." to "يخفي أندرويد حمل المعالج وترددات الأنوية وبيانات كرت الشاشة عن التطبيقات على معظم الهواتف، لذا تظهر كـ محجوب من أندرويد. لا شيء هنا مقدَّر. سرعة الرابط هي الرقم الذي تبلّغ عنه الشبكة وليست اختبار سرعة. قراءات التخزين لا تحتاج إذنًا. FPS للتطبيقات الأخرى غير متاح على أندرويد.",
        // sampler values
        "Cold" to "بارد", "Dead" to "تالف", "Emergency" to "طوارئ", "Good" to "جيد", "Normal" to "طبيعي",
        "Offline" to "غير متصل", "Over voltage" to "جهد زائد", "Overheating" to "سخونة زائدة", "Shutdown" to "إيقاف",
        "Connected" to "متصل", "Ethernet" to "إيثرنت", "Mobile data" to "بيانات الهاتف", "Wi-Fi" to "واي فاي",
        "Critical" to "حرج", "Light throttling" to "خنق خفيف", "Moderate throttling" to "خنق متوسط", "Severe throttling" to "خنق شديد",
        // overlay service
        "REDLINE overlay" to "تراكب REDLINE", "REDLINE overlay is on" to "تراكب REDLINE يعمل",
        "Open the app to turn it off" to "افتح التطبيق لإيقافه", "Turn off" to "إيقاف"
    )

    private val MAPS = mapOf("ar" to AR)
}

fun tr(s: String): String = Tr.t(s)
