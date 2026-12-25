'use strict';
// نافذة دليل الموظفين: بحث وتصفية ومستخرج PDF، وتعديل الأرقام والوحدة لصاحب صلاحية التعديل
const UNIT_NAMES = HRRoles.SECTIONS, ROLE_NAMES = HRRoles.ROLES;
const WAJBA_BAR = 'dir-w w';
// قائمة المسؤوليات مجمّعة
const roleOptions = () => [opt('', '— بلا —'), ...[['الشعبة والوحدات', k => !HRRoles.wajbaRole(k)], ['مسؤولو وجبات البوابات', k => HRRoles.wajbaRole(k)?.section === 'gate'], ['مسؤولو وجبات الكاميرات', k => HRRoles.wajbaRole(k)?.section === 'cameras']]
  .map(([label, is]) => h('optgroup', { label }, Object.entries(ROLE_NAMES).filter(([k]) => is(k)).map(([k, t]) => opt(k, t))))];

// unset: تفتح لتحديد وحدات من لا وحدة لهم. onChange: بعد كل تغيير وحدة
async function directoryDialog({ unset = false, onChange = null } = {}) {
  const rows = await call('getDirectory');
  const viewer = isViewer();
  const q = h('input', { type: 'text', id: 'dirQ', placeholder: 'بحث بالاسم أو الرقم أو المنصب', 'aria-label': 'بحث' });
  const unit = h('select', { id: 'dirUnit', 'aria-label': 'الوحدة' }, opt('', 'كل الوحدات'), Object.entries(UNIT_NAMES).map(([v, t]) => opt(v, t)), opt('none', 'لم تُحدَّد'));
  const wajba = h('select', { id: 'dirWajba', 'aria-label': 'الوجبة' }, opt('', 'كل الوجبات'), [1, 2, 3, 4].map(w => opt(w, `الوجبة ${w}`)), opt('morning', 'صباحي'));
  const sort = h('select', { id: 'dirSort', 'aria-label': 'الترتيب' }, opt('staff', 'الترتيب: القائمة الرسمية'), opt('title', 'الترتيب: العناوين'));
  const group = h('select', { id: 'dirTitle', 'aria-label': 'العنوان الوظيفي' }, opt('', 'كل العناوين'), Object.entries(HRRoles.TITLE_NAMES).filter(([k]) => rows.some(r => r.title_group === k)).map(([k, t]) => opt(k, t)));
  const color = h('input', { type: 'checkbox', id: 'dirColor' });
  // الأعمدة الظاهرة على الشاشة وفي PDF، بترتيب القائمة الرسمية
  const COLS = [['title', 'العنوان'], ['role', 'المنصب'], ['no', 'الرقم الوظيفي'], ['staff', 'رقم الموظف'], ['wajba', 'الوجبة'], ['section', 'الوحدة']];
  const NORMAL = { title: false, role: true, no: true, staff: false, wajba: true, section: false }, OFFICIAL = { title: true, role: true, no: true, staff: true, wajba: false, section: false };
  const cols = S.dirCols = S.dirCols || { ...NORMAL };
  if (unset) { cols.section = true; unit.value = 'none'; }
  const boxes = Object.fromEntries(COLS.map(([k]) => [k, h('input', { type: 'checkbox', id: `dirCol-${k}` })]));
  const refresh = () => { for (const [k] of COLS) boxes[k].checked = cols[k]; if (!cols.section) unit.value = ''; if (!cols.wajba) wajba.value = ''; count(); draw(); };
  for (const [k] of COLS) boxes[k].addEventListener('change', () => { cols[k] = boxes[k].checked; refresh(); });
  const colPick = h('fieldset', { class: 'dir-cols' }, h('legend', { class: 'sr' }, 'الأعمدة الظاهرة'), h('span', {}, 'إظهار:'), COLS.map(([k, t]) => h('label', {}, boxes[k], ` ${t}`)),
    h('button', { class: 'btn sec sm', id: 'dirOfficial', onclick: () => { Object.assign(cols, OFFICIAL); sort.value = 'staff'; group.value = ''; refresh(); } }, 'شكل القائمة الرسمية'),
    h('button', { class: 'btn sec sm', id: 'dirNormal', onclick: () => { Object.assign(cols, NORMAL); sort.value = 'staff'; group.value = ''; refresh(); } }, 'الافتراضي'));
  const head = h('tr', {});
  const counts = h('div', { class: 'dir-counts', role: 'status' }), body = h('tbody', {});
  const wajbaLabel = r => (r.grp === 'morning' ? 'صباحي' : r.wajba ? `الوجبة ${r.wajba}` : 'غير محددة');
  const matches = r => { const t = HRArabic.nameKey(q.value); return !t || [r.name, r.employee_no, r.staff_no, ROLE_NAMES[r.responsibility] || ''].some(x => HRArabic.nameKey(x).includes(t)); };
  const shown = () => rows.filter(r => matches(r) && (!unit.value || (unit.value === 'none' ? !r.section : r.section === unit.value))
    && (!wajba.value || (wajba.value === 'morning' ? r.grp === 'morning' : r.wajba === Number(wajba.value))) && (!group.value || r.title_group === group.value))
    .sort((a, b) => (sort.value === 'title' ? HRRoles.compareTitles(a.full_title, b.full_title) : 0));
  const count = () => counts.replaceChildren(...[['الكل', rows.length], ['المسؤولون', rows.filter(r => r.responsibility).length], ...(!cols.section ? [] : [[UNIT_NAMES.cameras, rows.filter(r => r.section === 'cameras').length], [UNIT_NAMES.gate, rows.filter(r => r.section === 'gate').length],
    ['لم تُحدَّد', rows.filter(r => !r.section).length]])].map(([t, n]) => h('span', {}, t, h('b', {}, n))));
  const numberCell = (key, label) => r => {
    if (viewer) return h('span', { class: 'ltr' }, r[key] || '—');
    const input = h('input', { type: 'text', class: 'ltr dir-no', value: r[key], 'aria-label': `${label}: ${r.name}` });
    input.addEventListener('change', safe(async () => {
      try { await call('saveEmployee', { id: r.id, [key]: input.value }); r[key] = input.value.trim(); toast(`حُفظ ${label}`); } catch (e) { input.value = r[key]; throw e; }
    }));
    return input;
  };
  const unitCell = r => {
    if (viewer) return h('span', {}, UNIT_NAMES[r.section] || '—');
    const pick = h('select', { class: 'dir-unit', 'aria-label': `الوحدة: ${r.name}` }, opt('', '— اختر —'), Object.entries(UNIT_NAMES).map(([v, t]) => opt(v, t)));
    pick.value = r.section;
    pick.addEventListener('change', safe(async () => {
      const mv = r.section && pick.value ? await askMove({ id: r.id, name: r.name, was: r.section, to: pick.value, shift: r.grp === 'shift' }) : {};
      if (!mv) { pick.value = r.section; return; }
      try { await call('setSection', r.id, pick.value, mv.from); } catch (e) { pick.value = r.section; throw e; }
      r.section = pick.value;
      if (HRRoles.wajbaRole(r.responsibility) && HRRoles.wajbaRole(r.responsibility).section !== r.section) r.responsibility = '';
      try { if (mv.wajba) { await call('assignWajba', r.id, mv.wajba, mv.from); if (mv.from <= D.todayISO()) r.wajba = mv.wajba; } } finally { count(); draw(); if (onChange) await onChange(); }
      if (mv.from) toast('سُجّل النقل');
    }));
    return pick;
  };
  const CELL = { title: r => r.title || '—', role: r => h('span', { class: 'dir-role' }, ROLE_NAMES[r.responsibility] || ''), no: numberCell('employee_no', 'الرقم الوظيفي'), staff: numberCell('staff_no', 'رقم الموظف'), section: unitCell,
    wajba: r => h('span', { class: WAJBA_BAR + (r.grp === 'morning' ? 'm' : r.wajba || 0) }, wajbaLabel(r)) };
  const draw = () => {
    const list = shown(), on = COLS.filter(([k]) => cols[k]);
    unit.hidden = !cols.section; wajba.hidden = !cols.wajba;
    const mid = k => (k === 'no' || k === 'staff' ? 'mid' : null);
    head.replaceChildren(...[['', 'ت'], ['', 'الاسم'], ...on].map(([k, t]) => h('th', { scope: 'col', class: mid(k) }, t)));
    lazyRows(body, list.length ? list : [null], (r, i) => (!r ? h('tr', {}, h('td', { colspan: String(on.length + 2) }, 'لا توجد نتائج')) : [sort.value === 'title' && r.title_group !== list[i - 1]?.title_group ? titleRow(r.title_group, list.filter(x => x.title_group === r.title_group).length, on.length + 2) : null, h('tr', { class: r.responsibility ? 'lead' : null }, h('td', {}, i + 1), h('td', {}, h('b', {}, r.name), r.responsibility && !cols.role ? h('span', { class: 'role-tag' }, ROLE_NAMES[r.responsibility]) : null),
      on.map(([k]) => h('td', { class: mid(k) }, CELL[k](r))))]), on.length + 2);
  };
  q.addEventListener('input', draw); unit.addEventListener('change', draw); wajba.addEventListener('change', draw); group.addEventListener('change', draw);
  sort.addEventListener('change', () => { if (sort.value === 'title') cols.title = true; refresh(); });
  // المستخرج يتبع تصفية الوحدة والوجبة (البحث النصي للعرض فقط)
  const pdf = safe(async () => {
    const query = { section: unit.value, wajba: wajba.value, sort: sort.value, title_group: group.value, color: color.checked, cols: { ...cols } };
    await previewThen('report', ['directory', query], async () => { const r = await window.hr.exportReport('directory', query); if (!r.ok) toast(r.error, true); else if (r.data) toast('تم الحفظ'); });
  });
  refresh();
  modal('دليل الموظفين', h('div', { class: 'dir' }, h('div', { class: 'dir-top' }, counts, colPick),
    h('div', { class: 'bar' }, q, sort, group, unit, wajba, h('span', { class: 'grow' }), h('label', { class: 'dir-color' }, color, ' طباعة ملونة'), h('button', { class: 'btn', id: 'dirPdf', onclick: pdf }, 'حفظ PDF')),
    h('div', { class: 'dir-scroll' }, h('table', { class: 'dir-table' }, h('thead', {}, head), body))));
}

