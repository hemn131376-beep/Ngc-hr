'use strict';
/* مسهلات العمل (تستعمل أدوات app.js وقت التشغيل). DOM فقط بلا innerHTML. */
const goto = k => { S.view = k; shell(); return render(); };

// تنبيهات الإجازة (طويلة، فوق دورة، لا يبقى أحد من الوجبة…) تُعرض قبل الحفظ. يعيد المعرّف، أو null إن تراجع المستخدم
async function leaveOk(data) {
  const list = await call('leaveWarnings', data);
  return !list.length || confirmBox(h('div', {}, list.map(t => h('div', { class: 'warnbox small' }, t)), 'هل تريد الحفظ؟'), 'نعم، احفظ');
}
async function saveLeaveAsk(data) {
  if (!data.employee_id) { toast('اختر الموظف', true); return null; }
  if (!await leaveOk(data)) return null;
  return call('saveLeave', { ...data, allow_long: true });
}

// ---------- مركز التنبيهات ----------
function alertsCard(a) {
  const item = (text, action, onclick, kind) => h('li', { class: 'alert' },
    h('span', { class: 'badge ' + (kind || 'b-suggested') }, kind === 'b-missing' ? 'مهم' : 'تنبيه'), h('span', { class: 'grow' }, text),
    action ? h('button', { class: 'btn sec sm', onclick: safe(async () => { await onclick(); }) }, action) : null);
  const names = list => list.slice(0, 4).map(x => x.name).join('، ') + (list.length > 4 ? ` و${list.length - 4} آخرين` : '');
  const items = [
    a.backup ? item(a.backup, 'النسخ الخارجي', async () => { await goto('settings'); document.getElementById('monthlyCard')?.scrollIntoView({ block: 'center' }); }, 'b-missing') : null,
    a.noDuration ? item(`تعذّر حساب الترقية: مدة الدرجة غير محددة (${staffText(a.noDuration)})`, 'تحديد المدد', () => goto('promo'), 'b-missing') : null,
    a.incompletePromotion ? item(`${staffText(a.incompletePromotion)} بلا درجة أو تاريخ آخر ترقية`, 'إكمال البيانات', () => goto('complete')) : null,
    a.promotions ? item(`${a.promotions} ترقية خلال 180 يوماً`, 'عرض', () => goto('promo')) : null,
    a.increments.length ? item(`علاوة مستحقة أو خلال 30 يوماً: ${names(a.increments)}`, 'أول اسم', () => profile(a.increments[0].id)) : null,
    a.noWajba.length ? item(`مناوبون بلا وجبة أو بلا تاريخ أول دوام: ${names(a.noWajba)}`, 'الوجبات', () => goto('wajbas'), 'b-missing') : null,
    a.missingData ? item(`بيانات ناقصة: ${staffText(a.missingData)}`, 'إكمال البيانات', () => goto('complete')) : null
  ].filter(Boolean);
  return h('div', { class: 'card', id: 'alerts' }, h('h2', {}, `التنبيهات (${items.length})`), items.length ? h('ul', { class: 'alerts' }, items) : h('p', { class: 'muted small' }, 'لا توجد تنبيهات'));
}

// ---------- إجازة جماعية ----------
async function groupLeaveForm() {
  const picker = peoplePicker(await activePeople());
  const type = h('select', { id: 'glType' }, Object.entries(LEAVE_AR).map(([v, t]) => opt(v, t)));
  const from = dateField('من'), to = dateField('إلى'), note = h('input', { type: 'text' });
  const m = modal('إجازة جماعية', h('div', {}, h('div', { class: 'grid' }, field('النوع', type), from, to, field('ملاحظة', note)),
    h('div', { class: 'lbl' }, 'الموظفون'), picker,
    h('div', { class: 'actions' }, btn('حفظ للمحددين', async () => {
      if (!await leaveOk({ ids: picker.get(), type: type.value, from_date: from.get(), to_date: to.get() || from.get() })) return;
      const r = await call('saveLeaveMany', { ids: picker.get(), type: type.value, from_date: from.get(), to_date: to.get() || from.get(), note: note.value, allow_long: true });
      m.close(); await render();
      if (r.saved.length && S.feat.undo) groupUndo(r.saved); else toast(`حُفظت ${r.saved.length} إجازة`);
      if (r.skipped.length) {
        const w = modal('لم تُحفظ لهؤلاء', h('div', {}, h('div', { class: 'warnbox' }, r.skipped.map(s => h('div', {}, `${s.name}: ${s.why}`))),
          h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => w.close() }, 'حسناً'))), { narrow: true });
      }
    }, { class: 'btn', id: 'glSave' }), h('button', { class: 'btn sec', onclick: () => m.close() }, 'إلغاء'))));
}
function groupUndo(ids) {
  document.getElementById('undo')?.remove();
  const box = h('div', { id: 'undo', class: 'toast', role: 'status' }, h('span', {}, `حُفظت ${ids.length} إجازة`),
    h('button', { class: 'btn sec sm', onclick: safe(async () => { box.remove(); await call('cancelLeaves', ids); toast('أُلغيت الإجازات'); await render(); }) }, 'تراجع'));
  document.body.append(box);
  setTimeout(() => box.remove(), 10000);
}

