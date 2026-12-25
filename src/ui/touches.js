'use strict';
/* اللمسات الاحترافية في الواجهة (تستعمل أدوات app.js وقت التشغيل). كل واحدة خلف مفتاح في الإعدادات */

// اختيار أبيض وأسود (الأصل في كل مرة) أو ملوّن
function toneSeg(onpick) {
  const tone = h('div', { class: 'evtone', role: 'group', 'aria-label': 'لون الطباعة' }, [[false, 'أبيض وأسود'], [true, 'ملوّن']].map(([v, t]) => h('button', { type: 'button', 'data-tone': v ? 'color' : 'bw', 'aria-pressed': String(!v), onclick: e => { for (const b of tone.children) b.setAttribute('aria-pressed', String(b === e.currentTarget)); onpick(v); } }, h('span', { class: 'evsw' + (v ? ' c' : ''), 'aria-hidden': 'true' }, [1, 2, 3].map(() => h('i', {}))), t)));
  return tone;
}
// معاينة PDF قبل الحفظ: النافذة تفتحها العملية الرئيسية، والقرار هنا
// args دالة(ملوّن) = يُعرض اختيار اللون في النافذة وتُعاد المعاينة عند تغييره، ويصل الاختيار إلى doExport
async function previewThen(kind, args, doExport) {
  const tone = typeof args === 'function', at = color => (tone ? args(color) : args);
  let color = false;
  const show = async () => { const r = await waiting(window.hr.preview(kind, ...at(color))); if (!r.ok) toast(r.error, true); return r.ok && r.data; };
  if (S.feat.preview && !(await show())) return; // خطأ، أو تراجع بعد تنبيه قدرة الحاسبة
  if (S.feat.preview || tone) {
    const ok = await new Promise(res => {
      const done = v => { m.close(); res(v); };
      const m = modal(S.feat.preview ? 'معاينة PDF' : 'حفظ PDF', h('div', {}, h('input', { type: 'hidden' }), S.feat.preview ? h('p', {}, 'راجع الصفحات في نافذة المعاينة ثم اختر.') : null,
        tone ? toneSeg(safe(async v => { color = v; if (S.feat.preview) await show(); })) : null,
        h('div', { class: 'actions' }, h('button', { class: 'btn', id: 'pvSave', onclick: () => done(true) }, 'حفظ'), h('button', { class: 'btn sec', id: 'pvCancel', onclick: () => done(false) }, 'إلغاء'))), { narrow: true, onDismiss: () => res(false) });
    });
    if (S.feat.preview) await window.hr.closePreview();
    if (!ok) return;
  }
  await doExport(color);
}
// عملية طويلة: يعرف المستخدم أن البرنامج يعمل، ثم يُفحص هل فاقت قدرة الحاسبة
async function waiting(work) {
  const timer = setTimeout(() => toast('جارٍ تجهيز الملف، لا تغلق البرنامج…'), 1500);
  try { return await work; } finally { clearTimeout(timer); capacityCheck(); }
}

// ---------- قدرة الحاسبة ----------
const CAP = { shown: new Set() };
// نافذة تنبيه مرة واحدة لكل سبب في الجلسة؛ البطاقة في الرئيسية تبقى
async function capacityCheck() {
  const r = await window.hr.call('getCapacity');
  if (!r.ok || document.getElementById('capacityBox')) return;
  const fresh = r.data.messages.filter(m => m.level === 'over' && !CAP.shown.has(m.text.slice(0, 25)));
  if (!fresh.length) return;
  fresh.forEach(m => CAP.shown.add(m.text.slice(0, 25)));
  const m = modal('تنبيه: قدرة الحاسبة', h('div', { id: 'capacityBox' }, fresh.map(x => h('div', { class: 'warnbox' }, x.text)), h('p', { class: 'muted small' }, 'بياناتك محفوظة ولم تتأثر.'),
    h('div', { class: 'actions' }, h('button', { class: 'btn', id: 'capOk', onclick: () => m.close() }, 'فهمت'))), { narrow: true });
}
function capacityCard(c) {
  if (!c || !c.messages.length) return '';
  const gb = mb => (mb == null ? '—' : mb >= 1024 ? `${(mb / 1024).toFixed(1)}GB` : `${mb}MB`);
  return card('قدرة الحاسبة', c.messages.map(m => h('div', { class: 'warnbox' }, m.text)),
    h('p', { class: 'muted small', id: 'capacityFacts' }, `${staffText(c.employees)} · البيانات ${c.dbMB}MB · النسخ ${gb(c.backupsMB)} · الفارغ على القرص ${gb(c.diskFreeMB)} · الذاكرة ${gb(c.ramMB)}، المتاح منها ${gb(c.ramFreeMB)}`));
}

