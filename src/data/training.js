'use strict';
// الدورات الحضورية داخل الشركة. لا تمسّ الاستمارة ولا رموزها: الموظف يبقى مداوماً (X).
const { isValidISO, addDays, todayISO } = require('../domain/dates');
const { cleanSpaces, compareArabic, nameKey } = require('../domain/arabic');
const { logAudit } = require('./audit');

const TYPES = ['specialty', 'development'];
const SOON_DAYS = 14;

function createTraining({ getDb, UserError }) {
  const db = new Proxy({}, { get: (_, k) => { const d = getDb(); const v = d[k]; return typeof v === 'function' ? v.bind(d) : v; } });
  const fail = m => { throw new UserError(m); };
  const date = (v, label) => (isValidISO(v) ? v : fail(`${label}: تاريخ غير صالح (مثال: 2026-12-25)`));
  const audit = (id, action, before, after, reason) => logAudit(db, { entity: 'training_course', entity_id: id, action, before, after, reason });
  const course = id => db.get('SELECT * FROM training_courses WHERE id=? AND cancelled=0', id) || fail('الدورة غير موجودة أو ملغاة');
  // المشارك مع حالة اعتماده: السجل المعتمد الملغى من ملف الموظف لا يُعدّ معتمداً
  const participants = courseId => db.all(`SELECT p.employee_id, p.completed_course_id, e.full_name name, e.status, e.status_end_date end,
      CASE WHEN c.id IS NOT NULL AND c.cancelled=0 THEN 1 ELSE 0 END certified
    FROM training_participants p JOIN employees e ON e.id=p.employee_id LEFT JOIN courses c ON c.id=p.completed_course_id
    WHERE p.course_id=?`, courseId).map(p => ({ ...p, certified: !!p.certified })).sort((a, b) => compareArabic(a.name, b.name));
  const stateOf = (c, today) => (c.from_date > today ? 'upcoming' : c.to_date < today ? 'past' : 'current');
  // من انتهت خدمته قبل بدء الدورة لا يُعدّ مشاركاً (سجله باقٍ في القاعدة)
  const withPeople = (c, today) => ({ ...c, state: stateOf(c, today), participants: participants(c.id).filter(p => p.certified || p.status === 'active' || (p.end && p.end >= c.from_date)).map(({ status, end, ...p }) => p) });

  function newIds(courseId, ids, start) {
    const from = start > todayISO() ? start : todayISO(); // في الخدمة اليوم وعند بدء الدورة
    if (!Array.isArray(ids)) fail('قائمة المشاركين غير صالحة');
    const list = ids.map(Number);
    if (new Set(list).size !== list.length) fail('يوجد موظف مكرر في قائمة المشاركين');
    for (const id of list) {
      const e = db.get('SELECT full_name, status, status_end_date, is_hidden, hidden_from, join_date, hire_date FROM employees WHERE id=?', id) || fail('الموظف غير موجود');
      if ((e.status !== 'active' && !(e.status_end_date >= from)) || (e.is_hidden && !(e.hidden_from > from))) fail(`${e.full_name}: ليس موظفاً نشطاً (على رأس العمل وغير مخفي) عند بدء الدورة`);
      if (courseId && db.get('SELECT 1 x FROM training_participants WHERE course_id=? AND employee_id=?', courseId, id)) fail(`${e.full_name}: مشارك في هذه الدورة أصلاً`);
    }
    return list;
  }
  const insert = (courseId, ids) => ids.forEach(id => db.run('INSERT INTO training_participants(course_id,employee_id) VALUES (?,?)', courseId, id));
  // تنبيه لا حجب: تقاطع مع إجازة أو دورة خارجية (كلاهما في leaves)
  const conflicts = (ids, from, to) => ids.flatMap(id => db.all(`SELECT e.full_name name, l.type, l.from_date, l.to_date FROM leaves l JOIN employees e ON e.id=l.employee_id
    WHERE l.employee_id=? AND l.cancelled=0 AND l.from_date<=? AND l.to_date>=? ORDER BY l.from_date`, id, to, from));

  function saveTrainingCourse(input, employeeIds = []) {
    const i = input || {};
    const name = cleanSpaces(i.name) || fail('اسم الدورة مطلوب');
    if (!TYPES.includes(i.type)) fail('نوع الدورة غير صالح');
    const from_date = date(i.from_date, 'من'), to_date = date(i.to_date || i.from_date, 'إلى');
    if (to_date < from_date) fail('تاريخ النهاية قبل البداية');
    if (to_date > addDays(from_date, 365)) fail('مدة الدورة أطول من سنة: تأكد من تاريخ النهاية');
    for (const x of [name, i.place, i.time_note, i.note]) if (cleanSpaces(x).length > 200) fail('النص أطول من 200 حرف');
    const values = { name, type: i.type, from_date, to_date, place: cleanSpaces(i.place) || null, time_note: cleanSpaces(i.time_note) || null, note: cleanSpaces(i.note) || null };
    const cols = Object.keys(values), vals = Object.values(values);
    return db.tx(() => {
      const before = i.id ? course(i.id) : null;
      const ids = newIds(before && before.id, employeeIds, from_date);
      const same = db.all('SELECT * FROM training_courses WHERE cancelled=0 AND from_date=? AND id<>?', from_date, before ? before.id : 0).find(c => nameKey(c.name) === nameKey(name));
      if (same) fail(`الدورة مسجلة مسبقاً بالاسم والتاريخ نفسيهما: ${same.name}`);
      let id = before && before.id;
      if (before) {
        if (participants(id).some(p => p.certified) && ['name', 'type', 'from_date', 'to_date'].some(k => before[k] !== values[k])) fail('لا يمكن تغيير اسم الدورة أو نوعها أو تواريخها بعد اعتمادها لمشاركين');
        db.run(`UPDATE training_courses SET ${cols.map(c => c + '=?').join(',')} WHERE id=?`, ...vals, id);
      } else {
        if (!ids.length) fail('اختر مشاركاً واحداً على الأقل');
        id = db.run(`INSERT INTO training_courses(${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`, ...vals).lastId;
      }
      insert(id, ids);
      audit(id, before ? 'update' : 'create', before, { ...values, added: ids });
      // تغيير التواريخ قد يُنشئ تعارضاً لمشاركين سابقين أيضاً
      const moved = before && (before.from_date !== from_date || before.to_date !== to_date);
      return { id, warnings: conflicts(moved ? participants(id).map(p => p.employee_id) : ids, from_date, to_date) };
    });
  }
  function addParticipants(courseId, employeeIds) {
    return db.tx(() => {
      const c = course(courseId), ids = newIds(c.id, employeeIds, c.from_date);
      if (!ids.length) fail('اختر مشاركاً واحداً على الأقل');
      insert(c.id, ids);
      audit(c.id, 'add-participants', null, { added: ids });
      return { added: ids.length, warnings: conflicts(ids, c.from_date, c.to_date) };
    });
  }
  function removeParticipant(courseId, empId) {
    return db.tx(() => {
      const c = course(courseId), all = participants(c.id), p = all.find(x => x.employee_id === Number(empId)) || fail('الموظف ليس مشاركاً في هذه الدورة');
      if (p.certified) fail('اعتُمدت الدورة لهذا الموظف؛ ألغِ سجلها من ملفه أولاً');
      if (all.length === 1) fail('هذا آخر مشارك؛ ألغِ الدورة بدلاً من إزالته');
      db.run('DELETE FROM training_participants WHERE course_id=? AND employee_id=?', c.id, p.employee_id);
      audit(c.id, 'remove-participant', { employee_id: p.employee_id, name: p.name }, null);
      return true;
    });
  }
  function cancelTrainingCourse(id, reason) {
    return db.tx(() => {
      const c = course(id);
      if (participants(c.id).some(p => p.certified)) fail('لا يمكن إلغاء دورة معتمدة لمشاركين؛ ألغِ سجلاتها من ملفاتهم أولاً');
      db.run('UPDATE training_courses SET cancelled=1 WHERE id=?', c.id);
      audit(c.id, 'cancel', c, null, cleanSpaces(reason) || null);
      return true;
    });
  }
  function listTrainingCourses({ scope = 'all', today } = {}) {
    const t = isValidISO(today) ? today : todayISO();
    const where = scope === 'upcoming' ? 'AND to_date>=?' : scope === 'past' ? 'AND to_date<?' : '';
    return db.all(`SELECT * FROM training_courses WHERE cancelled=0 ${where} ORDER BY from_date ${scope === 'upcoming' ? '' : 'DESC'}, id`, ...(where ? [t] : [])).map(c => withPeople(c, t));
  }
  function completeTrainingCourse(courseId, { number, issuer, employeeIds } = {}) {
    const no = cleanSpaces(number) || fail('رقم الأمر/الشهادة مطلوب'), by = cleanSpaces(issuer) || fail('الجهة مطلوبة');
    return db.tx(() => {
      const c = course(courseId);
      if (c.to_date > todayISO()) fail('لا يمكن اعتماد الدورة قبل انتهائها');
      let list = participants(c.id);
      if (employeeIds) {
        const want = new Set(employeeIds.map(Number));
        if ([...want].some(id => !list.some(p => p.employee_id === id))) fail('أحد الموظفين ليس مشاركاً في هذه الدورة');
        list = list.filter(p => want.has(p.employee_id));
      }
      const todo = list.filter(p => !p.certified);
      for (const p of todo) {
        const row = { employee_id: p.employee_id, name: c.name, type: c.type, date: c.to_date, number: no, issuer: by };
        const cid = db.run('INSERT INTO courses(employee_id,name,type,date,number,issuer) VALUES (?,?,?,?,?,?)', ...Object.values(row)).lastId;
        db.run('UPDATE training_participants SET completed_course_id=? WHERE course_id=? AND employee_id=?', cid, c.id, p.employee_id);
        logAudit(db, { entity: 'course', entity_id: cid, action: 'create', after: row });
      }
      if (todo.length) audit(c.id, 'complete', null, { employees: todo.map(p => p.employee_id), number: no, issuer: by });
      return { certified: todo.length };
    });
  }
  // الرئيسية: الدورات الجارية اليوم أو التي تبدأ خلال 14 يوماً
  function getTrainingHome(today) {
    const t = isValidISO(today) ? today : todayISO();
    return db.all('SELECT * FROM training_courses WHERE cancelled=0 AND to_date>=? AND from_date<=? ORDER BY from_date, id', t, addDays(t, SOON_DAYS)).map(c => withPeople(c, t));
  }
  // علامات شاشة الاستمارة فقط (لا تدخل buildForm ولا التصدير): { employee_id: { day: 'أسماء' } }
  function getTrainingMarks(from, to) {
    date(from, 'من'); date(to, 'إلى');
    const out = {};
    for (const r of db.all('SELECT p.employee_id e, c.name, c.from_date a, c.to_date b FROM training_courses c JOIN training_participants p ON p.course_id=c.id WHERE c.cancelled=0 AND c.from_date<=? AND c.to_date>=?', to, from)) {
      const days = (out[r.e] = out[r.e] || {});
      for (let d = r.a > from ? r.a : from; d <= r.b && d <= to; d = addDays(d, 1)) days[d] = days[d] ? `${days[d]}، ${r.name}` : r.name;
    }
    return out;
  }
  return { saveTrainingCourse, cancelTrainingCourse, addParticipants, removeParticipant, listTrainingCourses, completeTrainingCourse, getTrainingHome, getTrainingMarks };
}
module.exports = { createTraining };