// ---------- إكمال البيانات جماعياً ----------
const BULK_COLS = [['employee_no', 'الرقم الوظيفي'], ['staff_no', 'رقم الموظف'], ['qualification', 'الشهادة'], ['phone', 'الهاتف'], ['hire_date', 'تاريخ التعيين', 'date'],
  ['last_promotion_date', 'آخر ترقية', 'date'], ['last_increment_date', 'آخر علاوة', 'date'], ['next_promotion_date', 'الترقية القادمة', 'date'], ['rank', 'المرتبة'], ['employment_type', 'نوع التوظيف', 'employment']];
const MID_COLS = new Set(['employee_no', 'staff_no']); // الرقمان وسط الخلية
async function viewComplete(main) {
  const list = await call('listEmployees', { inService: true });
  EV.dirty = false;
  const rows = list.map(e => {
    const cells = BULK_COLS.map(([key, label, kind]) => {
      const old = String(e[key] ?? '');
      const el = kind === 'employment'
        ? h('select', { 'aria-label': `${label}: ${e.full_name}` }, opt('', '—', !old), Object.entries(L().employment).map(([v, t]) => opt(v, t, old === v)))
        : h('input', { type: 'text', class: 'bulk' + (key === 'qualification' ? '' : ' ltr'), value: old, 'data-key': key, placeholder: kind === 'date' ? '0000-00-00' : '', 'aria-label': `${label}: ${e.full_name}` });
      return { key, el, old };
    });
    const tr = h('tr', {}, h('td', { class: 'nowrap' }, e.full_name), cells.map(c => h('td', { class: MID_COLS.has(c.key) ? 'mid' : null }, c.el)));
    return { e, cells, tr };
  });
  const value = c => HRDigits.toLatin(c.el.value.trim());
  const changes = () => rows.map(r => ({ id: r.e.id, ...Object.fromEntries(r.cells.filter(c => value(c) !== c.old).map(c => [c.key, value(c)])) })).filter(r => Object.keys(r).length > 1);
  const count = h('span', { class: 'muted', role: 'status' });
  const mark = () => { const n = changes().length; EV.dirty = n > 0; count.textContent = n ? `تغييرات غير محفوظة: ${staffText(n)}` : ''; };
  const only = h('input', { type: 'checkbox', id: 'bulkMissing', checked: true });
  const q = h('input', { type: 'text', placeholder: 'بحث بالاسم…', 'aria-label': 'بحث' });
  const filter = () => rows.forEach(r => { r.tr.hidden = (only.checked && !r.cells.some(c => !c.old && c.key !== 'phone' && c.key !== 'last_increment_date' && c.key !== 'next_promotion_date')) || !plain(r.e.full_name).includes(plain(q.value)); });
  only.addEventListener('change', filter); q.addEventListener('input', filter);
  const body = h('tbody', {}, rows.map(r => r.tr));
  body.addEventListener('input', mark); body.addEventListener('change', mark);
  // لصق عمود من Excel: يملأ الخلية ثم ما تحتها من الصفوف الظاهرة
  body.addEventListener('paste', ev => {
    const key = ev.target.dataset.key, text = ev.clipboardData.getData('text');
    if (!key || !/\n/.test(text.trim())) return;
    ev.preventDefault();
    const shown = rows.filter(r => !r.tr.hidden), at = shown.findIndex(r => r.cells.some(c => c.el === ev.target));
    text.replace(/\r/g, '').replace(/\n$/, '').split('\n').forEach((line, i) => { const c = shown[at + i]?.cells.find(x => x.key === key); if (c) c.el.value = Digits.show(line.split('\t')[0].trim()); });
    mark();
  });
  const reason = h('input', { type: 'text', id: 'bulkWhy', placeholder: 'سبب الحفظ (إلزامي عند تغيير تاريخ ترقية مسجَّلة)', 'aria-label': 'سبب الحفظ', class: 'grow' });
  main.append(h('div', { class: 'card' }, 
    h('p', { class: 'muted small' }, 'عدّل الخلايا ثم احفظ الكل دفعة واحدة. يمكنك لصق عمود كامل من Excel. خطأ في موظف واحد يوقف الحفظ كله ويذكر اسمه.'),
    h('div', { class: 'bar' }, q, h('label', { class: 'chk' }, only, 'الناقصة فقط'), count),
    h('div', { class: 'bar' }, reason, btn('حفظ الكل', async () => {
      const n = await call('bulkUpdateEmployees', changes(), reason.value || undefined);
      EV.dirty = false; toast(`حُفظت بيانات ${staffText(n)}`); await render();
    }, { class: 'btn', id: 'bulkSave' })),
    h('div', { class: 'tablewrap' }, h('table', { class: 'bulktable' }, h('thead', {}, h('tr', {}, [['', 'الاسم'], ...BULK_COLS].map(([k, t]) => h('th', { class: MID_COLS.has(k) ? 'mid' : null }, t)))), body))));
  filter();
}

