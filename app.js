'use strict';
/* "הכסף שלי": האפליקציה בטלפון. מדברת עם הטבלה בגוגל של המשתמשת. */
(function () {
  const EXPENSE = 'הוצאה';
  const INCOME = 'הכנסה';
  const TOTAL = 'סה"כ';
  const LS_CFG = 'money.cfg';
  const LS_CACHE = 'money.cache';
  const LS_DEMO = 'money.demo';

  const EMOJI = {
    'אוכל': '🍔', 'בגדים': '👕', 'קניות באינטרנט': '📦', 'תחבורה': '🚌', 'בילויים': '🎉',
    'טלפון ומנויים': '📱', 'אחר': '🔹', 'לא מסווג': '❔', 'משכורת': '💰', 'הכנסה אחרת': '💵',
  };
  const MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
  const DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];

  const $view = document.getElementById('view');
  const $dlg = document.getElementById('dlg');
  const $toast = document.getElementById('toast');

  let cfg = loadCfg();
  let data = cfg ? loadCache() : null;
  let tab = 'add';
  let month = monthOf(todayStr());
  let form = freshForm();
  let busy = false;

  // ------------------------------------------------------------------
  //  כלים קטנים
  // ------------------------------------------------------------------

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pad(n) { return n < 10 ? '0' + n : String(n); }
  function todayStr(daysAgo) {
    const d = new Date();
    if (daysAgo) d.setDate(d.getDate() - daysAgo);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function monthOf(day) { return String(day).slice(0, 7); }
  function shiftMonth(key, delta) {
    let y = Number(key.slice(0, 4));
    let m = Number(key.slice(5, 7)) + delta;
    while (m < 1) { m += 12; y--; }
    while (m > 12) { m -= 12; y++; }
    return y + '-' + pad(m);
  }
  function monthLabel(key) { return MONTHS[Number(key.slice(5, 7)) - 1] + ' ' + key.slice(0, 4); }
  function dayLabel(day) {
    if (day === todayStr()) return 'היום';
    if (day === todayStr(1)) return 'אתמול';
    const p = day.split('-').map(Number);
    const d = new Date(p[0], p[1] - 1, p[2]);
    return 'יום ' + DAYS[d.getDay()] + ', ' + p[2] + '/' + p[1];
  }
  function fmt(n) {
    const r = Math.round(Number(n) || 0);
    return (r < 0 ? '-' : '') + String(Math.abs(r)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  function emoji(cat) { return EMOJI[cat] || '•'; }
  function parseAmount(s) {
    const t = String(s || '').replace(/[^\d.,]/g, '').replace(/,(?=\d{3}(?!\d))/g, '').replace(',', '.');
    const v = Number(t);
    return isFinite(v) ? Math.round(v * 100) / 100 : 0;
  }
  function sum(list) { return list.reduce(function (s, t) { return s + Number(t.amount); }, 0); }
  function sumByCat(list) {
    const o = {};
    list.forEach(function (t) { o[t.cat] = (o[t.cat] || 0) + Number(t.amount); });
    return o;
  }
  function isExp(t) { return t.type === EXPENSE; }
  function isInc(t) { return t.type === INCOME; }
  function txsOf(key) { return data.txs.filter(function (t) { return monthOf(t.date) === key; }); }
  function pct(a, b) { return b > 0 ? Math.round(a / b * 100) : 0; }

  function toast(msg, isError) {
    $toast.textContent = msg;
    $toast.className = 'toast show' + (isError ? ' error' : '');
    clearTimeout(toast.t);
    toast.t = setTimeout(function () { $toast.className = 'toast'; }, isError ? 5000 : 2800);
  }

  // ------------------------------------------------------------------
  //  חיבור: הקישור האישי, שמירה מקומית ושרת
  // ------------------------------------------------------------------

  function parseLink(text) {
    const s = String(text || '').trim();
    const i = s.indexOf('#');
    const params = new URLSearchParams(i >= 0 ? s.slice(i + 1) : s);
    const api = params.get('api');
    const k = params.get('k');
    if (api === 'demo') return { api: 'demo', k: 'demo' };
    if (api && k && /^https:\/\/script\.google\.com\/(a\/[^/]+\/)?macros\/s\/[\w-]+\/exec$/.test(api)) return { api: api, k: k };
    return null;
  }

  function loadCfg() {
    const fromUrl = parseLink(location.hash);
    if (fromUrl) {
      localStorage.setItem(LS_CFG, JSON.stringify(fromUrl));
      return fromUrl;
    }
    try { return JSON.parse(localStorage.getItem(LS_CFG)); } catch (e) { return null; }
  }

  function loadCache() {
    try { return JSON.parse(localStorage.getItem(LS_CACHE)); } catch (e) { return null; }
  }
  function saveCache() { localStorage.setItem(LS_CACHE, JSON.stringify(data)); }

  async function api(action, payload) {
    if (cfg.api === 'demo') return demoApi(action, payload || {});
    const ctrl = new AbortController();
    const timer = setTimeout(function () { ctrl.abort(); }, 25000);
    try {
      const res = await fetch(cfg.api, {
        method: 'POST',
        body: JSON.stringify(Object.assign({ action: action, k: cfg.k }, payload || {})),
        signal: ctrl.signal,
        redirect: 'follow',
      });
      const j = await res.json();
      if (!j.ok) throw new Error(j.error || 'שגיאה');
      return j;
    } finally {
      clearTimeout(timer);
    }
  }

  function errorText(e) {
    if (e && e.message === 'auth') return 'הקישור האישי לא תקין או שהוחלף. צריך לחבר מחדש.';
    if (e && e.message && /[֐-׿]/.test(e.message)) return e.message;
    return 'אין חיבור לשרת. בדקי שיש אינטרנט ונסי שוב.';
  }

  async function refresh(showToast) {
    try {
      const s = await api('state');
      data = { categories: s.categories, incomeCategories: s.incomeCategories, payments: s.payments, goals: s.goals || {}, txs: s.txs || [] };
      saveCache();
      render();
      if (showToast) toast('עודכן ✓');
    } catch (e) {
      toast(errorText(e), true);
      if (e && e.message === 'auth') disconnect();
      else if (!data) render();
    }
  }

  function disconnect() {
    localStorage.removeItem(LS_CFG);
    localStorage.removeItem(LS_CACHE);
    cfg = null;
    data = null;
    render();
  }

  // ------------------------------------------------------------------
  //  מצב הדגמה: נתונים מומצאים שנשמרים רק בדפדפן, בלי גוגל
  // ------------------------------------------------------------------

  function demoStore() {
    let s = null;
    try { s = JSON.parse(localStorage.getItem(LS_DEMO)); } catch (e) { s = null; }
    if (s) return s;
    const t = function (ago, type, amount, desc, cat, pay) {
      return { id: Math.random().toString(36).slice(2, 10), date: todayStr(ago), type: type, amount: amount, desc: desc, cat: cat, pay: pay };
    };
    s = {
      categories: ['אוכל', 'בגדים', 'קניות באינטרנט', 'תחבורה', 'בילויים', 'טלפון ומנויים', 'אחר'],
      incomeCategories: ['משכורת', 'הכנסה אחרת'],
      payments: ['אשראי', 'ביט', 'מזומן', 'אחר'],
      goals: { 'אוכל': 800, 'סה"כ': 3000 },
      txs: [
        t(0, EXPENSE, 85, 'וולט', 'אוכל', 'אשראי'), t(1, EXPENSE, 400, 'אוזניות', 'קניות באינטרנט', 'ביט'),
        t(3, EXPENSE, 230, 'שיין', 'בגדים', 'אשראי'), t(5, EXPENSE, 62, 'פיצה', 'אוכל', 'אשראי'),
        t(9, EXPENSE, 50, 'רב קו', 'תחבורה', 'אשראי'), t(12, INCOME, 5000, 'משכורת', 'משכורת', ''),
        t(33, EXPENSE, 120, 'סושי', 'אוכל', 'אשראי'), t(36, EXPENSE, 180, 'זארה', 'בגדים', 'אשראי'),
        t(40, INCOME, 5000, 'משכורת', 'משכורת', ''),
      ],
    };
    localStorage.setItem(LS_DEMO, JSON.stringify(s));
    return s;
  }

  function demoApi(action, p) {
    const s = demoStore();
    const done = function (out) {
      localStorage.setItem(LS_DEMO, JSON.stringify(s));
      return new Promise(function (r) { setTimeout(function () { r(Object.assign({ ok: true }, out)); }, 250); });
    };
    if (action === 'state') return done(JSON.parse(JSON.stringify(s)));
    if (action === 'add') {
      const tx = Object.assign({ id: Math.random().toString(36).slice(2, 10) }, p.tx);
      s.txs.push(tx);
      return done({ tx: tx });
    }
    if (action === 'update') {
      const tx = s.txs.find(function (t) { return t.id === p.id; });
      Object.assign(tx, p.tx);
      return done({ tx: tx });
    }
    if (action === 'remove') {
      s.txs = s.txs.filter(function (t) { return t.id !== p.id; });
      return done({});
    }
    if (action === 'setGoals') {
      Object.keys(p.goals).forEach(function (k) {
        if (Number(p.goals[k]) > 0) s.goals[k] = Number(p.goals[k]); else delete s.goals[k];
      });
      return done({ goals: s.goals });
    }
    return Promise.reject(new Error('unknown'));
  }

  // ------------------------------------------------------------------
  //  מסכים
  // ------------------------------------------------------------------

  function freshForm() {
    return { type: EXPENSE, amount: '', cat: '', desc: '', pay: 'אשראי', date: todayStr() };
  }

  function chip(act, value, on, label) {
    return '<button type="button" class="chip" data-act="' + act + '" data-v="' + esc(value) + '" aria-pressed="' + on + '">' + esc(label) + '</button>';
  }

  function bar(value, max, cls) {
    const w = max > 0 ? Math.min(100, value / max * 100) : 0;
    return '<div class="bar" aria-hidden="true"><i class="' + (cls || '') + '" data-w="' + w.toFixed(1) + '"></i></div>';
  }

  function canSave() { return parseAmount(form.amount) > 0 && !!form.cat; }

  function demoNote() {
    return cfg && cfg.api === 'demo'
      ? '<p class="card muted">🧪 מצב הדגמה: הנתונים מומצאים ונשמרים רק בדפדפן הזה.</p>' : '';
  }

  function viewSetup() {
    return '<section class="card">' +
      '<h2>ברוכה הבאה 👋</h2>' +
      '<p>כדי להתחבר, פתחי את <strong>הקישור האישי</strong> שקיבלת במייל.</p>' +
      '<p class="muted">אם פתחת את האפליקציה ממסך הבית והיא עדיין לא מחוברת, העתיקי את הקישור מהמייל והדביקי אותו כאן:</p>' +
      '<label class="label" for="link">הקישור האישי</label>' +
      '<input id="link" class="field" dir="ltr" autocomplete="off" placeholder="https://...">' +
      '<button class="btn" data-act="connect">חיבור</button>' +
      '<button class="btn secondary" data-act="demo">לנסות במצב הדגמה</button>' +
      '</section>';
  }

  function viewLoading() {
    return '<p class="card center muted">טוען…</p>';
  }

  function viewAdd() {
    const cats = form.type === EXPENSE ? data.categories : data.incomeCategories;
    const otherDate = form.date !== todayStr() && form.date !== todayStr(1);
    let h = demoNote() + '<section class="card">' +
      '<div class="seg" role="group" aria-label="סוג">' +
      '<button type="button" data-act="type" data-v="' + EXPENSE + '" aria-pressed="' + (form.type === EXPENSE) + '">הוצאה</button>' +
      '<button type="button" data-act="type" data-v="' + INCOME + '" aria-pressed="' + (form.type === INCOME) + '">הכנסה</button>' +
      '</div>' +
      '<label class="amount"><input id="amount" inputmode="decimal" autocomplete="off" placeholder="0" aria-label="סכום בשקלים" value="' + esc(form.amount) + '"><span aria-hidden="true">₪</span></label>' +
      '<span class="label" id="cat-l">קטגוריה</span>' +
      '<div class="chips" role="group" aria-labelledby="cat-l">' +
      cats.map(function (c) { return chip('cat', c, form.cat === c, emoji(c) + ' ' + c); }).join('') +
      '</div>' +
      '<label class="label" for="desc">על מה? (לא חובה)</label>' +
      '<input id="desc" class="field" autocomplete="off" maxlength="100" value="' + esc(form.desc) + '" placeholder="' +
      (form.type === EXPENSE ? 'למשל: וולט, אוזניות' : 'למשל: משכורת נובמבר') + '">';
    if (form.type === EXPENSE) {
      h += '<span class="label" id="pay-l">איך שילמת?</span><div class="chips" role="group" aria-labelledby="pay-l">' +
        data.payments.map(function (p) { return chip('pay', p, form.pay === p, p); }).join('') + '</div>';
    }
    h += '<span class="label" id="date-l">מתי?</span><div class="chips" role="group" aria-labelledby="date-l">' +
      chip('date', todayStr(), form.date === todayStr(), 'היום') +
      chip('date', todayStr(1), form.date === todayStr(1), 'אתמול') +
      '<input type="date" id="date" class="field chip-date' + (otherDate ? ' on' : '') + '" value="' + esc(form.date) + '" max="' + todayStr() + '" aria-label="תאריך אחר">' +
      '</div>' +
      '<button type="button" class="btn" data-act="save"' + (canSave() ? '' : ' disabled') + '>שמירה</button>' +
      '</section>' + miniStatus();
    return h;
  }

  function miniStatus() {
    const key = monthOf(todayStr());
    const cur = txsOf(key);
    const exp = sum(cur.filter(isExp));
    const inc = sum(cur.filter(isInc));
    let h = '<section class="card"><h2>' + esc(monthLabel(key)) + ' עד עכשיו</h2>' +
      '<div class="stats">' +
      '<div class="stat"><div class="v income">' + fmt(inc) + '</div><div class="l">נכנס ₪</div></div>' +
      '<div class="stat"><div class="v expense">' + fmt(exp) + '</div><div class="l">יצא ₪</div></div>' +
      '<div class="stat"><div class="v">' + fmt(inc - exp) + '</div><div class="l">נשאר ₪</div></div>' +
      '</div>';
    const goal = form.type === EXPENSE && form.cat ? data.goals[form.cat] : 0;
    if (goal) {
      const spent = sum(cur.filter(function (t) { return isExp(t) && t.cat === form.cat; }));
      h += goalRow(form.cat, spent, goal);
    }
    return h + '</section>';
  }

  function goalRow(cat, spent, goal) {
    const p = pct(spent, goal);
    const cls = p >= 100 ? 'over' : p >= 80 ? 'warn' : '';
    const label = cat === TOTAL ? 'כל ההוצאות' : emoji(cat) + ' ' + cat;
    return '<div class="bar-row"><div class="head"><span>' + esc(label) + '</span><span>' + fmt(spent) + ' / ' + fmt(goal) + ' ₪ (' + p + '%)</span></div>' +
      bar(spent, goal, cls) + '</div>';
  }

  function monthNav() {
    const isCurrent = month >= monthOf(todayStr());
    return '<div class="month-nav">' +
      '<button type="button" class="icon-btn" data-act="month" data-v="-1" aria-label="החודש הקודם">→</button>' +
      '<strong>' + esc(monthLabel(month)) + '</strong>' +
      '<button type="button" class="icon-btn" data-act="month" data-v="1" aria-label="החודש הבא"' + (isCurrent ? ' disabled' : '') + '>←</button>' +
      '</div>';
  }

  function viewSummary() {
    const key = month;
    const prevKey = shiftMonth(key, -1);
    const cur = txsOf(key);
    const prev = txsOf(prevKey);
    const curExp = cur.filter(isExp);
    const exp = sum(curExp);
    const inc = sum(cur.filter(isInc));
    const prevExp = sum(prev.filter(isExp));
    const byCat = sumByCat(curExp);
    const prevByCat = sumByCat(prev.filter(isExp));
    const isCurrent = key === monthOf(todayStr());

    let h = demoNote() + monthNav();
    if (!cur.length) return h + '<p class="card center muted">לא נרשם כלום בחודש הזה.</p>';

    h += '<section class="card"><div class="stats">' +
      '<div class="stat"><div class="v income">' + fmt(inc) + '</div><div class="l">נכנס ₪</div></div>' +
      '<div class="stat"><div class="v expense">' + fmt(exp) + '</div><div class="l">יצא ₪</div></div>' +
      '<div class="stat"><div class="v">' + fmt(inc - exp) + '</div><div class="l">נשאר ₪</div></div>' +
      '</div>';
    if (prevExp) {
      h += '<p class="muted center">' + (isCurrent
        ? 'בכל ' + esc(monthLabel(prevKey)) + ' יצאו ' + fmt(prevExp) + ' ₪'
        : deltaText(exp, prevExp, 'מ' + MONTHS[Number(prevKey.slice(5, 7)) - 1])) + '</p>';
    }
    h += '</section>';

    const cats = Object.keys(byCat).sort(function (a, b) { return byCat[b] - byCat[a]; });
    if (cats.length) {
      const max = byCat[cats[0]];
      h += '<section class="card"><h2>לאן הלך הכסף</h2>' + cats.map(function (c) {
        const d = !isCurrent && prevByCat[c] ? '<div class="delta">' + deltaText(byCat[c], prevByCat[c], 'מהחודש הקודם') + '</div>' : '';
        return '<div class="bar-row"><div class="head"><span>' + emoji(c) + ' ' + esc(c) + '</span><span>' + fmt(byCat[c]) + ' ₪</span></div>' +
          bar(byCat[c], max) + d + '</div>';
      }).join('') + '</section>';
    }

    const goalNames = Object.keys(data.goals).filter(function (g) { return data.goals[g] > 0; });
    if (goalNames.length) {
      let met = 0;
      const rows = goalNames.map(function (g) {
        const spent = g === TOTAL ? exp : (byCat[g] || 0);
        if (spent <= data.goals[g]) met++;
        return goalRow(g, spent, data.goals[g]);
      }).join('');
      h += '<section class="card"><h2>🎯 יעדים</h2>' + rows +
        (!isCurrent ? '<p class="muted">עמדת ב-' + met + ' מתוך ' + goalNames.length + ' יעדים' + (met === goalNames.length ? ' 👏' : '') + '</p>' : '') +
        '</section>';
    }

    const top = curExp.slice().sort(function (a, b) { return b.amount - a.amount; }).slice(0, 3);
    if (top.length) {
      h += '<section class="card"><h2>ההוצאות הכי גדולות</h2>' + top.map(function (t) {
        return '<div class="bar-row"><div class="head"><span>' + emoji(t.cat) + ' ' + esc(t.desc || t.cat) + '</span><span>' + fmt(t.amount) + ' ₪</span></div></div>';
      }).join('') + '</section>';
    }
    return h;
  }

  function deltaText(v, p, suffix) {
    const d = Math.round((v - p) / p * 100);
    if (d === 0) return 'כמו ' + suffix.replace(/^מ/, 'ב');
    return (d > 0 ? '↑ ' + d + '% יותר ' : '↓ ' + (-d) + '% פחות ') + suffix;
  }

  function viewHistory() {
    const list = txsOf(month).slice().sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
    let h = demoNote() + monthNav();
    if (!list.length) return h + '<p class="card center muted">לא נרשם כלום בחודש הזה.</p>';
    h += '<p class="muted center">👆 לחצי על רישום כדי לערוך או למחוק</p>';
    let lastDay = '';
    list.forEach(function (t) {
      if (t.date !== lastDay) {
        h += '<div class="day">' + esc(dayLabel(t.date)) + '</div>';
        lastDay = t.date;
      }
      const cls = isExp(t) ? 'expense' : 'income';
      h += '<button type="button" class="tx" data-act="edit" data-v="' + esc(t.id) + '">' +
        '<span class="e" aria-hidden="true">' + emoji(t.cat) + '</span>' +
        '<span class="main"><div>' + esc(t.desc || t.cat) + '</div><div class="muted">' + esc(t.cat) + (t.pay ? ' · ' + esc(t.pay) : '') + '</div></span>' +
        '<span class="amt ' + cls + '">' + (isExp(t) ? '-' : '+') + fmt(t.amount) + ' ₪</span></button>';
    });
    return h;
  }

  function viewGoals() {
    const key = monthOf(todayStr());
    const exp = txsOf(key).filter(isExp);
    const byCat = sumByCat(exp);
    const names = [TOTAL].concat(data.categories);
    let h = demoNote() + '<section class="card"><h2>יעד חודשי לכל קטגוריה</h2>' +
      '<p class="muted">כמה מקסימום רוצים להוציא בחודש. משאירים ריק אם אין יעד.</p>';
    names.forEach(function (c, i) {
      const spent = c === TOTAL ? sum(exp) : (byCat[c] || 0);
      const label = c === TOTAL ? '💸 כל ההוצאות' : emoji(c) + ' ' + c;
      h += '<div class="goal-row"><label for="g' + i + '">' + esc(label) + '<div class="muted">החודש: ' + fmt(spent) + ' ₪</div></label>' +
        '<input id="g' + i + '" class="field" inputmode="numeric" data-goal="' + esc(c) + '" placeholder="ללא" value="' + (data.goals[c] ? data.goals[c] : '') + '"></div>';
    });
    h += '<button type="button" class="btn" data-act="saveGoals">שמירת היעדים</button></section>';
    h += '<section class="card"><h2>הגדרות</h2>' +
      '<p class="muted">' + (cfg.api === 'demo' ? 'מצב הדגמה (בלי גוגל).' : 'מחובר לטבלה שלך בגוגל.') + '</p>' +
      '<button type="button" class="btn secondary" data-act="disconnect">' + (cfg.api === 'demo' ? 'יציאה ממצב הדגמה' : 'ניתוק מהמכשיר הזה') + '</button></section>';
    return h;
  }

  // ------------------------------------------------------------------
  //  ציור המסך
  // ------------------------------------------------------------------

  function render() {
    const active = document.activeElement;
    const focusKey = active && active.closest && active.closest('#view') ? (active.id || (active.dataset.act + '|' + active.dataset.v)) : null;

    document.querySelector('.tabs').classList.toggle('hidden', !cfg || !data);
    document.querySelectorAll('.tab').forEach(function (b) {
      if (b.dataset.tab === tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });

    let html;
    if (!cfg) html = viewSetup();
    else if (!data) html = viewLoading();
    else if (tab === 'summary') html = viewSummary();
    else if (tab === 'history') html = viewHistory();
    else if (tab === 'goals') html = viewGoals();
    else html = viewAdd();
    $view.innerHTML = html;

    $view.querySelectorAll('.bar i[data-w]').forEach(function (el) { el.style.width = el.dataset.w + '%'; });

    if (focusKey) {
      const parts = focusKey.split('|');
      const el = parts.length === 2
        ? $view.querySelector('[data-act="' + parts[0] + '"][data-v="' + CSS.escape(parts[1]) + '"]')
        : document.getElementById(focusKey);
      if (el) el.focus();
    }
  }

  function updateSaveButton() {
    const b = $view.querySelector('[data-act="save"]');
    if (b && !busy) b.disabled = !canSave();
  }

  // ------------------------------------------------------------------
  //  פעולות
  // ------------------------------------------------------------------

  function goalNote(tx) {
    if (!isExp(tx)) return '';
    const goal = data.goals[tx.cat];
    if (!goal) return '';
    const spent = sum(txsOf(monthOf(tx.date)).filter(function (t) { return isExp(t) && t.cat === tx.cat; }));
    const p = pct(spent, goal);
    if (p > 100) return ' · 🚨 עברת את היעד';
    if (p >= 80) return ' · ⚠️ ' + p + '% מהיעד';
    return '';
  }

  async function save(btn) {
    if (!canSave() || busy) return;
    busy = true;
    btn.disabled = true;
    btn.textContent = 'שומר…';
    const tx = {
      type: form.type, amount: parseAmount(form.amount), cat: form.cat, desc: form.desc.trim(),
      pay: form.type === EXPENSE ? form.pay : '', date: form.date,
    };
    try {
      const r = await api('add', { tx: tx });
      data.txs.push(r.tx);
      saveCache();
      form = freshForm();
      busy = false;
      render();
      window.scrollTo(0, 0);
      toast('✓ נשמר: ' + fmt(r.tx.amount) + ' ₪ · ' + r.tx.cat + goalNote(r.tx));
    } catch (e) {
      busy = false;
      btn.textContent = 'שמירה';
      btn.disabled = !canSave();
      toast('לא נשמר. ' + errorText(e), true);
    }
  }

  async function saveGoals(btn) {
    if (busy) return;
    const goals = {};
    $view.querySelectorAll('[data-goal]').forEach(function (inp) {
      goals[inp.dataset.goal] = parseAmount(inp.value) || 0;
    });
    busy = true;
    btn.disabled = true;
    try {
      const r = await api('setGoals', { goals: goals });
      data.goals = r.goals;
      saveCache();
      busy = false;
      render();
      toast('✓ היעדים נשמרו');
    } catch (e) {
      busy = false;
      btn.disabled = false;
      toast(errorText(e), true);
    }
  }

  function openEdit(id) {
    const t = data.txs.find(function (x) { return x.id === id; });
    if (!t) return;
    const cats = isExp(t) ? data.categories : data.incomeCategories;
    const opts = function (list, cur) {
      if (cur && list.indexOf(cur) < 0) list = list.concat([cur]);
      return list.map(function (c) { return '<option' + (c === cur ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('');
    };
    $dlg.innerHTML = '<form method="dialog" id="editForm">' +
      '<h2>עריכת ' + (isExp(t) ? 'הוצאה' : 'הכנסה') + '</h2>' +
      '<label class="label" for="e-amount">סכום (₪)</label><input id="e-amount" class="field" inputmode="decimal" value="' + esc(t.amount) + '">' +
      '<label class="label" for="e-cat">קטגוריה</label><select id="e-cat" class="field">' + opts(cats, t.cat) + '</select>' +
      '<label class="label" for="e-desc">על מה?</label><input id="e-desc" class="field" maxlength="100" value="' + esc(t.desc) + '">' +
      (isExp(t) ? '<label class="label" for="e-pay">איך שילמת?</label><select id="e-pay" class="field">' + opts(data.payments, t.pay) + '</select>' : '') +
      '<label class="label" for="e-date">תאריך</label><input id="e-date" type="date" class="field" value="' + esc(t.date) + '" max="' + todayStr() + '">' +
      '<button type="button" class="btn" data-dlg="save" data-id="' + esc(t.id) + '">שמירה</button>' +
      '<button type="button" class="btn danger" data-dlg="remove" data-id="' + esc(t.id) + '">מחיקה</button>' +
      '<button type="button" class="btn secondary" data-dlg="close">ביטול</button>' +
      '</form>';
    $dlg.showModal();
  }

  async function dialogAction(btn) {
    const act = btn.dataset.dlg;
    if (act === 'close') { $dlg.close(); return; }
    if (busy) return;
    const id = btn.dataset.id;
    if (act === 'remove' && !btn.dataset.sure) {
      btn.dataset.sure = '1';
      btn.textContent = 'בטוח? לחצי שוב כדי למחוק';
      return;
    }
    busy = true;
    btn.disabled = true;
    try {
      if (act === 'remove') {
        await api('remove', { id: id });
        data.txs = data.txs.filter(function (t) { return t.id !== id; });
        toast('🗑️ נמחק');
      } else {
        const amount = parseAmount(document.getElementById('e-amount').value);
        if (!(amount > 0)) throw new Error('צריך סכום גדול מ-0');
        const payEl = document.getElementById('e-pay');
        const patch = {
          amount: amount,
          cat: document.getElementById('e-cat').value,
          desc: document.getElementById('e-desc').value.trim(),
          date: document.getElementById('e-date').value || todayStr(),
        };
        if (payEl) patch.pay = payEl.value;
        const r = await api('update', { id: id, tx: patch });
        data.txs = data.txs.map(function (t) { return t.id === id ? r.tx : t; });
        toast('✓ עודכן');
      }
      saveCache();
      busy = false;
      $dlg.close();
      render();
    } catch (e) {
      busy = false;
      btn.disabled = false;
      toast(errorText(e), true);
    }
  }

  // ------------------------------------------------------------------
  //  אירועים
  // ------------------------------------------------------------------

  $view.addEventListener('click', function (ev) {
    const b = ev.target.closest('[data-act]');
    if (!b || b.disabled) return;
    const act = b.dataset.act;
    const v = b.dataset.v;
    if (act === 'type') { form.type = v; form.cat = ''; render(); }
    else if (act === 'cat') { form.cat = v; render(); }
    else if (act === 'pay') { form.pay = v; render(); }
    else if (act === 'date') { form.date = v; render(); }
    else if (act === 'save') save(b);
    else if (act === 'month') { month = shiftMonth(month, Number(v)); render(); }
    else if (act === 'edit') openEdit(v);
    else if (act === 'saveGoals') saveGoals(b);
    else if (act === 'disconnect') { disconnect(); toast('נותק'); }
    else if (act === 'demo') { cfg = { api: 'demo', k: 'demo' }; localStorage.setItem(LS_CFG, JSON.stringify(cfg)); refresh(false); }
    else if (act === 'connect') {
      const c = parseLink(document.getElementById('link').value);
      if (!c) { toast('הקישור לא נראה נכון. העתיקי אותו שוב מהמייל, במלואו.', true); return; }
      cfg = c;
      localStorage.setItem(LS_CFG, JSON.stringify(cfg));
      render();
      refresh(false);
    }
  });

  $view.addEventListener('input', function (ev) {
    const el = ev.target;
    if (el.id === 'amount') { form.amount = el.value; updateSaveButton(); }
    else if (el.id === 'desc') form.desc = el.value;
  });

  $view.addEventListener('change', function (ev) {
    if (ev.target.id === 'date' && ev.target.value) {
      form.date = ev.target.value > todayStr() ? todayStr() : ev.target.value;
      render();
    }
  });

  $view.addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter' && (ev.target.id === 'amount' || ev.target.id === 'desc')) {
      ev.preventDefault();
      const b = $view.querySelector('[data-act="save"]');
      if (b && !b.disabled) save(b);
    }
  });

  $dlg.addEventListener('click', function (ev) {
    const b = ev.target.closest('[data-dlg]');
    if (b && !b.disabled) dialogAction(b);
  });

  document.querySelectorAll('.tab').forEach(function (b) {
    b.addEventListener('click', function () {
      tab = b.dataset.tab;
      if (tab !== 'add') month = monthOf(todayStr());
      render();
      window.scrollTo(0, 0);
    });
  });

  document.getElementById('refresh').addEventListener('click', function () {
    if (cfg) refresh(true);
  });

  // אם פותחים את הקישור האישי כשהאפליקציה כבר פתוחה בלשונית
  window.addEventListener('hashchange', function () {
    const c = parseLink(location.hash);
    if (!c) return;
    cfg = c;
    localStorage.setItem(LS_CFG, JSON.stringify(cfg));
    data = null;
    render();
    refresh(false);
  });

  // כשחוזרים לאפליקציה אחרי זמן מה, מרעננים
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && cfg && !busy) refresh(false);
  });

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(function () {});
  }

  render();
  if (cfg) refresh(false);
})();
