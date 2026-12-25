'use strict';
/* واجهة عربية RTL بلا مكتبات. كل النصوص تُدرج عبر DOM (لا innerHTML) فلا حقن ولا انتهاك للـ CSP. */
const D = globalThis.HRDates;
const root = document.getElementById('app');

// ---------- أدوات ----------
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'selected') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  const add = k => { if (Array.isArray(k)) k.forEach(add); else if (k != null && k !== false) el.append(k.nodeType ? k : document.createTextNode(String(k))); };
  kids.forEach(add);
  if (tag === 'table') markColumns(el);
  return el;
}
// شكل موحّد لكل الجداول: الاسم من اليمين بخط أعرض، والنص الحر من اليمين، والعنوان أهدأ، وما عداها في الوسط (styles.css: .nc .tc .hc .xc)
const COLUMN_KIND = { nc: /^(الاسم|الموظف|صاحب الدوام|البديل|الدورة|الملف)$/, tc: /^(التفاصيل|ملاحظة|ملاحظات|الوصف|السبب|قبل|بعد|النتيجة|العنوان في الملف|التصنيف المقترح)$/, hc: /^(العنوان|العنوان الوظيفي|المنصب)$/, xc: /^(ت|المركز)$/ };
function markColumns(table) {
  const row = table.tHead?.rows[table.tHead.rows.length - 1];
  [...(row?.cells || [])].forEach((c, i) => { for (const [k, re] of Object.entries(COLUMN_KIND)) if (re.test(c.textContent.trim())) table.classList.add(k + (i + 1)); });
}
const clear = el => { while (el.firstChild) el.removeChild(el.firstChild); return el; };
function toast(msg, err) {
  let box = document.getElementById('toast');
  if (!box) { box = h('div', { id: 'toast' }); document.body.append(box); }
  // أسماء الملفات اللاتينية والتواريخ ISO تُعزل كي لا يتبعثر ترتيبها داخل الجملة العربية
  const parts = String(msg).split(/(hr-[\w.-]+\.(?:db|enc|json|pdf)|\d{4}-\d{2}-\d{2})/);
  const t = h('div', { class: 'toast' + (err ? ' err' : ''), role: err ? 'alert' : 'status' }, parts.map((p, i) => (i % 2 ? h('bdi', { class: 'file' }, p) : p)));
  box.append(t);
  while (box.children.length > 3) box.firstChild.remove(); setTimeout(() => t.remove(), err ? 7000 : 3500);
}
// تنبيه الإغلاق: ما كتبه المستخدم ولم يُحفظ (النوافذ، والنماذج داخل الشاشات). حقول البحث والتصفية لا تُحسب
const READ_CALL = /^(get|list|preview|build|check|auditView|authStatus|appInfo|pinStatus|backups|promotionReport|activityRepeats|activitySummary|employeeActivity|lock|login|leaveWarnings|swapWarnings)/;
const typedIn = new Map(); // الحقل ← قيمته قبل الكتابة
document.addEventListener('focusin', e => { if (e.target.matches?.('input, textarea')) e.target.valueAtFocus = e.target.value; });
document.addEventListener('input', e => {
  const el = e.target;
  if (!el.matches('textarea, input[type=text], input[type=number], input:not([type])') || el.closest('.quick') || /بحث/.test((el.getAttribute('aria-label') || '') + (el.placeholder || ''))) return;
  if (!el.closest('.modal') && !['duty', 'letters', 'courses', 'settings', 'wajbas', 'promo', 'tracks'].includes(document.getElementById('main')?.dataset.view)) return;
  if (!typedIn.has(el)) typedIn.set(el, el.valueAtFocus ?? '');
});
const hasUnsaved = () => EV.dirty || [...typedIn].some(([el, was]) => el.isConnected && el.value !== was);
window.addEventListener('beforeunload', e => { if (hasUnsaved()) { e.preventDefault(); e.returnValue = ''; } });

async function call(name, ...args) {
  // الأرقام الهندية المكتوبة في الحقول تُخزَّن 0–9؛ كلمات السر وPIN تمر كما هي
  const SECRET = ['login', 'restoreLatest', 'setupLogin', 'recoverLogin', 'addUser', 'resetUserPassword', 'updateMe', 'newRecovery', 'unlockBundledUpdate', 'checkLastBackup', 'unlock', 'setPin', 'removePin', 'setViewerPin', 'removeViewerPin', 'backupNow', 'restoreBackup', 'setBackupPassword', 'setDbPassword', 'openVault'];
  const latin = v => (typeof v === 'string' ? HRDigits.toLatin(v) : Array.isArray(v) ? v.map(latin) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'admin_password' ? x : latin(x)])) : v);
  const start = Date.now();
  const r = await window.hr.call(name, ...(SECRET.includes(name) ? args : latin(args)));
  if (Date.now() - start >= 5000) capacityCheck();
  if (!r.ok) { toast(r.error, true); const e = new Error(r.error); e.handled = true; throw e; }
  if (!READ_CALL.test(name)) typedIn.clear(); // حُفظ شيء: ما كُتب قبله لم يعد معلّقاً
  return r.data;
}
const safe = fn => async (...a) => { try { await fn(...a); } catch (e) { if (!e.handled) { console.error(e); toast('خطأ غير متوقع: ' + e.message, true); } } };
// الأوقات تُخزَّن UTC وتُعرض بتوقيت الجهاز
const localTime = ts => { const d = new Date(ts); return Number.isNaN(d.getTime()) ? ts : new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().replace('T', ' ').slice(0, 19); };
// حقل تاريخ: الكتابة باقية، وزر يفتح تقويماً
function datePick(input) {
  const cal = h('input', { type: 'date', class: 'cal-input', tabindex: -1, 'aria-hidden': 'true' });
  cal.addEventListener('change', () => { if (!cal.value) return; input.value = Digits.show(cal.value); input.dispatchEvent(new Event('input', { bubbles: true })); });
  const open = e => {
    e.preventDefault();
    const v = HRDigits.toLatin(input.value.trim());
    cal.value = D.isValidISO(v) ? v : D.todayISO();
    try { cal.showPicker(); } catch { cal.focus(); }
  };
  return h('div', { class: 'datepick' }, input, h('button', { type: 'button', class: 'cal-btn', 'aria-label': 'فتح التقويم', title: 'فتح التقويم', onclick: open }, icon('cal')), cal);
}
const fmtDate = iso => (iso && D.formatDateAr(iso) ? D.formatDateAr(iso).long : '—');

const S = { cat: null, view: 'home', f: { q: '', track_id: '', group: '', section: '', title_group: '', status: '', includeHidden: false, sort: 'staff', desc: false }, trackId: null, info: null };
const L = () => S.cat.labels;
const byId = (arr, id) => arr.find(x => x.id === Number(id));

function badge(text, cls) { return h('span', { class: 'badge ' + cls }, text); }
const rowBadge = s => (s ? badge(L().ladderStatus[s], 'b-' + s) : null);

