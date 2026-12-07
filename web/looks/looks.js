/* REDLINE Android looks - shared behaviour. Every look is the real UI, not a picture: readings move, tabs and sheets
   open, the overlay goes on and off, the language and the theme change the whole screen, chips, switches and sliders
   hold their state. Nothing here talks to a phone, so the numbers are a local simulation and every look says so. */
(function () {
  var L = {
    monitor: ['Monitor', 'المراقبة'],
    control: ['Control', 'التحكم'],
    overlay: ['Overlay', 'الطبقة العائمة'],
    overlayS: ['Overlay', 'الطبقة'],
    profiles: ['Profiles', 'الأنماط'],
    settings: ['Settings', 'الإعدادات'],
    cpu: ['CPU', 'المعالج'],
    ram: ['RAM', 'الذاكرة'],
    bat: ['Battery', 'البطارية'],
    temp: ['Temperature', 'الحرارة'],
    disk: ['Storage', 'التخزين'],
    net: ['Network', 'الشبكة'],
    live: ['live', 'مباشر'],
    alerts: ['Alerts', 'التنبيهات'],
    saver: ['Power saver', 'موفر الطاقة'],
    keep: ['Keep alive', 'الإبقاء يعمل'],
    limit: ['Temperature alert at', 'تنبيه الحرارة عند'],
    show: ['Show overlay', 'إظهار الطبقة'],
    readings: ['Readings shown', 'القراءات المعروضة'],
    size: ['Size', 'الحجم'],
    place: ['Position', 'الموضع'],
    opacity: ['Opacity', 'الشفافية'],
    corner: ['Top left', 'أعلى اليسار'],
    corner2: ['Top right', 'أعلى اليمين'],
    balanced: ['Balanced', 'متوازن'],
    perf: ['Performance', 'الأداء'],
    auto: ['Apply when a game starts', 'يُطبَّق عند بدء اللعبة'],
    language: ['Language', 'اللغة'],
    theme: ['Theme', 'المظهر'],
    light: ['Light', 'فاتح'],
    dark: ['Dark', 'داكن'],
    about: ['About', 'حول'],
    legal: ['Privacy · Terms', 'الخصوصية · الشروط'],
    top_apps: ['Heaviest apps', 'أكثر التطبيقات استهلاكًا'],
    game: ['Game', 'اللعبة'],
    system: ['System', 'النظام'],
    session: ['This session', 'هذه الجلسة'],
    on: ['On', 'مفعّلة'],
    off: ['Off', 'مطفأة'],
    close: ['Close', 'إغلاق'],
    hero: ['What your phone is doing', 'ما الذي يفعله هاتفك'],
    preview: ['Interactive preview. The readings are simulated, not read from a phone.', 'معاينة تفاعلية. القراءات محاكاة، وليست من هاتف.'],
  };
  var state = { lang: 'ar', theme: 'dark', view: 'monitor', overlay: false, size: 1, place: 0, opacity: .85,
    saver: false, keep: true, alerts: true, limit: 42, profile: 0,
    chips: { cpu: true, ram: true, bat: true, temp: false, net: false },
    d: { cpu: 34, ram: 62, bat: 78, temp: 36.4, disk: 61, down: 1.2, up: .3 } };
  function t(k) { var e = L[k]; return e ? e[state.lang === 'ar' ? 1 : 0] : k; }

  var hist = { cpu: [], ram: [], bat: [] };
  function push(k, v) { hist[k].push(v); if (hist[k].length > 40) hist[k].shift(); }
  for (var i = 0; i < 40; i++) { push('cpu', 30 + Math.random() * 12); push('ram', 58 + Math.random() * 8); push('bat', 78); }

  function tick() {
    var d = state.d;
    d.cpu = Math.max(3, Math.min(99, d.cpu + (Math.random() - .5) * 9));
    d.ram = Math.max(20, Math.min(96, d.ram + (Math.random() - .5) * 2.4));
    d.temp = Math.max(30, Math.min(55, d.temp + (Math.random() - .5) * .6));
    d.down = Math.max(0, d.down + (Math.random() - .5) * .5);
    d.up = Math.max(0, d.up + (Math.random() - .5) * .2);
    push('cpu', d.cpu); push('ram', d.ram); push('bat', d.bat);
    paint();
  }

  function spark(id, arr, max) {
    var c = document.getElementById(id);
    if (!c || !c.clientWidth) return;
    var w = c.width = c.clientWidth * 2, h = c.height = c.clientHeight * 2, x = c.getContext('2d');
    x.clearRect(0, 0, w, h);
    var g = x.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, '#ff8a1f'); g.addColorStop(1, '#ff3b30');
    x.strokeStyle = g; x.lineWidth = 3; x.beginPath();
    /* scale to the window the readings actually move in, so a 30-40% CPU line is a line and not a flat rule */
    var lo = Math.min.apply(null, arr), hi = Math.max.apply(null, arr);
    var span = Math.max(hi - lo, max * .12), bot = lo - span * .35;
    arr.forEach(function (v, i) {
      var px = (i / (arr.length - 1)) * w, py = h - ((v - bot) / (span * 1.35)) * (h - 8) - 4;
      i ? x.lineTo(px, py) : x.moveTo(px, py);
    });
    x.stroke();
  }

  function paint() {
    var d = state.d;
    function set(id, v) { var e = document.getElementById(id); if (e) e.textContent = v; }
    set('cpu', Math.round(d.cpu) + '%');
    set('ram', Math.round(d.ram) + '%');
    set('bat', Math.round(d.bat) + '%');
    set('temp', d.temp.toFixed(1) + '°');
    set('temp2', d.temp.toFixed(1) + '°');
    set('disk', Math.round(d.disk) + '%');
    set('down', d.down.toFixed(1) + ' MB/s');
    set('up', d.up.toFixed(1) + ' MB/s');
    [['cpuB', d.cpu], ['ramB', d.ram], ['batB', d.bat], ['diskB', d.disk]].forEach(function (p) {
      var e = document.getElementById(p[0]); if (e) e.style.width = p[1] + '%';
    });
    [['p1', d.cpu * .9], ['p2', d.cpu * .42], ['p3', d.cpu * .26]].forEach(function (p) {
      var e = document.getElementById(p[0]); if (e) e.style.width = Math.max(4, p[1]) + '%';
    });
    spark('cpuS', hist.cpu, 100); spark('cpuS2', hist.cpu, 100); spark('ramS', hist.ram, 100); spark('batS', hist.bat, 100);
    document.querySelectorAll('[data-ring]').forEach(function (e) {
      var k = e.dataset.ring, v = k === 'cpu' ? d.cpu : k === 'ram' ? d.ram : k === 'bat' ? d.bat : d.disk;
      e.style.setProperty('--v', v + '%');
    });
    var p = document.getElementById('float');
    if (p) {
      p.hidden = !state.overlay;
      p.style.transform = 'scale(' + state.size + ')';
      p.style.opacity = state.opacity;
      var items = [];
      if (state.chips.cpu) items.push('CPU ' + Math.round(d.cpu) + '%');
      if (state.chips.ram) items.push('RAM ' + Math.round(d.ram) + '%');
      if (state.chips.bat) items.push('BAT ' + Math.round(d.bat) + '%');
      if (state.chips.temp) items.push(d.temp.toFixed(0) + '°');
      if (state.chips.net) items.push(d.down.toFixed(1) + '↓');
      p.textContent = items.join('   ') || '—';
      p.style.left = state.place === 0 ? '12px' : 'auto';
      p.style.right = state.place === 1 ? '12px' : 'auto';
    }
    document.querySelectorAll('[data-sum]').forEach(function (e) {
      var k = e.dataset.sum, v;
      if (k === 'monitor') v = t('cpu') + ' ' + Math.round(d.cpu) + '% · ' + t('ram') + ' ' + Math.round(d.ram) + '%';
      else if (k === 'control') v = t('limit') + ' ' + state.limit + '°';
      else if (k === 'overlay') v = state.overlay ? t('on') : t('off');
      else if (k === 'profiles') v = t(state.profile === 0 ? 'balanced' : state.profile === 1 ? 'saver' : 'perf');
      else v = (state.lang === 'ar' ? 'العربية' : 'English') + ' · ' + t(state.theme === 'dark' ? 'dark' : 'light');
      e.textContent = v;
    });
  }

  function applyChrome() {
    var r = document.documentElement;
    r.lang = state.lang; r.dir = state.lang === 'ar' ? 'rtl' : 'ltr'; r.dataset.theme = state.theme;
    document.querySelectorAll('[data-t]').forEach(function (e) { e.textContent = t(e.dataset.t); });
    document.querySelectorAll('[data-lang-label]').forEach(function (e) { e.textContent = state.lang === 'ar' ? 'English' : 'العربية'; });
    document.querySelectorAll('[data-theme-label]').forEach(function (e) { e.textContent = state.theme === 'dark' ? t('light') : t('dark'); });
    paint();
  }

  function look() { return document.documentElement.dataset.look; }

  function go(view) {
    state.view = view;
    var l = look();
    if (l === '2') {
      var s = document.getElementById('s-' + view);
      if (s) s.scrollIntoView({ block: 'start', behavior: 'smooth' });
    } else if (l === '3') {
      document.querySelectorAll('.sheetview').forEach(function (v) { v.classList.toggle('on', v.id === 's-' + view); });
      var st = document.getElementById('sheettitle');
      if (st) st.textContent = t(view);
      document.getElementById('sheet').classList.add('on');
      document.getElementById('scrim').classList.add('on');
      requestAnimationFrame(function () { paint(); });
    } else {
      document.querySelectorAll('.view').forEach(function (v) { v.classList.toggle('on', v.id === 'v-' + view); });
      var m = document.querySelector('main'); if (m) m.scrollTop = 0;
    }
    document.querySelectorAll('[data-go]').forEach(function (b) { b.classList.toggle('on', b.dataset.go === view); });
  }

  function closeSheet() {
    var s = document.getElementById('sheet'), c = document.getElementById('scrim');
    if (s) s.classList.remove('on');
    if (c) c.classList.remove('on');
    document.querySelectorAll('[data-go]').forEach(function (b) { b.classList.remove('on'); });
  }

  function bind(root) {
    root.addEventListener('click', function (e) {
      var g = e.target.closest('[data-go]');
      if (g) { go(g.dataset.go); return; }
      if (e.target.closest('[data-sheetclose]') || e.target.id === 'scrim') { closeSheet(); return; }
      var sw = e.target.closest('[data-sw]');
      if (sw) {
        var k = sw.dataset.sw;
        state[k] = !state[k];
        document.querySelectorAll('[data-sw="' + k + '"]').forEach(function (x) { x.classList.toggle('on', state[k]); });
        paint(); return;
      }
      var chip = e.target.closest('[data-chip]');
      if (chip) {
        var ck = chip.dataset.chip;
        state.chips[ck] = !state.chips[ck];
        document.querySelectorAll('[data-chip="' + ck + '"]').forEach(function (x) { x.classList.toggle('on', state.chips[ck]); });
        paint(); return;
      }
      var seg = e.target.closest('[data-seg]');
      if (seg) {
        var bits = seg.dataset.seg.split(':'), v = isNaN(+bits[1]) ? bits[1] : +bits[1];
        state[bits[0]] = v;
        seg.parentElement.querySelectorAll('[data-seg]').forEach(function (b) { b.classList.toggle('on', b === seg); });
        paint(); return;
      }
      if (e.target.closest('[data-lang]')) { state.lang = state.lang === 'ar' ? 'en' : 'ar'; applyChrome(); return; }
      if (e.target.closest('[data-theme]')) { state.theme = state.theme === 'dark' ? 'light' : 'dark'; applyChrome(); return; }
    });
    root.addEventListener('input', function (e) {
      var s = e.target.closest('[data-range]');
      if (!s) return;
      state[s.dataset.range] = +s.value;
      var out = document.getElementById(s.dataset.range + 'v');
      if (out) out.textContent = s.dataset.range === 'size' ? s.value + '×'
        : s.dataset.range === 'opacity' ? Math.round(s.value * 100) + '%'
        : s.value + '°';
      paint();
    });
    window.addEventListener('resize', paint);
  }

  window.LOOK = {
    state: state, t: t, paint: paint, go: go, bind: bind, applyChrome: applyChrome, closeSheet: closeSheet,
    boot: function (n) {
      document.documentElement.dataset.look = String(n);
      bind(document);
      applyChrome();
      if (String(n) !== '3') go(state.view);
      var p = document.getElementById('previewnote');
      if (p) p.textContent = t('preview');
      setInterval(tick, 1200);
      if (String(n) === '2' && 'IntersectionObserver' in window) {
        var io = new IntersectionObserver(function (es) {
          es.forEach(function (en) {
            if (!en.isIntersecting) return;
            var id = en.target.id.replace('s-', '');
            document.querySelectorAll('.dash [data-go]').forEach(function (b) { b.classList.toggle('on', b.dataset.go === id); });
          });
        }, { rootMargin: '-96px 0px -55% 0px', threshold: 0 });
        document.querySelectorAll('.sec').forEach(function (s) { io.observe(s); });
      }
    },
  };
})();
