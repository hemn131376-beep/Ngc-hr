'use strict';
/* قسم الدورات: حضورية (تُدار هنا) وخارجية (قراءة مشتقة من الإجازات). DOM فقط. */
const COURSE_STATE = { upcoming: ['قادمة', 'b-suggested'], current: ['جارية', 'b-ok'], past: ['منتهية', 'b-unconfirmed'] };
const courseBadge = s => badge(...COURSE_STATE[s]);
const courseSpan = c => (c.from_date === c.to_date ? fmtDate(c.from_date) : `${fmtDate(c.from_date)} – ${fmtDate(c.to_date)}`);

// اختيار عدة موظفين مع بحث؛ يبقى التحديد محفوظاً أثناء التصفية
function peoplePicker(people, { checked = false, chosen: start = [], label = 'بحث عن موظف' } = {}) {
  const chosen = new Set(checked ? people.map(p => p.id) : start);
  const q = h('input', { type: 'text', placeholder: 'بحث بالاسم…', 'aria-label': label });
  const count = h('span', { class: 'small muted' });
  const rows = people.map(p => {
    const box = h('input', { type: 'checkbox', checked: chosen.has(p.id), onchange: () => { if (box.checked) chosen.add(p.id); else chosen.delete(p.id); paint(); } });
    return { el: h('label', { class: 'chk' }, box, p.name), key: plain(p.name) };
  });
  const paint = () => { count.textContent = `المحدد: ${chosen.size}`; };
  q.addEventListener('input', () => { const s = plain(q.value); rows.forEach(r => { r.el.hidden = !r.key.includes(s); }); });
  paint();
  const el = h('div', { class: 'picker' }, q, h('div', { class: 'picklist' }, rows.map(r => r.el)), count);
  el.get = () => [...chosen];
  return el;
}
// تطبيع خفيف للبحث (همزات وتاء مربوطة وتشكيل)
const plain = s => HRArabic.nameKey(HRDigits.toLatin(s));
const activePeople = async () => (await call('listEmployees', { inService: true })).map(e => ({ id: e.id, name: e.full_name }));

function showWarnings(list) {
  if (!list.length) return;
  const m = modal('تنبيه تعارض (تم الحفظ)', h('div', {},
    h('div', { class: 'warnbox' }, list.map(w => h('div', {}, `${w.name}: ${LEAVE_AR[w.type]} من ${fmtDate(w.from_date)} إلى ${fmtDate(w.to_date)}`))),
    h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => m.close() }, 'حسناً'))), { narrow: true });
}

async function trainingForm(course) {
  const c = course || {};
  const name = h('input', { type: 'text', value: c.name || '', id: 'tcName' });
  const type = h('select', {}, Object.entries(TYPE_AR).map(([v, t]) => opt(v, t, c.type === v)));
  const from = dateField('من', c.from_date), to = dateField('إلى', c.to_date);
  const place = h('input', { type: 'text', value: c.place || '', id: 'tcPlace' });
  const time = h('input', { type: 'text', value: c.time_note || '' }), note = h('input', { type: 'text', value: c.note || '' });
  const picker = course ? null : peoplePicker(await activePeople());
  const m = modal(course ? 'تعديل الدورة' : 'دورة حضورية جديدة', h('div', {},
    h('div', { class: 'grid' }, field('اسم الدورة', name), field('النوع', type), from, to, field('المكان', place), field('الوقت', time), field('ملاحظة', note, 'wide')),
    picker ? h('div', {}, h('div', { class: 'lbl' }, 'المشاركون'), picker) : null,
    h('div', { class: 'actions' }, btn('حفظ الدورة', async () => {
      const r = await call('saveTrainingCourse', { id: c.id, name: name.value, type: type.value, from_date: from.get(), to_date: to.get(), place: place.value, time_note: time.value, note: note.value }, picker ? picker.get() : []);
      m.close(); toast('تم حفظ الدورة'); await render(); showWarnings(r.warnings);
    }, { class: 'btn', id: 'tcSave' }), h('button', { class: 'btn sec', onclick: () => m.close() }, 'إغلاق'))));
}

