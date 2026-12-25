'use strict';
/* قسم النشاطات (ظاهر افتراضياً ويُخفى من الإعدادات). DOM فقط بلا innerHTML. */
const ACT_TABS = [['give', 'إعطاء النقاط'], ['summary', 'ترتيب الموظفين'], ['log', 'سجل النقاط'], ['reasons', 'الأسباب']];
const monthStart = () => D.todayISO().slice(0, 8) + '01';
const pointsText = n => (n === 1 ? 'نقطة واحدة' : n === 2 ? 'نقطتان' : n <= 10 ? `${n} نقاط` : `${n} نقطة`);
const staffOf = n => (n === 2 ? 'موظفين' : staffText(n)); // بعد مضاف: «نقاط موظفين»
// يطابق العدد: موظف واحد، موظفان، 5 موظفين، 34 موظفاً
const staffText = n => (n === 1 ? 'موظف واحد' : n === 2 ? 'موظفان' : n <= 10 ? `${n} موظفين` : `${n} موظفاً`);

// مدة بضغطة واحدة، مع بقاء التاريخ اليدوي. onpick يُستدعى بعد كل تغيير صالح
function periodPicker(f, onpick) {
  const t = D.todayISO(), prev = D.addDays(monthStart(), -1);
  const PRE = [['هذا الشهر', monthStart(), t], ['الشهر الماضي', prev.slice(0, 8) + '01', prev], ['هذه السنة', t.slice(0, 4) + '-01-01', t], ['كل السجل', '', '']];
  const from = dateField('من تاريخ', f.from), to = dateField('إلى تاريخ', f.to), set = (el, v) => { el.querySelector('input').value = Digits.show(v); };
  const btns = PRE.map(([name, a, b]) => h('button', { type: 'button', class: 'seg', onclick: () => { set(from, a); set(to, b); changed(); } }, name));
  const mark = () => btns.forEach((b, i) => b.setAttribute('aria-pressed', String(f.from === PRE[i][1] && f.to === PRE[i][2])));
  const changed = () => { const a = from.get(), b = to.get(); if ((a && !D.isValidISO(a)) || (b && !D.isValidISO(b))) return; f.from = a; f.to = b; mark(); onpick(); };
  [from, to].forEach(x => x.querySelector('input').addEventListener('input', changed));
  mark();
  return [h('div', { class: 'segs', role: 'group', 'aria-label': 'المدة' }, btns), from, to];
}
const UNIT_AR = { 1: 'الوجبة 1', 2: 'الوجبة 2', 3: 'الوجبة 3', 4: 'الوجبة 4', morning: 'الصباحي', none: 'بلا وجبة' };
// أزرار اختيار واحد. items: [القيمة، الاسم]
function segPicker(label, items, value, onpick, key) {
  const btns = items.map(([v, t]) => h('button', { type: 'button', class: 'seg', [`data-${key}`]: v || 'all', 'aria-pressed': String(v === value), onclick: () => { btns.forEach((b, i) => b.setAttribute('aria-pressed', String(items[i][0] === v))); onpick(v); } }, t));
  return h('div', { class: 'segs', role: 'group', 'aria-label': label }, btns);
}
const UNIT_ITEMS = [['', 'الكل'], ['1', 'الوجبة 1'], ['2', 'الوجبة 2'], ['3', 'الوجبة 3'], ['4', 'الوجبة 4'], ['morning', 'الصباحي']];
const SORT_ITEMS = [['points', 'الأعلى نقاطاً'], ['name', 'أبجدي']];
const viewRow = (name, seg) => h('div', { class: 'viewrow' }, h('span', {}, name), seg);
const rankCell = r => h('span', { class: 'rank' + (r && r <= 3 ? ' top' : '') }, r ?? '—');

