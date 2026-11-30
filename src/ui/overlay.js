let theme = null, scale = 1, last = null;
od.onTheme((m) => { theme = m.theme; scale = m.scale; if (last) OVR.draw(document.getElementById('o'), theme, last, 1); });
od.onSample((s) => { last = s; if (theme) OVR.draw(document.getElementById('o'), theme, s, 1); });
