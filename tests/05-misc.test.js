'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { newApi, sampleEmp } = require('./helpers');
const { formatDateAr, isValidISO, addDays } = require('../src/domain/dates');
const { hashPin, verifyPin } = require('../src/domain/pin');

test('التواريخ: عرض عربي بأرقام لاتينية والتحقق', () => {
  assert.equal(formatDateAr('2026-12-20').long, '20 كانون الأول 2026');
  assert.equal(formatDateAr('2026-12-20').short, '2026/12/20');
  assert.equal(formatDateAr('2026-01-05').both, '5 كانون الثاني 2026 (2026/01/05)');
  assert.equal(formatDateAr('2026-10-01').long, '1 تشرين الأول 2026');
  assert.equal(formatDateAr('2026-02-30'), null);
  assert.ok(isValidISO('2024-02-29')); assert.ok(!isValidISO('2026-02-29')); assert.ok(!isValidISO('2026-1-1'));
  assert.equal(addDays('2026-03-01', -1), '2026-02-28'); assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  const months = ['كانون الثاني', 'شباط', 'آذار', 'نيسان', 'أيار', 'حزيران', 'تموز', 'آب', 'أيلول', 'تشرين الأول', 'تشرين الثاني', 'كانون الأول'];
  months.forEach((m, i) => assert.ok(formatDateAr(`2026-${String(i + 1).padStart(2, '0')}-15`).long.includes(m)));
});

test('PIN: scrypt مع ملح عشوائي، والقفل يمنع كل الدوال حتى الفتح', () => {
  const h1 = hashPin('1234'), h2 = hashPin('1234');
  assert.notEqual(h1, h2); assert.ok(h1.startsWith('scrypt$'));
  assert.ok(verifyPin('1234', h1)); assert.ok(!verifyPin('1235', h1)); assert.ok(!verifyPin('1234', 'garbage'));
  const { api, dir } = newApi();
  api.saveEmployee(sampleEmp());
  assert.equal(api.pinStatus().enabled, false);
  api.setPin('4321');
  assert.ok(!api._internal.db.get("SELECT value FROM settings WHERE key='pin'").value.includes('4321'));
  api.lock();
  assert.throws(() => api.listEmployees({}), /مقفل/);
  assert.throws(() => api.getCatalog(), /مقفل/);
  assert.throws(() => api.unlock('0000'), /غير صحيح/);
  assert.ok(api.unlock('4321'));
  assert.equal(api.listEmployees({}).length, 1);
  assert.throws(() => api.setPin('9999', 'خطأ'), /غير صحيح/);
  assert.throws(() => api.setPin('12', '4321'), /خانة/);
  api.removePin('4321');
  assert.equal(api.pinStatus().enabled, false);
  // إعادة فتح البرنامج مع PIN فعّال تبدأ مقفلة
  api.setPin('1111'); api.shutdown();
  const { createApi } = require('../src/data/api');
  const a2 = createApi({ dataDir: dir, seedDir: require('node:path').join(__dirname, '..', 'seed') });
  assert.equal(a2.appInfo().locked, true);
  assert.throws(() => a2.listEmployees({}), /مقفل/);
  a2.shutdown();
});

test('SQLite: المفاتيح الأجنبية مفعّلة والترحيل 1 مسجَّل', () => {
  const { api } = newApi();
  const db = api._internal.db;
  assert.equal(db.get('PRAGMA foreign_keys').foreign_keys, 1);
  assert.equal(api.appInfo().schemaVersion, 24);
  assert.throws(() => db.run('INSERT INTO ladders(track_id,name,name_norm) VALUES (999,"x","x")'));
  const id = api.saveEmployee(sampleEmp());
  assert.throws(() => db.run('DELETE FROM employees WHERE id=?', id), /FOREIGN KEY/); // لا حذف لما له سجلات
});

test('البحث والفلترة والفرز', () => {
  const { api } = newApi();
  const c = api.getCatalog();
  api.saveEmployee(sampleEmp({ full_name: 'أحمد زيد', group: 'morning', track_id: c.tracks[0].id }));
  api.saveEmployee(sampleEmp({ full_name: 'بلال عمر', group: 'shift', track_id: c.tracks[2].id, status: 'retired', status_end_date: '2026-01-01' }));
  api.saveEmployee(sampleEmp({ full_name: 'سمير علي', group: 'shift' }));
  assert.deepEqual(api.listEmployees({ q: 'احمد' }).map(e => e.full_name), ['أحمد زيد']);
  assert.equal(api.listEmployees({ group: 'shift' }).length, 2);
  assert.equal(api.listEmployees({ status: 'retired' }).length, 1);
  assert.equal(api.listEmployees({ track_id: c.tracks[2].id }).length, 1);
  assert.deepEqual(api.listEmployees({ sort: 'name' }).map(e => e.full_name), ['أحمد زيد', 'بلال عمر', 'سمير علي']);
  assert.deepEqual(api.listEmployees({ sort: 'name', desc: true }).map(e => e.full_name), ['سمير علي', 'بلال عمر', 'أحمد زيد']);
  assert.throws(() => api.saveEmployee(sampleEmp({ full_name: 'ن', status: 'active', status_end_date: '2026-01-01' })), /على رأس العمل/);
});
