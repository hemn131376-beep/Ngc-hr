'use strict';
/* شاشات المرحلة 3 */
const STATE_AR = { eligible: 'مستحق', waiting: 'لم يحن', blocked: 'ينقصه دورات', incomplete: 'بيانات ناقصة', 'no-duration': 'مدة غير محددة', excluded: 'لا تشمله الترقية' };
const TYPE_AR = { specialty: 'اختصاص', development: 'تطويرية' };
const inp = (placeholder, value) => h('input', { type: 'text', placeholder, 'aria-label': placeholder, value: value ?? '' });
const pick = (label, items, cur) => h('select', { 'aria-label': label }, items.map(([v, t]) => opt(v, t, String(v) === String(cur))));

async function notify() {
  const r = await call('promotionReport', {});
  if (r.due.length || r.shortCourses.length) toast(`مستحقون خلال ${r.lead} يوماً أو متأخرون: ${r.due.length} — ينقصهم دورات: ${r.shortCourses.length}`);
}

async function viewPromo(main) {
  const s = await call('getPromotionSettings'), r = await call('promotionReport', {});
  const lead = pick('المهلة', s.leads.map(x => [x, `خلال ${x} يوماً`]), s.lead);
  lead.addEventListener('change', safe(async () => { await call('savePromotionSettings', { lead: Number(lead.value) }); render(); }));
  const cap = inp('فارغ = بلا سقف', s.cap ?? ''), g = inp('الدرجة'), months = inp('المدة بالأشهر (فارغ = إلغاء)');
  const track = pick('مسار التجاوز', [['', 'كل المسارات'], ...S.cat.tracks.map(t => [t.id, t.name])], '');
  const rows = (list, none) => table2(['الاسم', 'الدرجة', 'تاريخ الاستحقاق', 'الحالة', 'شاغر أعلى', ''], list.map(x => [x.name, x.grade ?? '—', fmtDate(x.due), x.reason || STATE_AR[x.state] + (x.waived ? ' (باستثناء)' : ''),
    { yes: 'نعم', no: 'لا' }[x.vacancy] || '—', btn('كيف حُسب', () => employeeFile(x.id))]), none);
  main.append(
    card(`إشعارات الاستحقاق (${r.due.length})`, h('div', { class: 'bar' }, lead), rows(r.due, 'لا أحد مستحق خلال هذه المدة.')),
    card(`ينقصهم دورات (${r.shortCourses.length})`, rows(r.shortCourses, 'لا أحد تنقصه دورات.')),
    incrementsCard(await call('incrementReport')),
    card('كل الموظفين', rows(r.rows)),
    card('مدد الترقية بين الدرجات', h('p', { class: 'muted small' }, 'مملوءة من قانون الرواتب رقم 22 لسنة 2008: 48 شهراً (4 سنوات) للدرجات 10 إلى 6، و60 شهراً (5 سنوات) للدرجات 5 إلى 2. يمكنك تغييرها.'), h('div', { class: 'bar' }, g, track, months, btn('حفظ المدة', async () => { await call('saveDuration', { grade: g.value, track_id: track.value, months: months.value }); render(); })),
      table2(['الدرجة', 'المسار', 'الأشهر'], s.durations.filter(d => d.months != null).map(d => [d.grade, d.track_id ? byId(S.cat.tracks, d.track_id).name : 'كل المسارات', d.months]))),
    card('سقف كتب الشكر في السنة التقويمية', h('div', { class: 'bar' }, cap, btn('حفظ السقف', async () => { await call('savePromotionSettings', { cap: cap.value }); render(); }))));
}