const FOCUSABLE = 'button:not(:disabled), input:not(:disabled):not([type=hidden]):not(.cal-input), select:not(:disabled), textarea:not(:disabled), summary, [tabindex="0"]';
function modal(title, body, { narrow, onDismiss } = {}) {
  const opener = document.activeElement;
  // النقر خارج النافذة لا يغلقها إن كان فيها حقول، كي لا يضيع ما كُتب
  const bg = h('div', { class: 'modal-bg', onmousedown: e => { if (e.target === bg && !box.querySelector('input,select,textarea')) dismiss(); } });
  // إرجاع التركيز إلى ما فتح النافذة، أو إلى النافذة التي تحتها
  const close = () => {
    if (!bg.isConnected) return;
    bg.remove();
    const under = [...document.querySelectorAll('.modal')].pop();
    if (opener?.isConnected && opener !== document.body) opener.focus();
    else under?.querySelector(FOCUSABLE)?.focus();
  };
  const dismiss = () => { close(); if (onDismiss) onDismiss(); };
  const box = h('div', { class: 'modal' + (narrow ? ' narrow' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': title, tabindex: -1 },
    h('button', { class: 'modal-x', 'aria-label': 'إغلاق النافذة', onclick: () => dismiss() }, '×'), h('h2', {}, title), body);
  bg.append(box); document.body.append(bg);
  let typed = false;
  bg.addEventListener('input', () => { typed = true; });
  bg.addEventListener('keydown', e => {
    // Esc يغلق النافذة ما لم يكن فيها ما كُتب (قرار 63)؛ عندها ينقل التركيز إلى زر الإغلاق
    if (e.key === 'Escape') { e.preventDefault(); if (typed) box.querySelector('.modal-x').focus(); else dismiss(); return; }
    if (e.key !== 'Tab') return;
    const list = [...box.querySelectorAll(FOCUSABLE)].filter(el => el.getClientRects().length);
    if (!list.length) return;
    const first = list[0], last = list[list.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === box)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
  box.focus();
  return { close, box };
}
// الأحمر للحذف والإلغاء وما لا يُسترجع فقط
const DANGER = /إلغاء|حذف|إبطال|إخفاء|إزالة|استعادة|تجاهل|رغم التشابه|إرجاع/;
function confirmBox(msg, okText = 'تأكيد') {
  return new Promise(res => {
    const m = modal('تأكيد', h('div', {}, h(msg?.nodeType ? 'div' : 'p', {}, msg), h('div', { class: 'actions' },
      h('button', { class: DANGER.test(okText) ? 'btn danger' : 'btn', id: 'confirmOk', onclick: () => { m.close(); res(true); } }, okText),
      h('button', { class: 'btn sec', onclick: () => { m.close(); res(false); } }, /إلغاء/.test(okText) ? 'رجوع' : 'إلغاء'))), { narrow: true, onDismiss: () => res(false) });
    m.box.querySelector('.actions .sec').focus();
  });
}
function field(label, input, cls) { return h('label', { class: 'f ' + (cls || '') }, label, input); }
function dateField(label, value) {
  const inp = h('input', { type: 'text', class: 'ltr', placeholder: '0000-00-00', value: value || '', maxlength: 10 });
  const prev = h('span', { class: 'small muted' }, value ? fmtDate(value) : '');
  inp.addEventListener('input', () => { const v = HRDigits.toLatin(inp.value); prev.textContent = v ? (D.isValidISO(v) ? fmtDate(v) : 'تاريخ غير صالح') : ''; });
  const el = field(label, [datePick(inp), prev]);
  el.get = () => HRDigits.toLatin(inp.value.trim());
  return el;
}
const opt = (v, t, sel) => h('option', { value: v, selected: !!sel }, t);

// ---------- التشغيل ----------
async function boot() {
  if (Look.fresh()) await welcomeScreen();
  const a = await call('authStatus');
  if (a.mode === 'login') return loginScreen(a.last);
  if (a.mode === 'damaged') return damagedScreen(a.last);
  if (a.mode === 'old-password') return oldPasswordScreen();
  if (a.mode === 'setup') return setupScreen();
  await start();
}
async function start() { Digits.set(await call('getDigits')); S.feat = await call('getFeatures'); S.activities = await call('getActivitiesEnabled'); if (!S.activities && S.view === 'activities') S.view = 'home'; S.cat = await call('getCatalog'); S.info = await call('appInfo'); document.body.classList.toggle('viewer', isViewer()); if (isViewer() && !viewerSees(S.view)) S.view = 'home'; shell(); await render(); await notify(); }
// وضع المشاهدة: المنع الفعلي في طبقة البيانات، وهذا يخفي صفحات التعديل وأزراره الرئيسية
const isViewer = () => S.info?.role === 'viewer';
const viewerSees = k => !['settings', 'import', 'complete', 'audit', 'tracks'].includes(k);
// أزرار التعديل تُخفى حسب نصها؛ أزرار التصدير «حفظ PDF/Word» تبقى
const WRITE_BTN = /^(حفظ(?! (PDF|Word))|إضافة|إجازة جماعية|تعديل|حذف|إلغاء (الدورة|الإجازة|التبديل|الرمز|النقل)|إخفاء|إظهار|اقتراح|تطبيق|دورة جديدة|\+|إعطاء النقاط|الأسباب|معاينة وتنفيذ|تنفيذ|تسجيل|رفع|إرفاق|إكمال البيانات|الإعدادات)/;
new MutationObserver(() => {
  if (!isViewer()) return;
  document.querySelectorAll('#main button, .modal button').forEach(b => { if (WRITE_BTN.test(b.textContent.trim())) b.classList.add('vhide'); });
  document.querySelectorAll('#main button').forEach(b => { if (b.textContent.trim() === 'إلغاء') b.classList.add('vhide'); }); // في النوافذ «إلغاء» تعني إغلاقها
  document.querySelectorAll('#main .card > h2').forEach(t => { if (t.textContent.trim() === 'إدخال إجازة') t.parentElement.classList.add('vhide'); });
}).observe(document.body, { childList: true, subtree: true });

// قفل تلقائي بعد 10 دقائق بلا استعمال (تُطلب كلمة السر). طبقة فوق الشاشة كي لا يضيع العمل المفتوح
const IDLE_MS = 10 * 60 * 1000;
let lastActive = Date.now(), overlay = null;
['pointerdown', 'pointermove', 'keydown', 'wheel'].forEach(t => document.addEventListener(t, () => { lastActive = Date.now(); }, { capture: true, passive: true }));
const autoLock = safe(async () => {
  if (overlay || !S.info?.login || !document.getElementById('main') || Date.now() - lastActive < IDLE_MS) return;
  await call('lock');
  const behind = [...document.body.children].filter(el => el.id !== 'toast');
  behind.forEach(el => { el.inert = true; });
  const before = S.info.userName;
  // مستخدم آخر: تُبنى الواجهة من جديد بصلاحيته، ولا يرى ما كان مفتوحاً
  const panel = loginPanel(before, 'قُفل البرنامج لعدم الاستعمال', async r => {
    behind.forEach(el => { el.inert = false; });
    overlay.remove(); overlay = null; lastActive = Date.now();
    if (r.name !== before) { EV.dirty = false; closeAll(); S.view = 'home'; await start(); }
  });
  overlay = h('div', { class: 'idle-lock' }, panel);
  document.body.append(overlay);
  panel.start();
});
setInterval(autoLock, 15000);

const closeAll = () => document.querySelectorAll('.modal-bg, #undo').forEach(x => x.remove());

// القائمة مرتبة حسب العمل: ما يُفتح كل يوم أولاً
const NAV = [
  ['الدوام', [['home', 'الرئيسية'], ['form', 'استمارة الدوام'], ['duty', 'العطل والإجازات'], ['swaps', 'تبديل المناوبة'], ['wajbas', 'الوجبات والرموز']]],
  ['شؤون الموظفين', [['employees', 'الموظفون'], ['complete', 'إكمال البيانات'], ['promo', 'الترقية والإشعارات'], ['courses', 'الدورات'], ['evals', 'التقييم'], ['activities', 'النشاطات'], ['letters', 'كتب الشكر']]],
  ['المتابعة', [['reports', 'التقارير']]],
  ['الإعداد', [['tracks', 'المسارات والسلالم'], ['settings', 'الإعدادات']]]
];
// شاشات تُفتح من داخل الإعدادات، وليست في القائمة
const SETTINGS_VIEWS = [['audit', 'سجل الحركات'], ['import', 'الاستيراد']];
const inSettings = k => SETTINGS_VIEWS.some(v => v[0] === k);
const VIEWS = [...NAV.flatMap(g => g[1]), ...SETTINGS_VIEWS];
// القائمة عند التقريب الكبير: تُفتح بزر، وتُغلق بالاختيار أو Esc أو الضغط خارجها
function navOpen(on) {
  root.classList.toggle('nav-open', on); document.querySelector('.nav-shade')?.remove();
  document.getElementById('menuBtn')?.setAttribute('aria-expanded', String(on));
  if (on) { root.append(h('div', { class: 'nav-shade', onclick: () => navOpen(false) })); document.querySelector('nav button.on')?.focus(); }
}
document.addEventListener('keydown', e => { if (e.key === 'Escape' && root.classList.contains('nav-open')) { navOpen(false); document.getElementById('menuBtn')?.focus(); } });
function shell() {
  clear(root); root.classList.remove('nav-open');
  const go = k => { if (EV.dirty && !window.confirm('توجد تغييرات غير محفوظة. المتابعة دون حفظ؟')) return; EV.dirty = false; S.view = k; shell(); document.querySelector(`nav button[data-view=${k}]`).focus(); window.scrollTo(0, 0); render(); };
  root.append(
    h('header', { class: 'top' }, h('button', { class: 'btn sec menubtn', id: 'menuBtn', 'aria-expanded': 'false', onclick: () => navOpen(!root.classList.contains('nav-open')) }, icon('menu'), 'القائمة'), h('h1', {}, VIEWS.find(v => v[0] === S.view)[1]), quickSearch(),
      h('nav', { 'aria-label': 'أقسام البرنامج' }, h('div', { class: 'brand' }, h('span', { class: 'brand-logo' }), h('span', {}, h('b', {}, 'إدارة الموظفين'), h('small', {}, 'شعبة المراقبة الإلكترونية'))),
        h('div', { class: 'navlist' }, NAV.filter(g => !isViewer() || g[1].some(([k]) => viewerSees(k))).map(([title, items]) => h('div', { class: 'navgroup', role: 'group', 'aria-label': title }, h('span', { class: 'navtitle' }, title),
          items.filter(([k]) => (k !== 'activities' || S.activities) && (!isViewer() || viewerSees(k))).map(([k, t]) => h('button', { class: S.view === k || (k === 'settings' && inSettings(S.view)) ? 'on' : '', 'aria-current': S.view === k ? 'page' : null, 'data-view': k, onclick: () => go(k) }, icon(k), t))))), userBox()),
      isViewer() ? h('p', { class: 'viewer-note', role: 'status' }, 'وضع المشاهدة فقط') : null),
    h('main', { id: 'main', 'data-view': S.view }));
}
const render = safe(async () => {
  const main = clear(document.getElementById('main'));
  if (inSettings(S.view)) main.append(h('div', { class: 'bar' }, h('button', { class: 'btn sec sm', id: 'backToSettings', onclick: safe(() => goto('settings')) }, 'رجوع إلى الإعدادات')));
  await ({ home: viewHome, employees: viewEmployees, tracks: viewTracks, form: viewForm, duty: viewDuty, courses: viewCourses, evals: viewEvals, activities: viewActivities, complete: viewComplete, swaps: viewSwaps, reports: viewReports, wajbas: viewWajbas, promo: viewPromo, letters: viewLetters, import: viewImport, audit: viewAudit, settings: async m => { await viewSettings(m); m.append(await evalSettingsCard(), await photoSettingsCard(), await activitySettingsCard(), ...await extraSettingsCards()); arrangeSettings(m); } })[S.view](main);
});

// ---------- الموظفون ----------
async function viewEmployees(main) {
  const f = S.f;
  const q = h('input', { type: 'text', placeholder: 'بحث بالاسم أو العنوان أو الرقم…', value: f.q, 'aria-label': 'بحث' });
  let timer; q.addEventListener('input', () => { f.q = q.value; clearTimeout(timer); timer = setTimeout(refresh, 180); });
  const sel = (key, label, items) => h('select', { 'aria-label': label, onchange: e => { f[key] = e.target.value; refresh(); } }, opt('', label), items.map(([v, t]) => opt(v, t, String(f[key]) === String(v))));
  const sortSel = h('select', { 'aria-label': 'فرز', onchange: e => { f.sort = e.target.value; refresh(); } },
    [['staff', 'فرز: القائمة الرسمية'], ['name', 'فرز: الاسم'], ['title', 'فرز: العناوين'], ['grade', 'فرز: الدرجة'], ['group', 'فرز: المجموعة']].map(([v, t]) => opt(v, t, f.sort === v)));
  const count = h('span', { class: 'muted' });
  const wrap = h('div', { class: 'tablewrap' });
  main.append(h('div', { class: 'bar' }, q,
    sel('track_id', 'كل المسارات', S.cat.tracks.map(t => [t.id, t.name])),
    sel('group', 'كل المجموعات', Object.entries(L().group)),
    sel('section', 'كل الوحدات', Object.entries(UNIT_NAMES)),
    sel('title_group', 'كل العناوين', Object.entries(HRRoles.TITLE_NAMES)),
    sortSel,
    h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: f.includeHidden, onchange: e => { f.includeHidden = e.target.checked; refresh(); } }), 'المخفيّون'),
    h('span', { class: 'grow' }), count,
    h('button', { class: 'btn', id: 'newEmp', onclick: () => employeeForm(null) }, '+ موظف جديد')), wrap);
  async function refresh() {
    const rows = await call('listEmployees', f);
    count.textContent = staffText(rows.length);
    const kind = e => HRRoles.titleGroup(e.title || e.raw_title);
    clear(wrap).append(h('table', {}, h('thead', {}, h('tr', {}, ['ت', 'الاسم', 'العنوان', 'المسار / الاختصاص', 'الدرجة', 'المرتبة', 'المجموعة', 'الوحدة', 'البيانات'].map(t => h('th', {}, t)))),
      lazyRows(h('tbody', {}), rows.length ? rows : [null], (e, i) => (!e ? h('tr', {}, h('td', { class: 'empty', colspan: 9 }, 'لا يوجد موظفون مطابقون. غيّر البحث أو التصفية.')) : [f.sort === 'title' && (!i || kind(e) !== kind(rows[i - 1])) ? titleRow(kind(e), rows.filter(x => kind(x) === kind(e)).length, 9) : null, h('tr', { class: 'click' + (e.is_hidden ? ' dim' : '') + (e.responsibility ? ' lead' : ''), tabindex: 0, onclick: () => profile(e.id), onkeydown: ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); profile(e.id); } } },
        h('td', {}, i + 1), h('td', {}, e.full_name, e.responsibility ? h('div', { class: 'role-tag' }, ROLE_NAMES[e.responsibility]) : null, e.is_hidden ? badge(e.hidden_from > D.todayISO() ? 'يُخفى من ' + fmtDate(e.hidden_from) : 'مخفي', 'b-unconfirmed') : null),
        h('td', {}, e.title || e.raw_title || '—', e.grade_confirm === 'needs_confirm' ? badge('يحتاج تأكيد', 'b-confirm') : ['verified', 'suggested'].includes(e.row_status) ? null : rowBadge(e.row_status)),
        h('td', {}, [e.track_name, e.specialty_name].filter(Boolean).join(' / ') || '—'),
        h('td', {}, e.grade ?? '—'), h('td', {}, e.rank ?? '—'),
        h('td', {}, L().group[e.grp] || '—'), h('td', {}, UNIT_NAMES[e.section] || '—'),
        h('td', { class: 'nowrap', title: e.missing.length ? 'ناقص: ' + e.missing.join('، ') : null }, e.missing.length ? h('span', { class: 'state part' }, `ينقص ${e.missing.length}`) : h('span', { class: 'state full', role: 'img', 'aria-label': 'مكتمل', title: 'البيانات مكتملة' }, '✓')))]), 9)));
  }
  await refresh();
}

