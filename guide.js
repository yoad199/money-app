'use strict';
// כפתור "העתקת הקוד": הקוד נטען מראש כשהדף נפתח, וההעתקה קורית מיד בלחיצה.
(function () {
  const btn = document.getElementById('copyCode');
  const status = document.getElementById('copyStatus');
  if (!btn) return;

  let code = '';
  fetch('code.gs', { cache: 'no-store' })
    .then(function (r) { return r.ok ? r.text() : ''; })
    .then(function (t) { if (t.indexOf('WEBAPP_URL') >= 0) code = t; })
    .catch(function () {});

  function done() {
    btn.classList.add('ok');
    btn.textContent = '✓ הקוד הועתק';
    status.textContent = 'מעולה! עכשיו ממשיכים לשלב 3 ומדביקים.';
  }

  function fail() {
    status.textContent = 'ההעתקה לא הצליחה. השתמשי בקישור "הורדת הקוד כקובץ" שמתחת.';
  }

  // דרך גיבוי לדפדפנים שלא מאפשרים את הדרך החדשה
  function legacyCopy(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.className = 'offscreen';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove();
    return ok;
  }

  btn.addEventListener('click', function () {
    if (!code) {
      status.textContent = 'הקוד עוד נטען, נסי שוב בעוד רגע…';
      return;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(code).then(done, function () {
        if (legacyCopy(code)) done(); else fail();
      });
    } else if (legacyCopy(code)) {
      done();
    } else {
      fail();
    }
  });
})();
