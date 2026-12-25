'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { newApi, sampleEmp } = require('./helpers');
const { createApi } = require('../src/data/api');
const { findData, prepareData } = require('../tools/employee-data');
const SEED = path.join(__dirname, '..', 'seed'), tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "hr-in'it-"));

test('البيانات داخل المثبّت: كاملة عند أول تشغيل، ولا تستبدل الموجود', () => {
  const { api } = newApi(), id = api.saveEmployee(sampleEmp({ full_name: 'موظف منقول', section: 'gate' }));
  api.saveLeave({ employee_id: id, type: 'annual', from_date: '2026-05-01', to_date: '2026-05-03' }); api.setPin('1234');
  api._internal.db.run("INSERT INTO settings(key,value) VALUES('ext_backup_dir','D:\\x')");
  const initialDir = path.join(tmp(), 'initial'), info = prepareData(api._internal.dbPath, initialDir); // والبرنامج مفتوح
  assert.deepEqual(info, { employees: 1, pin: true });
  const dataDir = tmp(), b = createApi({ dataDir, seedDir: SEED, initialDir });
  assert.equal(b.appInfo().locked, true); b.unlock('1234');
  const [e] = b.listEmployees({}); assert.equal(e.full_name, 'موظف منقول'); assert.equal(e.section, 'gate');
  assert.equal(b.getRosterData().leaves.length, 1);
  assert.equal(b._internal.db.get("SELECT 1 x FROM settings WHERE key='ext_backup_dir'"), undefined);
  b.saveEmployee({ id: e.id, full_name: 'بعد التعديل' }); b.shutdown();
  const again = createApi({ dataDir, seedDir: SEED, initialDir }); again.unlock('1234');
  assert.equal(again.listEmployees({})[0].full_name, 'بعد التعديل'); again.shutdown();
});

test('البيانات داخل المثبّت: ملف مشفّر يطلب كلمة سره', () => {
  const { api } = newApi(); api.saveEmployee(sampleEmp()); api.setDbPassword('password9'); const file = api._internal.dbPath; api.shutdown();
  const initialDir = path.join(tmp(), 'initial'); assert.deepEqual(prepareData(file + '.enc', initialDir), { encrypted: true });
  const b = createApi({ dataDir: tmp(), seedDir: SEED, initialDir });
  assert.equal(b.appInfo().sealed, true); assert.throws(() => b.openVault('wrong-pass')); b.openVault('password9');
  assert.equal(b.listEmployees({}).length, 1); b.shutdown();
});

test('العثور على البيانات: APPDATA، والملف اليدوي أولاً، ورفض الفارغ والمفتوح', () => {
  const root = tmp(), APPDATA = tmp(), dir = path.join(APPDATA, 'hr-manager', 'data'); fs.mkdirSync(dir, { recursive: true });
  assert.equal(findData(root, { APPDATA }), null);
  const { api } = newApi(); fs.copyFileSync(api._internal.dbPath, path.join(dir, 'hr.db'));
  assert.equal(findData(root, { APPDATA }), path.join(dir, 'hr.db'));
  assert.throws(() => prepareData(path.join(dir, 'hr.db'), path.join(root, 'i')), /No employees/);
  fs.writeFileSync(path.join(dir, 'hr.db.enc'), ''); assert.throws(() => findData(root, { APPDATA }), /Close the HR program/);
  fs.mkdirSync(path.join(root, 'data-to-include')); fs.writeFileSync(path.join(root, 'data-to-include', 'b.db'), '');
  assert.equal(findData(root, { APPDATA }), path.join(root, 'data-to-include', 'b.db'));
});

test('البحث الأوسع: حساب آخر، نسخة محمولة، وأحدث نسخة احتياطية؛ والفارغ يُستبعد', () => {
  const { searchData } = require('../tools/employee-data');
  const root = tmp(), users = path.join(root, 'Users'), put = (src, ...p) => { const f = path.join(root, ...p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.copyFileSync(src, f); return f; };
  const { api } = newApi(); api.saveEmployee(sampleEmp()); const full = api._internal.dbPath, empty = newApi().api._internal.dbPath;
  const a = put(full, 'Users', 'ali', 'AppData', 'Roaming', 'hr-manager', 'data', 'hr.db');
  const b = put(full, 'Desktop', 'x', 'hr-data', 'hr.db');
  const old = put(full, 'D', 'hr-manual-20260101-000000000.db'), c = put(full, 'D', 'hr-manual-20260201-000000000.db'); fs.utimesSync(old, 1, 1);
  put(empty, 'E', 'hr.db'); put(full, 'node_modules', 'hr.db'); fs.writeFileSync(path.join(root, 'hr.db'), 'junk');
  const r = searchData([root], users);
  assert.deepEqual(r.map(x => x.file).sort(), [a, b, c].sort()); assert.ok(r.every(x => x.employees === 1));
});