async function viewActivities(main) {
  S.act = S.act || { tab: 'give' };
  const leave = () => !EV.dirty || window.hr.confirmLeave();
  main.append(h('div', { class: 'bar' }, ACT_TABS.map(([k, t]) => h('button', { class: S.act.tab === k ? 'btn' : 'btn sec', 'aria-pressed': String(S.act.tab === k), 'data-act': k,
    onclick: safe(async () => { if (!leave()) return; document.getElementById('undo')?.remove(); EV.dirty = false; S.act.tab = k; await render(); }) }, t))));
  await ({ give: activityGive, log: activityLog, summary: activitySummaryView, reasons: activityReasons })[S.act.tab](main);
}

// نافذة سبب جديد أو تعديل اسمه
function reasonForm(reason, done) {
  const name = h('input', { type: 'text', id: 'rsName', maxlength: 100, value: reason?.name || '' });
  const save = safe(async () => { const id = await call('saveActivityReason', { id: reason?.id, name: name.value }); m.close(); toast('حُفظ السبب'); await done(id); });
  name.addEventListener('keydown', e => { if (e.key === 'Enter') save(); });
  const m = modal(reason ? 'تعديل السبب' : 'سبب جديد', h('div', {}, field('السبب', name), reason?.used ? h('p', { class: 'muted small' }, 'النقاط المسجلة سابقاً تحتفظ بالنص القديم.') : null,
    h('div', { class: 'actions' }, h('button', { class: 'btn', id: 'rsSave', onclick: save }, 'حفظ'), h('button', { class: 'btn sec', onclick: () => m.close() }, 'إلغاء'))), { narrow: true });
  name.focus();
}

