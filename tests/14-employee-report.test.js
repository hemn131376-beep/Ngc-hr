'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { newApi, sampleEmp } = require('./helpers');
const R = require('../src/domain/employee-report');

const ALL = { from: null, to: null };
const L = (from_date, to_date, extra = {}) => ({ type: 'annual', from_date, to_date, ...extra });
function setup(over = {}) {
  const { api } = newApi();
  const id = api.saveEmployee(sampleEmp({ phone: '07701234567', ...over }));
  return { api, id };
}

test('ملف الموظف: أيام الإجازة شاملة للطرفين وتُقص على السنة وتتجاهل الملغاة', () => {
  const list = [L('2026-03-05', '2026-03-05'), L('2025-12-30', '2026-01-02'), L('2026-05-01', '2026-05-10', { cancelled: 1 })];
  const all = R.summarizeLeaves(list);
  assert.deepEqual(all.totals.annual, { count: 2, days: 5 });
  assert.deepEqual(R.summarizeLeaves(list, '2026-01-01', '2026-12-31').totals.annual, { count: 2, days: 3 });
  assert.equal(R.summarizeLeaves(list, '2025-01-01', '2025-12-31').rows[0].days, 2);
  assert.equal(R.summarizeLeaves(list, '2025-01-01', '2025-12-31').rows[0].clipped, true);
  assert.equal(R.summarizeLeaves(list, '2024-01-01', '2024-12-31').rows.length, 0);
});

test('ملف الموظف: الملغى والمبطل لا يدخلان المجاميع', () => {
  const { api, id } = setup();
  api.saveLeave({ employee_id: id, type: 'sick', from_date: '2026-02-01', to_date: '2026-02-03' });
  const gone = api.saveLeave({ employee_id: id, type: 'sick', from_date: '2026-04-01', to_date: '2026-04-09' });
  api.cancelLeave(gone, 'خطأ');
  api.addLetter({ number: '1', date: '2026-01-05', issuer: 'الإدارة', months: 1, target: { mode: 'selected', ids: [id] } });
  api.addLetter({ number: '2', date: '2026-01-06', issuer: 'الإدارة', months: 6, target: { mode: 'selected', ids: [id] } });
  api.voidLetter(api.listLetters().find(l => l.number === '2').id, 'خطأ');
  api.saveCourse({ employee_id: id, name: 'دورة ملغاة', type: 'specialty', date: '2026-01-01', number: '5', issuer: 'معهد' });
  api.cancelCourse(api.getEmployeeFile(id).courses[0].id, 'خطأ');
  const m = api.getEmployeeReport(id, ALL);
  assert.deepEqual(m.leaves.totals.sick, { count: 1, days: 3 });
  assert.equal(m.courses.length, 0);
  assert.equal(m.promotion.letters.filter(l => !l.voided).length, 1);
  const html = api.employeeReportDocument(id, ALL).html;
  assert.match(html, /غير محتسب: مُبطَل/);
  assert.match(html, /<span>كتب الشكر<\/span><b>1<\/b>/);
  assert.doesNotMatch(html, /دورة ملغاة/);
  api.shutdown();
});

test('ملف الموظف: الدورة الحضورية لا تتكرر بعد اعتمادها', () => {
  const { api, id } = setup();
  const course = api.saveTrainingCourse({ name: 'السلامة', type: 'development', from_date: '2025-01-05', to_date: '2025-01-09' }, [id]);
  assert.equal(api.getEmployeeReport(id, ALL).training.length, 1);
  api.completeTrainingCourse(typeof course === 'object' ? course.id : course, { number: '9', issuer: 'الشركة' });
  const m = api.getEmployeeReport(id, ALL);
  assert.equal(m.training.length, 0);
  assert.equal(m.courses.length, 1);
  api.shutdown();
});