// جدول طويل: أول 150 صفاً فوراً، والباقي عند الوصول إليه بالتمرير
const ROWS_STEP = 150;
function lazyRows(body, list, make, span, first = 0) {
  body._more?.disconnect(); body._more = null;
  const fill = (a, b) => list.slice(a, b).flatMap((x, i) => make(x, a + i)).filter(Boolean);
  let at = Math.max(ROWS_STEP, first);
  body.replaceChildren(...fill(0, at));
  if (list.length <= at) return body;
  const last = h('tr', { class: 'more-row' }, h('td', { class: 'empty', colspan: String(span) }, ''));
  const label = () => { last.firstChild.textContent = `يظهر ${at} من ${list.length}. مرّر للأسفل لعرض المزيد`; };
  const seen = new IntersectionObserver(es => {
    if (!es.some(e => e.isIntersecting)) return;
    last.before(...fill(at, at + ROWS_STEP)); at += ROWS_STEP;
    seen.unobserve(last);
    if (at >= list.length) { seen.disconnect(); last.remove(); } else { label(); seen.observe(last); }
  });
  body._more = seen; label(); body.append(last); seen.observe(last);
  return body;
}

// رسالة حفظ الإجازة، ومعها «تراجع» لعشر ثوانٍ
function leaveSaved(id, msg, refresh) {
  if (!S.feat.undo) return toast(msg);
  document.getElementById('undo')?.remove();
  const box = h('div', { id: 'undo', class: 'toast', role: 'status' }, h('span', {}, msg),
    h('button', { class: 'btn sec sm', id: 'undoBtn', onclick: safe(async () => { box.remove(); await call('cancelLeave', id, 'تراجع'); toast('أُلغيت الإجازة'); await refresh(); }) }, 'تراجع'));
  document.body.append(box);
  setTimeout(() => box.remove(), 10000);
}

// بحث سريع أعلى كل الشاشات: يفتح ملف الموظف
function quickSearch() {
  if (!S.feat.search) return null;
  const list = h('div', { class: 'quick-list' });
  const input = h('input', { type: 'text', id: 'quick', placeholder: 'بحث سريع عن موظف…', 'aria-label': 'بحث سريع عن موظف', autocomplete: 'off' });
  const close = () => { clear(list); input.value = ''; };
  let seq = 0;
  input.addEventListener('input', safe(async () => {
    const mine = ++seq, q = input.value.trim();
    const rows = q ? await call('listEmployees', { q }) : [];
    if (mine !== seq) return;
    clear(list);
    rows.slice(0, 8).forEach(e => list.append(h('button', { onclick: () => { close(); profile(e.id); } }, e.full_name)));
    if (rows.length > 8) list.append(h('span', { class: 'muted small', id: 'quickMore' }, `و${rows.length - 8} غيرهم: اكتب المزيد من الاسم`));
    if (q && !rows.length) list.append(h('span', { class: 'muted small' }, 'لا يوجد'));
  }));
  input.addEventListener('keydown', e => { if (e.key === 'Enter') list.querySelector('button')?.click(); else if (e.key === 'Escape') close(); });
  return h('div', { class: 'quick' }, input, list);
}

async function touchesCard() {
  const list = await call('listFeatures');
  const groups = [...new Set(list.map(f => f.group))];
  return h('div', { class: 'card', id: 'touches' }, h('h2', {}, 'اللمسات الاحترافية'), h('p', { class: 'muted small' }, 'ضع العلامة لتفعيل أي منها، وأزلها لإيقافه.'),
    groups.map(g => [h('h3', {}, g), h('div', { class: 'checks' }, list.filter(f => f.group === g).map(f => {
      const box = h('input', { type: 'checkbox', checked: f.on, 'data-feat': f.key });
      box.addEventListener('change', safe(async () => { await call('setFeature', f.key, box.checked); S.feat = await call('getFeatures'); shell(); await render(); }));
      return h('label', { class: 'chk' }, box, f.label);
    }))]));
}