async function activityGive(main) {
  const st = S.act.give = S.act.give || { span: 'month', sort: 'points', unit: '' };
  const day = dateField('التاريخ', D.todayISO());
  const [sheet, reasons] = await Promise.all([call('getActivitySheet', day.get(), st.span), call('listActivityReasons')]);
  const reason = h('select', { id: 'acReason' }), note = h('input', { type: 'text', id: 'acNote' });
  const fillReasons = (list, sel) => clear(reason).append(opt('', list.some(r => r.active) ? '— اختر السبب —' : '— أضف سبباً أولاً —', !sel), ...list.filter(r => r.active).map(r => opt(r.id, r.name, r.id === sel)));
  fillReasons(reasons);

  const rows = sheet.map(e => {
    const row = { e, points: 0 };
    row.box = h('input', { type: 'checkbox', 'aria-label': 'تحديد ' + e.name, onchange: () => paint() });
    // ضغطة تختار النقاط، وضغطة ثانية على الرقم نفسه تلغيها
    row.btns = [1, 2, 3, 4, 5].map(n => h('button', { type: 'button', class: 'pt', 'data-n': n, 'aria-label': `${e.name}: ${pointsText(n)}`, onclick: () => { row.points = row.points === n ? 0 : n; paint(); } }, n));
    row.total = h('td', { class: 'num' }); row.rank = h('td', {});
    row.el = h('tr', {}, h('td', {}, row.box), row.rank, h('td', {}, h('button', { class: 'linkbtn', onclick: () => personPoints(e.id) }, e.name)), h('td', { class: 'muted' }, e.title), h('td', {}, UNIT_AR[e.unit]), h('td', {}, h('div', { class: 'pts', role: 'group', 'aria-label': 'نقاط ' + e.name }, row.btns)), row.total);
    return row;
  });
  // الترتيب: الأعلى نقاطاً (الافتراضي) أو الاسم. لا يتحرك أي صف أثناء إعطاء النقاط، بل بعد الحفظ
  const tbody = h('tbody', {});
  const arrange = list => {
    const at = new Map(list.map((e, i) => [e.id, { ...e, i }]));
    rows.forEach(r => { r.e = { ...r.e, ...at.get(r.e.id) }; r.total.textContent = r.e.total || '—'; });
    rows.sort((a, b) => (st.sort === 'name' ? a.e.name.localeCompare(b.e.name, 'ar') : a.e.i - b.e.i));
    tbody.append(...rows.map(r => r.el));
    filter();
  };
  // المركز داخل الوجبة المعروضة
  const paintRanks = () => {
    let pos = 0, last = null, rank = null;
    [...rows].sort((a, b) => a.e.i - b.e.i).forEach(r => {
      if (st.unit && r.e.unit !== st.unit) return;
      pos++; if (r.e.total !== last) { rank = pos; last = r.e.total; }
      clear(r.rank).append(rankCell(r.e.total ? rank : null));
    });
  };
  const reload = safe(async () => { if (D.isValidISO(day.get())) arrange(await call('getActivitySheet', day.get(), st.span)); });
  const span = h('select', { id: 'acSpan', 'aria-label': 'مدة المجموع' }, [['month', 'مجموع الشهر'], ['year', 'مجموع السنة'], ['all', 'المجموع الكلي']].map(([v, t]) => opt(v, t, st.span === v)));
  span.addEventListener('change', () => { st.span = span.value; head.textContent = span.selectedOptions[0].textContent; reload(); });
  const head = h('th', {}, span.selectedOptions[0].textContent);
  const status = h('p', { class: 'grow', role: 'status', id: 'acStatus' });
  const paint = () => {
    rows.forEach(r => { r.btns.forEach((b, i) => { b.classList.toggle('on', i < r.points); b.setAttribute('aria-pressed', String(i + 1 === r.points)); }); r.el.classList.toggle('picked', r.box.checked); });
    const given = rows.filter(r => r.points), sel = rows.filter(r => r.box.checked).length;
    status.textContent = sel ? `المحدد: ${staffText(sel)}` : given.length ? `سيُحفظ: ${staffText(given.length)}، المجموع ${pointsText(given.reduce((n, r) => n + r.points, 0))}` : 'اضغط نقاط كل موظف في صفه، أو حدد عدة موظفين لإعطائهم النقاط نفسها.';
    bulk.hidden = !sel;
    save.disabled = !given.length; EV.dirty = given.length > 0;
  };
  // يظهر عند تحديد موظفين فقط
  const bulk = h('div', { class: 'pts bulk', role: 'group', 'aria-label': 'تطبيق نقاط على المحددين' }, h('span', {}, 'أعطِ المحددين:'), [1, 2, 3, 4, 5].map(n => h('button', { type: 'button', class: 'pt', 'data-apply': n, 'aria-label': `إعطاء المحددين ${pointsText(n)}`, onclick: () => applyAll(n) }, n)));
  const q = h('input', { type: 'text', placeholder: 'بحث بالاسم…', 'aria-label': 'بحث بالاسم' });
  const track = h('select', { 'aria-label': 'المسار' }, opt('', 'كل المسارات'), S.cat.tracks.map(t => opt(t.id, t.name)));
  const all = h('input', { type: 'checkbox', id: 'acAll', 'aria-label': 'تحديد الظاهرين', onchange: () => { rows.forEach(r => { if (!r.el.hidden) r.box.checked = all.checked; }); paint(); } });
  const filter = () => { rows.forEach(r => { r.el.hidden = !(plain(r.e.name).includes(plain(q.value)) && (!track.value || String(r.e.track_id) === track.value) && (!st.unit || r.e.unit === st.unit)); }); all.checked = false; paintRanks(); };
  [q, track].forEach(x => x.addEventListener('input', filter));
  // المخفي بالتصفية لا يتأثر بالتطبيق الجماعي، كي لا يُعطى أحد نقاطاً دون أن يراه المستخدم
  const applyAll = n => {
    const sel = rows.filter(r => r.box.checked && !r.el.hidden);
    if (!sel.length) return toast('حدد موظفاً واحداً على الأقل', true);
    sel.forEach(r => { r.points = n; r.box.checked = false; }); all.checked = false; paint();
  };
  day.querySelector('input').addEventListener('input', reload);
  const save = h('button', { class: 'btn', id: 'acSave', onclick: safe(async () => {
    const items = rows.filter(r => r.points).map(r => ({ employee_id: r.e.id, points: r.points }));
    if (!reason.value) { toast('اختر السبب', true); return reason.focus(); }
    const data = { date: day.get(), reason_id: Number(reason.value), note: note.value, items };
    const again = await call('activityRepeats', { date: data.date, reason_id: data.reason_id, ids: items.map(x => x.employee_id) });
    if (again.length && !await confirmBox(`أُعطوا نقاطاً للسبب نفسه في هذا اليوم: ${again.join('، ')}. هل تريد إضافة نقاط أخرى؟`, 'نعم، أضف')) return;
    save.disabled = true;
    let r;
    try { r = await call('saveActivityPoints', { ...data, allow_repeat: again.length > 0 }); } finally { save.disabled = false; }
    EV.dirty = false; await render(); activityUndo(r);
  }) }, 'حفظ الكل');
  main.append(h('div', { class: 'card act-give' },
      h('div', { class: 'act-head' }, day, h('div', { class: 'reason-pick' }, field('السبب', reason), h('button', { class: 'btn sec', id: 'acNewReason', onclick: () => reasonForm(null, async id => fillReasons(await call('listActivityReasons'), id)) }, '+ سبب جديد')), field('ملاحظة (اختياري)', note)),
      h('div', { class: 'views' }, viewRow('العرض', segPicker('العرض', UNIT_ITEMS, st.unit, v => { st.unit = v; filter(); }, 'unit')), viewRow('الترتيب', segPicker('الترتيب', SORT_ITEMS, st.sort, v => { st.sort = v; reload(); }, 'sort'))),
      h('div', { class: 'bar act-filter' }, q, track, span),
      rows.length ? h('div', { class: 'tablewrap' }, h('table', { id: 'acTable' }, h('thead', {}, h('tr', {}, h('th', {}, all), ['المركز', 'الاسم', 'العنوان', 'الوجبة', 'النقاط'].map(t => h('th', {}, t)), head)), tbody))
        : h('p', { class: 'empty' }, 'لا يوجد موظفون على رأس العمل. أضفهم من «الموظفون» أو «الإعدادات ← الاستيراد».'),
      h('div', { class: 'savebar' }, status, bulk, save)));
  arrange(sheet);
  paint();
}
function activityUndo(r) {
  const msg = `حُفظت نقاط ${staffOf(r.count)}`;
  if (!S.feat.undo) return toast(msg);
  document.getElementById('undo')?.remove();
  const box = h('div', { id: 'undo', class: 'toast', role: 'status' }, h('span', {}, msg),
    h('button', { class: 'btn sec sm', id: 'undoBtn', onclick: safe(async () => { box.remove(); await call('cancelActivityBatch', r.batch, 'تراجع'); toast('أُلغيت النقاط'); await render(); }) }, 'تراجع'));
  document.body.append(box);
  setTimeout(() => box.remove(), 10000);
}

