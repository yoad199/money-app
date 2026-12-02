/**
 * "הכסף שלי": הצד של גוגל של האפליקציה.
 * שומר כל הוצאה והכנסה בטבלה הזו, ושולח סיכום שבועי וחודשי למייל.
 * הכל רץ בחשבון הגוגל של בעלת הטבלה. שום מחשב לא צריך להיות דלוק.
 */

// ===================== למלא =====================
const WEBAPP_URL = 'הדביקי_כאן_את_הכתובת';
// ================================================

// כתובת האפליקציה עצמה (אותה כתובת לכולם). למלא אחרי שהאפליקציה עולה לאוויר.
const APP_URL = 'https://yoad199.github.io/money-app/';

// ---------- הגדרות ----------
const TZ = 'Asia/Jerusalem';
const MIDMONTH_DAY = 15;         // באיזה יום נשלח סיכום אמצע החודש
const INCOME_LIMIT_PCT = 80;     // הגבול: כמה אחוז מההכנסה מותר להוציא (מעל זה: אדום)
const INCOME_WARN_PCT = 60;      // מכאן מתחיל צהוב (מתקרבים לגבול)
const SUMMARY_HOUR = 9;          // שעת שליחת הסיכומים (ב-15 וב-1 לחודש)
const HISTORY_DAYS = 400;        // כמה ימים אחורה האפליקציה מקבלת

const SHEET_TX = 'תנועות';
const SHEET_CATS = 'קטגוריות';
const SHEET_SUMMARY = 'סיכום';
const SHEET_FIXED = 'קבועות';

const FIXED_MARK = 'קבועה';       // נרשם בעמודת "אמצעי תשלום" של חיוב קבוע
const FIXED_DEFAULT_DAY = 10;     // יום חיוב כשלא כתבו
const FIXED_DEFAULT_CAT = 'טלפון ומנויים';

const EXPENSE = 'הוצאה';
const INCOME = 'הכנסה';
const TOTAL_GOAL = 'סה"כ';
const UNCATEGORIZED = 'לא מסווג';

const BASE_CATEGORIES = ['אוכל', 'בגדים', 'קניות באינטרנט', 'תחבורה', 'בילויים', 'טלפון ומנויים', 'אחר'];
const INCOME_CATEGORIES = ['משכורת', 'הכנסה אחרת'];

const EMOJI = {
  'אוכל': '🍔', 'בגדים': '👕', 'קניות באינטרנט': '📦', 'תחבורה': '🚌', 'בילויים': '🎉',
  'טלפון ומנויים': '📱', 'אחר': '🔹', 'לא מסווג': '❔', 'משכורת': '💰', 'הכנסה אחרת': '💵',
};

const MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];

// =====================================================================
//  ה-API שהאפליקציה מדברת איתו
// =====================================================================

function doGet() {
  return HtmlService.createHtmlOutput('השרת של "הכסף שלי" פועל ✓');
}

function doPost(e) {
  let out;
  try {
    const req = JSON.parse(e.postData.contents);
    const key = props_().getProperty('APP_KEY');
    if (!key || req.k !== key) {
      out = { ok: false, error: 'auth' };
    } else {
      out = handleApi_(req);
    }
  } catch (err) {
    console.error(err);
    // מחזירים לאפליקציה רק הודעות שכתבנו (בעברית). שגיאה פנימית לא נחשפת.
    const msg = String((err && err.message) || '');
    out = { ok: false, error: /[֐-׿]/.test(msg) ? msg : 'שגיאה בשרת' };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function handleApi_(req) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { ok: false, error: 'busy' };
  try {
    switch (req.action) {
      case 'state': chargeDueFixed_(new Date()); return stateResponse_();
      case 'add': return { ok: true, tx: addTx_(req.tx) };
      case 'update': return { ok: true, tx: updateTx_(req.id, req.tx) };
      case 'remove': return removeTx_(req.id);
      case 'setGoals': setGoals_(req.goals); return { ok: true, goals: getGoals_() };
      // הוצאות קבועות: אחרי כל שינוי מחזירים את כל הנתונים מחדש (אולי נרשם חיוב)
      case 'addFixed': addFixed_(req.item); chargeDueFixed_(new Date()); return stateResponse_();
      case 'updateFixed': updateFixed_(req.id, req.item); chargeDueFixed_(new Date()); return stateResponse_();
      case 'removeFixed': removeFixed_(req.id); return stateResponse_();
      // קטגוריות
      case 'addCategory': addCategory_(req.item); return stateResponse_();
      case 'updateCategory': updateCategory_(req.name, req.item); return stateResponse_();
      case 'removeCategory': removeCategory_(req.name); return stateResponse_();
      default: return { ok: false, error: 'unknown action' };
    }
  } finally {
    lock.releaseLock();
  }
}

function stateResponse_() {
  const from = Date.now() - HISTORY_DAYS * 86400000;
  const txs = readTx_()
    .filter(function (t) { return t.date.getTime() >= from; })
    .map(txOut_);
  return {
    ok: true,
    categories: getCategories_(),
    catEmoji: getCatEmojis_(),
    incomeCategories: INCOME_CATEGORIES,
    goals: getGoals_(),
    fixed: readFixed_().map(fixedOut_),
    fixedUntil: true, // השרת יודע להגביל הוצאה קבועה עד חודש מסוים
    txs: txs,
  };
}

// =====================================================================
//  בדיקת נתונים שמגיעים מהאפליקציה
// =====================================================================

function cleanTx_(input, partial) {
  const t = input || {};
  const out = {};
  if (!partial || t.type !== undefined) {
    if (t.type !== EXPENSE && t.type !== INCOME) throw new Error('סוג לא תקין');
    out.type = t.type;
  }
  if (!partial || t.amount !== undefined) {
    const a = Math.round(Number(t.amount) * 100) / 100;
    if (!(a > 0) || a > 1000000) throw new Error('סכום לא תקין');
    out.amount = a;
  }
  if (!partial || t.cat !== undefined) {
    const c = String(t.cat || '').trim().slice(0, 40);
    out.cat = c || UNCATEGORIZED;
  }
  if (!partial || t.desc !== undefined) out.desc = String(t.desc || '').trim().slice(0, 100);
  if (!partial || t.pay !== undefined) out.pay = String(t.pay || '').trim().slice(0, 20);
  if (!partial || t.date !== undefined) out.date = parseDay_(t.date);
  return out;
}

/** "2026-11-29" -> תאריך באמצע היום (כדי שלא יזוז בגלל שעון). */
function parseDay_(s) {
  const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return new Date();
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12);
  if (isNaN(d.getTime())) throw new Error('תאריך לא תקין');
  return d;
}