function candLabel(c) { return `${c.title || '(بلا عنوان)'} — درجة ${c.grade} — ${c.track_name} / ${HRLadder.ladderOne(c.ladder_name)}${c.specialty_name ? ' / ' + c.specialty_name : ''}`; }

function employeeForm(emp, after) {
  const isNew = !emp;
  const e = emp || { status: 'active', custom: {}, review_notes: [], grade_confirm: 'confirmed' };
  const txt = (v, extra) => h('input', Object.assign({ type: 'text', value: v ?? '' }, extra));
  const name = txt(e.full_name), no = txt(e.employee_no, { class: 'ltr' }), qual = txt(e.qualification), phone = txt(e.phone, { class: 'ltr', placeholder: '07xxxxxxxxx' }), rank = txt(e.rank, { class: 'ltr' });
  const section = h('select', { id: 'empSection' }, opt('', '— اختر الوحدة —'), Object.entries(UNIT_NAMES).map(([v, t]) => opt(v, t)));
  section.value = e.section || '';
  const responsibility = h('select', { id: 'empRole' }, roleOptions());
  const staffNo = txt(e.staff_no, { class: 'ltr', id: 'empStaffNo' }), order = txt(e.list_order, { class: 'ltr', id: 'empOrder', placeholder: 'اختياري' });
  responsibility.value = e.responsibility || '';
  const trackSel = h('select', {}), spSel = h('select', {}), ladSel = h('select', {}), gradeSel = h('select', {});
  const gradeManual = txt(e.grade, { class: 'ltr', placeholder: 'رقم الدرجة' });
  const gradeManualField = field('رقم الدرجة اليدوية', gradeManual);
  const title = txt(e.title);
  const confirmChk = h('input', { type: 'checkbox', checked: e.grade_confirm === 'needs_confirm' });
  // الجديد يباشر اليوم ما لم يُغيَّر: الأيام قبله تظهر «موظف جديد» في الاستمارة
  const join = dateField('تاريخ المباشرة في الشعبة (ما قبله: موظف جديد)', isNew ? D.todayISO() : e.join_date);
  const hire = dateField('تاريخ التعيين', e.hire_date), promo = dateField('تاريخ آخر ترقية', e.last_promotion_date), incr = dateField('تاريخ آخر علاوة', e.last_increment_date), nextP = dateField('تاريخ الترقية القادمة (إن كان معروفاً)', e.next_promotion_date);
  const endD = dateField('تاريخ نهاية الحالة', e.status_end_date), firstX = dateField('تاريخ أول يوم دوام X (للمناوب)', e.first_x_date);
  const firstXFrom = dateField('سريان تغيير أول دوام (فارغ = تصحيح يشمل الماضي)', D.todayISO());
  const incChk = h('input', { type: 'checkbox', checked: !!e.increment_enabled });
  const empType = h('select', {}, opt('', 'غير محدد', !e.employment_type), Object.entries(L().employment).map(([v, t]) => opt(v, t, e.employment_type === v)));
  const status = h('select', {}, Object.entries(L().status).map(([v, t]) => opt(v, t, e.status === v)));
  const adj = txt(e.manual_months_adjust, { class: 'ltr', placeholder: 'عدد صحيح (+/-)' }), adjWhy = txt(e.manual_adjust_reason);
  const grp = h('select', {}, Object.entries(L().group).map(([v, t]) => opt(v, t)));
  const grpFrom = dateField('تاريخ سريان المجموعة (اختياري)', '');
  const reason = h('textarea', { placeholder: 'سبب التعديل (يُسجَّل في سجل التدقيق)' });
  const custom = S.cat.customFields.filter(c => c.active).map(c => ({ def: c, el: txt((e.custom || {})[c.id]) }));

  const curTrack = () => byId(S.cat.tracks, trackSel.value), curSp = () => byId(S.cat.specialties, spSel.value), curLad = () => byId(S.cat.ladders, ladSel.value);
  const fillTrack = () => { clear(trackSel).append(opt('', '— اختر —', !e.track_id), ...S.cat.tracks.filter(t => t.active || t.id === e.track_id).map(t => opt(t.id, t.name, t.id === e.track_id))); };
  function fillSp(selected) {
    clear(spSel).append(opt('', '— اختر —'));
    const list = S.cat.specialties.filter(s => s.track_id === Number(trackSel.value) && (s.active || s.id === selected));
    const groups = [...new Set(list.map(s => s.institute || ''))];
    for (const g of groups) {
      const items = list.filter(s => (s.institute || '') === g).map(s => opt(s.id, s.name, s.id === selected));
      spSel.append(...(g ? [h('optgroup', { label: g }, items)] : items));
    }
  }
  function fillLad(selected) {
    clear(ladSel).append(opt('', '— بلا سلم —'));
    S.cat.ladders.filter(l => l.track_id === Number(trackSel.value) && (l.active || l.id === selected)).forEach(l => ladSel.append(opt(l.id, HRLadder.ladderOne(l.name), l.id === selected)));
  }
  function fillGrade(selected) {
    clear(gradeSel).append(opt('', '— اختر —'));
    const l = curLad();
    if (l) l.rows.filter(r => r.active || r.grade === selected).forEach(r => gradeSel.append(opt(r.grade, `درجة ${r.grade} — ${r.title || 'غير محدد'} [${L().ladderStatus[r.status]}]`, r.grade === selected)));
    gradeSel.append(opt('manual', 'درجة يدوية…', !!selected && !(l && l.rows.some(r => r.grade === selected))));
    syncManual();
  }
  const syncManual = () => { gradeManualField.hidden = gradeSel.value !== 'manual'; };
  const gradeValue = () => (gradeSel.value === 'manual' ? gradeManual.value.trim() : gradeSel.value);
  function computedTitle() {
    const l = curLad(), g = Number(gradeValue());
    const r = l && g ? l.rows.find(x => x.grade === g) : null;
    if (!r || !r.title) return '';
    const sp = curSp();
    if (/\{X\}/.test(r.title) && !(sp && sp.singular)) return '';
    if (/\{P\}/.test(r.title) && !(sp && sp.plural)) return '';
    return r.title.replace(/\{X\}/g, sp ? sp.singular : '').replace(/\{P\}/g, sp ? sp.plural : '').replace(/\s+/g, ' ').trim();
  }
  const autoTitle = () => { const t = computedTitle(); if (t) title.value = Digits.show(t); };
  fillTrack(); fillSp(e.specialty_id); fillLad(e.ladder_id); fillGrade(e.grade);
  trackSel.addEventListener('change', () => { fillSp(null); fillLad(null); fillGrade(null); });
  spSel.addEventListener('change', () => { const s = curSp(); if (s && s.ladder_id) { ladSel.value = String(s.ladder_id); fillGrade(null); } autoTitle(); });
  ladSel.addEventListener('change', () => { fillGrade(null); confirmChk.checked = false; });
  gradeSel.addEventListener('change', () => { syncManual(); autoTitle(); confirmChk.checked = false; });
  gradeManual.addEventListener('input', () => { autoTitle(); });

  const m = modal(isNew ? 'موظف جديد' : 'تعديل: ' + e.full_name, h('div', {},
    isNew ? null : h('div', { class: 'warnbox small' }, 'التعديل يُسجَّل في سجل التدقيق بالقيم قبل/بعد.'),
    h('div', { class: 'grid' },
      field('الاسم الثلاثي *', name, 'wide'), field('الرقم الوظيفي', no), field('رقم الموظف', staffNo), field('الوحدة', section), field('المسؤولية (اختياري)', responsibility), field('التسلسل داخل الوجبة', order), field('الشهادة', qual), field('رقم الهاتف (واتساب)', phone),
      field('المسار', trackSel), field('الاختصاص', spSel), field('السلم / الفئة', ladSel), field('الدرجة', gradeSel), gradeManualField,
      field('العنوان الوظيفي', title), field('المرتبة', rank),
      h('label', { class: 'chk wide' }, confirmChk, 'الدرجة والعنوان تحتاج تأكيداً'),
      join, hire, promo, nextP, incr, h('label', { class: 'chk' }, incChk, 'تنبيه عند استحقاق العلاوة السنوية'),
      field('نوع التوظيف', empType),
      isNew ? field('المجموعة *', grp) : null, isNew ? grpFrom : null,
      firstX, isNew ? null : firstXFrom, field('تعديل مدة الاستحقاق بالأشهر (موجب = يقدّم الترقية، سالب = يؤخّرها)', adj), field('سبب التعديل اليدوي للمدة', adjWhy),
      custom.map(c => field(c.def.label, c.el)), field('سبب الحفظ', reason, 'wide')),
    h('div', { class: 'actions' },
      h('button', { class: 'btn', id: 'saveEmp', onclick: safe(once(async () => {
        const g = gradeValue();
        const ladderTitle = computedTitle();
        const typed = title.value.trim();
        let source;
        if (ladderTitle && typed === ladderTitle) source = undefined;
        else if (emp && typed === (emp.title || '') && emp.title_source) source = emp.title_source;
        else source = typed ? 'manual' : undefined;
        const mv = emp?.section && section.value && section.value !== emp.section ? await askMove({ id: emp.id, name: name.value, was: emp.section, to: section.value, shift: emp.grp === 'shift' }) : {};
        if (!mv) return;
        const data = {
          section_from: mv.from, id: emp?.id, full_name: name.value, employee_no: no.value, staff_no: staffNo.value, list_order: order.value, section: section.value, responsibility: responsibility.value, qualification: qual.value, phone: phone.value,
          track_id: trackSel.value, specialty_id: spSel.value, ladder_id: ladSel.value, grade: g, rank: rank.value,
          title: typed, title_source: source ?? null, raw_title: emp?.raw_title, grade_confirm: confirmChk.checked ? 'needs_confirm' : 'confirmed',
          join_date: join.get(), hire_date: hire.get(), last_promotion_date: promo.get(), last_increment_date: incr.get(), next_promotion_date: nextP.get(), increment_enabled: incChk.checked,
          employment_type: empType.value, status: status.value, status_end_date: endD.get(), first_x_date: firstX.get(), first_x_effective: isNew ? undefined : firstXFrom.get(),
          manual_months_adjust: adj.value.trim(), manual_adjust_reason: adjWhy.value, review_notes: e.review_notes,
          custom: Object.fromEntries([...Object.entries(e.custom || {}), ...custom.map(c => [c.def.id, c.el.value])]),
          group: grp.value, group_from: grpFrom.get() || undefined
        };
        let id;
        try { id = await call('saveEmployee', data, reason.value || undefined); }
        catch (err) {
          if (!/يوجد موظف بنفس الاسم/.test(err.message)) throw err;
          if (!await confirmBox(`${err.message}. هل هما شخصان مختلفان؟`, isNew ? 'أضِف رغم التشابه' : 'احفظ رغم التشابه')) return;
          id = await call('saveEmployee', { ...data, allow_duplicate: true }, reason.value || undefined);
        }
        m.close();
        try { if (mv.wajba) await call('assignWajba', id, mv.wajba, mv.from); toast('تم الحفظ'); } finally { if (after) after(id); else render(); }
      })) }, 'حفظ'),
      h('button', { class: 'btn sec', onclick: () => m.close() }, 'إلغاء'))));
  name.focus();
}