function cancelPoints(row, done) {
  const why = h('input', { type: 'text', id: 'acWhy' });
  const m = modal('إلغاء نقاط: ' + row.name, h('div', {}, h('p', {}, `${pointsText(row.points)} — ${row.reason_text} — ${fmtDate(row.date)}`), field('سبب الإلغاء (إلزامي)', why),
    h('div', { class: 'actions' }, h('button', { class: 'btn danger', id: 'acCancelOk', onclick: safe(async () => { await call('cancelActivity', row.id, why.value); m.close(); toast('أُلغيت النقاط'); await done(); }) }, 'إلغاء النقاط'), h('button', { class: 'btn sec', onclick: () => m.close() }, 'رجوع'))), { narrow: true });
  why.focus();
}
// تصحيح نقاط عمل واحد
function editPoints(row, done) {
  let n = row.points;
  const note = h('input', { type: 'text', value: row.note || '' });
  const btns = [1, 2, 3, 4, 5].map(k => h('button', { type: 'button', class: 'pt', 'data-n': k, 'aria-label': pointsText(k), onclick: () => { n = k; draw(); } }, k));
  const draw = () => btns.forEach((b, i) => { b.classList.toggle('on', i < n); b.setAttribute('aria-pressed', String(i + 1 === n)); });
  draw();
  const m = modal('تصحيح نقاط: ' + row.name, h('div', {}, h('p', {}, `${row.reason_text}، ${fmtDate(row.date)}`), h('div', { class: 'pts', role: 'group', 'aria-label': 'النقاط' }, btns), h('br'), h('br'), field('ملاحظة (اختياري)', note),
    h('div', { class: 'actions' }, h('button', { class: 'btn', id: 'acEditOk', onclick: safe(async () => { await call('editActivity', row.id, { points: n, note: note.value }); m.close(); toast('صُححت النقاط'); await done(); }) }, 'حفظ'), h('button', { class: 'btn sec', onclick: () => m.close() }, 'إلغاء'))), { narrow: true });
}
// السجل مجمّع: سطر لكل عمل (دفعة) وتحته من شارك فيه، الأعلى نقاطاً أولاً
async function activityLog(main) {
  const [people, reasons] = await Promise.all([call('listEmployees', { includeHidden: true }), call('listActivityReasons')]);
  const f = S.act.log = S.act.log || { from: monthStart(), to: D.todayISO(), page: 1 };
  const out = h('div');
  const who = h('select', { 'aria-label': 'الموظف' }, opt('', 'كل الموظفين', !f.employee_id), people.map(e => opt(e.id, e.full_name, String(e.id) === String(f.employee_id))));
  const why = h('select', { 'aria-label': 'السبب' }, opt('', 'كل الأسباب', !f.reason_id), reasons.map(r => opt(r.id, r.name, String(r.id) === String(f.reason_id))));
  const off = h('input', { type: 'checkbox', id: 'acShowOff', checked: !!f.cancelled });
  const draw = safe(async () => {
    const r = await call('listActivities', f); f.page = r.page;
    const turn = n => safe(async () => { f.page += n; await draw(); });
    let batch = null; const body = [];
    for (const x of r.rows) {
      if (x.batch_id !== batch) {
        batch = x.batch_id;
        body.push(h('tr', { class: 'batch' }, h('th', { colspan: 4, scope: 'rowgroup' }, h('b', {}, x.reason_text), h('span', {}, fmtDate(x.date)), x.batch_count ? h('span', {}, `${staffText(x.batch_count)}، ${pointsText(x.batch_sum)}`) : h('span', {}, 'ملغى'))));
      }
      body.push(h('tr', { class: x.cancelled ? 'dim' : null }, h('td', {}, h('button', { class: 'linkbtn', onclick: () => personPoints(x.employee_id) }, x.name)), h('td', {}, dots(x.points)), h('td', {}, x.note || ''),
        h('td', {}, x.cancelled ? h('span', { class: 'small' }, 'ملغاة: ' + x.cancel_reason) : h('span', { class: 'acts' }, btn('تصحيح', () => editPoints(x, draw)), btn('إلغاء', () => cancelPoints(x, draw))))));
    }
    clear(out).append(h('div', { class: 'bar' }, h('b', {}, `مجموع النقاط ${r.sum}`), h('span', { class: 'grow' }),
      r.pages > 1 ? [h('button', { class: 'btn sec sm', disabled: r.page <= 1, onclick: turn(-1) }, 'السابق'), h('span', {}, `صفحة ${r.page} من ${r.pages}`), h('button', { class: 'btn sec sm', disabled: r.page >= r.pages, onclick: turn(1) }, 'التالي')] : null),
    r.rows.length ? h('div', { class: 'tablewrap' }, h('table', { class: 'actlog' }, h('thead', {}, h('tr', {}, ['الموظف', 'النقاط', 'ملاحظة', ''].map(t => h('th', {}, t)))), h('tbody', {}, body))) : h('p', { class: 'empty' }, 'لا توجد نقاط في هذه المدة. غيّر المدة أو أعطِ نقاطاً من «إعطاء النقاط».'));
  });
  const again = () => { Object.assign(f, { employee_id: who.value, reason_id: why.value, cancelled: off.checked, page: 1 }); draw(); };
  [who, why, off].forEach(x => x.addEventListener('change', again));
  main.append(h('div', { class: 'card' }, h('div', { class: 'act-head period' }, periodPicker(f, again)), h('div', { class: 'bar' }, who, why, h('label', { class: 'chk' }, off, 'إظهار الملغاة')), out));
  await draw();
}
const dots = n => h('span', { class: 'dots', role: 'img', 'aria-label': pointsText(n) }, [1, 2, 3, 4, 5].map(i => h('i', { class: i <= n ? 'on' : null })), h('b', {}, n));

