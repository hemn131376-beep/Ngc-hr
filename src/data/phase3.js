'use strict';
const P = require('../domain/promotion');
const I = require('../domain/increments');
const { isValidISO, todayISO } = require('../domain/dates');
const { cleanSpaces, compareArabic, nameKey } = require('../domain/arabic');
const { GROUP, SERVING } = require('./current');
const { MAX_GRADE, DATE_LABELS } = require('../domain/employee');
const { checkServed } = require('./served');
const { resolvePattern } = require('../domain/titles');
const { logAudit } = require('./audit');
const WA = require('../domain/wa');
const { toHindi } = require('../domain/digits');
const LEADS = [180, 120, 90];
// الحقول التي يغيّرها الترقية (تُلتقط قبله وبعده كي يمكن إلغاؤه)
const PROMO_FIELDS = ['grade', 'title', 'title_source', 'raw_title', 'rank', 'last_promotion_date', 'grade_confirm', 'manual_months_adjust', 'manual_adjust_reason', 'vacancy', 'next_promotion_date'];
const PROMO_LABELS = { next_promotion_date: 'الترقية القادمة', grade: 'الدرجة', title: 'العنوان', title_source: 'مصدر العنوان', raw_title: 'العنوان المستورد', rank: 'المرتبة', last_promotion_date: 'تاريخ آخر ترقية', grade_confirm: 'تأكيد الدرجة', manual_months_adjust: 'تعديل المدة', manual_adjust_reason: 'سبب تعديل المدة' };
const snapshot = e => Object.fromEntries(PROMO_FIELDS.map(k => [k, e[k] ?? null]));