async function trainingDetails(id) {
  const [list, people] = await Promise.all([call('listTrainingCourses', { scope: 'all' }), activePeople()]);
  const c = list.find(x => x.id === id);
  if (!c) return;
  const joined = new Set(c.participants.map(p => p.employee_id));
  const add = peoplePicker(people.filter(p => !joined.has(p.id)), { label: 'بحث لإضافة مشارك' });
  const pending = c.participants.filter(p => !p.certified);
  const certify = peoplePicker(pending.map(p => ({ id: p.employee_id, name: p.name })), { checked: true, label: 'بحث في المطلوب اعتمادهم' });
  const number = h('input', { type: 'text', id: 'tcNumber' }), issuer = h('input', { type: 'text', id: 'tcIssuer' }), why = h('input', { type: 'text', placeholder: 'سبب الإلغاء', 'aria-label': 'سبب الإلغاء' });
  let m;
  const again = async () => { m.close(); await render(); await trainingDetails(id); };
  const ended = c.to_date <= D.todayISO();
  m = modal(c.name, h('div', {},
    h('dl', { class: 'kv' }, [['النوع', TYPE_AR[c.type]], ['الفترة', courseSpan(c)], ['المكان', c.place || '—'], ['الوقت', c.time_note || '—'], ['ملاحظة', c.note || '—'], ['الحالة', courseBadge(c.state)]].flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])),
    h('h2', {}, `المشاركون (${c.participants.length})`),
    table2(['الاسم', 'الإنجاز', ''], c.participants.map(p => [p.name, p.certified ? badge('معتمدة', 'b-ok') : badge('غير معتمدة', 'b-unconfirmed'),
      h('span', { class: 'acts' }, btn('واتساب', () => waDialog(p.employee_id, 'course', null, c.id)),
        p.certified ? null : btn('إزالة', async () => { if (await confirmBox(`إزالة ${p.name} من الدورة؟`)) { await call('removeParticipant', c.id, p.employee_id); await again(); } }))])),
    h('details', {}, h('summary', {}, 'إضافة مشاركين'), add, btn('إضافة المحددين', async () => { const r = await call('addParticipants', c.id, add.get()); await again(); showWarnings(r.warnings); })),
    pending.length ? h('details', {}, h('summary', { id: 'tcCertifyOpen' }, 'اعتماد كدورة منجزة'),
      ended ? h('div', {}, certify, h('div', { class: 'bar' }, field('رقم الأمر/الشهادة', number), field('الجهة', issuer)),
        btn('اعتماد المحددين', async () => {
          const ids = certify.get();
          if (!ids.length) return toast('اختر موظفاً واحداً على الأقل', true);
          const r = await call('completeTrainingCourse', c.id, { number: number.value, issuer: issuer.value, employeeIds: ids });
          toast(`اعتُمدت الدورة لعدد ${r.certified}`); await again();
        }, { id: 'tcCertify' }))
        : h('p', { class: 'warnbox small' }, `يتاح الاعتماد ابتداءً من ${fmtDate(c.to_date)}.`)) : null,
    h('details', {}, h('summary', {}, 'إلغاء الدورة'), h('div', { class: 'bar' }, why, btn('إلغاء الدورة', async () => {
      if (await confirmBox(`إلغاء دورة «${c.name}» لكل المشاركين؟`, 'إلغاء الدورة')) { await call('cancelTrainingCourse', c.id, why.value); m.close(); toast('أُلغيت الدورة'); await render(); }
    }, { class: 'btn sm danger' }))),
    h('div', { class: 'actions' }, btn('تعديل بيانات الدورة', async () => { m.close(); await trainingForm(c); }, { class: 'btn sec' }), h('button', { class: 'btn sec', onclick: () => m.close() }, 'إغلاق'))));
}