// خيارات «ملف الموظف» قبل حوار الحفظ
// أقسام وبنود الملف، كلها محددة كل مرة. مربع القسم يحدد بنوده أو يلغيها
function pdfItemsPicker(photos, onchange) {
  const custom = S.cat.customFields.filter(c => c.active && !/فصيلة\s*الدم/.test(c.label)).map(c => [`custom_${c.id}`, c.label]);
  const groups = HRReportItems.GROUPS.filter(([k]) => k !== 'photo' || photos).map(([key, label, items]) => {
    const kids = [...items, ...(key === 'personal' ? custom : [])].map(([k, t]) => { const input = h('input', { type: 'checkbox', checked: true, 'data-item': k }); return { k, input, el: h('label', { class: 'chk' }, input, t) }; });
    const all = h('input', { type: 'checkbox', checked: true, 'data-section': key });
    const sync = () => { if (!kids.length) return; const n = kids.filter(c => c.input.checked).length; all.checked = n > 0; all.indeterminate = n > 0 && n < kids.length; };
    all.addEventListener('change', () => { kids.forEach(c => { c.input.checked = all.checked; }); sync(); onchange(); });
    kids.forEach(c => c.input.addEventListener('change', () => { sync(); onchange(); }));
    return { key, all, kids, sync, el: h('fieldset', { class: 'pdf-group' + (kids.length > 6 ? ' wide' : '') }, h('legend', {}, h('label', { class: 'chk' }, all, label)), kids.length ? h('div', { class: 'pdf-kids' }, kids.map(c => c.el)) : null) };
  });
  const el = h('div', { class: 'pdf-groups' }, groups.map(g => g.el));
  el.setAll = on => { groups.forEach(g => { g.all.checked = on; g.kids.forEach(c => { c.input.checked = on; }); g.sync(); }); onchange(); };
  el.count = () => { const leaf = groups.flatMap(g => (g.kids.length ? g.kids.map(c => c.input) : [g.all])); return [leaf.filter(i => i.checked).length, leaf.length]; };
  el.get = () => ({ sections: Object.fromEntries(groups.map(g => [g.key, g.all.checked])), items: Object.fromEntries(groups.flatMap(g => g.kids.map(c => [c.k, c.input.checked]))) });
  return el;
}
function employeePdfDialog(e, photos) {
  // المدة الافتراضية: من 1/1 لهذه السنة إلى اليوم
  const today = D.todayISO();
  const from = dateField('من تاريخ', today.slice(0, 4) + '-01-01'), to = dateField('إلى تاريخ', today);
  const setPeriod = (a, b) => [[from, a], [to, b]].forEach(([f, v]) => { const i = f.querySelector('input'); i.value = Digits.show(v); i.dispatchEvent(new Event('input', { bubbles: true })); });
  const status = h('span', { class: 'muted', role: 'status', id: 'pdfCount' });
  const count = () => { const [n, all] = items.count(); status.textContent = n === all ? 'كل البنود محددة' : `المحدد ${n} من ${all}`; go.disabled = !n; };
  const items = pdfItemsPicker(photos, () => count());
  const color = h('input', { type: 'checkbox', id: 'pdfColor' }); // خارج البنود: لا يشمله «تحديد الكل»
  const go = h('button', { class: 'btn', id: 'pdfGo', onclick: safe(async () => {
    go.disabled = true;
    try {
      const options = { from: from.get(), to: to.get(), color: color.checked, ...items.get() };
      await previewThen('employee', [e.id, options], async () => {
        const r = await window.hr.exportEmployee(e.id, options);
        if (!r.ok) return toast(r.error, true);
        if (r.data) { m.close(); toast('حُفظ الملف: ' + r.data); }
      });
    } finally { count(); }
  }) }, 'حفظ PDF');
  const m = modal('تنزيل ملف الموظف (PDF)', h('div', {},
    h('div', { class: 'grid' }, from, to),
    h('div', { class: 'bar pdf-opts' },
      h('button', { class: 'btn sec sm', id: 'pdfThisYear', onclick: () => setPeriod(today.slice(0, 4) + '-01-01', today) }, 'هذه السنة'),
      h('button', { class: 'btn sec sm', id: 'pdfAll', onclick: () => setPeriod('', '') }, 'كل السجل'),
      h('span', { class: 'muted small' }, 'الحقل الفارغ يعني بلا حد')),
    h('div', { class: 'bar pdf-pick' }, h('h3', {}, 'ما يظهر في الملف'), status, h('span', { class: 'grow' }), h('button', { class: 'btn sec sm', id: 'pdfOn', onclick: () => items.setAll(true) }, 'تحديد الكل'), h('button', { class: 'btn sec sm', id: 'pdfOff', onclick: () => items.setAll(false) }, 'إلغاء الكل')),
    items,
    h('label', { class: 'chk' }, color, 'طباعة ملونة'),
    h('p', { class: 'muted small' }, 'الملف قد يحتوي بيانات خاصة (الهاتف، الإجازات المرضية). ألغِ ما لا يلزم قبل مشاركته.'),
    h('div', { class: 'actions' }, go, h('button', { class: 'btn sec', onclick: () => m.close() }, 'إلغاء'))));
  count();
}