function dayStr_(d) {
  return Utilities.formatDate(d, TZ, 'yyyy-MM-dd');
}

function txOut_(t) {
  return { id: t.id, date: dayStr_(t.date), type: t.type, amount: t.amount, desc: t.desc, cat: t.cat, pay: t.pay };
}

// =====================================================================
//  עבודה עם הטבלה
// =====================================================================

function props_() {
  return PropertiesService.getScriptProperties();
}

function ss_() {
  const id = props_().getProperty('SS_ID');
  return id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
}

function sheet_(name) {
  return ss_().getSheetByName(name);
}

function newId_() {
  return Utilities.getUuid().replace(/-/g, '').slice(0, 12);
}

/** טקסט שמתחיל ב-= + - @ נשמר כטקסט רגיל ולא כנוסחה של גוגל שיטס. */
function safeCell_(s) {
  s = String(s || '');
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function txRow_(t) {
  return [t.date, t.type, t.amount, safeCell_(t.desc), safeCell_(t.cat), safeCell_(t.pay), monthKey(t.date)];
}

function addTx_(input) {
  const t = cleanTx_(input, false);
  t.id = newId_();
  sheet_(SHEET_TX).appendRow(txRow_(t).concat([new Date(), t.id]));
  return txOut_(t);
}

function findRow_(id) {
  const sh = sheet_(SHEET_TX);
  const n = sh.getLastRow();
  if (n < 2 || !id) return -1;
  const ids = sh.getRange(2, 9, n - 1, 1).getValues();
  for (let i = ids.length - 1; i >= 0; i--) {
    if (String(ids[i][0]) === String(id)) return i + 2;
  }
  return -1;
}

function updateTx_(id, input) {
  const row = findRow_(id);
  if (row < 0) throw new Error('הרישום לא נמצא');
  const sh = sheet_(SHEET_TX);
  const r = sh.getRange(row, 1, 1, 9).getValues()[0];
  const cur = rowToTx_(r);
  const ch = cleanTx_(input, true);
  Object.keys(ch).forEach(function (k) { cur[k] = ch[k]; });
  sh.getRange(row, 1, 1, 7).setValues([txRow_(cur)]);
  return txOut_(cur);
}

function removeTx_(id) {
  const row = findRow_(id);
  if (row < 0) return { ok: false, error: 'הרישום לא נמצא' };
  sheet_(SHEET_TX).deleteRow(row);
  return { ok: true };
}

// =====================================================================
//  הוצאות קבועות (ספוטיפיי, חדר כושר...): נרשמות לבד כל חודש ביום החיוב
//  עמודות בלשונית "קבועות": מזהה | שם | סכום | קטגוריה | יום חיוב | חויב לאחרונה (חודש) | חיוב אחרון בחודש (לא חובה)
// =====================================================================

/** הלשונית נוצרת לבד בפעם הראשונה, כך שלא צריך להריץ setup מחדש. */
function fixedSheet_() {
  const ss = ss_();
  let sh = ss.getSheetByName(SHEET_FIXED);
  if (!sh) {
    sh = ss.insertSheet(SHEET_FIXED);
    sh.appendRow(['מזהה', 'שם', 'סכום', 'קטגוריה', 'יום חיוב', 'חויב לאחרונה (חודש)']);
    sh.setRightToLeft(true);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, 6).setFontWeight('bold').setBackground('#f1e8ff').setHorizontalAlignment('center');
    sh.getRange('F:F').setNumberFormat('@');
  }
  // עמודה שנוספה בגרסה מאוחרת יותר: עד איזה חודש לחייב (ריק = בלי הגבלה)
  if (sh.getRange(1, 7).getValue() === '') {
    sh.getRange(1, 7).setValue('חיוב אחרון בחודש').setFontWeight('bold').setBackground('#f1e8ff').setHorizontalAlignment('center');
    sh.getRange('G:G').setNumberFormat('@');
  }
  return sh;
}

function readFixed_() {
  const sh = fixedSheet_();
  const n = sh.getLastRow();
  if (n < 2) return [];
  return sh.getRange(2, 1, n - 1, 7).getValues()
    .map(function (r, i) {
      const day = Math.round(Number(r[4]));
      return {
        row: i + 2, id: String(r[0] || ''), name: String(r[1] || ''), amount: Number(r[2]) || 0,
        cat: String(r[3] || FIXED_DEFAULT_CAT),
        day: day >= 1 && day <= 31 ? day : FIXED_DEFAULT_DAY,
        dayGiven: day >= 1 && day <= 31,
        last: String(r[5] || ''),
        until: monthText_(r[6]),
      };
    })
    .filter(function (f) { return f.id && f.name && f.amount > 0; });
}

function fixedOut_(f) {
  return { id: f.id, name: f.name, amount: f.amount, cat: f.cat, day: f.day, dayGiven: f.dayGiven, until: f.until };
}