async function activitySummaryView(main) {
  const f = S.act.sum = S.act.sum || { from: monthStart(), to: D.todayISO(), all: false, unit: '', sort: 'points', grouped: false };
  const out = h('div'), none = h('input', { type: 'checkbox', id: 'acAllStaff', checked: f.all });
  const show = safe(async () => {
    const list = await call('activitySummary', f), top = Math.max(1, ...list.map(r => r.total));
    const bar = v => { const p = h('progress', { max: top, 'aria-hidden': 'true' }); p.value = v; return p; };
    const table = rows => table2(['المركز', 'الموظف', 'الوجبة', 'مجموع النقاط', 'عدد الأعمال', 'المعدل', 'آخر عمل'], rows.map(r => [rankCell(r.rank), h('button', { class: 'linkbtn', onclick: () => personPoints(r.id, f) }, r.name), UNIT_AR[r.unit],
      h('span', { class: 'meter' }, h('b', {}, r.total), bar(r.total)), r.times, r.times ? r.average : '—', r.last ? fmtDate(r.last) : '—']));
    clear(out);
    if (!list.length) return out.append(h('p', { class: 'empty' }, 'لا توجد نقاط في هذا العرض. غيّر المدة أو الوجبة.'));
    if (!f.grouped) return out.append(table(list));
    for (const u of ['1', '2', '3', '4', 'morning', 'none']) {
      const rows = await call('activitySummary', { ...f, unit: u });
      if (rows.length) out.append(h('div', { class: 'unit-sec', 'data-sec': u }, h('h3', {}, UNIT_AR[u], h('span', {}, `${staffText(rows.length)}، ${pointsText(rows.reduce((n, r) => n + r.total, 0))}`)), table(rows)));
    }
  });
  none.addEventListener('change', () => { f.all = none.checked; show(); });
  const views = segPicker('العرض', [...UNIT_ITEMS, ['grouped', 'كل وجبة على حدة']], f.grouped ? 'grouped' : f.unit, v => { f.grouped = v === 'grouped'; f.unit = f.grouped ? '' : v; show(); }, 'unit');
  main.append(h('div', { class: 'card' }, h('div', { class: 'act-head period' }, periodPicker(f, show)),
    h('div', { class: 'views' }, viewRow('العرض', views), viewRow('الترتيب', segPicker('الترتيب', SORT_ITEMS, f.sort, v => { f.sort = v; show(); }, 'sort'))),
    h('div', { class: 'bar' }, h('label', { class: 'chk' }, none, 'إظهار من ليس له نقاط'), h('span', { class: 'grow' }), h('button', { class: 'btn sec', id: 'acPdf', title: 'يُحفظ العرض والترتيب المختاران', onclick: safe(async () => {
      await previewThen('report', color => ['activities', { ...f }, { color }], async color => { const r = await window.hr.exportReport('activities', { ...f }, { color }); if (!r.ok) toast(r.error, true); else if (r.data) toast('تم الحفظ'); });
    }) }, 'حفظ PDF')), out));
  await show();
}