function hideDialog(e, parent) {
  const since = dateField('مخفي ابتداءً من', D.todayISO()), wrong = h('input', { type: 'checkbox', id: 'hideAll' });
  const d = modal('إخفاء: ' + e.full_name, h('div', {}, h('p', {}, 'لا يُحذف شيء. يبقى في استمارات ما قبل هذا التاريخ.'), since,
    h('label', { class: 'chk' }, wrong, 'سجل أُدخل خطأً: أخفه من كل الاستمارات'),
    h('div', { class: 'actions' }, h('button', { class: 'btn danger', id: 'hideOk', onclick: safe(async () => {
      if (!wrong.checked && !D.isValidISO(since.get())) return toast('أدخل تاريخاً صالحاً', true);
      await call('setHidden', e.id, true, undefined, wrong.checked ? null : since.get()); d.close(); parent.close(); await refreshBehind();
    }) }, 'إخفاء'), h('button', { class: 'btn sec', onclick: () => d.close() }, 'إلغاء'))), { narrow: true });
}

// ---------- المسارات والسلالم ----------
async function viewTracks(main) {
  S.cat = await call('getCatalog');
  if (!S.trackId || !byId(S.cat.tracks, S.trackId)) S.trackId = S.cat.tracks[0]?.id;
  const tr = byId(S.cat.tracks, S.trackId);
  const list = h('div', { class: 'tracklist' }, S.cat.tracks.map(t => h('button', { class: t.id === S.trackId ? 'on' : '', onclick: () => { S.trackId = t.id; render(); } }, t.name, t.active ? null : badge('معطّل', 'b-unconfirmed'))),
    h('button', { class: 'btn', id: 'newTrack', onclick: () => trackForm(null) }, '+ مسار جديد'));
  const right = h('div', {});
  if (tr) {
    const specs = S.cat.specialties.filter(s => s.track_id === tr.id);
    const ladders = S.cat.ladders.filter(l => l.track_id === tr.id);
    right.append(
      h('div', { class: 'card' }, h('h2', {}, tr.name), h('div', { class: 'bar' },
        h('span', {}, 'درجة التعيين: ', h('b', {}, tr.entry_grade ?? 'غير محددة')),
        h('button', { class: 'btn sec sm', onclick: () => trackForm(tr) }, 'تعديل المسار / تعطيل'))),
      h('div', { class: 'card' }, h('h2', {}, 'السلالم والفئات'),
        ladders.map(l => h('div', { class: l.active ? '' : 'inactive' }, h('div', { class: 'bar' }, h('b', {}, l.name), l.active ? null : badge('معطّل', 'b-unconfirmed'), h('span', { class: 'grow' }),
          h('button', { class: 'btn sec sm', onclick: () => ladderForm(tr, l) }, 'تعديل السلم'), h('button', { class: 'btn sec sm', onclick: () => rowForm(l, null) }, '+ درجة')),
          h('table', {}, h('thead', {}, h('tr', {}, ['الدرجة', 'العنوان', 'الحالة', ''].map(t => h('th', {}, t)))),
            h('tbody', {}, l.rows.map(r => h('tr', { class: r.active ? '' : 'inactive' }, h('td', {}, r.grade), h('td', {}, r.title || h('span', { class: 'muted' }, '(غير محدد)')), h('td', {}, rowBadge(r.status)),
              h('td', {}, h('button', { class: 'btn sec sm', onclick: () => rowForm(l, r) }, 'تعديل')))))), h('br'))),
        h('button', { class: 'btn', onclick: () => ladderForm(tr, null) }, '+ سلم / فئة جديدة')),
      h('div', { class: 'card' }, h('h2', {}, 'الاختصاصات'),
        h('table', {}, h('thead', {}, h('tr', {}, ['الاختصاص', 'المعهد', 'السلم', 'مفرد / جمع', ''].map(t => h('th', {}, t)))),
          h('tbody', {}, specs.map(s => h('tr', { class: s.active ? '' : 'inactive' }, h('td', {}, s.name), h('td', {}, s.institute || '—'),
            h('td', {}, byId(S.cat.ladders, s.ladder_id)?.name || h('span', { class: 'muted' }, 'بلا سلم — اختر نمطاً'), ),
            h('td', {}, s.singular ? `${s.singular} / ${s.plural || '—'}` : '—'), h('td', {}, h('button', { class: 'btn sec sm', onclick: () => specForm(tr, s) }, 'تعديل')))))),
        h('br'), h('button', { class: 'btn', onclick: () => specForm(tr, null) }, '+ اختصاص جديد')));
  }
  main.append(h('div', { class: 'split' }, list, right));
}
function simpleForm(title, fields, onSave, { narrow = true } = {}) {
  const m = modal(title, h('div', {}, h('div', { class: 'grid' }, fields.map(f => f.el)),
    h('div', { class: 'actions' }, h('button', { class: 'btn', id: 'formSave', onclick: safe(async () => { await onSave(); m.close(); toast('تم الحفظ'); render(); }) }, 'حفظ'), h('button', { class: 'btn sec', onclick: () => m.close() }, 'إلغاء'))), { narrow });
  return m;
}
const activeChk = (v) => h('input', { type: 'checkbox', checked: v !== 0 });
function trackForm(t) {
  const name = h('input', { type: 'text', value: t?.name || '' }), eg = h('input', { type: 'text', class: 'ltr', value: t?.entry_grade ?? '' }), act = activeChk(t?.active), why = h('input', { type: 'text' });
  simpleForm(t ? 'تعديل المسار' : 'مسار جديد', [{ el: field('اسم المسار', name) }, { el: field('درجة التعيين (إعداد، اختياري)', eg) }, { el: h('label', { class: 'chk' }, act, 'مفعّل') }, { el: field('السبب', why) }],
    async () => { const id = await call('saveTrack', { id: t?.id, name: name.value, entry_grade: eg.value, active: act.checked, sort: t?.sort || 0 }, why.value || undefined); S.trackId = id; });
}
function ladderForm(tr, l) {
  const name = h('input', { type: 'text', value: l?.name || '' }), act = activeChk(l?.active);
  simpleForm(l ? 'تعديل السلم' : 'سلم / فئة جديدة', [{ el: field('الاسم', name) }, { el: h('label', { class: 'chk' }, act, 'مفعّل') }],
    () => call('saveLadder', { id: l?.id, track_id: tr.id, name: name.value, active: act.checked }));
}
function rowForm(l, r) {
  const grade = h('input', { type: 'text', class: 'ltr', value: r?.grade ?? '' }), title = h('input', { type: 'text', value: r?.title ?? '' });
  const status = h('select', {}, Object.entries(L().ladderStatus).map(([v, t]) => opt(v, t, (r?.status || 'suggested') === v))), act = activeChk(r?.active), why = h('input', { type: 'text' });
  simpleForm(r ? 'تعديل درجة' : 'درجة جديدة', [{ el: field('الدرجة (1 الأعلى)', grade) }, { el: field('العنوان (يمكن استعمال {X} المفرد و{P} الجمع)', title) }, { el: field('الحالة (شارة)', status) }, { el: h('label', { class: 'chk' }, act, 'مفعّلة') }, { el: field('السبب', why) }],
    () => call('saveLadderRow', { id: r?.id, ladder_id: l.id, grade: grade.value, title: title.value, status: status.value, active: act.checked }, why.value || undefined));
}
function specForm(tr, s) {
  const name = h('input', { type: 'text', value: s?.name || '' }), inst = h('input', { type: 'text', value: s?.institute || '' });
  const sing = h('input', { type: 'text', value: s?.singular || '' }), plur = h('input', { type: 'text', value: s?.plural || '' });
  const lad = h('select', {}, opt('', '— بلا سلم —', !s?.ladder_id), S.cat.ladders.filter(l => l.track_id === tr.id).map(l => opt(l.id, l.name, s?.ladder_id === l.id))), act = activeChk(s?.active);
  simpleForm(s ? 'تعديل الاختصاص' : 'اختصاص جديد', [{ el: field('الاسم', name) }, { el: field('المعهد (للمعاهد فقط)', inst) }, { el: field('السلم / النمط', lad) }, { el: field('الاسم المفرد ({X})', sing) }, { el: field('الجمع ({P})', plur) }, { el: h('label', { class: 'chk' }, act, 'مفعّل') }],
    () => call('saveSpecialty', { id: s?.id, track_id: tr.id, name: name.value, institute: inst.value, ladder_id: lad.value ? Number(lad.value) : null, singular: sing.value, plural: plur.value, active: act.checked }));
}