/** "2027-02" מהטבלה (גם אם גוגל הפך אותו לתאריך). כל דבר אחר = בלי הגבלה. */
function monthText_(v) {
  if (v && typeof v.getTime === 'function' && !isNaN(v.getTime())) return monthKey(v);
  const m = String(v || '').replace(/^'/, '').trim().match(/^(\d{4})-(\d{2})/);
  return m && Number(m[2]) >= 1 && Number(m[2]) <= 12 ? m[1] + '-' + m[2] : '';
}

function cleanFixed_(input, partial) {
  const t = input || {};
  const out = {};
  if (!partial || t.name !== undefined) {
    const name = String(t.name || '').trim().slice(0, 40);
    if (!name) throw new Error('צריך שם להוצאה הקבועה');
    out.name = name;
  }
  if (!partial || t.amount !== undefined) {
    const a = Math.round(Number(t.amount) * 100) / 100;
    if (!(a > 0) || a > 1000000) throw new Error('סכום לא תקין');
    out.amount = a;
  }
  if (!partial || t.cat !== undefined) out.cat = String(t.cat || '').trim().slice(0, 40) || FIXED_DEFAULT_CAT;
  if (!partial || t.day !== undefined) {
    if (t.day === '' || t.day === null || t.day === undefined) {
      out.day = '';
    } else {
      const d = Math.round(Number(t.day));
      if (!(d >= 1 && d <= 31)) throw new Error('יום החיוב צריך להיות בין 1 ל-31');
      out.day = d;
    }
  }
  if (!partial || t.until !== undefined) {
    const u = String(t.until || '').trim();
    if (u && !/^\d{4}-(0[1-9]|1[0-2])$/.test(u)) throw new Error('חודש החיוב האחרון לא תקין');
    out.until = u;
  }
  return out;
}

function addFixed_(input) {
  const f = cleanFixed_(input, false);
  const id = newId_();
  fixedSheet_().appendRow([id, safeCell_(f.name), f.amount, safeCell_(f.cat), f.day, '', f.until ? "'" + f.until : '']);
  return id;
}

function findFixed_(id) {
  const list = readFixed_();
  for (let i = 0; i < list.length; i++) if (list[i].id === String(id)) return list[i];
  throw new Error('ההוצאה הקבועה לא נמצאה');
}

function updateFixed_(id, input) {
  const cur = findFixed_(id);
  const ch = cleanFixed_(input, true);
  const name = ch.name !== undefined ? ch.name : cur.name;
  const amount = ch.amount !== undefined ? ch.amount : cur.amount;
  const cat = ch.cat !== undefined ? ch.cat : cur.cat;
  const day = ch.day !== undefined ? ch.day : (cur.dayGiven ? cur.day : '');
  const until = ch.until !== undefined ? ch.until : cur.until;
  const sh = fixedSheet_();
  sh.getRange(cur.row, 2, 1, 4).setValues([[safeCell_(name), amount, safeCell_(cat), day]]);
  sh.getRange(cur.row, 7).setValue(until ? "'" + until : '');
}

function removeFixed_(id) {
  const cur = findFixed_(id);
  fixedSheet_().deleteRow(cur.row);
}

/** יום החיוב בפועל בחודש: אם החודש קצר יותר (למשל 31 בפברואר), החיוב ביום האחרון שלו. */
function chargeDay_(day, key) {
  const last = new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)), 0).getDate();
  return Math.min(day, last);
}

/**
 * רושם כל הוצאה קבועה שהגיע יום החיוב שלה החודש ועוד לא נרשמה.
 * רץ כל בוקר, וגם בכל פתיחה של האפליקציה (ליתר ביטחון). כל חיוב נרשם פעם אחת בחודש בלבד.
 */
function chargeDueFixed_(now) {
  const key = monthKey(now);
  const today = Number(Utilities.formatDate(now, TZ, 'd'));
  const sh = fixedSheet_();
  let count = 0;
  readFixed_().forEach(function (f) {
    if (f.last && f.last >= key) return; // כבר חויבה החודש (או בחודש מאוחר יותר)
    if (f.until && key > f.until) return; // ההוצאה הסתיימה (למשל דלק עד שמוכרים את הרכב)
    const day = chargeDay_(f.day, key);
    if (today < day) return;
    const date = new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, day, 12);
    sheet_(SHEET_TX).appendRow(txRow_({
      date: date, type: EXPENSE, amount: f.amount, desc: f.name, cat: f.cat, pay: FIXED_MARK,
    }).concat([new Date(), newId_()]));
    sh.getRange(f.row, 6).setValue(key);
    count++;
  });
  return count;
}

function rowToTx_(r) {
  const d = r[0] instanceof Date ? r[0] : new Date(r[0]);
  return {
    date: d, type: String(r[1]), amount: Number(r[2]) || 0, desc: String(r[3] || ''),
    cat: String(r[4] || UNCATEGORIZED), pay: String(r[5] || ''), id: String(r[8] || ''),
    key: isNaN(d.getTime()) ? '' : monthKey(d),
  };
}

/** קורא את כל התנועות. לשורות שהוקלדו ידנית בטבלה (בלי מזהה) נותן מזהה. */
function readTx_() {
  const sh = sheet_(SHEET_TX);
  const n = sh.getLastRow();
  if (n < 2) return [];
  const vals = sh.getRange(2, 1, n - 1, 9).getValues();
  let changed = false;
  vals.forEach(function (r) {
    if (r[2] !== '' && r[0] !== '' && !r[8]) { r[8] = newId_(); changed = true; }
  });
  if (changed) sh.getRange(2, 9, vals.length, 1).setValues(vals.map(function (r) { return [r[8]]; }));
  return vals
    .filter(function (r) { return r[2] !== '' && r[0] !== ''; })
    .map(rowToTx_)
    .filter(function (t) { return !isNaN(t.date.getTime()); });
}

function getCategories_() {
  const sh = sheet_(SHEET_CATS);
  const n = sh.getLastRow();
  if (n < 2) return BASE_CATEGORIES.slice();
  return sh.getRange(2, 1, n - 1, 1).getValues()
    .map(function (r) { return String(r[0]).trim(); })
    .filter(function (c) { return c && c !== TOTAL_GOAL; });
}

/** כרגע יש רק יעד אחד: לכל ההוצאות בחודש (השורה "סה"כ" בלשונית הקטגוריות). */
function getGoals_() {
  const sh = sheet_(SHEET_CATS);
  const n = sh.getLastRow();
  const out = {};
  if (n < 2) return out;
  sh.getRange(2, 1, n - 1, 2).getValues().forEach(function (r) {
    const v = Number(r[1]);
    if (String(r[0]).trim() === TOTAL_GOAL && v > 0) out[TOTAL_GOAL] = v;
  });
  return out;
}