// تغيير الوحدة: نقل بتاريخ، أو تصحيح خطأ. يعيد { from, wajba } أو {} للتصحيح أو null للإلغاء
async function askMove({ id, name, was, to, shift }) {
  const now = (shift ? (await call('getRosterData')).members.find(m => m.employee_id === id) : null)?.wajba;
  return new Promise(res => {
    const day = dateField('أول يوم له في الوحدة الجديدة', D.todayISO());
    const wajba = h('select', { id: 'mvWajba' }, opt('', now ? `تبقى الوجبة ${now}` : 'بلا تغيير'), [1, 2, 3, 4].filter(w => w !== now).map(w => opt(w, `الوجبة ${w}`)));
    const done = v => { m.close(); res(v); };
    const m = modal('نقل بين الوحدتين', h('div', {}, h('p', {}, h('b', {}, name), `: من ${UNIT_NAMES[was]} إلى ${UNIT_NAMES[to]}`),
      h('div', { class: 'grid' }, day, shift ? field('وجبته في الوحدة الجديدة', wajba) : null),
      h('p', { class: 'muted small' }, 'في شهر النقل يظهر اسمه في استمارة الوحدتين مع عبارة «تم نقله». إن كانت الوحدة مسجلة خطأً فاختر التصحيح.'),
      h('div', { class: 'actions' }, h('button', { class: 'btn', id: 'mvOk', onclick: () => (D.isValidISO(day.get()) ? done({ from: day.get(), wajba: Number(wajba.value) || null }) : toast('تاريخ النقل غير صالح', true)) }, 'تسجيل النقل'),
        h('button', { class: 'btn sec', id: 'mvFix', onclick: () => done({}) }, 'تصحيح خطأ فقط'), h('button', { class: 'btn sec', onclick: () => done(null) }, 'إلغاء'))), { narrow: true, onDismiss: () => res(null) });
  });
}