// كل نقاط موظف واحد في نافذة: المجموع والمركز، ثم حسب السبب، ثم الأعمال
const personPoints = (id, period) => safe(openPerson)(id, period);
async function openPerson(id, period) {
  const name = (await call('employeeActivity', id, {})).name, panel = await activityPanel(id, { from: period?.from ?? '', to: period?.to ?? '' });
  const m = modal('نقاط: ' + name, h('div', { id: 'person' }, panel, h('div', { class: 'actions' }, h('button', { class: 'btn sec', onclick: () => m.close() }, 'إغلاق'))));
}
async function activityPanel(id, f) {
  const out = h('div');
  const draw = safe(async () => {
    const r = await call('employeeActivity', id, f);
    clear(out).append(h('p', { class: 'who-line' }, [`المجموع: ${pointsText(r.total)}`, `الأعمال: ${r.times}`, r.times ? `المعدل: ${r.average}` : null, r.rank ? `المركز ${r.rank} من ${r.of}` : null].filter(Boolean).map(t => h('span', {}, t))));
    if (!r.reasons.length) return out.append(h('p', { class: 'empty' }, 'لا توجد نقاط في هذه المدة'));
    out.append(h('h3', {}, 'حسب السبب'), table2(['السبب', 'مجموع النقاط', 'عدد المرات'], r.reasons.map(x => [x.name, x.total, x.times])), h('h3', {}, 'الأعمال'), table2(['التاريخ', 'السبب', 'النقاط', 'ملاحظة'], r.rows.map(x => [fmtDate(x.date), x.reason_text, dots(x.points), x.note || '—'])));
  });
  await draw();
  return h('div', { class: 'act-panel' }, h('div', { class: 'act-head period' }, periodPicker(f, draw)), out);
}

