'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs'), path = require('node:path');
const { newApi, sampleEmp, ROOT } = require('./helpers');
const { SECTIONS, ACTIONS } = require('../src/domain/audit-view');

function setup() {
  const { api, dir } = newApi();
  const r = api.saveEmployee(sampleEmp({ full_name: 'علي حسن', hire_date: '2015-01-01' }));
  return { api, id: r.id ?? r, done: () => { api.shutdown(); fs.rmSync(dir, { recursive: true, force: true }); } };
}
const total = api => api.auditView({}).total;

test('كل عملية كتابة تضيف سطراً، والتفاصيل بالعربية', () => {
  const { api, id, done } = setup();
  const ops = [
    () => api.saveLeave({ employee_id: id, type: 'annual', from_date: '2026-12-09', to_date: '2026-12-13' }),
    () => api.cancelLeave(api.getRosterData().leaves[0].id),
    () => api.saveHoliday({ from_date: '2026-12-25', to_date: '2026-12-25', reason: 'عطلة' }),
    () => api.setCell(id, '2026-12-01', 'س', 'تجربة'),
    () => api.saveEmployee({ id, qualification: 'دبلوم' }),
    () => api.setHidden(id, true), () => api.setHidden(id, false),
    () => api.changeGroup(id, 'shift', '2026-12-16'),
    () => api.assignWajba(id, 1),
    () => api.setDigits('hindi'), () => api.setDigits('latin'),
    () => api.setWeekendShading(false), () => api.setWeekendStyle('shaded'),
    () => api.setPin('1234'), () => api.removePin('1234'),
    () => api.backupNow(),
    () => api.logExport('form-pdf', { group: 'morning', from: '2026-12-01', to: '2026-12-31' })
  ];
  ops.forEach((op, i) => { const n = total(api); op(); assert.ok(total(api) > n, 'العملية ' + i); });
  const { rows } = api.auditView({});
  for (const r of rows) {
    assert.notEqual(r.section, 'أخرى'); assert.notEqual(r.actionLabel, 'حركة أخرى');
    if (r.entity !== 'backup' && r.entity !== 'seed') assert.doesNotMatch(r.details.replace(/PDF|PIN|Word|JSON/g, ''), /[A-Za-z_{}]/, r.details);
    assert.match(r.time, /^\d\d:\d\d:\d\d$/);
  }
  assert.ok(rows.some(r => r.details.includes('إعطاء إجازة اعتيادية من 2026/12/09 إلى 2026/12/13')));
  assert.ok(!JSON.stringify(rows.filter(r => r.entity !== 'backup')).includes('1234')); // اسم ملف النسخة فيه الوقت، وقد يكون 12:34
  done();
});

test('كل أسماء الأقسام والإجراءات المستعملة في الكود مترجمة', () => {
  for (const f of fs.readdirSync(path.join(ROOT, 'src/data'))) {
    const src = fs.readFileSync(path.join(ROOT, 'src/data', f), 'utf8');
    for (const m of src.matchAll(/entity: '([a-z_]+)'/g)) assert.ok(SECTIONS[m[1]], m[1]);
    for (const m of src.matchAll(/action: '([a-z-]+)'/g)) assert.ok(ACTIONS[m[1]], m[1]);
    for (const m of src.matchAll(/audit\('employee', [^,]+, '([a-z-]+)'/g)) assert.ok(ACTIONS[m[1]], m[1]);
  }
});

test('التصفية والصفحات وPDF', () => {
  const { api, id, done } = setup();
  for (let i = 0; i < 120; i++) api.setCell(id, '2026-12-01', i % 2 ? 'س' : 'X', 'ت');
  const p1 = api.auditView({});
  assert.equal(p1.rows.length, 100);
  assert.equal(api.auditView({ page: p1.pages }).rows.length, p1.total - 100);
  assert.equal(api.auditView({ section: 'استمارة الدوام' }).total, 120);
  assert.equal(api.auditView({ employee_id: id, action: 'إضافة' }).total, 1);
  assert.equal(api.auditView({ from: '2999-01-01' }).total, 0);
  assert.equal(api.auditView({ q: 'لا-يوجد-هذا' }).total, 0);
  assert.match(api.auditHtml({ section: 'استمارة الدوام' }), /عدد الحركات: 120/);
  done();
});