// ---------- الاستيراد ----------
async function viewImport(main) {
  const out = h('div', {});
  main.append(h('div', { class: 'card' }, h('h2', {}, 'استيراد الموظفين من ملف Word'),
    h('p', { class: 'muted' }, 'المقترح: الجدولان الأول والثاني صباحيون، والثالث والرابع مناوبون، ويمكنك تغيير ذلك في المعاينة. تُقرأ الأسماء والعناوين فقط، والدرجة المستنتجة تُعلَّم "يحتاج تأكيد". لا يُحفظ شيء قبل ضغط "حفظ".'),
    h('button', { class: 'btn', id: 'pickImport', onclick: safe(async () => {
      const r = await window.hr.pickImport(); if (!r.ok) { toast(r.error, true); return; } if (r.data) showPlan(r.data);
    }) }, 'اختيار ملف…')), out);
  window.__showPlan = showPlan; // لأغراض الاختبار الآلي
  function showPlan(plan) {
    const choices = {};
    const c = plan.counts;
    const groupSels = plan.tables.map(t => h('select', { 'aria-label': `مجموعة الجدول ${t.index + 1}` }, opt('', 'تجاهل الجدول', !t.group), Object.entries(L().group).map(([v, n]) => opt(v, n, t.group === v))));
    groupSels.forEach(s => s.addEventListener('change', safe(async () => {
      showPlan(await call('importRegroup', plan.token, Object.fromEntries(groupSels.map((x, i) => [String(i), x.value]))));
    })));
    clear(out).append(h('div', { class: 'card' }, h('h2', {}, 'معاينة (لم يُحفظ شيء بعد)'),
      h('p', { class: 'muted small' }, 'تأكد من مجموعة كل جدول في الملف قبل الحفظ:'),
      h('div', { class: 'bar' }, plan.tables.map((t, i) => field(`الجدول ${t.index + 1} (${t.rows} صفاً)`, groupSels[i]))),
      h('div', { class: 'bar' }, [['الإجمالي', c.total], ['سيُنشأ', c.create], ['مكرر/مُتجاهل', c.duplicate], ['صباحي', c.morning], ['مناوب', c.shift], ['يحتاج اختيارك', c.needsChoice]].map(([k, v]) => h('span', { class: 'stat' }, k + ': ', h('b', {}, v)))),
      h('div', { class: 'tablewrap' }, h('table', {}, h('thead', {}, h('tr', {}, ['ت', 'الاسم', 'المجموعة', 'العنوان في الملف', 'التصنيف المقترح', 'ملاحظات'].map(t => h('th', {}, t)))),
        h('tbody', {}, plan.rows.map((r, i) => {
          let cell;
          if (r.action !== 'create') cell = h('span', { class: 'muted' }, 'سيُتجاهل');
          else if (r.match === 'matched') { const cd = r.candidates[0]; cell = h('span', {}, candLabel(cd), badge('يحتاج تأكيد', 'b-confirm'), rowBadge(cd.rowStatus)); }
          else {
            const s = h('select', { 'aria-label': 'اختيار العنوان', onchange: ev => { choices[r.id] = ev.target.value === '' ? 'none' : Number(ev.target.value); } },
              opt('', '— اتركه فارغاً (أحدده لاحقاً) —'), r.candidates.map((cd, k) => opt(k, candLabel(cd))));
            choices[r.id] = 'none'; cell = s;
          }
          return h('tr', { class: r.action !== 'create' ? 'dim' : '' }, h('td', {}, i + 1), h('td', {}, r.name), h('td', {}, L().group[r.group]), h('td', {}, r.raw_title), h('td', {}, cell), h('td', { class: 'small muted' }, r.notes.join(' — ')));
        })))),
      h('div', { class: 'actions' }, h('button', { class: 'btn', id: 'commitImport', disabled: c.create === 0, onclick: safe(async () => {
        const res = await call('importCommit', plan.token, choices); toast(`أُضيف ${staffText(res.created)}، وتُرك ${res.skipped} موجودون مسبقاً`); S.view = 'employees'; shell(); render();
      }) }, `حفظ ${staffText(c.create)}`))));
  }
}