// ---------- تبديل المناوبة ----------
async function viewSwaps(main) {
  const [emps, swaps] = await Promise.all([call('listEmployees', { group: 'shift', servingOn: D.todayISO() }), call('listSwaps')]);
  const pick = (id, label) => h('select', { id, 'aria-label': label }, opt('', '— اختر —'), emps.map(e => opt(e.id, e.full_name)));
  const a = pick('swA', 'صاحب الدوام'), b = pick('swB', 'البديل');
  const dayA = dateField('يوم دوام صاحب الدوام'), dayB = dateField('يوم رد الدوام (اختياري)'), note = h('input', { type: 'text' });
  main.append(card('تبديل جديد', h('p', { class: 'muted small' }, 'البديل يداوم في اليوم الأول بدل صاحب الدوام، وفي يوم الرد (إن وُجد) يداوم صاحب الدوام بدل البديل.'),
    h('div', { class: 'grid' }, field('صاحب الدوام', a), field('البديل', b), dayA, dayB, field('ملاحظة', note)),
    h('div', { class: 'actions' }, btn('حفظ التبديل', async () => {
      if (!a.value || !b.value) return toast('اختر الموظفين', true);
      const data = { a_id: Number(a.value), b_id: Number(b.value), day_a: dayA.get(), day_b: dayB.get(), note: note.value }, warn = await call('swapWarnings', data);
      if (warn.length && !await confirmBox(h('div', {}, warn.map(t => h('div', { class: 'warnbox small' }, t)), 'هل تريد الحفظ؟'), 'نعم، احفظ')) return;
      await call('saveSwap', data);
      toast('حُفظ التبديل'); await render();
    }, { class: 'btn', id: 'swSave' }))),
    card('التبديلات المسجلة', table2(['صاحب الدوام', 'البديل', 'يوم التبديل', 'يوم الرد', 'ملاحظة', ''], swaps.map(s => [s.a_name, s.b_name, fmtDate(s.day_a), s.day_b ? fmtDate(s.day_b) : '—', s.note || '—',
      btn('إلغاء', async () => { if (await confirmBox(`إلغاء تبديل ${s.a_name} مع ${s.b_name} يوم ${fmtDate(s.day_a)}؟`, 'إلغاء التبديل')) { await call('cancelSwap', s.id); await render(); } })]), 'لا توجد تبديلات مسجلة.')));
}

