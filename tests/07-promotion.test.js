'use strict';
process.env.HR_DB_DRIVER = process.env.HR_DB_DRIVER || 'node:sqlite';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const P = require('../src/domain/promotion');
const { addDays } = require('../src/domain/dates');
const { createApi } = require('../src/data/api');
const TODAY = '2026-12-21';

function setup(extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hr-p3-'));
  const api = createApi({ dataDir: dir, seedDir: path.join(__dirname, '..', 'seed') });
  const make = (name, over = {}) => api.saveEmployee({ full_name: name, group: 'morning', grade: 5, last_promotion_date: '2022-03-15', ...extra, ...over });
  api.saveDuration({ grade: 5, months: 48 }); // رقم توضيحي للاختبار فقط
  const courses = (id, spec, dev) => [['specialty', spec], ['development', dev]].forEach(([type, n]) => {
    for (let i = 0; i < n; i++) api.saveCourse({ employee_id: id, name: 'د' + i, type, date: '2023-01-0' + (i + 1), number: '1', issuer: 'ش' });
  });
  const letter = (date, months, target = { mode: 'all' }) => api.addLetter({ number: '1', date, issuer: 'وزير', months, target });
  const res = id => api.getEmployeeFile(id, TODAY).result;
  return { api, make, courses, letter, res, done: () => { api.shutdown(); fs.rmSync(dir, { recursive: true, force: true }); } };
}
test('1+3 السقف واختيار الكتب', () => {
  const t = setup(), id = t.make('أ'); t.courses(id, 2, 2);
  for (const [d, m] of [['2025-02-01', 1], ['2025-04-01', 3], ['2025-06-01', 1], ['2025-09-01', 6]]) t.letter(d, m);
  let r = t.res(id);
  assert.deepEqual(r.letters.filter(l => !l.counted).map(l => l.date), ['2025-06-01']);
  assert.equal(r.due, '2025-05-15'); assert.equal(r.state, 'eligible');
  t.api.savePromotionSettings({ cap: 4 }); assert.equal(t.res(id).due, '2025-04-15');
  t.api.savePromotionSettings({ cap: '' }); assert.equal(t.res(id).lettersMonths, 11);
  t.done();
});
test('السقف يشمل كتب السنة قبل الترقية', () => {
  const r = P.classifyLetters([{ id: 1, date: '2022-01-01', months: 6 }, { id: 2, date: '2022-02-01', months: 6 }, { id: 3, date: '2022-03-01', months: 6 }, { id: 4, date: '2022-05-01', months: 1 }], '2022-03-15', 3);
  assert.equal(r.filter(l => l.counted).length, 0);
});
test('2 نقص الدورات والاستثناء', () => {
  const t = setup(), id = t.make('ب'); t.courses(id, 1, 2);
  assert.equal(t.res(id).reason, 'غير مستحق: ينقص دورة اختصاص');
  assert.throws(() => t.api.addWaiver(id, ''), /مطلوب/);
  t.api.addWaiver(id, 'قرار الإدارة');
  assert.equal(t.res(id).state, 'eligible');
  assert.ok(t.api.listAudit({ entity: 'employee', entity_id: id }).some(a => a.action === 'course-waiver' && a.reason === 'قرار الإدارة'));
  t.done();
});
test('4 كتاب جماعي ثم إبطاله', () => {
  const t = setup(), a = t.make('أ'), b = t.make('ب'), before = [t.res(a).due, t.res(b).due];
  const { id, count } = t.letter('2025-01-01', 6); assert.equal(count, 2);
  assert.equal(t.res(a).due, '2025-09-15');
  assert.throws(() => t.api.voidLetter(id, ''), /مطلوب/);
  t.api.voidLetter(id, 'خطأ'); assert.deepEqual([t.res(a).due, t.res(b).due], before);
  t.done();
});
test('5 قص نهاية الشهر', () => {
  assert.equal(P.addMonths('2026-03-31', -1), '2026-02-28');
  assert.equal(P.addMonths('2024-03-31', -1), '2024-02-29');
  assert.equal(P.addMonths('2025-12-31', 2), '2026-02-28');
});
test('6 المهل 180 و120 و90', () => {
  const t = setup();
  for (const n of [90, 120, 180, 181]) { // استحقاق بعد n يوماً من اليوم
    t.make('م' + n, { last_promotion_date: P.addMonths(addDays(TODAY, n), -48) });
  }
  const names = lead => t.api.promotionReport({ lead, today: TODAY }).due.map(r => r.name).sort();
  assert.deepEqual(names(90), ['م90']); assert.deepEqual(names(120), ['م120', 'م90']); assert.deepEqual(names(180), ['م120', 'م180', 'م90']);
  assert.equal(t.api.promotionReport({ today: TODAY }).shortCourses.length, 4);
  t.done();
});
test('حالات الاستبعاد والمدة', () => {
  const t = setup();
  assert.equal(t.res(t.make('ع', { employment_type: 'contract' })).state, 'excluded');
  assert.equal(t.res(t.make('ن', { last_promotion_date: '' })).state, 'incomplete');
  t.api.saveDuration({ grade: 7, months: null });
  const g = t.make('د', { grade: 7 });
  assert.equal(t.res(g).reason, 'مدة غير محددة');
  assert.equal(t.res(t.make('ه')).warnings.length, 1);
  t.done();
});
test('إجراء الترقية', () => {
  const t = setup(), id = t.make('ت', { raw_title: 'ر. ملاحظين', manual_months_adjust: 2, manual_adjust_reason: 'س' }); t.courses(id, 2, 2);
  const p = { employee_id: id, date: '2026-12-01', grade: 4, title: 'عنوان جديد', rank: 1 };
  assert.throws(() => t.api.promote({ ...p, date: '2022-01-01' }, TODAY), /يلي/);
  t.api.promote(p, TODAY);
  const e = t.api.getEmployee(id);
  assert.equal(e.grade, 4); assert.equal(e.raw_title, null); assert.equal(e.last_promotion_date, '2026-12-01'); assert.equal(e.manual_months_adjust, null);
  assert.deepEqual(t.res(id).courses.have, { specialty: 0, development: 0 });
  assert.throws(() => t.api.promote({ ...p, date: '2026-12-10', grade: 3 }, TODAY), /سبباً/);
  t.api.saveEvaluation({ employee_id: id, kind: 'monthly', period: '2026-12', grade: 'ممتاز' });
  assert.equal(t.api.getEmployeeFile(id).evaluations.length, 1);
  t.done();
});
test('إلغاء الترقية يعيد كل شيء، والاستمارة السابقة تطبع العنوان القديم', () => {
  const t = setup(), id = t.make('ق', { raw_title: 'ر. ملاحظين', rank: 3, manual_months_adjust: 2, manual_adjust_reason: 'س' }); t.courses(id, 2, 2);
  const title = (y, m) => t.api.buildForm({ group: 'morning', from: `${y}-${m}-01`, to: `${y}-${m}-30` }).rows[0].title;
  const before = t.api.getEmployee(id), due = t.res(id).due;
  const p = (date, grade, name) => t.api.promote({ employee_id: id, date, grade, title: name, rank: 1, reason: 'اختبار' }, TODAY);
  p('2026-05-10', 4, 'مهندس'); p('2026-10-01', 3, 'رئيس مهندسين');
  assert.deepEqual([title(2026, '04'), title(2026, '06'), title(2026, '11')], ['ر. ملاحظين', 'مهندس', 'ر. مهندسين']);
  assert.throws(() => t.api.undoPromotion(id, ''), /مطلوب/);
  t.api.undoPromotion(id, 'خطأ'); assert.equal(title(2026, '11'), 'مهندس');
  t.api.undoPromotion(id, 'خطأ');
  const after = t.api.getEmployee(id);
  for (const k of ['grade', 'title', 'raw_title', 'rank', 'last_promotion_date', 'manual_months_adjust']) assert.equal(after[k], before[k], k);
  assert.equal(t.res(id).due, due); assert.equal(title(2026, '11'), 'ر. ملاحظين');
  assert.throws(() => t.api.undoPromotion(id, 'x'), /لا توجد/);
  t.done();
});
test('رفض الإلغاء بعد تعديل يدوي', () => {
  const t = setup(), id = t.make('ك'); t.courses(id, 2, 2);
  t.api.promote({ employee_id: id, date: '2026-12-01', grade: 4, title: 'مهندس', rank: 1 }, TODAY);
  t.api.saveEmployee({ ...t.api.getEmployee(id), rank: 9 });
  assert.throws(() => t.api.undoPromotion(id, 'خطأ'), /بعد الترقية/);
  t.done();
});