// ---------- العلاوات السنوية المتوقعة ----------
function incrementsCard(rep) {
  const say = (n, one, two, few, many) => (n === 1 ? one : n === 2 ? two : n <= 10 ? `${n} ${few}` : `${n} ${many}`);
  const days = n => say(n, 'يوم', 'يومين', 'أيام', 'يوماً');
  const left = d => { const n = Math.round((Date.parse(d) - Date.parse(rep.today)) / 86400000); return n < 0 ? `غير مسجَّلة منذ ${days(-n)}` : n === 0 ? 'اليوم' : 'بعد ' + (n < 60 ? days(n) : say(Math.floor(n / 30.4), 'شهر', 'شهرين', 'أشهر', 'شهراً')); };
  return h('div', { class: 'card', id: 'incCard' }, h('div', { class: 'bar' }, h('h2', { class: 'grow' }, 'العلاوات السنوية المتوقعة'), h('button', { class: 'btn sec sm', id: 'incCalc', onclick: () => incrementDialog() }, 'حاسبة العلاوات')),
    table2(['الاسم', 'الدرجة', 'المرحلة', 'العلاوة القادمة', 'المتبقي', 'الترقية القادمة', ''], rep.rows.map(x => [x.name, x.grade ?? '—', x.error ? '—' : x.stages ? `${x.stage} من ${x.stages}` : x.stage, x.due ? fmtDate(x.due) : h('span', { class: 'muted' }, x.error || '—'), x.due ? (x.late ? badge(left(x.due), 'b-missing') : left(x.due)) : '—', x.promotion ? fmtDate(x.promotion) : '—', btn('الجدول', () => incrementDialog(x.id), { class: 'btn sm sec' })])),
    h('p', { class: 'muted small' }, 'تقدير حسب قانون 22 لسنة 2008: علاوة (مرحلة) عند إكمال كل سنة، وآخرها مع الترقية. لا تُحتسب العقوبات والإجازات والشاغر. الأمر الإداري هو المعتمد.'));
}
// بلا موظف: حاسبة لا تحفظ شيئاً. مع موظف: تبدأ بتواريخه، ويمكن حفظ ما كُتب في ملفه
async function incrementDialog(id) {
  const e = id ? await call('getEmployee', id) : {};
  const hire = dateField('تاريخ التعيين', e.hire_date), next = dateField('تاريخ الترقية القادمة', e.next_promotion_date), last = dateField('تاريخ آخر ترقية (اختياري)', e.last_promotion_date);
  const grade = h('select', { id: 'incGrade' }, opt('', 'غير معروفة', e.grade == null), Array.from({ length: 10 }, (_, i) => 10 - i).map(g => opt(g, g, g === e.grade)));
  let until = 'promotion';
  const mode = evSeg([['promotion', 'حتى الترقية القادمة'], ['top', 'حتى الدرجة الأولى']], until, k => { until = k; [...mode.children].forEach(b => b.setAttribute('aria-pressed', String(b.dataset.until === k))); show(); }, 'until');
  const out = h('div', { id: 'incOut', role: 'status' });
  const dates = () => ({ hire_date: hire.get(), last_promotion_date: last.get(), next_promotion_date: next.get() });
  let turn = 0;
  const show = async () => {
    const mine = ++turn, r = await window.hr.call('incrementSchedule', { id, ...dates(), grade: grade.value, until });
    if (mine !== turn) return;
    const bad = !r.ok ? r.error : r.data.error;
    if (bad) return void clear(out).append(h('p', { class: 'evinfo' }, bad));
    const { rows, next: nx, nextPromotion: np, basis, notes, late } = r.data;
    clear(out).append(
      h('div', { class: 'verdict' }, h('strong', {}, nx ? `العلاوة القادمة: ${fmtDate(nx.date)} (المرحلة ${nx.stage})` : 'اكتملت مراحل الدرجة'), np ? h('span', {}, `الترقية القادمة: ${fmtDate(np.date)}`) : null),
      late ? h('div', { class: 'warnbox small' }, `علاوة ${fmtDate(late.date)} غير مسجَّلة في ملف الموظف.`) : '', ...notes.map(t => h('div', { class: 'warnbox small' }, t.replace(/\d{4}-\d\d-\d\d/, d => fmtDate(d)))),
      table2(['الدرجة', 'المرحلة', 'التاريخ', 'الاستحقاق', 'الحالة'], rows.map(x => [x.grade ?? '—', x.stage ?? '—', fmtDate(x.date), x.type === 'promotion' ? h('b', {}, `${x.stage ? 'علاوة و' : ''}ترقية${x.toGrade ? ` إلى الدرجة ${x.toGrade}` : ''}`) : 'علاوة سنوية', x.recorded ? 'مسجَّلة' : nx && x.date === nx.date ? badge('القادمة', 'b-ok') : x.past ? h('span', { class: 'muted' }, 'مضى موعدها') : 'متوقعة'])),
      h('p', { class: 'muted small' }, `حُسبت من: ${basis}. تقدير لا يغني عن الأمر الإداري.`));
  };
  const save = id && !isViewer() ? h('button', { type: 'button', class: 'btn', id: 'incSave', onclick: safe(once(async () => { await call('bulkUpdateEmployees', [{ id, ...dates() }], 'تواريخ العلاوة والترقية'); toast('حُفظت التواريخ في ملف الموظف'); m.close(); await refreshBehind(); })) }, 'حفظ التواريخ') : null;
  const m = modal(id ? 'علاوات: ' + e.full_name : 'حاسبة العلاوات السنوية', h('div', {}, h('div', { class: 'grid' }, hire, field('الدرجة الحالية', grade), next, last), mode, out, h('div', { class: 'actions' }, save, h('button', { type: 'button', class: 'btn sec', onclick: () => m.close() }, 'إغلاق'))));
  for (const el of [hire, next, last]) for (const ev of ['input', 'change']) el.addEventListener(ev, () => show());
  grade.addEventListener('change', () => show());
  await show();
}