/** goals: {"אוכל": 800, "סה\"כ": 3000, "בגדים": 0} (0 = בלי יעד) */
function setGoals_(goals) {
  const sh = sheet_(SHEET_CATS);
  const n = sh.getLastRow();
  if (n < 2 || !goals) return;
  const range = sh.getRange(2, 1, n - 1, 2);
  const vals = range.getValues();
  vals.forEach(function (r) {
    const name = String(r[0]).trim();
    if (Object.prototype.hasOwnProperty.call(goals, name)) {
      const v = Math.round(Number(goals[name]));
      r[1] = v > 0 && v < 10000000 ? v : '';
    }
  });
  range.setValues(vals);
}

// =====================================================================
//  עריכת קטגוריות (לשונית "קטגוריות": שם | יעד | אימוג'י)
// =====================================================================

/** מוסיף לטבלה קיימת את עמודת האימוג'י, אם עוד אין. */
function catsSheet_() {
  const sh = sheet_(SHEET_CATS);
  if (String(sh.getRange(1, 3).getValues()[0][0]) !== "אימוג'י") {
    sh.getRange(1, 3).setValue("אימוג'י").setFontWeight('bold').setBackground('#f1e8ff').setHorizontalAlignment('center');
  }
  return sh;
}

/** {קטגוריה: אימוג'י} לכל קטגוריה שיש לה אימוג'י (שנבחר או ברירת מחדל). */
function getCatEmojis_() {
  const sh = catsSheet_();
  const n = sh.getLastRow();
  const out = {};
  if (n >= 2) {
    sh.getRange(2, 1, n - 1, 3).getValues().forEach(function (r) {
      const name = String(r[0]).trim();
      if (name && name !== TOTAL_GOAL && r[2]) out[name] = String(r[2]);
    });
  }
  customEmoji_ = out;
  return out;
}

function cleanCatName_(s) {
  const name = String(s || '').replace(/\s+/g, ' ').trim().slice(0, 30);
  if (!name) throw new Error('צריך שם לקטגוריה');
  if (name === TOTAL_GOAL || INCOME_CATEGORIES.indexOf(name) >= 0 || name === UNCATEGORIZED) {
    throw new Error('השם הזה שמור. בחרי שם אחר');
  }
  if (/^[=+\-@]/.test(name)) throw new Error('שם קטגוריה לא יכול להתחיל בסימן הזה');
  return name;
}