function externalForm(people) {
  const who = personSelect(people), from = dateField('من'), to = dateField('إلى'), note = h('input', { type: 'text' });
  const m = modal('دورة خارج الشركة', h('div', {}, h('div', { class: 'grid' }, field('الموظف', who), from, to, field('ملاحظة', note)),
    h('div', { class: 'actions' }, btn('حفظ', async () => {
      const id = await saveLeaveAsk({ employee_id: Number(who.value), type: 'course', from_date: from.get(), to_date: to.get(), note: note.value });
      if (!id) return;
      m.close(); await render(); leaveSaved(id, 'تم الحفظ', render);
    }, { class: 'btn' }), h('button', { class: 'btn sec', onclick: () => m.close() }, 'إلغاء'))), { narrow: true });
}

async function viewCourses(main) {
  S.courseTab = S.courseTab || 'inhouse';
  const tab = (key, text) => h('button', { class: S.courseTab === key ? 'btn' : 'btn sec', 'aria-pressed': String(S.courseTab === key), 'data-tab': key, onclick: () => { S.courseTab = key; render(); } }, text);
  main.append(h('div', { class: 'bar' }, tab('inhouse', 'حضورية (داخل الشركة)'), tab('external', 'خارجية')));
  if (S.courseTab === 'external') {
    const [data, emps] = await Promise.all([call('getRosterData'), call('listEmployees', { inService: true })]);
    const rows = data.leaves.filter(l => l.type === 'course').sort((a, b) => b.from_date.localeCompare(a.from_date));
    main.append(card('الدورات خارج الشركة', h('div', { class: 'bar' }, btn('إضافة دورة خارجية', () => externalForm(emps.map(e => ({ id: e.id, name: e.full_name }))), { class: 'btn' })),
      rows.length ? table2(['الموظف', 'من', 'إلى', 'ملاحظة'], rows.map(l => [l.full_name, fmtDate(l.from_date), fmtDate(l.to_date), l.note || '—']))
        : h('p', { class: 'muted small' }, 'لا توجد دورات خارجية مسجلة')));
    return;
  }
  const list = await call('listTrainingCourses', { scope: S.courseScope || 'all' });
  const scope = h('select', { 'aria-label': 'عرض', onchange: e => { S.courseScope = e.target.value; render(); } },
    [['all', 'كل الدورات'], ['upcoming', 'القادمة والجارية'], ['past', 'المنتهية']].map(([v, t]) => opt(v, t, (S.courseScope || 'all') === v)));
  main.append(card('الدورات الحضورية', h('div', { class: 'bar' }, btn('دورة جديدة', () => trainingForm(null), { class: 'btn', id: 'newTraining' }), scope),
    list.length ? table2(['الاسم', 'من', 'إلى', 'المكان', 'المشاركون', 'الحالة', ''], list.map(c => [c.name, fmtDate(c.from_date), fmtDate(c.to_date), c.place || '—', c.participants.length, courseBadge(c.state),
      btn('التفاصيل', () => trainingDetails(c.id), { 'data-course': c.id })])) : h('p', { class: 'muted small' }, 'لا توجد دورات. أضف أول دورة من «دورة جديدة».')));
}

function trainingHomeCard(list) {
  return card('الدورات الحضورية — اليوم و14 يوماً القادمة',
    list.length ? table2(['الدورة', 'الفترة', 'المكان', 'المشاركون', 'الحالة'], list.map(c => [h('button', { class: 'linkbtn', onclick: safe(() => trainingDetails(c.id)) }, c.name), courseSpan(c), c.place || '—',
      h('div', { class: 'names' }, c.participants.map(p => h('button', { class: 'linkbtn', onclick: () => profile(p.employee_id) }, p.name))), courseBadge(c.state)]))
      : h('p', { class: 'muted small' }, 'لا دورات حضورية خلال هذه المدة'));
}