async function viewLetters(main) {
  const emps = await call('listEmployees', { inService: true }), list = await call('listLetters');
  const no = inp('رقم الكتاب'), dt = inp('التاريخ'), issuer = inp('جهة الإصدار'), note = inp('ملاحظة (اختياري)'), custom = inp('أشهر مخصصة');
  const dur = pick('المدة', [[1, 'شهر'], [3, '3 أشهر'], [6, '6 أشهر'], ['c', 'مخصصة']]);
  const mode = pick('المستلمون', [['selected', 'أشخاص محددون / موظف واحد'], ['all', 'كل الموظفين'], ['category', 'فئة']]);
  const filter = pick('نوع الفئة', [['track', 'مسار'], ['specialty', 'اختصاص'], ['title', 'عنوان'], ['grade', 'درجة'], ['group', 'مجموعة']]);
  const value = h('select', { 'aria-label': 'قيمة الفئة' });
  const fill = () => {
    const uniq = a => [...new Set(a.filter(x => x != null && x !== ''))].map(x => [x, x]);
    const items = { track: S.cat.tracks.map(t => [t.id, t.name]), specialty: S.cat.specialties.map(t => [t.id, t.name]), title: uniq(emps.map(e => e.title || e.raw_title)), grade: uniq(emps.map(e => e.grade)), group: Object.entries(L().group) }[filter.value];
    clear(value).append(...items.map(([v, t]) => opt(v, t)));
  };
  filter.addEventListener('change', fill); fill();
  const people = peoplePicker(emps.map(e => ({ id: e.id, name: e.full_name })), { label: 'بحث في الأشخاص' });
  // تظهر الحقول التي يحتاجها الاختيار فقط. الاسم فوق الحقل يغني عن التلميح داخله
  [no, issuer, note, custom].forEach(x => { x.placeholder = ''; }); dt.placeholder = '0000-00-00';
  const customF = field('عدد الأشهر', custom), filterF = field('نوع الفئة', filter), valueF = field('الفئة', value), peopleF = h('div', { class: 'f wide' }, h('div', { class: 'lbl' }, 'الأشخاص'), people);
  const sync = () => { customF.hidden = dur.value !== 'c'; filterF.hidden = valueF.hidden = mode.value !== 'category'; peopleF.hidden = mode.value !== 'selected'; };
  [dur, mode].forEach(x => x.addEventListener('change', sync)); sync();
  const data = () => ({ number: no.value, date: dt.value, issuer: issuer.value, note: note.value, months: dur.value === 'c' ? custom.value : dur.value,
    target: { mode: mode.value, filter: filter.value, value: value.value, ids: people.get() } });
  main.append(card('كتاب شكر جديد', h('div', { class: 'grid' }, field('رقم الكتاب', no), field('التاريخ', datePick(dt)), field('جهة الإصدار', issuer), field('المدة', dur), customF, field('ملاحظة (اختياري)', note), field('المستلمون', mode), filterF, valueF, peopleF),
    h('div', { class: 'actions' }, btn('معاينة وتنفيذ', async () => {
      const d = data(), p = await call('previewLetter', d);
      const warn = (p.future ? ' تنبيه: تاريخ الكتاب لم يأتِ بعد، فلا يُحتسب قبله.' : '') + (p.hiredAfter.length ? ` تنبيه: عُيِّن بعد تاريخ الكتاب: ${p.hiredAfter.join('، ')}.` : '');
      const dup = p.duplicate ? 'تحذير: يوجد كتاب مسجَّل بالرقم والتاريخ والجهة نفسها. ' : '';
      if (!await confirmBox(`${dup}سيُنفَّذ على ${p.recipients.length}: ${p.recipients.map(x => x.name).join('، ')}.${warn}`)) return;
      await call('addLetter', { ...d, allow_duplicate: p.duplicate }); render();
    }, { class: 'btn' }))),
    card('الكتب المنفذة', table2(['الرقم', 'التاريخ', 'الجهة', 'الأشهر', 'المستلمون', 'الحالة'], list.map(b => [b.number, fmtDate(b.date), b.issuer, b.months, h('span', { title: b.names }, b.n),
      b.voided ? 'مُبطَل: ' + b.void_reason : h('span', { class: 'acts' }, btn('تعديل', () => {
        const f = [inp('الرقم', b.number), inp('التاريخ', b.date), inp('الجهة', b.issuer), inp('الأشهر', b.months), inp('ملاحظة', b.note), inp('سبب التعديل (إلزامي)')];
        const people = [...emps.map(e => ({ id: e.id, name: e.full_name })), ...b.ids.filter(i => !emps.some(e => e.id === i)).map(i => ({ id: i, name: b.names.split('، ')[b.ids.indexOf(i)] }))], picker = peoplePicker(people, { chosen: b.ids, label: 'بحث في المستلمين' });
        const m = modal('تعديل كتاب', h('div', {}, h('div', { class: 'grid' }, f.map((x, i) => field(['الرقم', 'التاريخ', 'الجهة', 'الأشهر', 'ملاحظة', 'سبب التعديل (إلزامي)'][i], i === 1 ? datePick(x) : x))), h('div', { class: 'lbl' }, 'المستلمون'), picker, h('div', { class: 'actions' }, btn('حفظ', async () => { const v = { ids: picker.get(), number: f[0].value, date: f[1].value, issuer: f[2].value, months: f[3].value, note: f[4].value };
          try { await call('editLetter', b.id, v, f[5].value); }
          catch (err) { if (!/والجهة نفسها/.test(err.message)) throw err; if (!await confirmBox('يوجد كتاب آخر بالرقم والتاريخ والجهة نفسها. هل هما كتابان مختلفان؟', 'نعم، احفظ')) return; await call('editLetter', b.id, { ...v, allow_duplicate: true }, f[5].value); }
          m.close(); render(); }, { class: 'btn', id: 'leSave' }), h('button', { class: 'btn sec', onclick: () => m.close() }, 'إغلاق'))));
      }), btn('إبطال', () => {
        const why = inp('سبب الإبطال');
        const m = modal('إبطال الدفعة', h('div', { class: 'bar' }, why, btn('تأكيد الإبطال', async () => { await call('voidLetter', b.id, why.value); m.close(); render(); })), { narrow: true });
      }))]))));
}