// ---------- سجل التدقيق ----------
const BADGE_BY_ACTION = { 'حذف': 'b-unconfirmed', 'إلغاء': 'b-unconfirmed', 'إبطال': 'b-unconfirmed' };
function detailsCell(text) {
  if (!S.feat.compact || text.length <= 80) return text;
  let open = false;
  const span = h('span', {}, text.slice(0, 80) + '… ');
  const more = h('button', { class: 'linkbtn more', onclick: () => { open = !open; span.textContent = open ? text + ' ' : text.slice(0, 80) + '… '; more.textContent = open ? 'أقل' : 'المزيد'; } }, 'المزيد');
  return [span, more];
}
async function viewAudit(main) {
  const emps = await call('listEmployees', { includeHidden: true });
  const q = S.auditQ = S.auditQ || { page: 1 };
  const first = await call('auditView', q);
  const from = dateField('من تاريخ', q.from), to = dateField('إلى تاريخ', q.to);
  const who = h('select', { id: 'aWho', 'aria-label': 'الموظف' }, opt('', 'كل الموظفين', !q.employee_id), emps.map(e => opt(e.id, e.full_name, String(q.employee_id) === String(e.id))));
  const sec = h('select', { id: 'aSection', 'aria-label': 'القسم' }, opt('', 'كل الأقسام', !q.section), first.sections.map(x => opt(x, x, q.section === x)));
  const act = h('select', { id: 'aAction', 'aria-label': 'الإجراء' }, opt('', 'كل الإجراءات', !q.action), first.actions.map(x => opt(x, x, q.action === x)));
  const text = h('input', { type: 'text', id: 'aText', placeholder: 'بحث في السجل', value: q.q || '' });
  const out = h('div');
  const read = () => Object.assign(q, { from: from.get() || '', to: to.get() || '', employee_id: who.value, section: sec.value, action: act.value, q: text.value });
  const draw = res => {
    q.page = res.page;
    clear(out);
    const pager = h('div', { class: 'bar' },
      h('button', { class: 'btn sec sm', id: 'aPrev', disabled: res.page <= 1, onclick: safe(async () => { q.page--; draw(await call('auditView', q)); }) }, 'السابق'),
      h('span', {}, `صفحة ${res.page} من ${res.pages} — ${res.total} حركة`),
      h('button', { class: 'btn sec sm', id: 'aNext', disabled: res.page >= res.pages, onclick: safe(async () => { q.page++; draw(await call('auditView', q)); }) }, 'التالي'));
    out.append(pager, h('div', { class: 'tablewrap' }, h('table', { class: 'auditlog' },
      h('thead', {}, h('tr', {}, ['التاريخ', 'الوقت', 'القسم', 'الإجراء', 'الموظف', ...(S.feat.userName ? ['المستخدم'] : []), 'التفاصيل'].map(t => h('th', {}, t)))),
      h('tbody', {}, res.rows.map(r => h('tr', {}, h('td', { class: 'ltr' }, r.date), h('td', { class: 'ltr' }, r.time), h('td', {}, r.section),
        h('td', {}, badge(r.actionLabel, BADGE_BY_ACTION[r.actionLabel] || '')), h('td', {}, r.employee || '—'), S.feat.userName ? h('td', {}, r.user || '—') : null, h('td', {}, detailsCell(r.details || '—'))))))));
  };
  const search = safe(async () => { read(); q.page = 1; draw(await call('auditView', q)); });
  main.append(h('div', { class: 'card' },
    h('div', { class: 'bar' }, from, to, who, sec, act, text,
      h('button', { class: 'btn sm', id: 'aSearch', onclick: search }, 'بحث'),
      h('button', { class: 'btn sec sm', onclick: safe(async () => { S.auditQ = null; await render(); }) }, 'مسح التصفية'),
      h('button', { class: 'btn sec sm', id: 'aPdf', onclick: safe(async () => { read(); await previewThen('audit', color => [{ ...q, color }], async color => { const r = await waiting(window.hr.exportAudit({ ...q, color })); if (!r.ok) toast(r.error, true); else if (r.data) toast('تم الحفظ'); }); }) }, 'حفظ PDF')),
    out));
  draw(first);
}

