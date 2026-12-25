'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { newApi, sampleEmp } = require('./helpers');
const { todayISO, addDays } = require('../src/domain/dates');
const T = todayISO(), on = (api, d = T) => api.getHome(d).onDuty.map(r => r.name);

test('التقاعد والإخفاء بتاريخ قادم: يبقى حتى آخر يوم ثم يختفي', () => {
  const { api } = newApi(); api.setActivitiesEnabled(true);
  const mk = (full_name, first) => api.saveEmployee(sampleEmp({ full_name, group: 'shift', first_x_date: first ?? T }));
  const a = mk('أحمد'), b = mk('باسم'), c = mk('جواد'), d = mk('داود');
  const end = addDays(T, 8), hide = addDays(T, 8);
  api.saveEmployee({ id: a, status: 'retired', status_end_date: end }); api.setHidden(b, true, 'س', hide);
  api.saveEmployee({ id: c, status: 'transferred', status_end_date: addDays(T, -1) }); api.setHidden(d, true, 'خطأ', null);
  assert.deepEqual(on(api), ['أحمد', 'باسم']);
  assert.deepEqual(on(api, end), ['أحمد']); // آخر يوم خدمة يداوم؛ والإخفاء يسري في يومه
  assert.deepEqual(on(api, addDays(T, 12)), []);
  assert.deepEqual(api.getActivitySheet(T).map(e => e.name).sort(), ['أحمد', 'باسم']);
  assert.deepEqual(api.activitySummary({ all: true }).map(e => e.name).sort(), ['أحمد', 'باسم']);
  assert.ok(api.listEmployees({}).some(e => e.id === b)); assert.ok(!api.listEmployees({}).some(e => e.id === d));
  assert.deepEqual(api.listEmployees({ servingOn: T }).map(e => e.id).sort(), [a, b].sort());
});
test('التبديل: مسموح قبل نهاية الخدمة ومرفوض بعدها', () => {
  const { api } = newApi();
  const a = api.saveEmployee(sampleEmp({ full_name: 'أحمد', group: 'shift', first_x_date: T })), b = api.saveEmployee(sampleEmp({ full_name: 'باسم', group: 'shift', first_x_date: addDays(T, 1) }));
  api.saveEmployee({ id: a, status: 'retired', status_end_date: addDays(T, 5) });
  assert.throws(() => api.saveSwap({ a_id: a, b_id: b, day_a: addDays(T, 8) }), /أحمد: ليس موظفاً نشطاً/);
  api.saveSwap({ a_id: a, b_id: b, day_a: addDays(T, 4) });
});
test('الإخفاء مع تبديل قائم مرفوض، ويُقبل بعد التبديل أو بعد إلغائه', () => {
  const { api } = newApi();
  const a = api.saveEmployee(sampleEmp({ full_name: 'أحمد', group: 'shift', first_x_date: T })), b = api.saveEmployee(sampleEmp({ full_name: 'باسم', group: 'shift', first_x_date: addDays(T, 1) }));
  const s = api.saveSwap({ a_id: a, b_id: b, day_a: addDays(T, 4) });
  for (const [id, from] of [[a, undefined], [b, addDays(T, 4)], [a, null]]) assert.throws(() => api.setHidden(id, true, 'س', from), /تبديل/);
  assert.equal(api.getEmployee(a).is_hidden, 0);
  api.setHidden(a, true, 'س', addDays(T, 5)); api.setHidden(a, false);
  api.cancelSwap(s); api.setHidden(a, true, 'س', null); assert.equal(api.getEmployee(a).is_hidden, 1);
});
test('العطلة: المكررة والمحتواة مرفوضة، والمختلفة أو الملغاة مقبولة', () => {
  const { api } = newApi(); const id = api.saveHoliday({ from_date: '2099-05-01', to_date: '2099-05-04', reason: 'عيد' });
  assert.throws(() => api.saveHoliday({ from_date: '2099-05-01', to_date: '2099-05-04' }), /مسجلة مسبقاً.*عيد/);
  assert.throws(() => api.saveHoliday({ from_date: '2099-05-02' }), /مسجلة/);
  assert.throws(() => api.saveHoliday({ from_date: '2099-05-04', to_date: '2099-05-06' }), /تتداخل/); api.saveHoliday({ from_date: '2099-05-04', to_date: '2099-05-06', allow_overlap: true }); api.cancelHoliday(id); api.saveHoliday({ from_date: '2099-05-01', to_date: '2099-05-04', allow_overlap: true });
});
test('كتاب الشكر: التعديل إلى مطابق يحتاج تأكيداً، وتعديل غير الهوية مسموح', () => {
  const { api } = newApi(); api.saveEmployee(sampleEmp());
  const f = { number: '1', date: '2026-01-01', issuer: 'ج', months: 1, target: { mode: 'all' } }; api.addLetter(f);
  const { id } = api.addLetter({ ...f, number: '2' });
  assert.throws(() => api.editLetter(id, f, 'تصحيح'), /والجهة نفسها/);
  api.editLetter(id, { ...f, allow_duplicate: true }, 'تصحيح'); api.editLetter(id, { ...f, months: 3 }, 'تصحيح'); assert.throws(() => api.editLetter(id, f), /سبب التعديل/);
  assert.equal(api.listLetters().find(l => l.id === id).months, 3);
});
test('التقييم: لا فترة قادمة، والحالية مسموحة، ومسح القديم الخاطئ ممكن', () => {
  const { api } = newApi(); const id = api.saveEmployee(sampleEmp()), y = Number(T.slice(0, 4)), next = addDays(T.slice(0, 8) + '28', 5).slice(0, 7);
  const save = (kind, period, grade = 'جيد') => api.saveEvaluations({ kind, period, items: [{ employee_id: id, grade, note: '' }] });
  save('annual', String(y)); save('monthly', T.slice(0, 7));
  for (const [k, p] of [['annual', String(y + 1)], ['annual', '2090'], ['monthly', next]]) { assert.throws(() => save(k, p), /لم تأتِ/); assert.throws(() => api.saveEvaluation({ employee_id: id, kind: k, period: p, grade: 'جيد' }), /لم تأتِ/); }
  api._internal.db.run("INSERT INTO evaluations(employee_id,kind,period,grade) VALUES (?,'annual','2090','جيد')", id); assert.equal(save('annual', '2090', ''), 1);
});
