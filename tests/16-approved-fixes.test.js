'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { newApi, DOCX, ROOT, sampleEmp } = require('./helpers');
const { createApi } = require('../src/data/api');
const { forbiddenBackupDir } = require('../src/domain/syspath');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'hr-fix-'));

test('استعادة ملف غريب تُرفض ويبقى البرنامج والبيانات', () => {
  const { api, dir } = newApi();
  api.saveEmployee(sampleEmp());
  const d = tmp();
  for (const [name, sql] of [['a.db', 'CREATE TABLE employees(id INTEGER)'],
    ['b.db', 'CREATE TABLE settings(k);CREATE TABLE audit_log(a);CREATE TABLE tracks(a);CREATE TABLE ladders(a);CREATE TABLE ladder_rows(a);CREATE TABLE specialties(a);CREATE TABLE employees(a);CREATE TABLE employee_groups(a);PRAGMA user_version=1']]) {
    const f = path.join(d, name), q = new DatabaseSync(f); q.exec(sql); q.close();
    assert.throws(() => api.restoreFromPath(f), /النسخة غير صالحة|تعذّرت الاستعادة/);
    assert.equal(api.listEmployees().length, 1);
  }
  api.shutdown();
  assert.equal(createApi({ dataDir: dir, seedDir: path.join(ROOT, 'seed') }).listEmployees().length, 1);
});

test('المتقاعد يظهر في استمارات فترة خدمته فقط، و«—» بعد آخر يوم', () => {
  const { api } = newApi();
  const id = api.saveEmployee(sampleEmp());
  api.saveEmployee({ id, status: 'retired', status_end_date: '2026-12-15' }, 'تقاعد');
  const form = (from, to) => api.buildForm({ group: 'morning', from, to }).rows;
  assert.equal(form('2026-11-01', '2026-11-30').length, 1);
  const dec = form('2026-12-01', '2026-12-31')[0].cells;
  assert.notEqual(dec[14], '—');
  assert.ok(dec.slice(15).every(c => c === '—'));
  assert.equal(form('2027-01-01', '2027-01-31').length, 0);
});

test('التقييم: ملاحظة بلا تقدير تُحفظ، والفارغان يمسحان السجل', () => {
  const { api } = newApi();
  const id = api.saveEmployee(sampleEmp());
  const save = (grade, note) => api.saveEvaluations({ kind: 'monthly', period: '2026-11', items: [{ employee_id: id, grade, note }] });
  const cell = () => api.getEvalSheet(2026).rows[0].months[10];
  assert.equal(save('', ''), 0);
  save('', 'ملاحظة'); assert.deepEqual(cell(), { grade: '', note: 'ملاحظة' });
  save('جيد', 'ملاحظة'); save('', 'ملاحظة'); assert.equal(cell().grade, '');
  assert.equal(save('', ''), 1); assert.deepEqual(cell(), { grade: '', note: '' });
  assert.ok(api.listAudit({ entity: 'evaluation' }).some(a => a.action === 'delete'));
});

test('النسخة الشهرية: مرة في الشهر، تعمل مع القفل، ولا تُقبل داخل مجلد البيانات', () => {
  const { api, dir } = newApi();
  assert.match(api.getExternalBackup().problem, /لم يُحدَّد/);
  assert.throws(() => api.setExternalBackupDir(dir), /خارج مجلد بيانات/);
  const out = tmp();
  api.setExternalBackupDir(out);
  const kinds = () => fs.readdirSync(out).map(x => x.split('-')[1]).sort();
  assert.deepEqual(kinds(), ['daily', 'monthly']);
  api.setPin('1234'); api.lock();
  assert.equal(api.runMonthlyBackup(), false);
  fs.rmSync(path.join(out, fs.readdirSync(out).find(x => x.startsWith('hr-monthly-'))));
  assert.equal(api.runMonthlyBackup(), true);
  api.unlock('1234');
  fs.rmSync(out, { recursive: true });
  assert.equal(api.runMonthlyBackup(), false);
  assert.match(api.getExternalBackup().problem, /غير متاح/);
});

test('مجلدات النظام في Windows مرفوضة', () => {
  const o = { dataDir: 'C:\\Users\\a\\AppData\\Roaming\\hr\\data', platform: 'win32', env: {} };
  for (const d of ['C:\\Windows', 'c:\\windows\\Temp', 'C:\\Program Files\\x', 'C:\\ProgramData']) assert.ok(forbiddenBackupDir(d, o), d);
  for (const d of ['C:\\', 'D:\\backup', 'C:\\Users\\a\\Documents', 'C:\\Windows-old']) assert.equal(forbiddenBackupDir(d, o), null, d);
});

test('الاستيراد: تغيير مجموعة الجدول أو تجاهله قبل الحفظ', () => {
  const { api } = newApi();
  const plan = api.importPreviewFile(DOCX);
  const all = Object.fromEntries(plan.tables.map(t => [t.index, 'shift']));
  const next = api.importRegroup(plan.token, all);
  assert.ok(next.counts.shift > 0 && next.counts.morning === 0);
  assert.throws(() => api.importRegroup(plan.token, all), /انتهت/);
  assert.equal(api.importCommit(next.token).created, next.counts.create);
  assert.ok(api.listEmployees().every(e => e.grp === 'shift'));
  const p2 = api.importPreviewFile(DOCX);
  assert.equal(api.importRegroup(p2.token, {}).counts.total, 0);
});