// رأس فئة العنوان داخل الجدول، مشترك مع شاشة الموظفين
const titleRow = (key, n, span) => h('tr', { class: 'title-row' }, h('th', { scope: 'colgroup', colspan: String(span) }, `${HRRoles.TITLE_NAMES[key]} (${n})`));

// بطاقة في الرئيسية: المثبّت يحمل قائمة أحدث من بيانات هذا الحاسوب
async function bundledCard() {
  if (isViewer()) return null;
  let u; try { u = await call('getBundledUpdate'); } catch { return null; } // لا يعطّل الرئيسية
  if (!u) return null;
  if (u.encrypted) {
    const pw = h('input', { type: 'password', id: 'bundlePw', autocomplete: 'off', 'aria-label': 'كلمة سر البيانات المضمّنة' });
    return card('بيانات موظفين مع هذه النسخة', h('p', { class: 'muted small' }, 'محمية بكلمة سر. اكتبها لمعرفة هل فيها تحديث لقائمتك، أو تجاهلها.'),
      h('div', { class: 'bar' }, pw, btn('عرض الفروق', async () => { await call('unlockBundledUpdate', pw.value); const next = await call('getBundledUpdate'); if (!next) toast('قائمتك مطابقة، لا يوجد تحديث'); await render(); }, { class: 'btn', id: 'bundleOpen' }),
        btn('تجاهل', async () => { await call('dismissBundledUpdate'); await render(); }, { class: 'btn sec', id: 'bundleSkip' })));
  }
  const line = (t, list) => (list.length ? h('p', {}, h('b', {}, `${t} (${list.length}): `), list.join('، ')) : null);
  return card('قائمة موظفين محدّثة مع هذه النسخة', h('p', { class: 'muted small' }, 'التطبيق يحدّث الأرقام والعناوين والمسؤوليات والوحدات والوجبات، ويضيف الجدد. لا يحذف أحداً، وتُحفظ نسخة احتياطية قبله.'),
    line('موظفون جدد', u.added), h('details', { class: 'fold' }, h('summary', {}, `سيتغير ${staffText(u.changed.length)}: التفاصيل`), h('div', {}, u.changed.map(c => h('p', { class: 'small' }, h('b', {}, c.name + ': '), c.items.join('، '))))),
    u.missing.length ? h('div', { class: 'warnbox' }, `غير موجودين في القائمة، ويبقون كما هم: ${u.missing.join('، ')}`) : null,
    h('div', { class: 'bar' }, btn('تطبيق القائمة', async () => { const r = await call('applyBundledUpdate'); toast(`أُضيف ${r.added} وحُدّث ${r.changed}`); await render(); }, { class: 'btn', id: 'applyBundled' }),
      btn('تجاهل', async () => { if (await confirmBox('تجاهل القائمة المحدّثة؟ لن تظهر ثانية.', 'تجاهل')) { await call('dismissBundledUpdate'); await render(); } }, { class: 'btn sec' })));
}
