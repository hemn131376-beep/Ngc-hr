'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { newApi, sampleEmp } = require('./helpers');

test('دليل الموظفين: الرقم والوحدة والوجبة، ومستخرج PDF مع تصفية', () => {
  const { api } = newApi();
  const a = api.saveEmployee(sampleEmp({ full_name: 'أحمد <س>', employee_no: '1001' }));
  const b = api.saveEmployee(sampleEmp({ full_name: 'باسم', employee_no: '1002' }));
  api.setSection(a, 'cameras'); api.setSection(b, 'gate');
  assert.throws(() => api.setSection(a, 'x'), /غير صالحة/);
  assert.deepEqual(api.getDirectory().map(r => [r.employee_no, r.section]).sort(), [['1001', 'cameras'], ['1002', 'gate']]);
  assert.equal(api.getDirectory({ section: 'gate' }).length, 1);
  api.saveEmployee({ id: a, full_name: 'أحمد <س>' });
  assert.equal(api.getDirectory({ section: 'cameras' }).length, 1, 'تعديل الموظف لا يمسح الوحدة');
  const html = api.reportHtml('directory', { section: 'cameras', color: true, cols: { section: true } });
  assert.match(html, /وحدة الكاميرات/); assert.match(html, /أحمد &lt;س&gt;/); assert.doesNotMatch(html, /باسم/);
});

test('الوحدة تبقى بعد النسخ الاحتياطي والاستعادة', () => {
  const { api } = newApi();
  const a = api.saveEmployee(sampleEmp());
  api.setSection(a, 'gate');
  const made = api.backupNow();
  const file = require('node:path').join(api._internal.backupDir, made);
  api.setSection(a, 'cameras'); api.restoreFromPath(file);
  assert.equal(api.getDirectory()[0].section, 'gate');
});

test('الوحدة تُحفظ عند إنشاء الموظف وتعديله', () => {
  const { api } = newApi();
  const a = api.saveEmployee(sampleEmp({ section: 'gate' }));
  assert.equal(api.getEmployee(a).section, 'gate');
  api.saveEmployee({ id: a, section: 'cameras' });
  assert.equal(api.getDirectory()[0].section, 'cameras');
  api.saveEmployee({ id: a, section: '' });
  assert.equal(api.getEmployee(a).section, null);
  assert.throws(() => api.saveEmployee({ id: a, section: 'x' }), /غير صالحة/);
});

test('الوحدة في ملف الموظف PDF وقائمة الموظفين وتقرير الإحصاء', () => {
  const { api } = newApi();
  const a = api.saveEmployee(sampleEmp({ section: 'gate' }));
  assert.match(api.employeeReportDocument(a, {}).html, /وحدة البوابات الإلكترونية/);
  assert.equal(api.listEmployees({ section: 'gate' }).length, 1);
  assert.equal(api.listEmployees({ section: 'cameras' }).length, 0);
  assert.match(api.reportHtml('stats'), /حسب الوحدة/);
});

test('المسؤولية: تظهر في PDF والدليل، ومسؤول شعبة المراقبة الإلكترونية واحد', () => {
  const { api } = newApi();
  const a = api.saveEmployee(sampleEmp({ full_name: 'أ', responsibility: 'head' }));
  const b = api.saveEmployee(sampleEmp({ full_name: 'ب' }));
  assert.throws(() => api.saveEmployee({ id: b, responsibility: 'head' }), /مسؤول شعبة المراقبة الإلكترونية حالياً/);
  api.saveEmployee({ id: b, responsibility: 'camera_maint' });
  assert.match(api.employeeReportDocument(a, {}).html, /مسؤول شعبة المراقبة الإلكترونية/);
  assert.match(api.reportHtml('directory', {}), /مسؤول وحدة صيانة كاميرات المراقبة/);
  assert.throws(() => api.saveEmployee({ id: b, responsibility: 'x' }), /غير صالحة/);
});

test('الترقية تسند المسؤوليات للموظفين الأربعة حسب الاسم', () => {
  const { MIGRATIONS } = require('../src/data/migrations');
  const ran = [];
  const rows = { 'غسان': 1, 'اكو': 2, 'بلال': 3, 'علي': 4 };
  MIGRATIONS.find(m => m.version === 17).up({
    exec() {}, all: (_q, key) => [{ id: rows[key.split(' ')[0]] }], run: (_q, ...p) => ran.push(p)
  });
  assert.deepEqual(ran, [['head', null, 1], ['gate_lead', 'gate', 2], ['cameras_lead', 'cameras', 3], ['camera_maint', 'cameras', 4]]);
});
