'use strict';
/* "הכסף שלי": האפליקציה בטלפון. מדברת עם הטבלה בגוגל של המשתמשת. */
(function () {
  // אתר אחר לא יכול להציג את האפליקציה בתוך מסגרת (הגנה מ"הלבשה" של אתר מתחזה)
  if (window.top !== window.self) {
    document.documentElement.innerHTML = '';
    return;
  }
  const EXPENSE = 'הוצאה';
  const INCOME = 'הכנסה';
  const TOTAL = 'סה"כ';
  const FIXED_MARK = 'קבועה';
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
  let loadError = '';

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
  function emoji(cat) { return (data && data.catEmoji && data.catEmoji[cat]) || EMOJI[cat] || '•'; }

  // צבעי התרשים: גוונים של ורוד, שזיף וזהב, מספיק שונים זה מזה
  const CHART_COLORS = ['#d6336c', '#3a2531', '#f28ab0', '#a1456f', '#f0a63c', '#7d6b75', '#e8b4c8'];
  const CHART_REST = '#cdb6c0';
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
    if (loadError) { loadError = ''; render(); }
    try {
      applyState(await api('state'));
      render();
      if (showToast) toast('עודכן ✓');
    } catch (e) {
      toast(errorText(e), true);
      if (e && e.message === 'auth') disconnect();
      else if (!data) { loadError = errorText(e); render(); }
    }
  }

  function applyState(s) {
    data = {
      categories: s.categories, incomeCategories: s.incomeCategories, goals: s.goals || {}, catEmoji: s.catEmoji || {},
      fixed: s.fixed || [], txs: s.txs || [], fixedUntil: s.fixedUntil === true,
    };
    saveCache();
  }

  function disconnect() {
    loadError = '';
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
      goals: { 'סה"כ': 3000 },
      fixed: [
        { id: 'f1', name: 'ספוטיפיי', amount: 30, cat: 'טלפון ומנויים', day: 10, dayGiven: false, last: '' },
        { id: 'f2', name: 'חבילת סלולר', amount: 45, cat: 'טלפון ומנויים', day: 3, dayGiven: true, last: '' },
      ],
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
    if (!s.fixed) s.fixed = [];
    // כמו בשרת: כל הוצאה קבועה נרשמת פעם בחודש, כשמגיע יום החיוב שלה
    const chargeDue = function () {
      const key = monthOf(todayStr());
      const today = new Date().getDate();
      const lastDay = new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)), 0).getDate();
      s.fixed.forEach(function (f) {
        const day = Math.min(f.day, lastDay);
        if ((f.last && f.last >= key) || today < day || (f.until && key > f.until)) return;
        s.txs.push({ id: Math.random().toString(36).slice(2, 10), date: key + '-' + pad(day), type: EXPENSE, amount: f.amount, desc: f.name, cat: f.cat, pay: FIXED_MARK });
        f.last = key;
      });
    };
    const fullState = function () {
      chargeDue();
      const copy = JSON.parse(JSON.stringify(s));
      copy.fixed = copy.fixed.map(function (f) { return { id: f.id, name: f.name, amount: f.amount, cat: f.cat, day: f.day, dayGiven: f.dayGiven, until: f.until || '' }; });
      copy.fixedUntil = true;
      return done(copy);
    };
    const cleanFixed = function (item) {
      const name = String(item.name || '').trim();
      const amount = Number(item.amount);
      const dayIn = item.day === '' || item.day === undefined ? '' : Number(item.day);
      if (!name) return 'צריך שם להוצאה הקבועה';
      if (!(amount > 0)) return 'סכום לא תקין';
      if (dayIn !== '' && !(dayIn >= 1 && dayIn <= 31)) return 'יום החיוב צריך להיות בין 1 ל-31';
      const until = String(item.until || '');
      if (until && !/^\d{4}-(0[1-9]|1[0-2])$/.test(until)) return 'חודש החיוב האחרון לא תקין';
      return { name: name.slice(0, 40), amount: amount, cat: item.cat || 'טלפון ומנויים', day: dayIn === '' ? 10 : Math.round(dayIn), dayGiven: dayIn !== '', until: until };
    };
    if (action === 'state') return fullState();
    if (action === 'addFixed' || action === 'updateFixed') {
      const c = cleanFixed(p.item);
      if (typeof c === 'string') return Promise.reject(new Error(c));
      if (action === 'addFixed') s.fixed.push(Object.assign({ id: Math.random().toString(36).slice(2, 10), last: '' }, c));
      else Object.assign(s.fixed.find(function (f) { return f.id === p.id; }), c);
      return fullState();
    }
    if (!s.catEmoji) s.catEmoji = {};
    const catError = function (name) {
      if (!name) return 'צריך שם לקטגוריה';
      if (name === TOTAL || s.incomeCategories.indexOf(name) >= 0 || name === 'לא מסווג') return 'השם הזה שמור. בחרי שם אחר';
      return '';
    };
    if (action === 'addCategory') {
      const name = String(p.item.name || '').trim().slice(0, 30);
      const err = catError(name) || (s.categories.indexOf(name) >= 0 ? 'כבר יש קטגוריה בשם הזה' : '');
      if (err) return Promise.reject(new Error(err));
      s.categories.push(name);
      if (p.item.emoji) s.catEmoji[name] = p.item.emoji;
      return fullState();
    }
    if (action === 'updateCategory') {
      const old = p.name;
      const name = String(p.item.name || '').trim().slice(0, 30);
      const err = catError(name) || (name !== old && s.categories.indexOf(name) >= 0 ? 'כבר יש קטגוריה בשם הזה' : '');
      if (err) return Promise.reject(new Error(err));
      s.categories = s.categories.map(function (c) { return c === old ? name : c; });
      delete s.catEmoji[old];
      if (p.item.emoji) s.catEmoji[name] = p.item.emoji;
      s.txs.forEach(function (t) { if (t.cat === old) t.cat = name; });
      s.fixed.forEach(function (f) { if (f.cat === old) f.cat = name; });
      return fullState();
    }
    if (action === 'removeCategory') {
      if (s.categories.length <= 1) return Promise.reject(new Error('חייבת להישאר לפחות קטגוריה אחת'));
      s.categories = s.categories.filter(function (c) { return c !== p.name; });
      delete s.catEmoji[p.name];
      return fullState();
    }
    if (action === 'removeFixed') {
      s.fixed = s.fixed.filter(function (f) { return f.id !== p.id; });
      return fullState();
    }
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
    return { type: EXPENSE, amount: '', cat: '', desc: '', date: todayStr() };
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
    if (!loadError) return '<p class="card center muted">טוען…</p>';
    return '<section class="card">' +
      '<h2>לא הצלחנו לטעון את הנתונים</h2>' +
      '<p class="muted">' + esc(loadError) + '</p>' +
      '<button type="button" class="btn" data-act="retry">נסי שוב</button>' +
      '<button type="button" class="btn secondary" data-act="disconnect">חיבור עם קישור אחר</button>' +
      '</section>';
  }

  function viewAdd() {
    const cats = form.type === EXPENSE ? data.categories : data.incomeCategories;
    const otherDate = form.date !== todayStr() && form.date !== todayStr(1);
    return demoNote() + heroCard(monthOf(todayStr()), true) +
      '<section class="card form">' +
      '<div class="seg" role="group" aria-label="סוג">' +
      '<button type="button" data-act="type" data-v="' + EXPENSE + '" aria-pressed="' + (form.type === EXPENSE) + '">הוצאה</button>' +
      '<button type="button" data-act="type" data-v="' + INCOME + '" aria-pressed="' + (form.type === INCOME) + '">הכנסה</button>' +
      '</div>' +
      '<label class="amount"><input id="amount" inputmode="decimal" autocomplete="off" placeholder="0" aria-label="סכום בשקלים" value="' + esc(form.amount) + '"><span aria-hidden="true">₪</span></label>' +
      '<span class="label" id="cat-l">' + (form.type === EXPENSE ? 'על מה הלך הכסף?' : 'מאיפה הגיע הכסף?') + '</span>' +
      '<div class="chips" role="group" aria-labelledby="cat-l">' +
      cats.map(function (c) { return chip('cat', c, form.cat === c, emoji(c) + ' ' + c); }).join('') +
      '</div>' +
      '<label class="label" for="desc">פירוט (לא חובה)</label>' +
      '<input id="desc" class="field" autocomplete="off" maxlength="100" value="' + esc(form.desc) + '" placeholder="' +
      (form.type === EXPENSE ? 'למשל: וולט, אוזניות' : 'למשל: משכורת נובמבר') + '">' +
      '<span class="label" id="date-l">מתי?</span><div class="chips" role="group" aria-labelledby="date-l">' +
      chip('date', todayStr(), form.date === todayStr(), 'היום') +
      chip('date', todayStr(1), form.date === todayStr(1), 'אתמול') +
      '<input type="date" id="date" class="field chip-date' + (otherDate ? ' on' : '') + '" value="' + esc(form.date) + '" max="' + todayStr() + '" aria-label="תאריך אחר" aria-describedby="date-help">' +
      '</div>' +
      '<p class="muted help" id="date-help">📅 לחיצה על התאריך פותחת לוח שנה, ואפשר לבחור כל יום, גם בחודשים קודמים.</p>' +
      '<button type="button" class="btn" data-act="save"' + (canSave() ? '' : ' disabled') + '>' +
      (form.type === EXPENSE ? 'שמירת ההוצאה' : 'שמירת ההכנסה') + '</button>' +
      '</section>';
  }

  /** הכרטיס הכהה למעלה: כמה יצא החודש, ומול היעד. */
  function heroCard(key, isCurrent) {
    const cur = txsOf(key);
    const exp = sum(cur.filter(isExp));
    const inc = sum(cur.filter(isInc));
    const goal = data.goals[TOTAL] || 0;
    let h = '<section class="hero" aria-label="מצב החודש">' +
      '<div class="hero-top"><span>' + esc(monthLabel(key)) + (isCurrent ? ', עד עכשיו' : '') + '</span>' +
      '<span>נכנס ' + fmt(inc) + ' ₪</span></div>' +
      '<div class="hero-num"><span class="n">' + fmt(exp) + '</span><span class="c">₪</span></div>' +
      '<div class="hero-sub">יצא ' + (isCurrent ? 'החודש' : 'בחודש הזה') + '</div>';
    if (goal) {
      const p = pct(exp, goal);
      const left = goal - exp;
      const cls = p >= 100 ? 'over' : p >= 80 ? 'warn' : '';
      h += '<div class="hero-bar" aria-hidden="true"><i class="' + cls + '" data-w="' + Math.min(100, p) + '"></i></div>' +
        '<div class="hero-goal">' + (left >= 0
          ? 'נשארו <strong>' + fmt(left) + ' ₪</strong> מתוך יעד של ' + fmt(goal) + ' ₪'
          : 'עברת את היעד ב-<strong>' + fmt(-left) + ' ₪</strong> (יעד: ' + fmt(goal) + ' ₪)') + '</div>';
    } else if (isCurrent) {
      h += '<div class="hero-goal">אפשר לקבוע יעד חודשי בלשונית "הגדרות"</div>';
    }
    // שורה קטנה: נכנס פחות יצא (רק כשנרשמה הכנסה בחודש הזה)
    if (inc > 0) {
      const net = inc - exp;
      h += '<div class="hero-net">נכנס פחות יצא: ' + (net >= 0
        ? 'נשאר לך ' + fmt(net) + ' ₪'
        : 'יצא ' + fmt(-net) + ' ₪ יותר ממה שנכנס') + '</div>';
    }
    return h + '</section>';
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
    const prevExp = sum(prev.filter(isExp));
    const byCat = sumByCat(curExp);
    const prevByCat = sumByCat(prev.filter(isExp));
    const isCurrent = key === monthOf(todayStr());

    let h = demoNote() + monthNav();
    if (!cur.length) return h + '<p class="card center muted">לא נרשם כלום בחודש הזה.</p>';

    h += heroCard(key, isCurrent);
    if (prevExp) {
      h += '<p class="note">' + (isCurrent
        ? 'בכל ' + esc(monthLabel(prevKey)) + ' יצאו ' + fmt(prevExp) + ' ₪'
        : deltaText(exp, prevExp, 'מ' + MONTHS[Number(prevKey.slice(5, 7)) - 1])) + '</p>';
    }

    const cats = Object.keys(byCat).sort(function (a, b) { return byCat[b] - byCat[a]; });
    if (cats.length) {
      const fixedSum = sum(curExp.filter(function (t) { return t.pay === FIXED_MARK; }));
      h += '<section class="card"><h2>לאן הלך הכסף</h2>' + donut(cats, byCat, exp) +
        legend(cats, byCat, exp, isCurrent ? null : prevByCat) +
        (fixedSum ? '<p class="muted fixed-note">🔁 מתוכן הוצאות קבועות: ' + fmt(fixedSum) + ' ₪</p>' : '') +
        '</section>';
    }

    const incByCat = sumByCat(cur.filter(isInc));
    const incCats = Object.keys(incByCat).sort(function (a, b) { return incByCat[b] - incByCat[a]; });
    if (incCats.length) {
      const imax = incByCat[incCats[0]];
      h += '<section class="card small"><h2>מאיפה הגיע הכסף</h2>' + incCats.map(function (c) {
        return '<div class="bar-row"><div class="head"><span>' + emoji(c) + ' ' + esc(c) + '</span><span class="num income">' + fmt(incByCat[c]) + ' ₪</span></div>' +
          bar(incByCat[c], imax, 'inc') + '</div>';
      }).join('') + '</section>';
    }

    const top = curExp.slice().sort(function (a, b) { return b.amount - a.amount; }).slice(0, 3);
    if (top.length) {
      h += '<section class="card"><h2>ההוצאות הכי גדולות</h2><ol class="toplist">' + top.map(function (t) {
        return '<li><span>' + emoji(t.cat) + ' ' + esc(t.desc || t.cat) + '</span><span class="num">' + fmt(t.amount) + ' ₪</span></li>';
      }).join('') + '</ol></section>';
    }
    return h;
  }

  /** 7 הקטגוריות הגדולות מקבלות צבע משלהן, והשאר מאוחדות ל"שאר". */
  function chartSlices(cats, byCat) {
    const main = cats.slice(0, CHART_COLORS.length);
    const slices = main.map(function (c, i) { return { label: c, value: byCat[c], color: CHART_COLORS[i], cats: [c] }; });
    const rest = cats.slice(CHART_COLORS.length);
    if (rest.length) {
      slices.push({ label: 'שאר הקטגוריות', value: rest.reduce(function (s, c) { return s + byCat[c]; }, 0), color: CHART_REST, cats: rest });
    }
    return slices;
  }

  /** תרשים עוגה (טבעת) בלי ספריות: כל פרוסה היא קשת של עיגול. */
  function donut(cats, byCat, total) {
    const slices = chartSlices(cats, byCat);
    const R = 15.9155; // היקף של 100, כך שאחוזים = אורך הקשת
    let offset = 25;   // מתחילים מלמעלה
    const arcs = slices.map(function (s) {
      const pctv = total > 0 ? s.value / total * 100 : 0;
      const arc = '<circle cx="21" cy="21" r="' + R + '" fill="none" stroke="' + s.color + '" stroke-width="6.5"' +
        ' stroke-dasharray="' + Math.max(0, pctv - (slices.length > 1 ? 0.6 : 0)).toFixed(2) + ' ' + (100 - pctv + (slices.length > 1 ? 0.6 : 0)).toFixed(2) + '"' +
        ' stroke-dashoffset="' + offset.toFixed(2) + '"></circle>';
      offset -= pctv;
      return arc;
    }).join('');
    const label = slices.map(function (s) { return s.label + ' ' + Math.round(s.value / total * 100) + '%'; }).join(', ');
    return '<div class="donut"><svg viewBox="0 0 42 42" role="img" aria-label="' + esc('חלוקת ההוצאות: ' + label) + '">' +
      '<circle cx="21" cy="21" r="' + R + '" fill="none" stroke="#f6d3dd" stroke-width="6.5"></circle>' + arcs +
      '<text x="21" y="20.5" text-anchor="middle" font-size="5.2" font-weight="800" fill="#241a20">' + fmt(total) + '</text>' +
      '<text x="21" y="26.5" text-anchor="middle" font-size="3.4" fill="#6f5a64">ש״ח</text>' +
      '</svg></div>';
  }

  function legend(cats, byCat, total, prevByCat) {
    return '<ul class="legend">' + chartSlices(cats, byCat).map(function (s) {
      const d = prevByCat && s.cats.length === 1 && prevByCat[s.label]
        ? '<span class="delta">' + deltaText(s.value, prevByCat[s.label], 'מהחודש הקודם') + '</span>' : '';
      return '<li><i class="dot" data-c="' + s.color + '" aria-hidden="true"></i>' +
        '<span class="lname">' + (s.cats.length === 1 ? emoji(s.label) + ' ' : '') + esc(s.label) + d + '</span>' +
        '<span class="pct">' + Math.round(s.value / total * 100) + '%</span>' +
        '<span class="num">' + fmt(s.value) + ' ₪</span></li>';
    }).join('') + '</ul>';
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
    h += '<p class="note">לחצי על רישום כדי לערוך או למחוק</p>';
    let lastDay = '';
    list.forEach(function (t) {
      if (t.date !== lastDay) {
        h += '<div class="day">' + esc(dayLabel(t.date)) + '</div>';
        lastDay = t.date;
      }
      const cls = isExp(t) ? 'expense' : 'income';
      h += '<button type="button" class="tx" data-act="edit" data-v="' + esc(t.id) + '">' +
        '<span class="e" aria-hidden="true">' + emoji(t.cat) + '</span>' +
        '<span class="main"><span class="t">' + esc(t.desc || t.cat) + '</span><span class="muted">' + esc(t.cat) +
        (t.pay === FIXED_MARK ? ', 🔁 קבועה' : '') + '</span></span>' +
        '<span class="amt ' + cls + '" dir="ltr">' + (isExp(t) ? '−' : '+') + fmt(t.amount) + ' ₪</span></button>';
    });
    return h;
  }

  function viewFixed() {
    const nowKey = monthOf(todayStr());
    const ended = function (f) { return !!f.until && f.until < nowKey; };
    const list = (data.fixed || []).slice().sort(function (a, b) { return (ended(a) - ended(b)) || (a.day - b.day); });
    const total = sum(list.filter(function (f) { return !ended(f); }));
    let h = demoNote() + '<section class="card">' +
      '<h2>הוצאות קבועות</h2>' +
      '<p class="muted">דברים שיורדים כל חודש, כמו ספוטיפיי או חדר כושר. הם נרשמים לבד בהוצאות, ביום החיוב שלהם.</p>' +
      (list.length ? '<p class="fixed-total">ביחד: <strong>' + fmt(total) + ' ₪</strong> בחודש</p>' : '') +
      '<button type="button" class="btn" data-act="newFixed">➕ הוספת הוצאה קבועה</button>' +
      '</section>';
    if (!list.length) {
      return h + '<p class="note">עוד אין הוצאות קבועות.</p>';
    }
    h += '<p class="note">לחצי על הוצאה קבועה כדי לשנות או למחוק</p>';
    list.forEach(function (f) {
      const until = f.until ? (ended(f)
        ? '<span class="until done">הסתיימה (חיוב אחרון ב' + esc(monthLabel(f.until)) + ')</span>'
        : '<span class="until">עד ' + esc(monthLabel(f.until)) + '</span>') : '';
      h += '<button type="button" class="tx' + (ended(f) ? ' ended' : '') + '" data-act="editFixed" data-v="' + esc(f.id) + '">' +
        '<span class="e" aria-hidden="true">' + emoji(f.cat) + '</span>' +
        '<span class="main"><span class="t">' + esc(f.name) + '</span>' +
        '<span class="muted">כל חודש ב-' + f.day + (f.dayGiven ? '' : ' (ברירת מחדל)') + ', ' + esc(f.cat) + '</span>' + until + '</span>' +
        '<span class="amt">' + fmt(f.amount) + ' ₪</span></button>';
    });
    return h;
  }

  /** רשימת חודשים ל"עד מתי": בלי הגבלה, ואז מהחודש הנוכחי שנתיים קדימה. */
  function untilOptions(cur) {
    const now = monthOf(todayStr());
    const keys = [];
    for (let i = 0; i < 25; i++) keys.push(shiftMonth(now, i));
    if (cur && keys.indexOf(cur) < 0) keys.unshift(cur);
    return '<option value=""' + (cur ? '' : ' selected') + '>בלי הגבלה, כל חודש</option>' +
      keys.map(function (k) { return '<option value="' + k + '"' + (k === cur ? ' selected' : '') + '>החיוב האחרון ב' + esc(monthLabel(k)) + '</option>'; }).join('');
  }

  function openFixed(id) {
    const f = id ? (data.fixed || []).find(function (x) { return x.id === id; }) : null;
    if (id && !f) return;
    const cur = f ? f.cat : 'טלפון ומנויים';
    const cats = data.categories.indexOf(cur) < 0 ? data.categories.concat([cur]) : data.categories;
    $dlg.innerHTML = '<form method="dialog">' +
      '<h2>' + (f ? 'עריכת הוצאה קבועה' : 'הוצאה קבועה חדשה') + '</h2>' +
      '<label class="label" for="f-name">שם</label><input id="f-name" class="field" maxlength="40" autocomplete="off" placeholder="למשל: ספוטיפיי" value="' + esc(f ? f.name : '') + '">' +
      '<label class="label" for="f-amount">סכום בחודש (₪)</label><input id="f-amount" class="field" inputmode="decimal" autocomplete="off" placeholder="למשל: 30" value="' + esc(f ? f.amount : '') + '">' +
      '<label class="label" for="f-cat">קטגוריה</label><select id="f-cat" class="field">' +
      cats.map(function (c) { return '<option' + (c === cur ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select>' +
      '<label class="label" for="f-day">יום החיוב בחודש (לא חובה)</label>' +
      '<input id="f-day" class="field" inputmode="numeric" autocomplete="off" placeholder="10" value="' + (f && f.dayGiven ? f.day : '') + '" aria-describedby="f-day-help">' +
      '<p class="muted help" id="f-day-help">אם לא ממלאים, החיוב נרשם ב-10 לחודש. בחודש קצר, יום 29 עד 31 נרשם ביום האחרון של החודש.</p>' +
      '<label class="label" for="f-until">עד מתי? (לא חובה)</label>' +
      '<select id="f-until" class="field" aria-describedby="f-until-help"' + (data.fixedUntil ? '' : ' disabled') + '>' + untilOptions(f ? f.until : '') + '</select>' +
      '<p class="muted help" id="f-until-help">' + (data.fixedUntil
        ? 'בוחרים את החודש האחרון שבו ההוצאה יורדת, למשל דלק עד שמוכרים את הרכב. אחרי החודש הזה היא לא תירשם יותר.'
        : '⚠️ כדי להשתמש בזה צריך קודם לעדכן את הקוד בגוגל (פעם אחת).') + '</p>' +
      '<button type="button" class="btn" data-dlg="fsave" data-id="' + esc(f ? f.id : '') + '">' + (f ? 'שמירת השינויים' : 'הוספה') + '</button>' +
      (f ? '<button type="button" class="btn danger" data-dlg="fremove" data-id="' + esc(f.id) + '">מחיקה</button>' : '') +
      '<button type="button" class="btn secondary" data-dlg="close">ביטול</button>' +
      '</form>';
    $dlg.showModal();
  }

  const EMOJI_CHOICES = ['🍔', '☕', '🛒', '👕', '👟', '💅', '💄', '📦', '🚌', '⛽', '🎉', '🎬', '📱', '🎧', '🏋️', '💊', '📚', '🎁', '✈️', '🐶', '🏠', '💡', '🔹', '⭐'];

  function openCategory(name) {
    const isNew = name === null;
    if (!isNew && data.categories.indexOf(name) < 0) return;
    const cur = isNew ? '' : (data.catEmoji[name] || EMOJI[name] || '');
    $dlg.innerHTML = '<form method="dialog">' +
      '<h2>' + (isNew ? 'קטגוריה חדשה' : 'עריכת קטגוריה') + '</h2>' +
      '<label class="label" for="c-name">שם</label>' +
      '<input id="c-name" class="field" maxlength="30" autocomplete="off" placeholder="למשל: טיפוח" value="' + esc(isNew ? '' : name) + '">' +
      '<span class="label" id="c-emoji-l">אימוג\'י</span>' +
      '<div class="emojis" role="radiogroup" aria-labelledby="c-emoji-l">' +
      EMOJI_CHOICES.map(function (e) {
        return '<button type="button" class="emo" role="radio" aria-checked="' + (e === cur) + '" data-emo="' + e + '" aria-label="' + e + '">' + e + '</button>';
      }).join('') + '</div>' +
      (isNew ? '' : '<p class="muted help">שינוי שם משנה גם את כל ההוצאות שכבר נרשמו בקטגוריה הזו.</p>') +
      '<button type="button" class="btn" data-dlg="csave" data-id="' + esc(isNew ? '' : name) + '">' + (isNew ? 'הוספה' : 'שמירת השינויים') + '</button>' +
      (isNew ? '' : '<button type="button" class="btn danger" data-dlg="cremove" data-id="' + esc(name) + '">מחיקה</button>' +
        '<p class="muted help">מחיקה רק מורידה את הקטגוריה מהרשימה. הוצאות שכבר נרשמו בה נשארות.</p>') +
      '<button type="button" class="btn secondary" data-dlg="close">ביטול</button>' +
      '</form>';
    $dlg.dataset.emoji = cur;
    $dlg.showModal();
  }

  function viewGoals() {
    const goal = data.goals[TOTAL] || '';
    return demoNote() + heroCard(monthOf(todayStr()), true) +
      '<section class="card">' +
      '<h2>היעד החודשי</h2>' +
      '<p class="muted">כמה מקסימום להוציא בחודש, על הכל ביחד. משאירים ריק אם לא רוצים יעד.</p>' +
      '<label class="amount small"><input id="goal" inputmode="numeric" autocomplete="off" placeholder="למשל 3000" aria-label="יעד חודשי בשקלים" value="' + esc(goal) + '"><span aria-hidden="true">₪</span></label>' +
      '<button type="button" class="btn" data-act="saveGoals">שמירת היעד</button>' +
      '</section>' +
      '<section class="card">' +
      '<h2>הקטגוריות שלי</h2>' +
      '<p class="muted">לחצי על קטגוריה כדי לשנות לה שם או אימוג\'י, או כדי למחוק אותה.</p>' +
      '<div class="catlist">' + data.categories.map(function (c) {
        return '<button type="button" class="catrow" data-act="editCat" data-v="' + esc(c) + '">' +
          '<span class="ce" aria-hidden="true">' + emoji(c) + '</span><span>' + esc(c) + '</span><span class="chev" aria-hidden="true">‹</span></button>';
      }).join('') + '</div>' +
      '<button type="button" class="btn secondary" data-act="newCat">➕ קטגוריה חדשה</button>' +
      '</section>' +
      '<section class="card quiet">' +
      '<h2>חיבור</h2>' +
      '<p class="muted">' + (cfg.api === 'demo' ? 'מצב הדגמה (בלי גוגל).' : 'מחובר לטבלה שלך בגוגל.') + '</p>' +
      '<button type="button" class="btn secondary" data-act="disconnect">' + (cfg.api === 'demo' ? 'יציאה ממצב הדגמה' : 'ניתוק מהמכשיר הזה') + '</button>' +
      '</section>';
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
    else if (tab === 'fixed') html = viewFixed();
    else html = viewAdd();
    $view.innerHTML = html;

    $view.querySelectorAll('i[data-w]').forEach(function (el) { el.style.width = el.dataset.w + '%'; });
    $view.querySelectorAll('[data-c]').forEach(function (el) { el.style.background = el.dataset.c; });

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
    const goal = data.goals[TOTAL];
    if (!goal) return '';
    const spent = sum(txsOf(monthOf(tx.date)).filter(isExp));
    const p = pct(spent, goal);
    if (p > 100) return ' · 🚨 עברת את היעד';
    if (p >= 80) return ' · ⚠️ ' + p + '% מהיעד';
    return '';
  }

  async function save(btn) {
    if (!canSave() || busy) return;
    busy = true;
    btn.disabled = true;
    const label = btn.textContent;
    btn.textContent = 'שומר…';
    const tx = {
      type: form.type, amount: parseAmount(form.amount), cat: form.cat, desc: form.desc.trim(),
      pay: '', date: form.date,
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
      btn.textContent = label;
      btn.disabled = !canSave();
      toast('לא נשמר. ' + errorText(e), true);
    }
  }

  async function saveGoals(btn) {
    if (busy) return;
    const goals = {};
    goals[TOTAL] = parseAmount(document.getElementById('goal').value) || 0;
    busy = true;
    btn.disabled = true;
    try {
      const r = await api('setGoals', { goals: goals });
      data.goals = r.goals;
      saveCache();
      busy = false;
      render();
      toast(goals[TOTAL] ? '✓ היעד נשמר' : '✓ היעד בוטל');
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
      '<label class="label" for="e-desc">פירוט</label><input id="e-desc" class="field" maxlength="100" value="' + esc(t.desc) + '">' +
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
    if ((act === 'remove' || act === 'fremove' || act === 'cremove') && !btn.dataset.sure) {
      btn.dataset.sure = '1';
      btn.textContent = 'בטוח? לחצי שוב כדי למחוק';
      return;
    }
    busy = true;
    btn.disabled = true;
    try {
      if (act === 'csave' || act === 'cremove') {
        let s;
        if (act === 'cremove') {
          s = await api('removeCategory', { name: id });
        } else {
          const item = { name: document.getElementById('c-name').value.trim(), emoji: $dlg.dataset.emoji || '' };
          if (!item.name) throw new Error('צריך לכתוב שם לקטגוריה');
          s = await api(id ? 'updateCategory' : 'addCategory', id ? { name: id, item: item } : { item: item });
        }
        applyState(s);
        if (form.cat && data.categories.indexOf(form.cat) < 0 && data.incomeCategories.indexOf(form.cat) < 0) form.cat = '';
        toast(act === 'cremove' ? '🗑️ הקטגוריה נמחקה' : (id ? '✓ הקטגוריה עודכנה' : '✓ הקטגוריה נוספה'));
      } else if (act === 'fsave' || act === 'fremove') {
        let s;
        if (act === 'fremove') {
          s = await api('removeFixed', { id: id });
        } else {
          const item = {
            name: document.getElementById('f-name').value.trim(),
            amount: parseAmount(document.getElementById('f-amount').value),
            cat: document.getElementById('f-cat').value,
            day: document.getElementById('f-day').value.trim(),
          };
          if (data.fixedUntil) item.until = document.getElementById('f-until').value;
          if (!item.name) throw new Error('צריך לכתוב שם, למשל ספוטיפיי');
          if (!(item.amount > 0)) throw new Error('צריך סכום גדול מ-0');
          if (item.day !== '' && !/^\d{1,2}$/.test(item.day)) throw new Error('יום החיוב צריך להיות מספר בין 1 ל-31');
          if (item.day !== '') item.day = Number(item.day);
          s = await api(id ? 'updateFixed' : 'addFixed', id ? { id: id, item: item } : { item: item });
        }
        const before = data.txs.length;
        applyState(s);
        const charged = data.txs.length - before;
        toast(act === 'fremove' ? '🗑️ ההוצאה הקבועה נמחקה' :
          (id ? '✓ עודכן' : '✓ נוספה') + (charged > 0 ? ' · החיוב של החודש נרשם' : ''));
      } else if (act === 'remove') {
        await api('remove', { id: id });
        data.txs = data.txs.filter(function (t) { return t.id !== id; });
        toast('🗑️ נמחק');
      } else {
        const amount = parseAmount(document.getElementById('e-amount').value);
        if (!(amount > 0)) throw new Error('צריך סכום גדול מ-0');
        const patch = {
          amount: amount,
          cat: document.getElementById('e-cat').value,
          desc: document.getElementById('e-desc').value.trim(),
          date: document.getElementById('e-date').value || todayStr(),
        };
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
      dialogError(errorText(e));
    }
  }

  /** הודעת שגיאה בתוך החלון הפתוח (כדי שלא תוסתר מאחוריו). */
  function dialogError(msg) {
    let el = $dlg.querySelector('.dlg-error');
    if (!el) {
      el = document.createElement('p');
      el.className = 'dlg-error';
      el.setAttribute('role', 'alert');
      const firstBtn = $dlg.querySelector('.btn');
      firstBtn.parentNode.insertBefore(el, firstBtn);
    }
    el.textContent = msg;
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
    else if (act === 'newFixed') openFixed(null);
    else if (act === 'newCat') openCategory(null);
    else if (act === 'editCat') openCategory(v);
    else if (act === 'editFixed') openFixed(v);
    else if (act === 'saveGoals') saveGoals(b);
    else if (act === 'retry') refresh(false);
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
    const emo = ev.target.closest('[data-emo]');
    if (emo) {
      const pick = emo.getAttribute('aria-checked') === 'true' ? '' : emo.dataset.emo;
      $dlg.dataset.emoji = pick;
      $dlg.querySelectorAll('[data-emo]').forEach(function (b) { b.setAttribute('aria-checked', String(b.dataset.emo === pick)); });
      return;
    }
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
