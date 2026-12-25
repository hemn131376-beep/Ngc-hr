'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const { newApi, sampleEmp } = require('./helpers');

const setup = () => {
  const { api, dir } = newApi();
  const r = api.saveEmployee(sampleEmp({ full_name: 'علي حسن', hire_date: '2015-01-01' }));
  return { api, dir, id: r.id ?? r, done: () => { api.shutdown(); fs.rmSync(dir, { recursive: true, force: true }); } };
};
const q = { group: 'morning', from: '2026-12-01', to: '2026-12-31' };

test('اللمسات مفعّلة افتراضياً عدا عمودي المجموع، وغير المعروف مرفوض', () => {
  const { api, done } = setup();
  assert.equal(api.listFeatures().length, 9);
  assert.deepEqual(Object.entries(api.getFeatures()).filter(([, v]) => !v).map(([k]) => k), ['totals']);
  api.setFeature('totals', true); assert.equal(api.getFeatures().totals, true);
  api.setFeature('totals', false); assert.equal(api.getFeatures().totals, false);
  assert.throws(() => api.setFeature('x', true), /غير صالح/);
  assert.match(api.auditView({}).rows[0].details, /عمودا «دوام» و«إجازة» في استمارة الدوام PDF: إيقاف/);
  done();
});

test('عمودا المجموع مخفيان افتراضياً ويظهران عند التفعيل، ولا تاريخ إصدار ولا رقم صفحة', () => {
  const { api, id, done } = setup();
  api.saveLeave({ employee_id: id, type: 'annual', from_date: '2026-12-03', to_date: '2026-12-07' }); // الخميس إلى الاثنين
  const row = api.buildForm(q).rows[0];
  assert.equal(row.totals.leave, 5);
  assert.equal(row.totals.duty, row.cells.filter(c => c === 'X').length);
  assert.doesNotMatch(api.formHtml(q), /دوام<\/th>|إجازة<\/th>/);
  api.setFeature('totals', true);
  assert.match(api.formHtml(q), /<th class="d">دوام<\/th><th class="d">إجازة<\/th>/);
  assert.doesNotMatch(api.formHtml(q), /تاريخ الإصدار|صفحة/);
  api.setFeature('totals', false);
  assert.doesNotMatch(api.formHtml(q), /إجازة<\/th>|تاريخ الإصدار|صفحة/);
  done();
});

test('اسم المستخدم يُسجَّل مع الحركة، ويتوقف عند إيقاف الخيار', () => {
  const { api, id, done } = setup();
  api.setUserName('  هوار ');
  api.setHidden(id, true);
  assert.equal(api.auditView({}).rows[0].user, 'هوار');
  api.setFeature('userName', false);
  api.setHidden(id, false);
  assert.equal(api.auditView({}).rows[0].user, '');
  assert.throws(() => api.setUserName('ا'.repeat(61)), /أطول/);
  done();
});

test('فحص آخر نسخة: سليمة، مشفّرة بلا كلمة، وتالفة', () => {
  const { api, dir, done } = setup();
  assert.throws(() => api.checkLastBackup(), /لا توجد/);
  api.backupNow();
  assert.equal(api.checkLastBackup().employees, 1);
  const name = api.backupNow('secret123');
  assert.throws(() => api.checkLastBackup(), /مشفّرة/);
  assert.equal(api.checkLastBackup('secret123').name, name);
  fs.writeFileSync(require('node:path').join(dir, 'backups', name), 'تالف');
  assert.throws(() => api.checkLastBackup('secret123'), /غير سليمة/);
  done();
});