test('ملف الموظف: تهريب النصوص، وموظف بلا سجلات', () => {
  const { api, id } = setup({ full_name: '<script>alert(1)</script> سالم' });
  const doc = api.employeeReportDocument(id, ALL);
  assert.doesNotMatch(doc.html + doc.footer, /<script>/);
  assert.match(doc.html, /&lt;script&gt;/);
  assert.match(doc.html, /لا يوجد/);
  assert.doesNotMatch(doc.fileName, /[<>:"/\\|?*]/);
  api.shutdown();
});

test('ملف الموظف: إلغاء قسم يزيله، وإلغاء الملاحظات يخفيها', () => {
  const { api, id } = setup();
  api.saveLeave({ employee_id: id, type: 'annual', from_date: '2026-02-01', to_date: '2026-02-02', note: 'ملاحظة-سرية' });
  const full = api.employeeReportDocument(id, ALL).html;
  assert.match(full, /07701234567/); assert.match(full, /ملاحظة-سرية/);
  const off = api.employeeReportDocument(id, { ...ALL, sections: { phone: false, notes: false, letters: false } }).html;
  assert.doesNotMatch(off, /07701234567|ملاحظة-سرية|<h2>كتب الشكر/);
  const none = api.employeeReportDocument(id, { sections: Object.fromEntries(Object.keys(R.SECTIONS).map(k => [k, false])) }).html;
  assert.doesNotMatch(none, /<h2>/);
  api.shutdown();
});

test('ملف الموظف: التقييم حسب السنة', () => {
  const { api, id } = setup();
  for (const [kind, period, grade] of [['monthly', '2025-04', 'جيد'], ['monthly', '2026-03', 'ممتاز'], ['annual', '2026', 'متوسط']])
    api.saveEvaluations({ kind, period, items: [{ employee_id: id, grade }] });
  assert.deepEqual(api.getEmployeeReport(id, ALL).evals.years.map(y => y.year), ['2026', '2025']);
  const y = api.getEmployeeReport(id, { from: '2026-01-01', to: '2026-12-31' }).evals.years;
  assert.equal(y.length, 1); assert.equal(y[0].months[2], 'ممتاز'); assert.equal(y[0].annual, 'متوسط');
  api.shutdown();
});

test('ملف الموظف: الأرقام الهندية لا تغيّر الوسوم ولا CSS ولا اسم الملف', () => {
  const { api, id } = setup();
  const latin = api.employeeReportDocument(id, ALL);
  api.setDigits('hindi');
  const hindi = api.employeeReportDocument(id, ALL);
  const markup = s => (s.match(/<style[\s\S]*?<\/style>|<[^>]*>/g) || []).join('');
  assert.equal(markup(hindi.html), markup(latin.html));
  assert.match(hindi.html, /٠٧٧٠١٢٣٤٥٦٧/);
  assert.equal(hindi.fileName, latin.fileName);
  api.shutdown();
});

test('ملف الموظف: التحقق من المدخلات والقفل وسجل التدقيق', () => {
  const { api, id } = setup();
  assert.throws(() => api.employeeReportDocument(9999), { name: 'UserError' });
  assert.throws(() => api.employeeReportDocument('1'), { name: 'UserError' });
  assert.throws(() => api.employeeReportDocument(id, { from: 'abc' }), { name: 'UserError' });
  api.logEmployeeExport(id, { sections: { phone: false } });
  const row = api.getEmployee(id).audit.find(a => a.action === 'export');
  assert.ok(row); assert.doesNotMatch(row.after, /"phone"|07701234567/);
  api.setPin('1234'); api.lock();
  assert.throws(() => api.employeeReportDocument(id), /مقفل/);
  assert.throws(() => api.logEmployeeExport(id), /مقفل/);
  api.shutdown();
});

test('ملف الموظف: المدة الافتراضية من 1/1 إلى اليوم ويمكن تغييرها', () => {
  const { api, id } = setup({ employment_type: null });
  for (const [from_date, to_date] of [['2025-12-30', '2026-01-02'], ['2026-03-10', '2026-03-11'], ['2026-07-01', '2026-07-03']])
    api.saveLeave({ employee_id: id, type: 'annual', from_date, to_date });
  for (const date of ['2025-05-01', '2026-02-01']) api.saveCourse({ employee_id: id, name: 'دورة ' + date, type: 'specialty', date, number: '1', issuer: 'معهد' });
  const m = api.getEmployeeReport(id, undefined, '2026-03-10');
  assert.deepEqual([m.from, m.to], ['2026-01-01', '2026-03-10']);
  assert.deepEqual(m.leaves.totals.annual, { count: 2, days: 3 });
  assert.deepEqual(m.courses.map(c => c.date), ['2026-02-01']);
  const custom = api.getEmployeeReport(id, { from: '2025-01-01', to: '2025-12-31' });
  assert.deepEqual(custom.leaves.totals.annual, { count: 1, days: 2 });
  assert.deepEqual(custom.courses.map(c => c.date), ['2025-05-01']);
  assert.throws(() => api.getEmployeeReport(id, { from: '2026-02-01', to: '2026-01-01' }), { name: 'UserError' });
  assert.doesNotMatch(api.employeeReportDocument(id).html, /نوع التوظيف/);
  api.shutdown();
});