async function activityReasons(main) {
  const list = await call('listActivityReasons');
  main.append(card('أسباب النقاط', h('p', { class: 'muted small' }, 'تظهر الأسباب المفعّلة في القائمة المنسدلة. السبب المستعمل لا يُحذف، بل يُعطَّل.'),
    h('div', { class: 'bar' }, h('button', { class: 'btn', id: 'rsNew', onclick: () => reasonForm(null, () => render()) }, '+ سبب جديد')),
    table2(['السبب', 'مرات الاستعمال', 'الحالة', ''], list.map(r => [r.name, r.used, r.active ? badge('مفعّل', 'b-ok') : badge('معطّل', 'b-unconfirmed'),
      h('span', { class: 'acts' }, btn('تعديل', () => reasonForm(r, () => render())), btn(r.active ? 'تعطيل' : 'تفعيل', async () => { await call('saveActivityReason', { id: r.id, name: r.name, active: !r.active }); await render(); }))]))));
}

async function activitySettingsCard() {
  const box = h('input', { type: 'checkbox', id: 'activitiesOn', checked: S.activities });
  box.addEventListener('change', safe(async () => { await call('setActivitiesEnabled', box.checked); S.activities = box.checked; toast(box.checked ? 'ظهر قسم النشاطات في القائمة' : 'أُخفي قسم النشاطات (النقاط المحفوظة لا تُحذف)'); const y = window.scrollY; shell(); await render(); window.scrollTo(0, y); }));
  return h('div', { class: 'card' }, h('h2', {}, 'قسم النشاطات'), h('p', { class: 'muted small' }, 'إعطاء الموظفين نقاطاً من 1 إلى 5 مع سبب، دفعة واحدة. لا تؤثر في الترقية ولا التقييم. أزل العلامة لإخفاء القسم من القائمة. لا تُحذف نقاطه.'), h('label', { class: 'chk' }, box, 'إظهار قسم النشاطات'));
}
