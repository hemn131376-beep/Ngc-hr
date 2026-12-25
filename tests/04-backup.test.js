'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { newApi, DOCX, sampleEmp } = require('./helpers');
const { createApi } = require('../src/data/api');
const { MIGRATIONS } = require('../src/data/migrations');
const { openDb } = require('../src/data/driver');

test('نسخ احتياطي ثم استعادة يعيد نفس البيانات تماماً', () => {
  const { api } = newApi();
  api.importCommit(api.importPreviewFile(DOCX).token, {});
  const c = api.getCatalog();
  api.saveEmployee(sampleEmp({ full_name: 'قبل النسخة', track_id: c.tracks[0].id, grade: 6, rank: 3 }), 'x');
  const S0 = api.exportData();
  const name = api.backupNow();
  assert.ok(fs.existsSync(path.join(api._internal.backupDir, name)));
  // تخريب: تعديل وإضافة وإخفاء وتعديل سلالم
  const id = api.listEmployees({})[0].id;
  api.setHidden(id, true, 'ت');
  api.saveEmployee(sampleEmp({ full_name: 'بعد النسخة' }));
  api.saveTrack({ name: 'مسار بعد النسخة' });
  api.saveLadderRow({ id: c.ladders[0].rows[0].id, ladder_id: c.ladders[0].id, grade: 7, title: 'مغيّر', status: 'verified' });
  assert.notDeepEqual(api.exportData().tables.employees, S0.tables.employees);
  api.restoreBackup(name);
  const S1 = api.exportData();
  for (const t of Object.keys(S0.tables)) {
    if (t === 'audit_log') continue;
    assert.deepEqual(S1.tables[t], S0.tables[t], 'اختلف الجدول ' + t);
  }
  // سجل التدقيق: نفس القديم + الحركات الأحدث معلَّمة (قرار 87) + سطر restore
  assert.deepEqual(S1.tables.audit_log.slice(0, S0.tables.audit_log.length), S0.tables.audit_log);
  const kept = S1.tables.audit_log.slice(S0.tables.audit_log.length, -1);
  assert.ok(kept.length >= 4 && kept.every(r => r.reason.startsWith('[قبل الاستعادة]')));
  assert.equal(S1.tables.audit_log.at(-1).action, 'restore');
  // نسخة قبل الاستعادة موجودة ولا يمكن استعادة اسم خارج المجلد
  assert.ok(api.backups().some(b => b.kind === 'pre-restore'));
  assert.throws(() => api.restoreBackup('../hr.db'), /غير موجودة/);
  assert.equal(api.listEmployees({}).length, 34);
});

test('استعادة ملف تالف أو غريب تُرفض وتبقى البيانات سليمة', () => {
  const { api, dir } = newApi();
  api.saveEmployee(sampleEmp());
  const bad = path.join(dir, 'bad.db'); fs.writeFileSync(bad, 'هذا ليس قاعدة بيانات');
  assert.throws(() => api.restoreFromPath(bad), /غير صالحة/);
  const other = path.join(dir, 'other.db');
  const d = openDb(other); d.exec('CREATE TABLE x(a)'); d.close();
  assert.throws(() => api.restoreFromPath(other), /غير صالحة/);
  assert.equal(api.listEmployees({}).length, 1);
});

test('النسخة التلقائية عند الإغلاق تحتفظ بآخر 30 فقط', () => {
  const { api, dir } = newApi();
  const bdir = api._internal.backupDir;
  for (let i = 0; i < 33; i++) { const a = createApi({ dataDir: dir, seedDir: path.join(__dirname, '..', 'seed') }); a.shutdown(); }
  api.shutdown();
  const exits = fs.readdirSync(bdir).filter(f => f.startsWith('hr-exit-'));
  assert.equal(exits.length, 30);
});

test('نسخة قبل كل ترحيل + ترقية user_version', () => {
  const { api, dir } = newApi();
  api.saveEmployee(sampleEmp());
  api.shutdown();
  MIGRATIONS.push({ version: 25, name: 'test-only', up(db) { db.exec('CREATE TABLE phase_test(id INTEGER)'); } });
  try {
    const a2 = createApi({ dataDir: dir, seedDir: path.join(__dirname, '..', 'seed') });
    assert.equal(a2.appInfo().schemaVersion, 25);
    assert.ok(a2.backups().some(b => b.kind === 'pre-migrate'));
    assert.equal(a2.listEmployees({}).length, 1);
    a2.shutdown();
  } finally { MIGRATIONS.pop(); }
});

test('تصدير JSON كامل بلا تجزئة PIN ومع التحذير', () => {
  const { api, dir } = newApi();
  api.saveEmployee(sampleEmp());
  api.setPin('1234');
  const f = path.join(dir, 'x.json'); api.exportJsonToFile(f);
  const j = JSON.parse(fs.readFileSync(f, 'utf8'));
  assert.ok(j.meta.warning.includes('بيانات شخصية'));
  assert.ok(['employees', 'tracks', 'ladders', 'ladder_rows', 'specialties', 'audit_log', 'employee_groups', 'settings'].every(t => j.tables[t]));
  assert.ok(!j.tables.settings.some(s => s.key === 'pin'));
  assert.equal(j.tables.employees.length, 1);
});
