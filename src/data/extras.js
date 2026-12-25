'use strict';
// مسهلات العمل: إكمال البيانات جماعياً، مركز التنبيهات، الإجازة الجماعية، التقارير
const { isValidISO, todayISO, addDays, MONTHS_AR, daysInMonth } = require('../domain/dates');
const { addMonths } = require('../domain/promotion');
const { compareArabic } = require('../domain/arabic');
const { GROUP, WAJBA_ROW, SERVING } = require('./current');
const { LABELS, missingFields } = require('../domain/employee');
const { toHindi } = require('../domain/digits');
const { renderReportHtml } = require('../domain/reporthtml');
const { SECTIONS } = require('../domain/directory');

const BULK_FIELDS = ['employee_no', 'staff_no', 'qualification', 'phone', 'hire_date', 'last_promotion_date', 'last_increment_date', 'next_promotion_date', 'rank', 'employment_type'];
const LEAVE_TYPES = ['annual', 'sick', 'dispatch', 'course'];
const LEAVE_NAMES = { annual: 'اعتيادية', sick: 'مرضية', dispatch: 'إفادة', course: 'دورة خارج الشركة' };

const { getAssets } = require('./print-assets');
function createExtras({ incrementReport, getEvalText, getDb, UserError, saveEmployee, listEmployees, saveLeave, cancelLeave, promotionReport, getExternalBackup, getDigits, guardSwaps, activityReport }) {
  const fail = m => { throw new UserError(m); };
  const nameOf = id => getDb().get('SELECT full_name FROM employees WHERE id=?', id)?.full_name || fail('الموظف غير موجود');

  // الكل أو لا شيء: خطأ في موظف واحد يلغي الدفعة ويسمّيه
  function bulkUpdateEmployees(rows, reason) {
    if (!Array.isArray(rows) || !rows.length) fail('لا توجد تغييرات للحفظ');
    return guardSwaps(() => { // فحص التبديلات مرة واحدة للدفعة
      for (const r of rows) {
        const data = { id: r.id };
        for (const k of BULK_FIELDS) if (k in r) data[k] = r[k];
        const name = nameOf(r.id);
        try { saveEmployee(data, reason); } catch (e) { if (e.system) throw e; fail(`${name}: ${e.message}`); }
      }
      return rows.length;
    }, rows.map(r => r.id));
  }

  // من تعذّر عليه يُتخطّى مع السبب، ولا يمنع الباقين
  function saveLeaveMany({ ids, type, from_date, to_date, note, allow_long } = {}) {
    if (!Array.isArray(ids) || !ids.length) fail('اختر موظفاً واحداً على الأقل');
    if (!LEAVE_TYPES.includes(type)) fail('نوع الإجازة غير صالح');
    if (!isValidISO(from_date) || !isValidISO(to_date || from_date) || (to_date && to_date < from_date)) fail('مدة الإجازة غير صالحة');
    const db = getDb(), saved = [], skipped = [];
    db.tx(() => {
      for (const id of new Set(ids.map(Number))) {
        const name = nameOf(id);
        try { saved.push(saveLeave({ employee_id: id, type, from_date, to_date, note, allow_long })); }
        catch (e) { if (e.name !== 'UserError') throw e; skipped.push({ name, why: e.message }); }
      }
    });
    return { saved, skipped };
  }
  const cancelLeaves = ids => getDb().tx(() => { for (const id of ids || []) cancelLeave(id, 'تراجع'); return true; });

  function getAlerts(today) {
    const db = getDb(), t = isValidISO(today) ? today : todayISO(), soon = addDays(t, 30);
    const report = promotionReport({ lead: 180, today: t });
    const active = db.all(`SELECT * FROM employees e WHERE ${SERVING()}`).sort((a, b) => compareArabic(a.full_name, b.full_name));
    const person = e => ({ id: e.id, name: e.full_name });
    // العلاوة لمن فُعّل تنبيهه: المسجَّلة التي مضت بعدها سنة، أو القادمة خلال 30 يوماً (increments.js)
    const wanted = new Set(active.filter(e => e.increment_enabled).map(e => e.id));
    const increments = wanted.size ? incrementReport({ today: t }).rows.filter(r => wanted.has(r.id) && r.due && r.due <= soon).map(r => ({ id: r.id, name: r.name, due: r.due })).sort((a, b) => a.due.localeCompare(b.due)) : [];
    const shift = db.all(`SELECT e.id, e.full_name, e.first_x_date, w.wajba, j.first_x_date wajba_date FROM employees e LEFT JOIN employee_wajbas w ON w.id=${WAJBA_ROW()} LEFT JOIN wajbas j ON j.id=w.wajba WHERE ${GROUP()}='shift' AND ${SERVING()}`);
    const ext = getExternalBackup();
    const stale = ext.dir && (!ext.last || Date.now() - Date.parse(ext.last) > 2 * 86400000);
    return {
      promotions: report.due.length,
      noDuration: report.rows.filter(r => r.state === 'no-duration').length,
      incompletePromotion: report.rows.filter(r => r.state === 'incomplete').length,
      missingData: active.filter(e => missingFields(e).length).length,
      increments,
      noWajba: shift.filter(e => !e.first_x_date && !e.wajba_date).map(person),
      backup: ext.problem || (stale ? 'آخر نسخة خارجية أقدم من يومين' : null)
    };
  }

  // ---------- التقارير ----------
  function monthlyLeaveReport(month) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month || '')) fail('الشهر بصيغة سنة-شهر، مثل 2026-12');
    if (month < '2000') fail('السنة قديمة جداً');
    const [y, m] = month.split('-').map(Number), from = `${month}-01`, to = `${month}-${daysInMonth(y, m)}`;
    const by = new Map();
    for (const l of getDb().all('SELECT l.*, e.full_name, CASE WHEN e.status=\'active\' THEN NULL ELSE e.status_end_date END ended FROM leaves l JOIN employees e ON e.id=l.employee_id WHERE l.cancelled=0 AND l.from_date<=? AND l.to_date>=?', to, from)) {
      if (l.ended && l.ended < l.to_date) l.to_date = l.ended; // ما بعد نهاية الخدمة لا يُحسب
      if (l.to_date < from || l.to_date < l.from_date) continue;
      const row = by.get(l.employee_id) || { name: l.full_name, annual: 0, sick: 0, dispatch: 0, course: 0, total: 0 };
      const days = (Date.parse(l.to_date < to ? l.to_date : to) - Date.parse(l.from_date > from ? l.from_date : from)) / 86400000 + 1;
      row[l.type] += days; row.total += days; by.set(l.employee_id, row);
    }
    const rows = [...by.values()].sort((a, b) => compareArabic(a.name, b.name));
    const sum = k => rows.reduce((n, r) => n + r[k], 0);
    return {
      title: `ملخص الإجازات لشهر ${MONTHS_AR[m - 1]} ${y}`,
      sections: [{ heading: 'أيام تقويمية ضمن الشهر', heads: ['ت', 'الاسم', ...LEAVE_TYPES.map(k => LEAVE_NAMES[k]), 'المجموع'],
        rows: [...rows.map((r, i) => [i + 1, r.name, ...LEAVE_TYPES.map(k => r[k]), r.total]), ...(rows.length ? [['', 'المجموع', ...LEAVE_TYPES.map(sum), sum('total')]] : [])] }]
    };
  }
  function statisticsReport() {
    const list = listEmployees({ inService: true, started: true });
    const count = (heading, label, key) => {
      const map = new Map();
      for (const e of list) { const k = key(e) || 'غير محدد'; map.set(k, (map.get(k) || 0) + 1); }
      return { heading, heads: [label, 'العدد'], rows: [...map].sort((a, b) => compareArabic(String(a[0]), String(b[0]))) };
    };
    return {
      title: `إحصاء الموظفين (${list.length})`,
      sections: [count('حسب الدرجة', 'الدرجة', e => e.grade && String(e.grade)), count('حسب المسار والاختصاص', 'المسار / الاختصاص', e => [e.track_name, e.specialty_name].filter(Boolean).join(' / ')),
        count('حسب المجموعة', 'المجموعة', e => LABELS.group[e.grp]), count('حسب الوحدة', 'الوحدة', e => SECTIONS[e.section]), count('حسب نوع التوظيف', 'نوع التوظيف', e => LABELS.employment[e.employment_type])]
    };
  }
  function getReport(kind, month) {
    const r = kind === 'leaves' ? monthlyLeaveReport(month) : kind === 'stats' ? statisticsReport() : kind === 'activities' ? activityReport(month) : fail('تقرير غير معروف');
    if (getDigits() !== 'hindi') return r;
    return { title: toHindi(r.title), sections: r.sections.map(s => ({ ...s, rows: s.rows.map(row => row.map(c => toHindi(String(c)))) })) };
  }
  const reportHtml = (kind, month, o) => {
    const t = getEvalText(), d = x => (getDigits() === 'hindi' ? toHindi(String(x)) : x);
    return renderReportHtml({ ...getReport(kind, month), company: d(t.company), unit: d(t.unit), date: d(todayISO().split('-').reverse().join('/')), color: o?.color === true, assets: getAssets() });
  };

  return { bulkUpdateEmployees, saveLeaveMany, cancelLeaves, getAlerts, getReport, reportHtml };
}
module.exports = { createExtras };