function cleanEmoji_(s) {
  const e = String(s || '').trim();
  if (!e) return '';
  if (e.length > 8 || /[<>"'=&]/.test(e)) throw new Error("אימוג'י לא תקין");
  return e;
}

function catRow_(name) {
  const sh = catsSheet_();
  const n = sh.getLastRow();
  if (n < 2) return -1;
  const vals = sh.getRange(2, 1, n - 1, 1).getValues();
  for (let i = 0; i < vals.length; i++) if (String(vals[i][0]).trim() === name) return i + 2;
  return -1;
}

function addCategory_(item) {
  const name = cleanCatName_(item && item.name);
  if (catRow_(name) > 0) throw new Error('כבר יש קטגוריה בשם הזה');
  catsSheet_().appendRow([safeCell_(name), '', cleanEmoji_(item.emoji)]);
}

/** שינוי שם מעדכן גם את כל ההוצאות וההוצאות הקבועות שכבר נרשמו בקטגוריה. */
function updateCategory_(oldName, item) {
  if (String(oldName || '').trim() === TOTAL_GOAL) throw new Error('הקטגוריה לא נמצאה');
  const row = catRow_(String(oldName || '').trim());
  if (row < 0) throw new Error('הקטגוריה לא נמצאה');
  const old = String(oldName).trim();
  const name = item && item.name !== undefined ? cleanCatName_(item.name) : old;
  if (name !== old && catRow_(name) > 0) throw new Error('כבר יש קטגוריה בשם הזה');
  const sh = catsSheet_();
  sh.getRange(row, 1).setValue(safeCell_(name));
  if (item && item.emoji !== undefined) sh.getRange(row, 3).setValue(cleanEmoji_(item.emoji));
  if (name === old) return;
  [[sheet_(SHEET_TX), 5], [fixedSheet_(), 4]].forEach(function (pair) {
    const s = pair[0];
    const col = pair[1];
    const n = s.getLastRow();
    if (n < 2) return;
    const range = s.getRange(2, col, n - 1, 1);
    const vals = range.getValues();
    let changed = false;
    vals.forEach(function (r) { if (String(r[0]).trim() === old) { r[0] = safeCell_(name); changed = true; } });
    if (changed) range.setValues(vals);
  });
}

/** מחיקה רק מורידה מהרשימה. הוצאות שכבר נרשמו נשארות עם השם הישן. */
function removeCategory_(name) {
  if (String(name || '').trim() === TOTAL_GOAL) throw new Error('הקטגוריה לא נמצאה');
  const row = catRow_(String(name || '').trim());
  if (row < 0) throw new Error('הקטגוריה לא נמצאה');
  if (getCategories_().length <= 1) throw new Error('חייבת להישאר לפחות קטגוריה אחת');
  catsSheet_().deleteRow(row);
}

// =====================================================================
//  סיכומים (פונקציות "טהורות", נבדקות גם מחוץ לגוגל)
// =====================================================================

function fmt(n) {
  const r = Math.round(Number(n) || 0);
  const s = String(Math.abs(r)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return (r < 0 ? '-' : '') + s;
}

/** אימוג'ים שהמשתמשת בחרה לקטגוריות (נטען מהטבלה לפני בניית סיכום). */
let customEmoji_ = {};

function emoji(cat) {
  return customEmoji_[cat] || EMOJI[cat] || '•';
}

function monthKey(d) {
  return Utilities.formatDate(d, TZ, 'yyyy-MM');
}

function prevMonthKey(key) {
  let y = Number(key.slice(0, 4));
  let m = Number(key.slice(5, 7)) - 1;
  if (m === 0) { m = 12; y--; }
  return y + '-' + (m < 10 ? '0' + m : String(m));
}

function monthLabel(key) {
  return MONTHS[Number(key.slice(5, 7)) - 1] + ' ' + key.slice(0, 4);
}

function sumOf_(list) {
  return list.reduce(function (s, t) { return s + t.amount; }, 0);
}

function sumByCat_(list) {
  const out = {};
  list.forEach(function (t) { out[t.cat] = (out[t.cat] || 0) + t.amount; });
  return out;
}

function sortedEntries_(obj) {
  return Object.keys(obj).map(function (k) { return [k, obj[k]]; })
    .sort(function (a, b) { return b[1] - a[1]; });
}

function cmpPrev_(v, p) {
  if (!p) return '';
  const d = Math.round((v - p) / p * 100);
  if (d === 0) return ' (כמו בחודש שעבר)';
  return d > 0 ? ' (↑ ' + d + '% מחודש שעבר)' : ' (↓ ' + (-d) + '% מחודש שעבר)';
}

function goalLines_(byCat, totalExp, goals, isFinal) {
  const names = Object.keys(goals).filter(function (k) { return goals[k] > 0; });
  if (!names.length) return [];
  const single = names.length === 1;
  const lines = ['', single ? '🎯 היעד החודשי:' : (isFinal ? '🎯 יעדים:' : '🎯 יעדים החודש:')];
  let met = 0;
  names.forEach(function (cat) {
    const goal = goals[cat];
    const spent = cat === TOTAL_GOAL ? totalExp : (byCat[cat] || 0);
    const label = cat === TOTAL_GOAL ? 'כל ההוצאות' : cat;
    if (isFinal) {
      if (spent <= goal) {
        met++;
        lines.push('✅ ' + label + ': ' + fmt(spent) + ' מתוך ' + fmt(goal));
      } else {
        lines.push('❌ ' + label + ': ' + fmt(spent) + ' מתוך ' + fmt(goal) + ' (חריגה של ' + fmt(spent - goal) + ')');
      }
    } else {
      const pct = Math.round(spent / goal * 100);
      const icon = pct >= 100 ? '🚨' : pct >= 80 ? '⚠️' : '🟢';
      lines.push(icon + ' ' + label + ': ' + fmt(spent) + ' מתוך ' + fmt(goal) + ' (' + pct + '%)');
    }
  });
  if (isFinal && single) lines.push(met ? 'עמדת ביעד החודש 👏' : 'הפעם עברת את היעד. חודש חדש, התחלה חדשה.');
  else if (isFinal) lines.push('עמדת ב-' + met + ' מתוך ' + names.length + ' יעדים' + (met === names.length ? ' 👏' : ''));
  return lines;
}

/**
 * כמה מההכנסה כבר יצא, בצבע:
 * ירוק מתחת ל-60%, צהוב מ-60% עד 80%, ואדום מ-80% ומעלה (הגבול).
 */
function incomeStatus_(exp, inc) {
  if (!(inc > 0)) {
    return { pct: null, level: '', icon: '⚪', text: '⚪ עוד לא נרשמה הכנסה החודש, אז אין למה להשוות.' };
  }
  const pct = Math.round(exp / inc * 100);
  const level = pct >= INCOME_LIMIT_PCT ? 'red' : pct >= INCOME_WARN_PCT ? 'yellow' : 'green';
  const icon = level === 'red' ? '🔴' : level === 'yellow' ? '🟡' : '🟢';
  const msg = level === 'red' ? 'עברת את הגבול של ' + INCOME_LIMIT_PCT + '% מההכנסה'
    : level === 'yellow' ? 'מתקרבת לגבול של ' + INCOME_LIMIT_PCT + '% מההכנסה'
      : 'רחוק מהגבול של ' + INCOME_LIMIT_PCT + '% מההכנסה';
  return { pct: pct, level: level, icon: icon, text: icon + ' יצאו ' + pct + '% מההכנסה: ' + msg };
}

/** כמה ימים נשארו בחודש, כולל היום. */
function daysLeftInMonth_(key, now) {
  const y = Number(key.slice(0, 4));
  const m = Number(key.slice(5, 7));
  const last = new Date(y, m, 0).getDate();
  const today = Number(Utilities.formatDate(now, TZ, 'd'));
  return Math.max(1, last - today + 1);
}

/** סיכום חודש. isFinal=true לסיכום של חודש שנגמר. now נדרש רק לסיכום אמצע חודש. */
function buildMonthSummary(txs, key, goals, isFinal, now) {
  const prevKey = prevMonthKey(key);
  const cur = txs.filter(function (t) { return t.key === key; });
  const prev = txs.filter(function (t) { return t.key === prevKey; });
  const curExp = cur.filter(function (t) { return t.type === EXPENSE; });
  const prevExpList = prev.filter(function (t) { return t.type === EXPENSE; });
  const inc = sumOf_(cur.filter(function (t) { return t.type === INCOME; }));
  const exp = sumOf_(curExp);
  const prevExp = sumOf_(prevExpList);
  const byCat = sumByCat_(curExp);
  const prevByCat = sumByCat_(prevExpList);

  const lines = [(isFinal ? '📆 סיכום ' : '📊 ') + monthLabel(key) + (isFinal ? '' : ' (עד עכשיו)'), ''];
  if (!cur.length) {
    lines.push('לא נרשם כלום בחודש הזה.');
    return lines.join('\n');
  }
  lines.push('💰 נכנס: ' + fmt(inc) + ' ₪');
  lines.push('💸 יצא: ' + fmt(exp) + ' ₪' + (isFinal ? cmpPrev_(exp, prevExp) : ''));
  lines.push((inc - exp >= 0 ? '✅' : '🔻') + ' נשאר: ' + fmt(inc - exp) + ' ₪');
  lines.push(incomeStatus_(exp, inc).text);
  if (!isFinal && prevExp) lines.push('(בכל החודש שעבר יצאו ' + fmt(prevExp) + ' ₪)');

  const incCats = sortedEntries_(sumByCat_(cur.filter(function (t) { return t.type === INCOME; })));
  if (incCats.length) {
    lines.push('', 'מאיפה הגיע הכסף:');
    incCats.forEach(function (e) { lines.push(emoji(e[0]) + ' ' + e[0] + ': ' + fmt(e[1]) + ' ₪'); });
  }

  const cats = sortedEntries_(byCat);
  if (cats.length) {
    lines.push('', 'לאן הלך הכסף:');
    cats.forEach(function (e) {
      lines.push(emoji(e[0]) + ' ' + e[0] + ': ' + fmt(e[1]) + ' ₪' + (isFinal ? cmpPrev_(e[1], prevByCat[e[0]] || 0) : ''));
    });
    const fixedSum = sumOf_(curExp.filter(function (t) { return t.pay === FIXED_MARK; }));
    if (fixedSum) lines.push('🔁 מתוכן הוצאות קבועות: ' + fmt(fixedSum) + ' ₪');
  }

  goalLines_(byCat, exp, goals, isFinal).forEach(function (l) { lines.push(l); });

  const top = curExp.slice().sort(function (a, b) { return b.amount - a.amount; }).slice(0, 3);
  if (top.length) {
    lines.push('', 'ההוצאות הכי גדולות:');
    top.forEach(function (t) { lines.push('• ' + (t.desc || t.cat) + ': ' + fmt(t.amount) + ' ₪'); });
  }
  return lines.join('\n');
}

// =====================================================================
//  סיכומים במייל
// =====================================================================

function escapeHtml_(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** כל המספרים של סיכום חודש, במקום אחד (בשביל המייל המעוצב). */
function summaryData_(txs, key, goals, isFinal, now) {
  const prevKey = prevMonthKey(key);
  const cur = txs.filter(function (t) { return t.key === key; });
  const curExp = cur.filter(function (t) { return t.type === EXPENSE; });
  const prevExpList = txs.filter(function (t) { return t.key === prevKey && t.type === EXPENSE; });
  const exp = sumOf_(curExp);
  const prevByCat = sumByCat_(prevExpList);
  const goal = goals[TOTAL_GOAL] || 0;
  return {
    key: key, isFinal: isFinal, empty: !cur.length,
    inc: sumOf_(cur.filter(function (t) { return t.type === INCOME; })),
    exp: exp,
    prevExp: sumOf_(prevExpList),
    cats: sortedEntries_(sumByCat_(curExp)).map(function (e) { return { cat: e[0], amount: e[1], prev: prevByCat[e[0]] || 0 }; }),
    incCats: sortedEntries_(sumByCat_(cur.filter(function (t) { return t.type === INCOME; }))),
    fixedSum: sumOf_(curExp.filter(function (t) { return t.pay === FIXED_MARK; })),
    goal: goal,
    daysLeft: !isFinal && now ? daysLeftInMonth_(key, now) : 0,
    top: curExp.slice().sort(function (a, b) { return b.amount - a.amount; }).slice(0, 3),
  };
}

/**
 * המייל המעוצב: אותו סגנון כמו האפליקציה (ורוד, כרטיס כהה, פסים).
 * בנוי מטבלאות ועיצוב בתוך התגיות, כי ככה תוכנות מייל (Gmail, אייפון) מציגות אותו נכון.
 */
function buildSummaryHtml(d, link) {
  const C = { blush: '#f6d3dd', paper: '#ffffff', ink: '#241a20', plum: '#3a2531', rose: '#d6336c', soft: '#f9a8c4', muted: '#6f5a64', inc: '#23785a', warn: '#f0a63c', over: '#ff6b81', track: '#f6d3dd' };
  const font = "font-family:-apple-system,'Segoe UI',Arial,sans-serif;";
  const e = escapeHtml_;
  const bar = function (pct, color, track, h) {
    const p = Math.max(0, Math.min(100, Math.round(pct)));
    const cells = (p > 0 ? '<td width="' + p + '%" style="background:' + color + ';height:' + h + 'px;border-radius:99px;font-size:0;line-height:0">&nbsp;</td>' : '') +
      (p < 100 ? '<td style="height:' + h + 'px;font-size:0;line-height:0">&nbsp;</td>' : '');
    return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:' + track + ';border-radius:99px;margin-top:6px"><tr>' + cells + '</tr></table>';
  };
  const card = function (inner) {
    return '<tr><td style="padding:0 0 14px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:' + C.paper + ';border-radius:20px"><tr><td style="padding:18px 20px">' + inner + '</td></tr></table></td></tr>';
  };
  const h2 = function (t) { return '<div style="' + font + 'font-size:17px;font-weight:800;color:' + C.ink + ';margin:0 0 6px">' + t + '</div>'; };
  const row = function (label, value, color) {
    return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:10px"><tr>' +
      '<td style="' + font + 'font-size:15px;color:' + C.ink + ';word-break:break-word;padding-left:10px">' + label + '</td>' +
      '<td align="left" style="' + font + 'font-size:15px;font-weight:700;color:' + (color || C.ink) + ';white-space:nowrap">' + value + '</td></tr></table>';
  };

  const title = (d.isFinal ? 'הסיכום של ' : 'אמצע ') + monthLabel(d.key);
  let body = '<tr><td style="padding:4px 4px 14px;' + font + 'font-size:24px;font-weight:800;color:' + C.ink + '">' + e(title) + '</td></tr>';

  if (d.empty) {
    body += card('<div style="' + font + 'font-size:16px;color:' + C.muted + '">לא נרשם כלום בחודש הזה.</div>');
  } else {
    // הכרטיס הכהה
    let hero = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>' +
      '<td valign="bottom" style="' + font + 'color:#d9c7cf;font-size:14px">' + (d.isFinal ? 'יצא בחודש' : 'יצא עד עכשיו') +
      '<div style="' + font + 'font-size:44px;font-weight:800;line-height:1.1;color:#ffffff;margin-top:2px">' + fmt(d.exp) + ' <span style="font-size:22px;color:' + C.soft + '">₪</span></div></td>' +
      '<td valign="bottom" align="left" style="' + font + 'color:#d9c7cf;font-size:14px">נכנס' +
      '<div style="' + font + 'font-size:28px;font-weight:800;line-height:1.2;color:#a8e6c6;margin-top:2px">' + fmt(d.inc) + ' <span style="font-size:16px">₪</span></div></td>' +
      '</tr></table>';
    if (d.isFinal && d.prevExp) {
      const delta = Math.round((d.exp - d.prevExp) / d.prevExp * 100);
      hero += '<div style="' + font + 'font-size:14px;color:#d9c7cf;margin-top:2px">' +
        (delta === 0 ? 'כמו בחודש הקודם' : (delta > 0 ? '↑ ' + delta + '% יותר' : '↓ ' + (-delta) + '% פחות') + ' מהחודש הקודם') + '</div>';
    }
    // כמה מההכנסה יצא: ירוק / צהוב / אדום ביחס לגבול של 80%
    const st = incomeStatus_(d.exp, d.inc);
    const stColor = { green: '#4cc38a', yellow: C.warn, red: C.over }[st.level] || '#9a8791';
    if (st.pct !== null) {
      hero += bar(st.pct, stColor, '#5a4250', 10);
      hero += '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:10px"><tr>' +
        '<td style="' + font + 'font-size:15px;color:#ffffff;font-weight:700">' + st.icon + ' יצאו ' + st.pct + '% מההכנסה</td>' +
        '<td align="left" style="' + font + 'font-size:13px;color:#d9c7cf">הגבול: ' + INCOME_LIMIT_PCT + '%</td></tr></table>' +
        '<div style="' + font + 'font-size:14px;color:#eadde3;margin-top:2px">' + e(st.text.replace(/^\S+ יצאו \d+% מההכנסה: /, '')) + '</div>';
    } else {
      hero += '<div style="' + font + 'font-size:14px;color:#eadde3;margin-top:10px">' + e(st.text) + '</div>';
    }
    if (d.goal) {
      const left = d.goal - d.exp;
      const goalText = left >= 0
        ? (d.isFinal ? 'עמדת ביעד החודש 👏' : '🎯 היעד: ' + fmt(d.exp) + ' מתוך ' + fmt(d.goal) + ' ₪')
        : '🎯 עברת את היעד ב-' + fmt(-left) + ' ₪';
      hero += '<div style="' + font + 'font-size:14px;color:#eadde3;margin-top:8px">' + goalText + '</div>';
    }
    body += '<tr><td style="padding:0 0 14px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:' + C.plum + ';border-radius:24px"><tr><td style="padding:20px 22px">' + hero + '</td></tr></table></td></tr>';

    // לאן הלך הכסף
    if (d.cats.length) {
      const max = d.cats[0].amount;
      let inner = h2('לאן הלך הכסף');
      d.cats.forEach(function (c) {
        inner += row(emoji(c.cat) + ' ' + e(c.cat), fmt(c.amount) + ' ₪') + bar(c.amount / max * 100, C.rose, C.track, 8);
        if (d.isFinal && c.prev) {
          const dd = Math.round((c.amount - c.prev) / c.prev * 100);
          inner += '<div style="' + font + 'font-size:13px;color:' + C.muted + ';margin-top:2px">' +
            (dd === 0 ? 'כמו בחודש הקודם' : (dd > 0 ? '↑ ' + dd + '% יותר' : '↓ ' + (-dd) + '% פחות') + ' מהחודש הקודם') + '</div>';
        }
      });
      if (d.fixedSum) inner += '<div style="' + font + 'font-size:14px;color:' + C.muted + ';margin-top:14px">🔁 מתוכן הוצאות קבועות: ' + fmt(d.fixedSum) + ' ₪</div>';
      body += card(inner);
    }

    // מאיפה הגיע הכסף
    if (d.incCats.length) {
      let inner = h2('מאיפה הגיע הכסף');
      d.incCats.forEach(function (c) { inner += row(emoji(c[0]) + ' ' + e(c[0]), fmt(c[1]) + ' ₪', C.inc); });
      body += card(inner);
    }

    // ההוצאות הכי גדולות
    if (d.top.length) {
      let inner = h2('ההוצאות הכי גדולות');
      d.top.forEach(function (t) { inner += row(emoji(t.cat) + ' ' + e(t.desc || t.cat), fmt(t.amount) + ' ₪'); });
      body += card(inner);
    }
  }

  if (link) {
    body += '<tr><td align="center" style="padding:6px 0 10px">' +
      '<a href="' + e(link) + '" style="' + font + 'display:inline-block;background:' + C.ink + ';color:#ffffff;text-decoration:none;font-weight:800;font-size:17px;padding:14px 28px;border-radius:16px">לפתיחת האפליקציה</a></td></tr>';
  }

  return '<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>' +
    '<body style="margin:0;padding:0;background:' + C.blush + '">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:' + C.blush + '" dir="rtl"><tr><td align="center" style="padding:18px 12px">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px" dir="rtl">' + body + '</table>' +
    '</td></tr></table></body></html>';
}

function sendSummaryEmail_(subject, text, data) {
  const link = appLink_();
  MailApp.sendEmail({
    to: Session.getEffectiveUser().getEmail(), subject: subject, body: text,
    htmlBody: buildSummaryHtml(data, link), name: 'הכסף שלי',
  });
}

/** סיכום אמצע החודש: מה יצא עד עכשיו, וכמה נשאר עד סוף החודש. */
function sendMidMonthSummary_(now) {
  const key = monthKey(now);
  const txs = readTx_();
  const goals = getGoals_();
  getCatEmojis_();
  sendSummaryEmail_('📊 אמצע ' + monthLabel(key) + ': איפה את עומדת',
    buildMonthSummary(txs, key, goals, false, now), summaryData_(txs, key, goals, false, now));
}

/** סיכום של חודש שנגמר. */
function sendMonthEndSummary_(now) {
  const lastKey = prevMonthKey(monthKey(now));
  const txs = readTx_();
  const goals = getGoals_();
  getCatEmojis_();
  sendSummaryEmail_('📆 הסיכום של ' + monthLabel(lastKey),
    buildMonthSummary(txs, lastKey, goals, true), summaryData_(txs, lastKey, goals, true));
}

/**
 * רץ כל בוקר לבד: רושם הוצאות קבועות שהגיע יום החיוב שלהן,
 * וב-15 לחודש שולח סיכום אמצע חודש, וב-1 לחודש סיכום של החודש שנגמר.
 */
function dailyCheck() {
  const now = new Date();
  chargeDueFixed_(now);
  const day = Utilities.formatDate(now, TZ, 'd');
  if (day === String(MIDMONTH_DAY)) sendMidMonthSummary_(now);
  else if (day === '1') sendMonthEndSummary_(now);
}

/** לבדיקה: שולח עכשיו את שני סוגי הסיכום (אמצע החודש הנוכחי, וסוף החודש הקודם). */
function sendTestEmails() {
  const now = new Date();
  sendMidMonthSummary_(now);
  sendMonthEndSummary_(now);
  Logger.log('נשלחו שני מיילים ל-' + Session.getEffectiveUser().getEmail());
}

// =====================================================================
//  התקנה ותחזוקה (מריצים מהעורך)
// =====================================================================

function appLink_() {
  const key = props_().getProperty('APP_KEY');
  if (!key || WEBAPP_URL.indexOf('הדביקי') === 0) return '';
  return APP_URL + '#api=' + encodeURIComponent(WEBAPP_URL) + '&k=' + key;
}

/** מריצים פעם אחת בהתקנה. אפשר להריץ שוב בלי למחוק נתונים. */
function setup() {
  if (!/^https:\/\/script\.google\.com\/.+\/exec$/.test(WEBAPP_URL)) {
    throw new Error('צריך להדביק בשורה WEBAPP_URL את הכתובת שמסתיימת ב-/exec');
  }
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('צריך לפתוח את העורך מתוך הטבלה (Extensions > Apps Script)');
  const props = props_();
  props.setProperty('SS_ID', ss.getId());
  ss.setSpreadsheetTimeZone(TZ);
  buildSheets_(ss);
  if (!props.getProperty('APP_KEY')) props.setProperty('APP_KEY', newKey_());
  resetTriggers_();

  const link = appLink_();
  MailApp.sendEmail({
    to: Session.getEffectiveUser().getEmail(),
    subject: '🔑 הקישור האישי שלך לאפליקציה "הכסף שלי"',
    name: 'הכסף שלי',
    body: 'זה הקישור האישי שלך. פתחי אותו מהאייפון ב-Safari:\n\n' + link + '\n\nלא להעביר את הקישור לאף אחד: מי שיש לו אותו יכול לראות את ההוצאות שלך.',
    htmlBody: '<div dir="rtl" style="font-family:Arial,sans-serif;font-size:16px;line-height:1.7">' +
      'זה הקישור האישי שלך. פתחי אותו מהאייפון ב-Safari:<br><br>' +
      '<a href="' + escapeHtml_(link) + '" style="font-size:20px;color:#6b3fd4">👉 לפתיחת האפליקציה</a><br><br>' +
      '🔒 לא להעביר את הקישור לאף אחד: מי שיש לו אותו יכול לראות את ההוצאות שלך.</div>',
  });

  Logger.log('✅ ההתקנה הושלמה!');
  Logger.log('נשלח אלייך מייל עם הקישור האישי לאפליקציה. פתחי אותו מהאייפון.');
}

/** אם הקישור האישי הגיע למישהו אחר: יוצר קישור חדש (הישן מפסיק לעבוד). */
function newLink() {
  props_().setProperty('APP_KEY', newKey_());
  setup();
}

function newKey_() {
  return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
}

function resetTriggers_() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('dailyCheck').timeBased().everyDays(1).atHour(SUMMARY_HOUR).inTimezone(TZ).create();
}

function buildSheets_(ss) {
  const headerStyle = function (range) {
    range.setFontWeight('bold').setBackground('#f1e8ff').setHorizontalAlignment('center');
  };

  // תנועות
  let tx = ss.getSheetByName(SHEET_TX);
  if (!tx) {
    const sheets = ss.getSheets();
    if (sheets.length === 1 && sheets[0].getLastRow() === 0) {
      tx = sheets[0].setName(SHEET_TX);
    } else {
      tx = ss.insertSheet(SHEET_TX, 0);
    }
  }
  if (tx.getLastRow() === 0) {
    tx.appendRow(['תאריך', 'סוג', 'סכום', 'מה', 'קטגוריה', 'אמצעי תשלום', 'חודש', 'נרשם ב', 'מזהה']);
  }
  tx.setRightToLeft(true);
  tx.setFrozenRows(1);
  headerStyle(tx.getRange(1, 1, 1, 9));
  tx.getRange('A:A').setNumberFormat('dd/MM/yyyy');
  tx.getRange('C:C').setNumberFormat('#,##0.##');
  tx.getRange('G:G').setNumberFormat('@');
  tx.getRange('H:H').setNumberFormat('dd/MM/yyyy HH:mm');
  tx.setColumnWidth(4, 180);

  // קטגוריות ויעדים
  let cats = ss.getSheetByName(SHEET_CATS);
  if (!cats) cats = ss.insertSheet(SHEET_CATS);
  if (cats.getLastRow() === 0) {
    const rows = [['קטגוריה', 'יעד חודשי (₪)'], [TOTAL_GOAL, '']];
    BASE_CATEGORIES.forEach(function (c) { rows.push([c, '']); });
    cats.getRange(1, 1, rows.length, 2).setValues(rows);
  }
  cats.setRightToLeft(true);
  cats.setFrozenRows(1);
  headerStyle(cats.getRange(1, 1, 1, 2));
  cats.setColumnWidth(1, 160);

  // סיכום (נוסחאות שמתעדכנות לבד)
  let sum = ss.getSheetByName(SHEET_SUMMARY);
  if (!sum) sum = ss.insertSheet(SHEET_SUMMARY, 1);
  sum.setRightToLeft(true);
  sum.getRange('A1').setValue('הכנסות והוצאות לפי חודש').setFontWeight('bold');
  sum.getRange('A2').setFormula(
    "=IFERROR(TRANSPOSE(QUERY('" + SHEET_TX + "'!A2:I,\"select G, sum(C) where C is not null group by G pivot B label G 'חודש'\",0)),\"עוד אין נתונים\")");
  sum.getRange('A7').setValue('הוצאות לפי קטגוריה וחודש').setFontWeight('bold');
  sum.getRange('A8').setFormula(
    "=IFERROR(QUERY('" + SHEET_TX + "'!A2:I,\"select E, sum(C) where B='" + EXPENSE + "' and C is not null group by E pivot G label E 'קטגוריה'\",0),\"עוד אין נתונים\")");
  sum.setColumnWidth(1, 160);
}
