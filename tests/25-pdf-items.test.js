'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { newApi, sampleEmp } = require('./helpers');
const R = require('../src/domain/employee-report'), { GROUPS } = require('../src/domain/report-items');
const { todayISO, addDays } = require('../src/domain/dates');
const T = todayISO();
function full() {
  const { api } = newApi(), cid = api.saveCustomFieldDef({ label: 'الجنسية' });
  const id = api.saveEmployee(sampleEmp({ full_name: 'سالم كاظم', group: 'shift', employee_no: 'NO-77', qualification: 'شهادة-س', phone: '07701234567', hire_date: '2015-01-01', last_promotion_date: '2020-01-01', grade: 5, rank: 3, employment_type: 'permanent', custom: { [cid]: 'قيمة-مخصصة' } }));
  api.assignWajba(id, 2);
  api.saveLeave({ employee_id: id, type: 'annual', from_date: '2024-02-01', to_date: '2024-02-02', note: 'ملاحظة-إجازة' }); api.saveLeave({ employee_id: id, type: 'sick', from_date: '2024-03-01', to_date: '2024-03-05' });
  api.saveEvaluations({ kind: 'monthly', period: '2024-05', items: [{ employee_id: id, grade: 'ممتاز', note: 'ملاحظة-شهرية' }] }); api.saveEvaluations({ kind: 'annual', period: '2024', items: [{ employee_id: id, grade: 'متوسط', note: 'ملاحظة-سنوية' }] });
  api.saveCourse({ employee_id: id, name: 'دورة-منجزة', type: 'specialty', date: '2024-01-01', number: '1', issuer: 'ج' }); api.saveTrainingCourse({ name: 'دورة-مفتوحة', type: 'development', from_date: addDays(T, 1), to_date: addDays(T, 2) }, [id]);
  api.addLetter({ number: 'كتاب-9', date: '2024-01-01', issuer: 'ج', months: 1, target: { mode: 'all' } });
  const doc = o => api.employeeReportDocument(id, { from: '', to: '', ...o }).html;
  return { api, id, cid, doc, all: doc({}) };
}
test('الافتراضي: كل البنود ظاهرة، ومطابق لاختيارها كلها صراحة', () => {
  const { all, doc } = full();
  for (const s of ['NO-77', 'شهادة-س', '07701234567', 'قيمة-مخصصة', 'ملاحظة-إجازة', 'مرضية', 'ممتاز', 'متوسط', 'دورة-منجزة', 'دورة-مفتوحة', 'كتاب-9', 'سجل الترقيات', 'حالة الاستحقاق', 'الخلاصة', '<h3>الوجبة</h3>']) assert.ok(all.includes(s), s);
  assert.equal(doc({ items: Object.fromEntries(R.ITEM_KEYS.map(k => [k, true])), sections: Object.fromEntries(GROUPS.map(g => [g[0], true])) }), all);
});
test('كل بند يُلغى وحده دون أن يؤثر في غيره', () => {
  const { all, doc, cid } = full(), marks = { employee_no: 'NO-77', qualification: 'شهادة-س', phone: '07701234567', [`custom_${cid}`]: 'قيمة-مخصصة', leave_notes: 'ملاحظة-إجازة', leave_sick: 'مرضية', eval_monthly: 'ممتاز', eval_annual: 'متوسط', course_done: 'دورة-منجزة', course_open: 'دورة-مفتوحة', promo_status: 'حالة الاستحقاق<', promo_log: 'سجل الترقيات</h3>', hist_wajba: '<h3>الوجبة</h3>', ladder: 'السلم / الفئة' };
  for (const [k, text] of Object.entries(marks)) {
    const html = doc({ items: { [k]: false } }); assert.ok(all.includes(text) && !html.includes(text), k);
    for (const [k2, t2] of Object.entries(marks)) if (k2 !== k) assert.ok(html.includes(t2), `${k} أخفى ${k2}`);
  }
  assert.ok(!/ملاحظة-(شهرية|سنوية)/.test(all), 'ملاحظة التقييم أزيلت (قرار 184)'); assert.ok(doc({ items: { leave_sick: false } }).includes('الأنواع المعروضة'));
  assert.ok(!doc({ sections: { summary: false } }).includes('الخلاصة'));
});
test('إلغاء كل بنود قسم يخفي القسم وعنوانه', () => {
  const { doc } = full();
  for (const [key, , items] of GROUPS.filter(g => g[2].length)) {
    const html = doc({ sections: { summary: false }, items: Object.fromEntries([...items.map(i => [i[0], false]), ['custom_1', key !== 'personal']]) });
    assert.ok(!html.includes(`<h2>${{ personal: 'البيانات الأساسية', leaves: 'الإجازات', evals: 'التقييمات', courses: 'الدورات', promotion: 'الترقية', history: 'سجل المجموعة والوجبة' }[key]}</h2>`), key);
  }
});
test('السجل يذكر ما استُبعد', () => {
  const { api, id } = full(); api.logEmployeeExport(id, { items: { phone: false }, sections: { letters: false } });
  assert.match(api.auditView({ employee_id: id }).rows[0].details, /بدون: كتب الشكر، رقم الهاتف/);
  api.logEmployeeExport(id, {}); assert.doesNotMatch(api.auditView({ employee_id: id }).rows[0].details, /بدون/);
});
test('الحالة والمرتبة وفصيلة الدم لا تدخل الملف', () => {
  const { api, id, doc } = full();
  api.saveCustomFieldDef({ label: 'فصيلة الدم' });
  const html = doc({});
  for (const s of ['فصيلة الدم', '>الحالة<', '>المرتبة<', 'على رأس العمل']) assert.ok(!html.includes(s), s);
});
test('الطباعة الملونة معطلة افتراضياً وتغيّر الألوان فقط', () => {
  const { doc, all } = full(), color = doc({ color: true });
  assert.equal(doc({ color: false }), all);
  assert.ok(color !== all && color.includes('#0f3557') && !all.includes('#0f3557'));
  assert.equal(color.slice(color.indexOf('</style>')), all.slice(all.indexOf('</style>')));
});
