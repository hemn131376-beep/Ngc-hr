'use strict';
process.env.HR_DB_DRIVER = process.env.HR_DB_DRIVER || 'node:sqlite';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const R = require('../src/domain/roster');
const { createApi } = require('../src/data/api');
const { parseDocxTables } = require('../src/data/docx-reader');
const FIX = path.join(__dirname, 'fixtures/employees.docx');
const DEC = R.monthPeriod(2026, 12);
const emp = (grp, extra) => ({ groups: [{ grp, from_date: null, to_date: null }], ...extra });
const run = (e, g, ctx = {}, p = DEC) => R.periodDays(p.from, p.to).map(d => R.cellFor(e, d, ctx));
const days = (cells, code) => cells.flatMap((c, i) => (c === code ? [i + 1] : []));

test('1 صباحي كانون الأول 2026', () => {
  const c = run(emp('morning'), 'morning');
  assert.deepEqual(days(c, 'س'), [4, 5, 11, 12, 18, 19, 25, 26]);
  assert.equal(days(c, 'X').length, 23);
});
test('2 عطلة 31: صباحي ط ومناوب X', () => {
  const ctx = { holidays: [{ from_date: '2026-12-31', to_date: '2026-12-31' }] };
  assert.equal(run(emp('morning'), 'morning', ctx)[30], 'ط');
  assert.equal(run(emp('shift', { first_x_date: '2026-12-03' }), 'shift', ctx)[30], 'X');
});
test('3 إجازة صباحي', () => {
  const c = run(emp('morning', { leaves: [{ from_date: '2026-12-02', to_date: '2026-12-08' }] }), 'morning');
  assert.deepEqual(days(c, 'ع'), [2, 3, 6, 7, 8]); assert.equal(c[3] + c[4], 'سس');
});
test('4 مناوب أول دوام 3', () => assert.deepEqual(days(run(emp('shift', { first_x_date: '2026-12-03' }), 'shift'), 'X'), [3, 7, 11, 15, 19, 23, 27, 31]));
test('5 أطوال الأشهر وتعيين ونقل منتصف الشهر', () => {
  for (const [y, m, n] of [[2027, 2, 28], [2028, 2, 29], [2027, 4, 30], [2027, 1, 31]]) assert.equal(run(emp('morning'), 'morning', {}, R.monthPeriod(y, m)).length, n);
  assert.equal(days(run(emp('morning', { hire_date: '2026-12-15' }), 'morning'), '—').length, 14);
  const moved = { groups: [{ grp: 'morning', from_date: null, to_date: '2026-12-15' }, { grp: 'shift', from_date: '2026-12-16', to_date: null }], first_x_date: '2026-12-01' };
  const mc = run(moved, 'morning'); // صف واحد: صباحي 1-15 ثم مناوب 16-31
  assert.equal(days(mc, '—').length, 0); assert.equal(mc[3], 'س'); assert.deepEqual(days(mc.slice(15), 'X'), [2, 6, 10, 14]);
  assert.equal(R.formGroup(moved, R.periodDays(DEC.from, DEC.to)), 'shift');
  const w = emp('shift', { wajbas: [{ wajba: 1, from_date: null, to_date: '2026-12-15' }, { wajba: 2, from_date: '2026-12-16', to_date: null }] });
  const c = run(w, 'shift', { wajbaDates: { 1: '2024-12-01', 2: '2024-12-02' } });
  assert.deepEqual(days(c, 'X'), [3, 7, 11, 15, 16, 20, 24, 28]);
});
test('اختصار العناوين', () => {
  assert.equal(R.shortTitle({ raw_title: 'ر. مهندسين', title: 'رئيس مهندسين' }), 'ر. مهندسين');
  assert.equal(R.shortTitle({ title: 'معاون رئيس مبرمجين' }), 'م.ر. مبرمجين');
  assert.equal(R.shortTitle({ title: 'رئيس ملاحظين' }), 'ر. ملاحظين');
});

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hr-p2-'));
  const api = createApi({ dataDir: dir, seedDir: path.join(__dirname, '..', 'seed') });
  const plan = api.importPreviewFile(FIX); api.importCommit(plan.token);
  return { api, dir };
}
test('الوجبات من الملف واختبار المناوبين الذهبي', () => {
  const { api, dir } = setup();
  const p = api.proposeWajbasFile(FIX);
  assert.equal(p.start, '2024-12-01'); assert.equal(p.rows.length, 28);
  assert.deepEqual([1, 2, 3, 4].map(w => p.rows.filter(r => r.wajba === w).length), [8, 6, 8, 6]);
  assert.deepEqual(p.rows.filter(r => r.needsDecision).map(r => r.irregular), [['2024-12-31'], ['2024-12-31'], ['2024-12-31']]);
  assert.equal(api.buildForm({ group: 'shift', ...DEC }).missing.length, 28);
  assert.equal(api.commitWajbas(p).assigned, 28);
  // كل خلايا X/س في صفوف الملف تطابق الحساب لشهر 2024/12 (عدا الإجازات والحالات الثلاث)
  const form = api.buildForm({ group: 'shift', ...R.monthPeriod(2024, 12) });
  let diff = 0;
  for (const t of parseDocxTables(fs.readFileSync(FIX))) for (const r of t.slice(1)) {
    const row = form.rows.find(x => x.name === r[1]);
    if (row) r.slice(3).forEach((c, i) => { if (c !== 'ع' && row.cells[i] !== c.replace('x', 'X')) diff++; });
  }
  assert.equal(diff, 3);
  api.shutdown(); fs.rmSync(dir, { recursive: true, force: true });
});
test('7 تداخل الإجازات، التعديل اليدوي، Word', () => {
  const { api, dir } = setup();
  const id = api.listEmployees({ group: 'morning' })[0].id;
  const leave = (a, b) => api.saveLeave({ employee_id: id, type: 'annual', from_date: a, to_date: b });
  leave('2026-12-02', '2026-12-08'); leave('2026-12-09', '2026-12-10');
  assert.throws(() => leave('2026-12-08', '2026-12-09'), /تتداخل/);
  api.setCell(id, '2026-12-01', 'س', 'اختبار');
  assert.equal(api.buildForm({ group: 'morning', ...DEC }).rows.find(r => r.id === id).cells[0], 'س');
  for (const [y, m] of [[2027, 2], [2026, 12]]) {
    const out = api.exportFormDocx({ group: 'morning', ...R.monthPeriod(y, m) }, path.join(dir, 'f.docx'));
    const t = parseDocxTables(fs.readFileSync(out));
    assert.deepEqual(t.map(x => x.length), [6, 1]); // جدول الدوام + جدول التواقيع
    const full = 3 + new Date(Date.UTC(y, m, 0)).getUTCDate();
    assert.equal(t[0][0].length, full); // صف العناوين كامل دائماً
    assert.ok(t[0].every(r => r.length <= full)); // الأيام المتتالية من الإجازة تُدمج فتقلّ الخلايا
    if (y === 2026) assert.ok(t[0].some(r => r.length < full)); // ديسمبر فيه إجازة مدموجة
    else assert.ok(t[0].every(r => r.length === full)); // فبراير بلا إجازات
  }
  const sq = { group: 'shift', ...DEC }, sf = path.join(dir, 's.docx');
  assert.throws(() => api.exportFormDocx(sq, sf), /بلا وجبة/);
  api.commitWajbas(api.proposeWajbasFile(FIX));
  const st = parseDocxTables(fs.readFileSync(api.exportFormDocx(sq, sf)));
  assert.deepEqual(st.map(t => t.length), [15, 1, 15, 1]); // جدول دوام + جدول تواقيع لكل صفحة
  api.changeGroup(id, 'shift', '2026-12-16'); api.assignWajba(id, 1);
  assert.equal(api.buildForm({ group: 'morning', ...DEC }).rows.length, 4);
  assert.equal(api.buildForm(sq).rows.filter(r => r.id === id).length, 1);
  api.shutdown(); fs.rmSync(dir, { recursive: true, force: true });
});