// ---------- الإعدادات والنسخ الاحتياطي ----------
async function photoSettingsCard() {
  const box = h('input', { type: 'checkbox', id: 'photosOn', checked: await call('getPhotosEnabled') });
  box.addEventListener('change', safe(async () => { await call('setPhotosEnabled', box.checked); toast(box.checked ? 'فُعّلت صور الموظفين' : 'عُطّلت صور الموظفين (الصور المحفوظة لا تُحذف)'); }));
  return h('div', { class: 'card' }, h('h2', {}, 'صور الموظفين'), h('p', { class: 'muted small' }, 'تظهر الصورة في تفاصيل الموظف وملف PDF فقط. التعطيل يخفيها ولا يحذفها.'),
    h('label', { class: 'chk' }, box, 'تفعيل صور الموظفين'));
}
function monthlyCard(x, enc) {
  return h('div', { class: 'card', id: 'monthlyCard' }, h('h2', {}, 'النسخ الخارجي التلقائي'),
    h('p', { class: 'muted small' }, 'في المجلد الذي تختاره: نسخة يومية (آخر 30) ونسخة شهرية لا تُحذف. اختر فلاشة أو قرصاً آخر. ' + (enc.enabled || enc.byDb ? 'النسخ الجديدة مشفَّرة.' : 'النسخ غير مشفَّرة.')),
    h('p', {}, 'المجلد: ', x.dir ? h('span', { class: 'ltr', 'data-latin': true }, x.dir) : h('b', {}, 'لم يُحدَّد')),
    x.problem ? h('div', { class: 'warnbox small' }, x.problem) : h('p', { class: 'muted small' }, x.last ? 'آخر نسخة خارجية: ' + localTime(x.last) : ''),
    h('button', { class: 'btn', id: 'pickBackupDir', onclick: safe(async () => {
      const r = await window.hr.pickBackupDir();
      if (!r.ok) return toast(r.error, true);
      if (r.data) { toast('حُدِّد المجلد وحُفظت النسخة'); await render(); }
    }) }, 'اختيار المجلد…'));
}
async function viewSettings(main) {
  S.info = await call('appInfo'); S.cat = await call('getCatalog');
  const bk = await call('backups');
  const weekend = await call('getWeekendStyle');
  const shading = await call('getWeekendShading');
  const cf = h('input', { type: 'text', placeholder: 'اسم حقل جديد', 'aria-label': 'اسم حقل جديد' });
  const bpw = h('input', { type: 'password', id: 'bpw', placeholder: 'كلمة سر النسخة (اختيارية)', 'aria-label': 'كلمة سر النسخة', autocomplete: 'off' });
  main.append(
    h('div', { class: 'warnbox' }, S.info.warning),
    await officialsCard(),
    await touchesCard(),
    h('div', { class: 'card' }, h('h2', {}, 'سجل الحركات'), h('p', { class: 'muted small' }, 'كل إضافة وتعديل وحذف وإجازة وتصدير، بتاريخها ووقتها.'),
      h('button', { class: 'btn', id: 'openAudit', onclick: safe(() => goto('audit')) }, 'عرض سجل الحركات')),
    h('div', { class: 'card' }, h('h2', {}, 'الاستيراد'), h('p', { class: 'muted small' }, 'إضافة موظفين من ملف Word، مع معاينة قبل الحفظ.'),
      h('button', { class: 'btn', id: 'openImport', onclick: safe(() => goto('import')) }, 'فتح الاستيراد')),
    appearanceCard(),
    h('div', { class: 'card' }, h('h2', {}, 'الأرقام'), h('p', { class: 'muted small' }, 'يشمل الشاشات وملفات Word وPDF ورسائل واتساب.'),
      h('div', { class: 'bar' }, [['latin', 'أرقام إنكليزية (123)'], ['hindi', 'أرقام هندية']].map(([k, t]) => h('button', { class: Digits.mode === k ? 'btn' : 'btn sec', 'aria-pressed': String(Digits.mode === k), 'data-digits': k,
        onclick: safe(async () => { await call('setDigits', k); Digits.set(k); shell(); await render(); }) }, k === 'hindi' ? [t, h('span', { 'data-latin': true }, ' (\u0661\u0662\u0663)')] : h('span', { 'data-latin': true }, t))))),
    h('div', { class: 'card' }, h('h2', {}, 'تظليل الجمعة والسبت'), h('p', { class: 'muted small' }, 'يخص استمارة دوام الصباحيين بصيغة PDF فقط.'),
      h('div', { class: 'bar' }, [[true, 'مفعّل'], [false, 'معطّل']].map(([k, t]) => h('button', { class: shading === k ? 'btn' : 'btn sec', 'aria-pressed': String(shading === k), 'data-shading': k ? 'on' : 'off',
        onclick: safe(async () => { await call('setWeekendShading', k); await render(); }) }, t))),
      shading ? h('p', { class: 'muted small' }, 'الإجازة الممتدة فوق الجمعة والسبت:') : null,
      !shading ? null : h('div', { class: 'bar' }, [['clear', 'الإجازة واضحة (إطار سميك)'], ['shaded', 'تظليل داخل الإجازة']].map(([k, t]) => h('button', { class: weekend === k ? 'btn' : 'btn sec', 'aria-pressed': String(weekend === k), 'data-weekend': k,
        onclick: safe(async () => { await call('setWeekendStyle', k); await render(); }) }, t)))),
    await usersCard(),
    myAccountCard(),
    backupEncryptionCard(await call('getBackupEncryption')),
    h('div', { class: 'card' }, h('h2', {}, 'النسخ الاحتياطي'),
      h('p', { class: 'muted small' }, 'اتركها فارغة: النسخة مشفّرة وتُفتح بكلمة سر أي مستخدم. أو اكتب كلمة سر خاصة (6 أحرف فأكثر) فلا تُفتح إلا بها. عند استعادة نسخة من حاسبة أخرى اكتب هنا كلمة سر أحد مستخدميها.'),
      h('div', { class: 'bar' }, bpw,
        h('button', { class: 'btn', id: 'backupNow', onclick: safe(once(async () => { const n = await call('backupNow', bpw.value || undefined); toast('تم إنشاء ' + n); await render(); })) }, 'نسخة احتياطية الآن'),
        S.feat.backupCheck ? h('button', { class: 'btn sec', id: 'checkBackup', onclick: safe(async () => { const r = await call('checkLastBackup', bpw.value || undefined); toast(`النسخة سليمة: ${r.name} — ${localTime(r.time)} — عدد الموظفين ${r.employees}`); }) }, 'فحص آخر نسخة') : null,
        h('button', { class: 'btn sec', onclick: safe(async () => { const r = await window.hr.exportJson(); if (!r.ok) toast(r.error, true); else if (r.data) toast('تم التصدير'); }) }, 'تصدير البيانات (JSON)'),
        h('button', { class: 'btn sec', onclick: safe(async () => { if (!await confirmBox('استعادة ملف نسخة من خارج المجلد؟ تُحفظ نسخة من الحالة الحالية قبلها.', 'استعادة')) return; const r = await window.hr.pickRestore(bpw.value || undefined); if (!r.ok) toast(r.error, true); else if (r.data) { toast('تمت الاستعادة'); await start(); } }) }, 'استعادة من ملف…')),
      h('p', { class: 'muted small' }, 'تُنشأ نسخة تلقائية عند الإغلاق (آخر 30) ونسخة قبل كل تحديث للبيانات وقبل كل استعادة.'),
      h('table', {}, h('thead', {}, h('tr', {}, ['الملف', 'النوع', 'الحجم', 'التاريخ', ''].map(t => h('th', {}, t)))),
        h('tbody', {}, bk.map(b => h('tr', {}, h('td', { class: 'ltr', 'data-latin': true }, b.name + (b.encrypted ? ' 🔒' : '')), h('td', {}, { manual: 'يدوية', exit: 'عند الإغلاق', 'pre-migrate': 'قبل تحديث', 'pre-restore': 'قبل استعادة' }[b.kind] || b.kind), h('td', {}, Math.round(b.size / 1024) + ' ك.ب'), h('td', { class: 'ltr' }, localTime(b.mtime)),
          h('td', {}, b.kind === 'manual' ? h('button', { class: 'btn sec sm', 'data-delbk': b.name, onclick: safe(async () => { if (await confirmBox(`حذف النسخة اليدوية ${b.name}؟ لا يمكن التراجع.`, 'حذف')) { await call('deleteBackup', b.name); toast('حُذفت النسخة'); await render(); } }) }, 'حذف') : null, ' ', h('button', { class: 'btn sec sm', onclick: safe(async () => { if (await confirmBox('استعادة هذه النسخة؟ ستُستبدل البيانات الحالية (مع حفظ نسخة منها قبل ذلك).', 'استعادة')) { await call('restoreBackup', b.name, bpw.value || undefined); toast('تمت الاستعادة'); await start(); } }) }, 'استعادة'))))))),
    monthlyCard(await call('getExternalBackup'), await call('getBackupEncryption')),
    h('div', { class: 'card' }, h('h2', {}, 'حقول مخصصة للموظف'),
      h('div', { class: 'bar' }, cf, h('button', { class: 'btn', onclick: safe(async () => { await call('saveCustomFieldDef', { label: cf.value }); render(); }) }, 'إضافة')),
      S.cat.customFields.map(c => h('div', { class: 'bar' }, h('span', {}, c.label), c.active ? null : badge('معطّل', 'b-unconfirmed'),
        h('button', { class: 'btn sec sm', onclick: safe(async () => { await call('saveCustomFieldDef', { id: c.id, label: c.label, active: !c.active }); render(); }) }, c.active ? 'تعطيل' : 'تفعيل')))),
    h('div', { class: 'card small muted' }, `إصدار البرنامج: ${S.info.version} — إصدار البيانات: ${S.info.schemaVersion}`, h('br'), h('span', { class: 'ltr', 'data-latin': true }, S.info.dbPath)));
}

// الإعدادات: مجموعات مع فهرس جانبي. البطاقة غير المذكورة تقع في آخر مجموعة
const SETTINGS_GROUPS = [
  ['السجل والاستيراد', ['سجل الحركات', 'الاستيراد']],
  ['المسؤولون والتواقيع', ['أسماء المسؤولين']],
  ['المستخدمون والدخول', ['المستخدمون', 'حسابي']],
  ['النسخ الاحتياطي', ['النسخ الاحتياطي', 'النسخ الخارجي', 'تشفير النسخ', 'حماية ملف']],
  ['المظهر والأرقام', ['المظهر', 'الأرقام']],
  ['الاستمارات والمطبوعات', ['استمارة التقييم', 'تظليل']],
  ['بيانات الموظف والميزات', ['قسم النشاطات', 'حقول مخصصة', 'صور', 'مرفقات', 'اللمسات']]
];
function arrangeSettings(main) {
  const cards = [...main.querySelectorAll(':scope > .card')], titleOf = c => c.querySelector('h2')?.textContent || '';
  const body = h('div', { class: 'settings-body' }), index = h('div', { class: 'settings-index', role: 'group', 'aria-label': 'فهرس الإعدادات' });
  const used = new Set();
  const place = (name, list) => {
    if (!list.length) return;
    list.forEach(c => used.add(c));
    const sec = h('section', {}, h('h2', { class: 'sec-title', tabindex: -1 }, name), list);
    body.append(sec);
    index.append(h('button', { class: 'linkbtn', onclick: () => { sec.scrollIntoView({ block: 'start' }); sec.firstChild.focus({ preventScroll: true }); } }, name));
  };
  for (const [name, starts] of SETTINGS_GROUPS) place(name, starts.flatMap(t => cards.filter(c => !used.has(c) && titleOf(c).startsWith(t))));
  place('معلومات البرنامج', cards.filter(c => !used.has(c)));
  main.append(h('div', { class: 'settings' }, index, body));
}
function backupEncryptionCard({ enabled, byDb }) {
  const cur = h('input', { type: 'password', placeholder: 'كلمة السر الحالية' }), nw = h('input', { type: 'password', placeholder: 'كلمة سر جديدة (6 أحرف فأكثر)' });
  const save = async (value, done) => { await call('setBackupPassword', value, cur.value || undefined); toast(done); await render(); };
  return h('div', { class: 'card' }, h('h2', {}, 'تشفير النسخ التلقائية (اختياري)'),
    h('p', { class: 'muted small' }, (enabled ? 'مفعّل. ' : byDb ? 'النسخ مشفّرة الآن وتُفتح بكلمة سر أي مستخدم. يمكنك تعيين كلمة خاصة لها بدل ذلك. ' : 'معطّل. ') + 'يشمل نسخ الإغلاق واليومية والشهرية وقبل الترحيل والاستعادة. الكلمة الخاصة إن نُسيت لا تُسترجع نسخها.'),
    h('div', { class: 'bar' }, enabled ? cur : null, nw,
      h('button', { class: 'btn', id: 'setBackupPw', onclick: safe(async () => { if (!nw.value) return toast('اكتب كلمة السر', true); await save(nw.value, 'تم تفعيل تشفير النسخ'); }) }, enabled ? 'تغيير كلمة السر' : 'تفعيل التشفير'),
      enabled ? h('button', { class: 'btn sec', onclick: safe(async () => { await save('', 'أُوقف تشفير النسخ'); }) }, 'إيقاف التشفير') : null));
}

boot().catch(e => { console.error(e); root.textContent = 'تعذر بدء البرنامج: ' + e.message; });
