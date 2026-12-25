'use strict';
// تجميع بيانات «ملف الموظف» (قراءة فقط عدا سطر التدقيق للتصدير)
const fs = require('node:fs'), path = require('node:path');
const R = require('../domain/employee-report');
const { groupOn, LABELS } = require('../domain/employee');
const { wajbaOn } = require('../domain/roster');
const { todayISO, isValidISO } = require('../domain/dates');
const { logAudit } = require('./audit');

// صورة رمزية: تقوم مقام الصورة غير الموجودة
const logo = () => 'data:image/png;base64,' + fs.readFileSync(path.join(__dirname, '..', 'ui', 'photo-placeholder.png')).toString('base64');

function createEmployeeReport({ getDb, UserError, getEmployee, getEmployeeFile, getEvalText, getDigits, photos }) {
  const fail = m => { throw new UserError(m); };

  // الأقسام غير المذكورة مفعّلة. المدة الافتراضية من 1/1 للسنة الحالية إلى اليوم؛ null أو '' = بلا حد
  function normalize(id, options, today = todayISO()) {
    if (!Number.isInteger(id) || id < 1) fail('معرّف الموظف غير صالح');
    const o = options && typeof options === 'object' ? options : {};
    const bound = (v, fallback, label) => {
      if (v === undefined) return fallback;
      if (v === null || v === '') return null;
      return isValidISO(v) ? v : fail(`${label}: تاريخ غير صالح (مثال: 2026-12-25)`);
    };
    const from = bound(o.from, `${today.slice(0, 4)}-01-01`, 'من'), to = bound(o.to, today, 'إلى');
    if (from && to && from > to) fail('تاريخ البداية بعد تاريخ النهاية');
    const sections = Object.fromEntries(Object.keys(R.SECTIONS).map(k => [k, o.sections?.[k] !== false]));
    // البنود داخل الأقسام: ما لم يُذكر مفعّل. custom_<id> للحقول المخصصة
    const items = Object.fromEntries([...R.ITEM_KEYS, ...getDb().all('SELECT id FROM custom_field_defs').map(c => `custom_${c.id}`)].map(k => [k, o.items?.[k] !== false]));
    return { from, to, sections, items, color: o.color === true };
  }

  function getEmployeeReport(id, options, today = todayISO()) {
    const { from, to, sections, items, color } = normalize(id, options, today);
    const db = getDb();
    const inPeriod = (a, b = a) => R.overlapsPeriod(a, b, from, to);
    const e = getEmployee(id);
    const file = getEmployeeFile(id, today);
    const text = getEvalText();
    const defs = db.all('SELECT * FROM custom_field_defs ORDER BY id');
    const wajbas = db.all('SELECT * FROM employee_wajbas WHERE employee_id=? ORDER BY id', id);
    const withPhoto = sections.photo && photos.getPhotosEnabled();
    const photo = withPhoto ? photos.getEmployeePhoto(id) : null;
    return {
      today, from, to, sections, items, color, hindi: getDigits() === 'hindi', company: text.company, unit: text.unit, labels: LABELS,
      employee: e,
      photo, placeholder: withPhoto && !photo ? logo() : null,
      custom: defs.filter(c => (c.active || e.custom[c.id] != null) && !/فصيلة\s*الدم/.test(c.label)).map(c => ({ id: c.id, label: c.label, value: e.custom[c.id] })),
      currentGroup: groupOn(e.groups, today), currentWajba: wajbaOn(wajbas, today),
      groups: e.groups, wajbas,
      leaves: R.summarizeLeaves(db.all('SELECT * FROM leaves WHERE employee_id=? AND cancelled=0', id), from, to),
      evals: R.groupEvaluations(file.evaluations, from, to),
      courses: file.courses.filter(c => inPeriod(c.date)),
      letters: file.result.letters.filter(l => inPeriod(l.date)),
      // الحضورية غير المعتمدة فقط، حتى لا تتكرر مع courses (القرار 46)
      training: db.all(`SELECT c.* FROM training_courses c JOIN training_participants p ON p.course_id=c.id
        LEFT JOIN courses d ON d.id=p.completed_course_id AND d.cancelled=0
        WHERE p.employee_id=? AND c.cancelled=0 AND d.id IS NULL ORDER BY c.from_date DESC, c.id`, id).filter(c => inPeriod(c.from_date, c.to_date)),
      promotion: file.result,
      promotions: file.promotions.filter(p => !p.cancelled && inPeriod(p.date))
    };
  }

  function employeeReportDocument(id, options) {
    const m = getEmployeeReport(id, options);
    return { html: R.renderEmployeeHtml(m), footer: R.renderFooter(m), fileName: R.reportFileName(m.employee.full_name, m.today) };
  }

  // يُستدعى بعد نجاح كتابة الملف: الأقسام المختارة دون محتواها
  function logEmployeeExport(id, options) {
    const { from, to, sections, items } = normalize(id, options);
    const without = [...Object.keys(sections).filter(k => !sections[k] && k !== 'phone' && k !== 'notes'), ...Object.keys(items).filter(k => !items[k])];
    const db = getDb();
    return db.tx(() => {
      logAudit(db, { entity: 'employee', entity_id: id, action: 'export', after: { from, to, sections: Object.keys(sections).filter(k => sections[k] && (k !== 'photo' || photos.getPhotosEnabled())), ...(without.length ? { without } : {}) } });
      return true;
    });
  }

  return { getEmployeeReport, employeeReportDocument, logEmployeeExport };
}
module.exports = { createEmployeeReport };