test('8 دمج أيام الإجازة: أنواع الإجازة الأربعة، النص، والاستمارة المطبوعة', () => {
  const { api, dir } = setup();
  const id = api.listEmployees({ group: 'morning' })[0].id;
  const days = R.periodDays(DEC.from, DEC.to);
  // نوع «دورة خارج الشركة» مقبول، وغير المعروف مرفوض
  api.saveLeave({ employee_id: id, type: 'course', from_date: '2026-12-02', to_date: '2026-12-06' });
  assert.throws(() => api.saveLeave({ employee_id: id, type: 'x', from_date: '2026-12-20', to_date: '2026-12-21' }), /نوع الإجازة/);
  api.saveLeave({ employee_id: id, type: 'sick', from_date: '2026-12-10', to_date: '2026-12-10' }); // يوم واحد لا يُدمج
  const row = api.buildForm({ group: 'morning', ...DEC }).rows.find(r => r.id === id);
  assert.deepEqual(row.merges, [{ i: 1, n: 5, type: 'course', label: 'دورة خارج الشركة' }]);
  // دالة الدمج: تتجاوز الراحة والعطل داخل الإجازة وتتوقف عند التعديل اليدوي
  const cells = days.map(() => 'X');
  const emp = { leaves: [{ type: 'annual', from_date: '2026-12-03', to_date: '2026-12-09' }], overrides: { '2026-12-06': 'س' } };
  assert.deepEqual(R.leaveMerges(emp, days, cells).map(m => [m.i, m.n]), [[2, 3], [6, 3]]);
  assert.equal(R.mergeLabel('course', 5), 'دورة خارج الشركة');
  assert.equal(R.mergeLabel('course', 2), 'دورة');
  assert.equal(R.mergeLabel('annual', 3), 'اعتيادية');
  // PDF/HTML: colspan ونص الخلية
  const html = api.formHtml({ group: 'morning', ...DEC });
  assert.match(html, /<td class="d m" colspan="5">دورة خارج الشركة<\/td>/);
  api.shutdown(); fs.rmSync(dir, { recursive: true, force: true });
});

test('9 الرئيسية: وجبة اليوم ومن يداوم ومن خارج الدوام بإجازة', () => {
  const { api, dir } = setup();
  api.commitWajbas(api.proposeWajbasFile(FIX));
  const h = api.getHome('2026-12-21');
  assert.equal(h.today, '2026-12-21');
  assert.ok(h.wajba >= 1 && h.wajba <= 4);
  assert.equal(h.next.length, 3);
  assert.ok(h.onDuty.every(r => r.id && r.name));
  // موظف مناوب في دوام اليوم يدخل إجازة فينتقل إلى «خارج الدوام»
  const duty = h.onDuty.find(r => r.group === 'shift');
  if (duty) {
    api.saveLeave({ employee_id: duty.id, type: 'dispatch', from_date: '2026-12-20', to_date: '2026-12-22' });
    const h2 = api.getHome('2026-12-21');
    assert.ok(!h2.onDuty.some(r => r.id === duty.id));
    assert.ok(h2.away.some(r => r.id === duty.id));
  }
  assert.equal(api.getHome('x').today.length, 10); // تاريخ غير صالح → اليوم
  api.shutdown(); fs.rmSync(dir, { recursive: true, force: true });
});