function createPhase3({ getDb, UserError }) {
  const db = new Proxy({}, { get: (_, k) => { const d = getDb(); const v = d[k]; return typeof v === 'function' ? v.bind(d) : v; } });
  const fail = m => { throw new UserError(m); };
  const date = (v, label) => (isValidISO(v) ? v : fail(`${label}: تاريخ غير صالح (مثال: 2026-12-25)`));
  const req = (v, label) => cleanSpaces(v) || fail(`${label} مطلوب`);
  const int = (v, label, min = 1) => { const n = Number(v); return Number.isInteger(n) && n >= min ? n : fail(`${label}: رقم صحيح ≥ ${min}`); };
  const emp = id => db.get('SELECT * FROM employees WHERE id=?', id) || fail('الموظف غير موجود');
  const audit = (entity, id, action, before, after, reason) => logAudit(db, { entity, entity_id: id, action, before, after, reason });
  const setting = (k, d) => (db.get('SELECT value FROM settings WHERE key=?', k) || {}).value ?? d;
  const putSetting = (k, v) => db.run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, v);

  const getPromotionSettings = () => {
    const cap = setting('letter_cap', '3');
    return { cap: cap === 'off' ? null : Number(cap), lead: Number(setting('lead_days', '180')), durations: db.all('SELECT * FROM grade_durations ORDER BY grade DESC, track_id'), leads: LEADS, evalGrades: P.GRADES_AR };
  };
  function savePromotionSettings({ cap, lead }) {
    return db.tx(() => {
      const before = getPromotionSettings();
      if (cap !== undefined) putSetting('letter_cap', cap === null || cap === '' ? 'off' : String(int(cap, 'السقف', 0)));
      if (lead !== undefined) putSetting('lead_days', String(LEADS.includes(Number(lead)) ? Number(lead) : fail('المهلة 180 أو 120 أو 90')));
      audit('settings', 'promotion', 'update', { cap: before.cap, lead: before.lead }, { cap, lead }); return true;
    });
  }
  function saveDuration({ grade, track_id, months }) {
    const g = int(grade, 'الدرجة'); if (g > MAX_GRADE) fail(`الدرجة من 1 إلى ${MAX_GRADE}`);
    const t = track_id ? int(track_id, 'المسار') : null;
    const m = months === '' || months == null ? null : int(months, 'المدة بالأشهر');
    if (m > 240) fail('المدة أطول من 240 شهراً (20 سنة): تأكد من الرقم');
    return db.tx(() => {
      const b = db.get('SELECT * FROM grade_durations WHERE grade=? AND COALESCE(track_id,0)=?', g, t || 0);
      if (b) db.run('UPDATE grade_durations SET months=? WHERE id=?', m, b.id);
      else db.run('INSERT INTO grade_durations(grade,track_id,months) VALUES (?,?,?)', g, t, m);
      audit('grade_duration', `${g}:${t || 0}`, 'update', b ? { months: b.months } : null, { months: m }); return true;
    });
  }

  // ---------- كتب الشكر ----------
  const MAX_LETTER = 36;
  const letterFields = i => { const f = readLetter(i); if (f.months > MAX_LETTER) fail(`أشهر الكتاب من 1 إلى ${MAX_LETTER}: تأكد من الرقم`); for (const [k, n] of [['number', 60], ['issuer', 120], ['note', 300]]) if ((f[k] || '').length > n) fail(`النص أطول من ${n} حرفاً`); return f; };
  const readLetter = i => ({ number: req(i.number, 'رقم الكتاب'), date: date(i.date, 'تاريخ الكتاب'), issuer: req(i.issuer, 'جهة الإصدار'), months: int(i.months, 'المدة بالأشهر'), note: cleanSpaces(i.note) || null });
  const FILTERS = {
    track: (e, v) => e.track_id === Number(v), specialty: (e, v) => e.specialty_id === Number(v), title: (e, v) => cleanSpaces(e.title || e.raw_title) === cleanSpaces(v),
    grade: (e, v) => e.grade === Number(v), group: (e, v) => e.grp === v
  };
  function resolveTargets({ mode, filter, value, ids }) {
    const all = db.all(`SELECT e.*, ${GROUP()} grp FROM employees e WHERE ${SERVING()}`);
    if (mode === 'all') return all;
    if (mode === 'selected') { const set = new Set((ids || []).map(Number)); return all.filter(e => set.has(e.id)); }
    if (mode === 'category' && FILTERS[filter] && cleanSpaces(value)) return all.filter(e => FILTERS[filter](e, value));
    return fail('حدّد المستلمين');
  }
  const sameLetter = (f, except = 0) => db.get('SELECT 1 x FROM letter_batches WHERE voided=0 AND number=? AND date=? AND issuer=? AND id<>?', f.number, f.date, f.issuer, except);
  function previewLetter(input) {
    const d = date(input.date, 'تاريخ الكتاب'), list = resolveTargets(input.target || {});
    return { duplicate: !!sameLetter({ number: cleanSpaces(input.number), date: d, issuer: cleanSpaces(input.issuer) }), recipients: list.map(e => ({ id: e.id, name: e.full_name })).sort((a, b) => compareArabic(a.name, b.name)), future: d > todayISO(), hiredAfter: list.filter(e => e.hire_date && e.hire_date > d).map(e => e.full_name) };
  }
  function addLetter(input) {
    const f = letterFields(input), list = resolveTargets(input.target || {});
    if (!list.length) fail('لا يوجد مستلمون');
    if (!input.allow_duplicate && sameLetter(f)) fail('يوجد كتاب بالرقم والتاريخ والجهة نفسها');
    return db.tx(() => {
      const id = db.run('INSERT INTO letter_batches(number,date,issuer,months,note) VALUES (?,?,?,?,?)', f.number, f.date, f.issuer, f.months, f.note).lastId;
      for (const e of list) db.run('INSERT INTO letter_recipients(batch_id,employee_id,name_snapshot) VALUES (?,?,?)', id, e.id, e.full_name);
      audit('letter', id, 'create', null, { ...f, recipients: list.map(e => e.id) });
      return { id, count: list.length };
    });
  }
  const liveBatch = id => db.get('SELECT * FROM letter_batches WHERE id=? AND voided=0', id) || fail('الكتاب غير موجود أو مُبطَل');
  function editLetter(id, input, reason) {
    const b = liveBatch(id), f = letterFields(input), why = req(reason, 'سبب التعديل');
    const old = db.all('SELECT employee_id id FROM letter_recipients WHERE batch_id=?', id).map(r => r.id), next = input.ids ? [...new Set(input.ids.map(Number))] : old;
    if (!next.length) fail('اختر مستلماً واحداً على الأقل، أو أبطل الكتاب');
    if (!input.allow_duplicate && ['number', 'date', 'issuer'].some(k => b[k] !== f[k]) && sameLetter(f, id)) fail('يوجد كتاب بالرقم والتاريخ والجهة نفسها');
    return db.tx(() => { db.run('UPDATE letter_batches SET number=?,date=?,issuer=?,months=?,note=? WHERE id=?', f.number, f.date, f.issuer, f.months, f.note, id);
      const gone = old.filter(x => !next.includes(x)), added = next.filter(x => !old.includes(x)), nameOf = x => emp(x).full_name;
      for (const x of gone) db.run('DELETE FROM letter_recipients WHERE batch_id=? AND employee_id=?', id, x);
      for (const x of added) db.run('INSERT INTO letter_recipients(batch_id,employee_id,name_snapshot) VALUES (?,?,?)', id, x, nameOf(x));
      audit('letter', id, 'update', b, { ...f, recipients: next, ...(added.length ? { added_names: added.map(nameOf) } : {}), ...(gone.length ? { removed_names: gone.map(nameOf) } : {}) }, why); return true; });
  }
  function voidLetter(id, reason) {
    const why = req(reason, 'سبب الإبطال'), b = liveBatch(id);
    return db.tx(() => { db.run('UPDATE letter_batches SET voided=1, void_reason=? WHERE id=?', why, id); audit('letter', id, 'void', b, null, why); return true; });
  }
  // الاسم الحالي للموظف، لا الاسم وقت الكتاب
  function listLetters() {
    const by = new Map();
    for (const r of db.all('SELECT r.batch_id b, r.employee_id id, e.full_name name FROM letter_recipients r JOIN employees e ON e.id=r.employee_id ORDER BY r.id')) by.set(r.b, [...(by.get(r.b) || []), r]);
    return db.all('SELECT * FROM letter_batches ORDER BY date DESC, id DESC').map(b => { const l = by.get(b.id) || []; return { ...b, n: l.length, names: l.map(r => r.name).join('، '), ids: l.map(r => r.id) }; });
  }

  // ---------- الدورات والتقييم ----------
  function saveCourse(i) {
    const e = emp(i.employee_id);
    if (!['specialty', 'development'].includes(i.type)) fail('نوع الدورة غير صالح');
    const v = [req(i.name, 'اسم الدورة'), i.type, date(i.date, 'تاريخ الدورة'), req(i.number, 'رقم الكتاب/الشهادة'), req(i.issuer, 'الجهة')];
    if (v[2] > todayISO()) fail('الدورة المنجزة لا يكون تاريخها في المستقبل');
    if (e.hire_date && v[2] < e.hire_date && !i.allow_early) fail('تاريخ الدورة قبل تعيين الموظف: تحتاج تأكيداً');
    for (const x of [v[0], v[3], v[4]]) if (x.length > 150) fail('النص أطول من 150 حرفاً');
    return db.tx(() => {
      const b = i.id ? db.get('SELECT * FROM courses WHERE id=? AND employee_id=?', i.id, i.employee_id) || fail('الدورة غير موجودة') : null;
      if (b && db.get('SELECT 1 x FROM training_participants WHERE completed_course_id=?', b.id) && (b.name !== v[0] || b.type !== v[1] || b.date !== v[2])) fail('هذه الدورة معتمدة من «الدورات»: لا يتغير اسمها أو نوعها أو تاريخها من هنا');
      // الضغط مرتين أو الإدخال مرتين كان يُحتسب دورتين ويجعل الموظف مستحقاً
      const same = db.all('SELECT * FROM courses WHERE employee_id=? AND type=? AND date=? AND cancelled=0 AND id<>?', i.employee_id, v[1], v[2], b ? b.id : 0).find(c => nameKey(c.name) === nameKey(v[0]));
      if (same) fail(`هذه الدورة مسجلة للموظف مسبقاً: ${same.name} بتاريخ ${same.date}`);
      const id = b ? (db.run('UPDATE courses SET name=?,type=?,date=?,number=?,issuer=? WHERE id=?', ...v, b.id), b.id) : db.run('INSERT INTO courses(name,type,date,number,issuer,employee_id) VALUES (?,?,?,?,?,?)', ...v, i.employee_id).lastId;
      const { allow_early, ...rest } = i; audit('course', id, b ? 'update' : 'create', b, rest); return id;
    });
  }
  function cancelCourse(id, reason) {
    return db.tx(() => { const b = db.get('SELECT * FROM courses WHERE id=? AND cancelled=0', id) || fail('الدورة غير موجودة'); db.run('UPDATE courses SET cancelled=1 WHERE id=?', id); audit('course', id, 'cancel', b, null, reason); return true; });
  }
  function saveEvaluation({ employee_id, kind, period, grade }) {
    const e = emp(employee_id);
    if (!['monthly', 'annual'].includes(kind)) fail('نوع التقييم غير صالح');
    if (!(kind === 'monthly' ? /^\d{4}-(0[1-9]|1[0-2])$/ : /^\d{4}$/).test(period || '')) fail(kind === 'monthly' ? 'الفترة: سنة-شهر، مثل 2026-12' : 'الفترة: سنة، مثل 2026');
    if (grade === '') { // حذف تقييم أُدخل خطأً
      return db.tx(() => { const b = db.get('SELECT * FROM evaluations WHERE employee_id=? AND kind=? AND period=?', employee_id, kind, period) || fail('لا يوجد تقييم لهذه الفترة'); if (b.note) db.run("UPDATE evaluations SET grade='' WHERE id=?", b.id); else db.run('DELETE FROM evaluations WHERE id=?', b.id); audit('evaluation', `${employee_id}:${period}`, 'delete', b, null); return true; });
    }
    if (!P.GRADES_AR.includes(grade)) fail('التقدير غير صالح');
    checkServed(e, period, fail);
    if (period > todayISO().slice(0, period.length)) fail('لا يمكن التقييم لفترة لم تأتِ بعد');
    return db.tx(() => {
      const b = db.get('SELECT * FROM evaluations WHERE employee_id=? AND kind=? AND period=?', employee_id, kind, period);
      if (b) db.run('UPDATE evaluations SET grade=? WHERE id=?', grade, b.id);
      else db.run('INSERT INTO evaluations(employee_id,kind,period,grade) VALUES (?,?,?,?)', employee_id, kind, period, grade);
      audit('evaluation', `${employee_id}:${period}`, b ? 'update' : 'create', b, { kind, period, grade }); return true;
    });
  }

  // ---------- الاستحقاق ----------
  // له تاريخ نهاية قادم: ما زال على رأس العمل حتى ذلك اليوم
  const onJob = (e, d) => (e.status !== 'active' && e.status_end_date && d <= e.status_end_date ? { ...e, status: 'active' } : e);
  const waiverFor = e => db.get('SELECT * FROM course_waivers WHERE employee_id=? AND cancelled=0 AND cycle=? ORDER BY id DESC', e.id, e.last_promotion_date || '') || null;
  function evaluate(e, today, s) {
    return P.evaluatePromotion({
      employee: onJob(e, today), today, cap: s.cap, durations: s.durations, waiver: waiverFor(e),
      letters: db.all('SELECT b.* FROM letter_batches b JOIN letter_recipients r ON r.batch_id=b.id WHERE r.employee_id=?', e.id),
      courses: db.all('SELECT * FROM courses WHERE employee_id=?', e.id)
    });
  }
  const nextRow = e => (e.ladder_id && e.grade > 1 ? db.get('SELECT title FROM ladder_rows WHERE ladder_id=? AND grade=? AND active=1', e.ladder_id, e.grade - 1) : null);
  function getEmployeeFile(id, today = todayISO()) {
    const e = emp(id), s = getPromotionSettings(), row = nextRow(e);
    const sp = e.specialty_id ? db.get('SELECT singular,plural FROM specialties WHERE id=?', e.specialty_id) : null;
    return {
      employee: e, result: evaluate(e, today, s), suggestedTitle: row && row.title ? resolvePattern(row.title, sp) : null,
      courses: db.all('SELECT * FROM courses WHERE employee_id=? AND cancelled=0 ORDER BY date DESC', id),
      evaluations: db.all('SELECT * FROM evaluations WHERE employee_id=? ORDER BY period DESC', id),
      promotions: db.all('SELECT * FROM promotions WHERE employee_id=? ORDER BY date DESC', id)
    };
  }
  // واتساب: نص الرسالة من قالب وبيانات الموظف الحالية (تاريخ الدورة/الترقية/الإجازة يُجلب من البرنامج)
  function getWaMessage(employeeId, templateId, opts = {}) {
    const e = emp(employeeId), today = isValidISO(opts.today) ? opts.today : todayISO();
    const end = e.status === 'active' ? '9999' : e.status_end_date || '0000'; // لا رسالة عن إجازة بعد نهاية الخدمة
    const leaveRow = (cond, args) => db.get(`SELECT * FROM leaves WHERE employee_id=? AND cancelled=0 AND to_date>=? AND from_date<=? AND ${cond} ORDER BY from_date LIMIT 1`, employeeId, today, end, ...args);
    const pick = opts.leaveId ? db.get('SELECT * FROM leaves WHERE id=? AND employee_id=? AND cancelled=0 AND from_date<=?', opts.leaveId, employeeId, end) : null;
    // أقرب دورة قادمة: حضورية أو خارجية. opts.courseId يحدد دورة حضورية بعينها
    const inHouse = (cond, arg) => {
      const r = db.get(`SELECT c.* FROM training_courses c JOIN training_participants p ON p.course_id=c.id WHERE p.employee_id=? AND c.cancelled=0 AND ${cond} ORDER BY c.from_date, c.id LIMIT 1`, employeeId, arg);
      return r ? { ...r, inHouse: true } : null;
    };
    let course = pick && pick.type === 'course' ? pick : null;
    if (opts.courseId) course = inHouse('c.id=?', opts.courseId) || fail('الموظف ليس مشاركاً في هذه الدورة');
    else if (!course) course = [inHouse('c.to_date>=?', today), leaveRow("type='course'", [])].filter(Boolean).sort((a, b) => a.from_date.localeCompare(b.from_date))[0] || null;
    const ctx = {
      name: WA.name3(e.full_name),
      course,
      leave: pick && pick.type !== 'course' ? pick : leaveRow("type<>'course'", []),
      promotion: promotionReport({ lead: 180, today }).rows.find(r => r.id === employeeId) || null
    };
    const templates = WA.TEMPLATES.map(t => ({ id: t.id, title: t.title, available: !!t.needs(ctx) }));
    const t = WA.byId(templateId) || WA.TEMPLATES.find(x => x.needs(ctx)) ;
    const ok = !!t.needs(ctx);
    return { employee: { id: e.id, name: ctx.name, phone: e.phone || null }, wa: WA.waNumber(e.phone), template: t.id, templates, text: ok ? (setting('digits', 'latin') === 'hindi' ? toHindi(t.text(ctx)) : t.text(ctx)) : '', missing: ok ? null : t.miss };
  }
  function logWaOpen(employeeId, templateId) {
    emp(employeeId);
    audit('employee', employeeId, 'whatsapp', null, { template: String(templateId || '') }, null);
    return true;
  }
  function promotionReport({ lead, today = todayISO() } = {}) {
    const s = getPromotionSettings(), days = Number(lead || s.lead);
    if (!LEADS.includes(days)) fail('المهلة 180 أو 120 أو 90');
    const rows = db.all('SELECT * FROM employees WHERE is_hidden=0 OR hidden_from>?', todayISO()).map(e => {
      const r = evaluate(e, today, s);
      return { id: e.id, name: e.full_name, grade: e.grade, vacancy: e.vacancy, state: r.state, reason: r.reason, due: r.due, missingCourses: r.courses.missing, waived: !!r.waiver, inLead: P.withinLead(r, today, days), active: r.state !== 'excluded' };
    }).sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999') || compareArabic(a.name, b.name));
    return { lead: days, today, rows, due: rows.filter(r => r.inLead), shortCourses: rows.filter(r => r.active && r.state !== 'incomplete' && r.missingCourses.length && !r.waived) };
  }
  // ---------- العلاوات السنوية ----------
  // i: { id } و/أو قيم تتقدم على المحفوظ (حاسبة بلا حفظ): hire_date, grade, last_promotion_date, last_increment_date, next_promotion_date, until
  function incrementSchedule(i = {}, today = todayISO(), s = getPromotionSettings()) {
    const saved = i.id ? emp(i.id) : { status: 'active' }, e = { ...saved };
    for (const k of ['hire_date', 'last_promotion_date', 'last_increment_date', 'next_promotion_date']) if (i[k] !== undefined) e[k] = i[k] ? date(i[k], DATE_LABELS[k]) : null;
    if (i.grade !== undefined) { e.grade = i.grade === '' || i.grade == null ? null : int(i.grade, 'الدرجة'); if (e.grade > MAX_GRADE) fail(`الدرجة من 1 إلى ${MAX_GRADE}`); }
    if (onJob(e, today).status !== 'active') return { error: 'ليس على رأس العمل' };
    if (e.employment_type === 'contract' || e.employment_type === 'wages') return { error: 'العقود والأجور: لا يشملهم هذا الحساب' };
    // الموعد المكتوب يتقدم على المحسوب. المحسوب يشمل كتب الشكر والتعديل اليدوي
    const r = i.id ? evaluate(e, today, s) : P.evaluatePromotion({ employee: e, today, cap: s.cap, durations: s.durations });
    const out = I.incrementSchedule({ hire: e.hire_date, grade: e.grade, lastPromotion: e.last_promotion_date, lastIncrement: e.last_increment_date, nextPromotion: e.next_promotion_date || r.due, monthsFor: g => P.durationFor(s.durations, g, e.track_id), today, until: i.until === 'top' ? 'top' : 'promotion' });
    if (!out.error && !e.next_promotion_date && r.due && r.lettersMonths + r.manual) out.notes.push(`قُدّمت الترقية ${r.lettersMonths + r.manual} شهراً بكتب الشكر والتعديل اليدوي. العلاوة لم تُقدَّم بها.`);
    return out;
  }
  function incrementReport({ today = todayISO() } = {}) {
    const s = getPromotionSettings();
    const rows = db.all('SELECT * FROM employees WHERE is_hidden=0 OR hidden_from>?', todayISO()).filter(e => onJob(e, today).status === 'active').map(e => {
      const r = incrementSchedule({ id: e.id }, today, s), at = r.late || r.next;
      return { id: e.id, name: e.full_name, grade: e.grade, due: at?.date || null, late: !!r.late, stage: r.stage ?? null, stages: r.stages ?? null, promotion: r.nextPromotion?.date || null, basis: r.basis || null, error: r.error || null };
    }).sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999') || compareArabic(a.name, b.name));
    return { today, rows };
  }
  function addWaiver(employee_id, reason) {
    const e = emp(employee_id), why = req(reason, 'سبب الاستثناء');
    if (!e.last_promotion_date) fail('لا يوجد تاريخ آخر ترقية');
    if (waiverFor(e)) fail('له استثناء مسجل لهذه الدورة من الترقية');
    return db.tx(() => { db.run('INSERT INTO course_waivers(employee_id,cycle,reason) VALUES (?,?,?)', employee_id, e.last_promotion_date, why); audit('employee', employee_id, 'course-waiver', null, { cycle: e.last_promotion_date }, why); return true; });
  }
  function cancelWaiver(employee_id) {
    return db.tx(() => { const e = emp(employee_id); db.run('UPDATE course_waivers SET cancelled=1 WHERE employee_id=? AND cycle=?', employee_id, e.last_promotion_date || ''); audit('employee', employee_id, 'course-waiver-cancel'); return true; });
  }
  function setVacancy(employee_id, value) {
    const e = emp(employee_id), v = value === 'yes' || value === 'no' ? value : null;
    return db.tx(() => { db.run('UPDATE employees SET vacancy=? WHERE id=?', v, employee_id); audit('employee', employee_id, 'vacancy', { vacancy: e.vacancy }, { vacancy: v }); return true; });
  }
  function promote(i, today = todayISO()) {
    const e = emp(i.employee_id), d = date(i.date, 'تاريخ الترقية'), grade = int(i.grade, 'الدرجة الجديدة'), title = req(i.title, 'العنوان الجديد'), rank = cleanSpaces(i.rank) === '' ? null : int(i.rank, 'المرتبة الجديدة', 0); // فارغة = غير معروفة
    if (rank > 99) fail('المرتبة من 0 إلى 99');
    if (title.length > 80) fail('العنوان أطول من 80 حرفاً');
    if (e.hire_date && d < e.hire_date) fail('تاريخ الترقية قبل تاريخ التعيين');
    if (onJob(e, d).status !== 'active') fail('الموظف ليس على رأس العمل');
    if (e.employment_type === 'contract' || e.employment_type === 'wages') fail('العقود والأجور لا تشملهم الترقية');
    if (d > today) fail('تاريخ الترقية في المستقبل');
    if (e.last_promotion_date && d <= e.last_promotion_date) fail('تاريخ الترقية يجب أن يلي آخر ترقية');
    if (e.grade != null && grade >= e.grade) fail('الدرجة الجديدة يجب أن تكون أعلى (رقماً أصغر)');
    const r = evaluate(e, d, getPromotionSettings()), reason = cleanSpaces(i.reason) || null;
    if (r.state !== 'eligible' && !reason) fail(`غير مستحق بتاريخ الترقية (${r.reason || 'لم يحن'}): أدخل سبباً للمتابعة`);
    if (e.grade != null && e.grade - grade > 1 && !reason) fail(`الترقية تقفز ${e.grade - grade} درجات: أدخل سبباً للمتابعة`);
    const next = nextRow(e);
    const source = next && e.grade - 1 === grade ? 'ladder' : 'manual';
    return db.tx(() => {
      db.run(`UPDATE employees SET grade=?, title=?, title_source=?, raw_title=NULL, rank=?, last_promotion_date=?, grade_confirm='confirmed', manual_months_adjust=NULL, manual_adjust_reason=NULL, vacancy=NULL, next_promotion_date=NULL WHERE id=?`, grade, title, source, rank, d, e.id);
      db.run('INSERT INTO promotions(employee_id,date,from_grade,to_grade,from_title,to_title,reason,before_state,after_state) VALUES (?,?,?,?,?,?,?,?,?)', e.id, d, e.grade, grade, e.raw_title || e.title, title, reason, JSON.stringify(snapshot(e)), JSON.stringify(snapshot(emp(e.id))));
      audit('employee', e.id, 'promote', { grade: e.grade, title: e.title, raw_title: e.raw_title, rank: e.rank, last_promotion_date: e.last_promotion_date, manual_months_adjust: e.manual_months_adjust }, { grade, title, rank, last_promotion_date: d }, reason);
      return true;
    });
  }
  // يلغي آخر ترقية فقط، ولا يكتب فوق تعديلات جرت بعده
  function undoPromotion(employee_id, reason) {
    const e = emp(employee_id), why = req(reason, 'سبب الإلغاء');
    const p = db.get('SELECT * FROM promotions WHERE employee_id=? AND cancelled=0 ORDER BY date DESC, id DESC', employee_id) || fail('لا توجد ترقية لإلغائها');
    if (!p.before_state || !p.after_state) fail('هذه الترقية سُجّلت بإصدار قديم بلا لقطة: صحّحها من تعديل الموظف');
    const before = JSON.parse(p.before_state), after = JSON.parse(p.after_state);
    const changed = PROMO_FIELDS.filter(k => k !== 'vacancy' && (e[k] ?? null) !== (after[k] ?? null));
    if (changed.length) fail('عُدّلت بيانات الموظف بعد الترقية (' + changed.map(k => PROMO_LABELS[k]).join('، ') + '): أعدها أو صحّحها يدوياً');
    // شاغر سُجّل بعد الترقية يبقى
    if ((e.vacancy ?? null) !== (after.vacancy ?? null)) before.vacancy = e.vacancy;
    return db.tx(() => {
      db.run(`UPDATE employees SET ${PROMO_FIELDS.map(k => k + '=?').join(',')} WHERE id=?`, ...PROMO_FIELDS.map(k => before[k] ?? null), e.id);
      db.run('UPDATE promotions SET cancelled=1, cancel_reason=? WHERE id=?', why, p.id);
      audit('employee', e.id, 'promotion-undo', after, before, why);
      return true;
    });
  }
  return { undoPromotion, getPromotionSettings, savePromotionSettings, saveDuration, previewLetter, addLetter, editLetter, voidLetter, listLetters, saveCourse, cancelCourse, saveEvaluation, getEmployeeFile, getWaMessage, logWaOpen, promotionReport, incrementReport, incrementSchedule, addWaiver, cancelWaiver, setVacancy, promote };
}
module.exports = { createPhase3 };