// ---------- التقارير ----------
async function viewReports(main) {
  S.report = S.report || { kind: 'leaves', month: D.todayISO().slice(0, 7) };
  const q = S.report;
  const kind = h('select', { id: 'rKind', 'aria-label': 'التقرير' }, opt('leaves', 'ملخص إجازات الشهر', q.kind === 'leaves'), opt('stats', 'إحصاء الموظفين', q.kind === 'stats'));
  const month = h('input', { type: 'text', class: 'ltr', id: 'rMonth', value: q.month, maxlength: 7, placeholder: '0000-00', 'aria-label': 'الشهر' });
  const monthField = field('الشهر', month);
  monthField.hidden = q.kind !== 'leaves';
  const out = h('div');
  const show = safe(async () => {
    Object.assign(q, { kind: kind.value, month: HRDigits.toLatin(month.value.trim()) });
    monthField.hidden = q.kind !== 'leaves';
    clear(out);
    const r = await call('getReport', q.kind, q.month);
    out.append(h('h2', {}, r.title), ...r.sections.map(s => { const t = table2(s.heads, s.rows), last = t.querySelector('tbody tr:last-child'); if (last?.cells[1]?.textContent === 'المجموع') last.className = 'sum'; return card(s.heading, t); }));
  });
  kind.addEventListener('change', show);
  const pdf = async () => {
    const save = async color => { const r = await window.hr.exportReport(q.kind, q.month, { color }); if (!r.ok) toast(r.error, true); else if (r.data) toast('تم الحفظ'); };
    await show(); await previewThen('report', color => [q.kind, q.month, { color }], save);
  };
  main.append(h('div', { class: 'bar' }, field('التقرير', kind), monthField, btn('عرض', show), btn('حفظ PDF', pdf, { class: 'btn sm sec', id: 'rPdf' })), out);
  await show();
}

// ---------- المرفقات ----------
async function attachmentsBox(empId) {
  if (!await call('getAttachmentsEnabled')) return null;
  const box = h('div', { id: 'attachments' });
  const draw = async () => {
    const list = await call('listAttachments', empId);
    clear(box).append(h('h3', {}, `المرفقات (${list.length})`),
      table2(['الاسم', 'النوع', 'الحجم', ''], list.map(a => [a.title, h('span', { class: 'ltr', 'data-latin': true }, a.ext), Math.ceil(a.size / 1024) + ' ك.ب',
        h('span', { class: 'acts' }, btn('حفظ نسخة', async () => { const r = await window.hr.saveAttachment(a.id); if (!r.ok) toast(r.error, true); else if (r.data) toast('تم الحفظ'); }),
          btn('حذف', async () => { if (await confirmBox(`حذف المرفق «${a.title}» نهائياً؟`, 'حذف')) { await call('deleteAttachment', a.id); await draw(); } }))])),
      btn('إضافة مرفق', async () => { const r = await window.hr.pickAttachment(empId); if (!r.ok) return toast(r.error, true); if (r.data) { toast('أُضيف المرفق'); await draw(); } }, { class: 'btn sm sec', id: 'attAdd' }));
  };
  await draw();
  return box;
}
async function extraSettingsCards() {
  const box = h('input', { type: 'checkbox', id: 'attachOn', checked: await call('getAttachmentsEnabled') });
  box.addEventListener('change', safe(async () => { await call('setAttachmentsEnabled', box.checked); toast(box.checked ? 'فُعّلت المرفقات' : 'عُطّلت المرفقات (المحفوظ لا يُحذف)'); }));
  return [
    h('div', { class: 'card' }, h('h2', {}, 'مرفقات الموظفين'), h('p', { class: 'muted small' }, 'صور الأوامر الإدارية وكتب الشكر (PDF أو صورة أو Word، حتى 5MB). تُحفظ داخل قاعدة البيانات فتكبر النسخ الاحتياطية. التعطيل يخفيها ولا يحذفها.'),
      h('label', { class: 'chk' }, box, 'تفعيل المرفقات')),
    h('div', { class: 'card' }, h('h2', {}, 'حماية ملف البيانات'), h('p', {}, 'ملف البيانات والنسخ الاحتياطية مشفّرة، وتُفتح بكلمة سر أي مستخدم.'),
      h('p', { class: 'muted small' }, 'للحماية أثناء العمل أيضاً فعّل تشفير القرص BitLocker من إعدادات Windows، واحفظ مفتاح الاسترداد خارج الجهاز. واحفظ فلاشة النسخ في مكان مقفل.'))
  ];
}
