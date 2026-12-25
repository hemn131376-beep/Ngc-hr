'use strict';
// العلاوات السنوية المتوقعة: قانون 22 لسنة 2008 (علاوة كل سنة خدمة، وترقية كل 4 سنوات للدرجات 10–6 و5 سنوات للدرجات 5–2)
const test = require('node:test'), assert = require('node:assert/strict');
const { newApi, sampleEmp } = require('./helpers');
const { incrementSchedule: S, LEGAL_MONTHS } = require('../src/domain/increments');
const T = '2026-12-25', inc = r => r.rows.filter(x => x.type === 'increment').map(x => x.date), pro = r => r.rows.filter(x => x.type === 'promotion').map(x => x.date);

test('مدد القانون: 48 شهراً للدرجات 10–6 و60 للدرجات 5–2 ولا شيء للأولى', () => {
  assert.deepEqual([10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map(g => LEGAL_MONTHS[g]), [48, 48, 48, 48, 48, 60, 60, 60, 60, undefined]);
  const { api } = newApi(), d = api.getPromotionSettings().durations;
  assert.equal(d.length, 9); assert.equal(d.find(x => x.grade === 7).months, 48); assert.equal(d.find(x => x.grade === 5).months, 60);
});
test('تعيين وترقية قادم فقط: 4 مراحل في 4 سنوات و5 في 5 سنوات، والأخيرة يوم الترقية', () => {
  const a = S({ hire: '2024-03-10', nextPromotion: '2028-03-10', grade: 7, today: T });
  assert.deepEqual(inc(a), ['2025-03-10', '2026-03-10', '2027-03-10']); assert.deepEqual(pro(a), ['2028-03-10']); assert.equal(a.next.date, '2027-03-10');
  assert.deepEqual(a.rows.map(r => r.stage), [1, 2, 3, 4]); assert.equal(a.rows[3].type, 'promotion'); assert.deepEqual([a.stage, a.stages], [2, 4]);
  const b = S({ hire: '2024-03-10', nextPromotion: '2029-03-10', grade: 5, today: T });
  assert.deepEqual(inc(b), ['2025-03-10', '2026-03-10', '2027-03-10', '2028-03-10']); assert.deepEqual(b.rows.map(r => r.stage), [1, 2, 3, 4, 5]);
  // في السنة الأخيرة: العلاوة القادمة هي يوم الترقية
  assert.equal(S({ lastPromotion: '2023-06-01', grade: 7, today: T }).next.date, '2027-06-01');
  // ترقية متأخرة عن مدتها: المراحل اكتملت قبلها
  assert.deepEqual(S({ lastPromotion: '2023-06-01', nextPromotion: '2028-01-01', grade: 7, today: T }).rows.map(r => r.stage), [1, 2, 3, 4, null]);
  // تعيين قديم: بداية الدرجة تُستنتج من الترقية القادمة لا من التعيين
  const c = S({ hire: '2010-01-05', nextPromotion: '2028-06-01', grade: 4, today: T });
  assert.equal(c.basis, 'الترقية القادمة ومدة الدرجة'); assert.deepEqual(inc(c), ['2024-06-01', '2025-06-01', '2026-06-01', '2027-06-01']);
  // بلا درجة: من التعيين مباشرة
  assert.deepEqual(inc(S({ hire: '2025-01-01', nextPromotion: '2029-01-01', today: T })), ['2026-01-01', '2027-01-01', '2028-01-01']);
});
test('آخر علاوة مسجَّلة هي الأساس، والمتأخرة تُنبَّه', () => {
  const r = S({ hire: '2020-01-01', lastPromotion: '2024-01-01', lastIncrement: '2026-02-15', grade: 6, today: T });
  assert.deepEqual(inc(r), ['2026-02-15', '2027-02-15']); assert.equal(r.late, null); assert.equal(r.rows[0].recorded, true); assert.deepEqual(r.rows.map(x => x.stage), [2, 3, 4]); assert.deepEqual(pro(r), ['2028-01-01']);
  assert.equal(S({ lastPromotion: '2024-01-01', lastIncrement: '2025-01-01', grade: 6, today: T }).late.date, '2026-01-01');
});
test('حتى الدرجة الأولى، و29 شباط، والمدخلات الناقصة', () => {
  const r = S({ hire: '2024-02-29', grade: 7, today: T, until: 'top' });
  assert.deepEqual(pro(r), ['2028-02-29', '2032-02-29', '2037-02-28', '2042-02-28', '2047-02-28', '2052-02-28']);
  assert.deepEqual(inc(r).slice(0, 3), ['2025-02-28', '2026-02-28', '2027-02-28']); assert.equal(r.rows.at(-1).grade, 1);
  assert.match(S({ today: T }).error, /أدخل/); assert.match(S({ hire: 'x', today: T }).error, /غير صالح/); assert.match(S({ hire: '2026-01-01', nextPromotion: '2025-01-01', today: T }).error, /يلي/);
  assert.match(S({ hire: '2010-01-01', grade: 5, today: T }).notes[0], /غير معروف/);
});
test('الموظف: حفظ الترقية القادمة، والتقرير، والمشاهد لا يحفظ، والترقية يمسحه', () => {
  const { api } = newApi(), id = api.saveEmployee(sampleEmp({ grade: 7, hire_date: '2022-05-01', next_promotion_date: '2030-05-01' }));
  assert.equal(api.getEmployee(id).next_promotion_date, '2030-05-01');
  const row = api.incrementReport({ today: T }).rows[0]; assert.equal(row.due, '2027-05-01'); assert.equal(row.promotion, '2030-05-01');
  assert.throws(() => api.saveEmployee({ id, next_promotion_date: '2020-01-01' }, 'س'), /الترقية القادمة/);
  assert.equal(api.incrementSchedule({ hire_date: '2024-03-10', next_promotion_date: '2028-03-10', grade: 7 }, T).next.date, '2027-03-10');
  assert.throws(() => api.incrementSchedule({ hire_date: 'zz' }), /غير صالح/);
  const c = api.saveEmployee(sampleEmp({ full_name: 'عقد مؤقت هنا', employment_type: 'contract', hire_date: '2022-05-01' }));
  assert.match(api.incrementSchedule({ id: c }).error, /العقود/);
});
test('الترحيل لا يغيّر مدة أدخلها المستخدم', () => {
  const { openDb } = require('../src/data/driver'), { MIGRATIONS } = require('../src/data/migrations'), { api, dir } = newApi(); api.shutdown();
  const db = openDb(require('node:path').join(dir, 'hr.db'));
  db.run('DELETE FROM grade_durations'); db.run('INSERT INTO grade_durations(grade,track_id,months) VALUES (7,NULL,36)');
  MIGRATIONS.find(m => m.version === 24).up(db);
  const rows = db.all('SELECT grade, months FROM grade_durations'); db.close();
  assert.equal(rows.length, 9); assert.equal(rows.find(x => x.grade === 7).months, 36); assert.equal(rows.find(x => x.grade === 4).months, 60);
});
