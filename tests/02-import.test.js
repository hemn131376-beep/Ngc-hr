'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { newApi, DOCX } = require('./helpers');
const { parseDocxTables } = require('../src/data/docx-reader');
const fs = require('node:fs');

test('قراءة docx: 4 جداول بأحجام (1+4+14+14 موظفاً)', () => {
  const t = parseDocxTables(fs.readFileSync(DOCX));
  assert.deepEqual(t.map(x => x.length - 1), [1, 4, 14, 14]);
});

test('الاستيراد: العدد الصحيح وتصنيف المجموعات', () => {
  const { api } = newApi();
  const plan = api.importPreviewFile(DOCX);
  assert.equal(plan.counts.total, 33);
  assert.equal(plan.counts.morning, 5);
  assert.equal(plan.counts.shift, 28);
  assert.equal(plan.counts.duplicate, 0);
  const res = api.importCommit(plan.token, {});
  assert.deepEqual(res, { created: 33, skipped: 0 });
  const all = api.listEmployees({});
  assert.equal(all.length, 33);
  assert.equal(api.listEmployees({ group: 'morning' }).length, 5);
  assert.equal(api.listEmployees({ group: 'shift' }).length, 28);
  const by = n => all.find(e => e.full_name === n);
  assert.equal(by('غسان كمال توفيق').grp, 'morning');
  assert.equal(by('ديار علي خورشيد').grp, 'morning');
  assert.equal(by('سيزر شهاب وهاب').grp, 'shift');
  assert.equal(by('محمد احمد عزت').grp, 'shift');
});

test('الاستيراد: العناوين والدرجات المستنتجة تُعلَّم "يحتاج تأكيد" والموظف ناقص البيانات', () => {
  const { api } = newApi();
  api.importCommit(api.importPreviewFile(DOCX).token, {});
  const all = api.listEmployees({});
  const g = all.find(e => e.full_name === 'غسان كمال توفيق');
  assert.equal(g.title, 'رئيس مهندسين'); assert.equal(g.grade, 3);
  assert.equal(g.grade_confirm, 'needs_confirm');
  assert.equal(g.track_name, 'مهندس');
  assert.equal(g.row_status, 'suggested');
  assert.equal(g.hire_date, null); assert.equal(g.last_promotion_date, null); assert.equal(g.rank, null);
  assert.ok(g.missing.includes('تاريخ التعيين') && g.missing.includes('المرتبة'));
  const prog = all.find(e => e.full_name === 'طه ياسين نوري');
  assert.equal(prog.title, 'معاون رئيس مبرمجين'); assert.equal(prog.grade, 4);
  assert.equal(prog.track_name, 'بكالوريوس'); assert.equal(prog.specialty_name, 'مبرمج');
  const tech = all.find(e => e.full_name === 'احمد حازم انور');
  assert.equal(tech.specialty_name, 'مهندس تقني'); assert.equal(tech.grade, 5); assert.equal(tech.title, 'مهندس تقني أقدم');
  const guard = all.find(e => e.full_name === 'شيفان محمد صادق');
  assert.equal(guard.title, 'معاون رئيس حراس'); assert.equal(guard.grade, 8); assert.equal(guard.track_name, 'معهد');
  const contract = all.find(e => e.full_name === 'مروان محمد أحمد');
  assert.equal(contract.employment_type, 'contract'); assert.equal(contract.title, 'مهندس'); assert.equal(contract.grade, 6);
  assert.ok(contract.review_notes.some(n => n.includes('نوع التوظيف')));
  // أول يوم دوام للمناوب ليس في الملف ولا يُخترع
  assert.equal(contract.first_x_date, null);
});

test('الاستيراد: العنوان الغامض "م. مدير" يُترك للمستخدم ولا يُصنَّف تلقائياً', () => {
  const { api } = newApi();
  const plan = api.importPreviewFile(DOCX);
  const amb = plan.rows.filter(r => r.match !== 'matched');
  assert.equal(amb.length, 1);
  assert.equal(amb[0].name, 'مهند رياض محمد');
  assert.equal(amb[0].match, 'ambiguous');
  assert.ok(amb[0].candidates.length >= 2);
  api.importCommit(plan.token, {});
  const m = api.listEmployees({}).find(e => e.full_name === 'مهند رياض محمد');
  assert.equal(m.grade, null); assert.equal(m.track_id, null); assert.equal(m.title, 'معاون مدير');
  assert.equal(m.raw_title, 'م. مدير');
  // ثم يختار المستخدم أحد المرشحين
  const { api: api2 } = newApi();
  const plan2 = api2.importPreviewFile(DOCX);
  const row = plan2.rows.find(r => r.name === 'مهند رياض محمد');
  const idx = row.candidates.findIndex(c => c.title === 'معاون مدير');
  api2.importCommit(plan2.token, { [row.id]: idx });
  const m2 = api2.listEmployees({}).find(e => e.full_name === 'مهند رياض محمد');
  assert.equal(m2.grade, 4); assert.equal(m2.ladder_name, 'إداريون'); assert.equal(m2.grade_confirm, 'needs_confirm');
});

test('إعادة الاستيراد لا تكرر (معاينة والحفظ)', () => {
  const { api } = newApi();
  const p1 = api.importPreviewFile(DOCX);
  api.importCommit(p1.token, {});
  const p2 = api.importPreviewFile(DOCX);
  assert.equal(p2.counts.create, 0); assert.equal(p2.counts.duplicate, 33);
  assert.deepEqual(api.importCommit(p2.token, {}), { created: 0, skipped: 33 });
  assert.equal(api.listEmployees({}).length, 33);
  // معاينة قديمة محفوظة مرتين لا تكرر أيضاً
  const p3 = api.importPreviewFile(DOCX);
  assert.throws(() => api.importCommit(p1.token, {}), /انتهت صلاحية/);
  assert.equal(api.importCommit(p3.token, {}).created, 0);
});

test('الاستيراد: التكرار يُكتشف رغم اختلاف الهمزة/المسافات، وإضافة يدوية لاحقاً ممكنة', () => {
  const { api } = newApi();
  api.saveEmployee({ full_name: 'أياد  صلاح جبار', group: 'shift' });
  const plan = api.importPreviewFile(DOCX);
  assert.equal(plan.counts.duplicate, 1);
  assert.equal(plan.counts.create, 32);
  api.importCommit(plan.token, {});
  assert.equal(api.listEmployees({}).length, 33);
  assert.ok(api.saveEmployee({ full_name: 'موظف جديد يدوي', group: 'morning' }));
  assert.equal(api.listEmployees({}).length, 34);
});

test('الاستيراد يكتب في audit_log ويحفظ المجموعة كسجل بتواريخ سريان مفتوح', () => {
  const { api } = newApi();
  api.importCommit(api.importPreviewFile(DOCX).token, {});
  assert.equal(api.listAudit({ entity: 'employee', limit: 1000 }).filter(a => a.action === 'import').length, 33);
  const e = api.listEmployees({})[0];
  const full = api.getEmployee(e.id);
  assert.equal(full.groups.length, 1); assert.equal(full.groups[0].to_date, null); assert.equal(full.groups[0].from_date, null);
});
