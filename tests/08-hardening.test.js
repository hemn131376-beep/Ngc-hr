'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { newApi, sampleEmp } = require('./helpers');

test('تعديل جزئي لا يمسح الحقول غير المُرسلة', () => {
  const { api } = newApi();
  const id = api.saveEmployee(sampleEmp({ employee_no: 'A1', hire_date: '2020-01-01', first_x_date: '2024-12-01', rank: 3 }));
  api.saveEmployee({ id, full_name: 'موظف تجريبي', qualification: 'دبلوم' });
  const e = api.getEmployee(id);
  assert.equal(e.employee_no, 'A1'); assert.equal(e.hire_date, '2020-01-01'); assert.equal(e.rank, 3); assert.equal(e.qualification, 'دبلوم');
});

test('النسخ اليدوية لا تُحذف تلقائياً', () => {
  const { api } = newApi();
  for (let i = 0; i < 13; i++) api.backupNow();
  assert.equal(api.backups().filter(b => b.kind === 'manual').length, 13);
});

test('استعادة نسخة بلا PIN لا تُلغي الـPIN الحالي', () => {
  const { api } = newApi();
  const name = api.backupNow();
  api.setPin('1234');
  api.restoreBackup(name);
  assert.equal(api.pinStatus().enabled, true);
  api.lock();
  assert.throws(() => api.listEmployees({}), /مقفل/);
  assert.equal(api.unlock('1234'), true);
});

test('سجل التدقيق غير قابل للتعديل أو الحذف', () => {
  const { api } = newApi();
  api.saveEmployee(sampleEmp());
  const db = api._internal.db;
  assert.throws(() => db.run('DELETE FROM audit_log'), /الحذف ممنوع/);
  assert.throws(() => db.run("UPDATE audit_log SET action='x'"), /التعديل ممنوع/);
});

test('تعديل الدرجة/تاريخ الترقية يدوياً يتطلب سبباً', () => {
  const { api } = newApi();
  const id = api.saveEmployee(sampleEmp({ grade: 5, last_promotion_date: '2020-01-01' }));
  assert.throws(() => api.saveEmployee({ id, grade: 4 }), /يتطلب سبباً/);
  assert.doesNotThrow(() => api.saveEmployee({ id, grade: 4 }, 'تصحيح خطأ إدخال'));
  assert.equal(api.getEmployee(id).grade, 4);
});

test('حالة غير «على رأس العمل» تتطلب تاريخ نهاية، وتغيير المجموعة قبل التعيين مرفوض', () => {
  const { api } = newApi();
  const id = api.saveEmployee(sampleEmp({ hire_date: '2020-01-01' }));
  assert.throws(() => api.saveEmployee({ id, status: 'retired' }), /تاريخ نهاية الحالة مطلوب/);
  assert.doesNotThrow(() => api.saveEmployee({ id, status: 'retired', status_end_date: '2025-01-01' }));
  const id2 = api.saveEmployee(sampleEmp({ full_name: 'ثاني', hire_date: '2020-01-01' }));
  assert.throws(() => api.changeGroup(id2, 'shift', '2019-01-01'), /قبل تاريخ التعيين/);
});
