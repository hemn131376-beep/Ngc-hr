'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { newApi, ROOT, sampleEmp } = require('./helpers');
const { createApi } = require('../src/data/api');
const { todayISO, addDays } = require('../src/domain/dates');
const reopen = dir => createApi({ dataDir: dir, seedDir: path.join(ROOT, 'seed'), logError() {} });
const isPlain = f => fs.readFileSync(f).subarray(0, 15).toString('latin1') === 'SQLite format 3';
const PW = 'كلمة-سر-١٢٣';

test('1: كلمات السر لا تُحوَّل أرقامها في الواجهة', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/ui/app.js'), 'utf8'), list = /const SECRET = \[([^\]]+)\]/.exec(src)[1];
  for (const k of ['setBackupPassword', 'setDbPassword', 'openVault', 'restoreBackup', 'checkLastBackup', 'backupNow']) assert.ok(list.includes(`'${k}'`), k);
});

test('2: كتاب ودورات بتاريخ قادم لا تُحتسب', () => {
  const { api } = newApi(), today = todayISO();
  const id = api.saveEmployee(sampleEmp({ grade: 5, employment_type: 'permanent', last_promotion_date: addDays(today, -1500) }));
  api.saveDuration({ grade: 5, months: 36 });
  ['specialty', 'specialty', 'development', 'development'].forEach((type, i) => {
    const c = { employee_id: id, name: 'د' + i, type, date: addDays(today, 30), number: '1', issuer: 'ج' };
    assert.throws(() => api.saveCourse(c), /في المستقبل/); // وبيانات قديمة سُجّلت قبل هذا المنع:
    api._internal.db.run('INSERT INTO courses(employee_id,name,type,date,number,issuer) VALUES (?,?,?,?,?,?)', ...Object.values(c));
  });
  api.addLetter({ number: '1', date: addDays(today, 30), issuer: 'ج', months: 6, target: { mode: 'all' } });
  const now = api.getEmployeeFile(id).result, later = api.getEmployeeFile(id, addDays(today, 31)).result;
  assert.deepEqual([now.state, now.lettersMonths, now.letters[0].why], ['blocked', 0, 'تاريخه لم يأتِ بعد']);
  assert.deepEqual([later.state, later.lettersMonths], ['eligible', 6]);
});

test('2: الكتاب القادم لا يشغل السقف السنوي', () => {
  const { classifyLetters } = require('../src/domain/promotion');
  const r = classifyLetters([{ id: 1, date: '2026-03-01', months: 1 }, { id: 2, date: '2026-11-01', months: 6 }], '2025-01-01', 1, '2026-06-01');
  assert.deepEqual(r.map(x => x.counted), [true, false]);
});

test('3: تواريخ الوجبات الكل أو لا شيء، والدفعة الكبيرة سريعة', () => {
  const { api } = newApi();
  const ids = Array.from({ length: 200 }, (_, i) => api.saveEmployee(sampleEmp({ full_name: 'م ' + i, group: 'shift' })));
  api.setWajbaDates({ 1: '2026-12-01', 2: '2026-12-02', 3: '2026-12-03', 4: '2026-12-04' }, '');
  ids.forEach((id, i) => api.assignWajba(id, i % 4 + 1));
  for (let k = 0; k < 100; k++) api.saveSwap({ a_id: ids[k * 2], b_id: ids[k * 2 + 1], day_a: k % 2 ? '2026-12-07' : '2026-12-05' });
  assert.throws(() => api.setWajbaDates({ 1: '2026-12-02', 2: '2026-12-03', 3: '2026-12-04', 4: '2026-12-05' }, ''), /تبديل/);
  assert.deepEqual(api.getRosterData().wajbas.map(w => w.first_x_date), ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04']);
  const t = Date.now(); api.bulkUpdateEmployees(ids.map(id => ({ id, rank: 3 })));
  assert.ok(Date.now() - t < 3000, `${Date.now() - t}ms`);
});

test('4: المتقاعد يظهر في سنوات خدمته ويُحفظ له حتى انتهائها', () => {
  const { api } = newApi();
  const id = api.saveEmployee(sampleEmp()); api.saveEmployee({ id, status: 'retired', status_end_date: '2025-06-15' });
  const save = period => api.saveEvaluations({ kind: 'monthly', period, items: [{ employee_id: id, grade: 'جيد' }] });
  assert.equal(api.getEvalSheet(2025).rows.length, 1);
  assert.equal(api.getEvalSheet(2026).rows.length, 0);
  assert.equal(save('2025-06'), 1);
  assert.throws(() => save('2025-07'), /بعد انتهاء خدمته/);
  assert.equal(api.saveEvaluations({ kind: 'monthly', period: '2025-07', items: [{ employee_id: id, grade: '', note: '' }] }), 0);
});

test('7: الاستعادة تُبقي الحركات الأحدث مرة واحدة، ولا تخلط سجل قاعدة أخرى', () => {
  const { api } = newApi(); api.saveEmployee(sampleEmp());
  const n = api.backupNow(); api.saveEmployee(sampleEmp({ full_name: 'لاحق' }));
  api.restoreBackup(n); api.restoreBackup(n);
  const log = api.listAudit({ limit: 1000 });
  assert.equal(log.filter(r => r.action === 'create' && (r.after || '').includes('لاحق')).length, 1);
  assert.equal(log.filter(r => r.action === 'restore').length, 2);
  const other = newApi(); other.api._internal.db.run("INSERT INTO audit_log(ts,entity,action) VALUES ('x','x','x')");
  const f = path.join(other.api._internal.backupDir, other.api.backupNow());
  api.restoreFromPath(f);
  assert.ok(!api.listAudit({ limit: 1000 }).some(r => (r.after || '').includes('لاحق')));
});

test('7: فشل الاستعادة مع نسخ مشفّرة يعيد البيانات', () => {
  const { api } = newApi(); api.setBackupPassword('secret1'); api.saveEmployee(sampleEmp());
  const src = newApi(), f = path.join(src.dir, 'broken.db'); src.api._internal.db.vacuumInto(f);
  const { openDb } = require('../src/data/driver'); const d = openDb(f); d.exec('ALTER TABLE settings RENAME COLUMN value TO v2'); d.close();
  assert.throws(() => api.restoreFromPath(f), /أُعيدت البيانات السابقة/);
  assert.equal(api.listEmployees({}).length, 1);
  assert.ok(api.getBackupEncryption().enabled);
});

test('8: ة = ه في البحث والتكرار دون تغيير الاسم المعروض', () => {
  const { api } = newApi(); const id = api.saveEmployee(sampleEmp({ full_name: 'فاطمة علي' }));
  assert.throws(() => api.saveEmployee(sampleEmp({ full_name: 'فاطمه علي' })), /بنفس الاسم/);
  assert.equal(api.listEmployees({ q: 'فاطمه' }).length, 1);
  assert.equal(api.listEmployees({ q: 'فاطمة' }).length, 1);
  assert.equal(api.getEmployee(id).full_name, 'فاطمة علي');
});

test('10: السجل بالعربية ولا يكشف مفتاحاً', () => {
  const { api } = newApi(); const id = api.saveEmployee(sampleEmp({ employment_type: 'wages' }));
  assert.match(api.auditView({ employee_id: id }).rows[0].details, /أجور/);
  api.setBackupPassword('secret1');
  assert.equal(api.auditView({}).rows[0].details, 'تشفير النسخ التلقائية: تفعيل');
  api.setDbPassword(PW);
  const all = JSON.stringify(api.exportData());
  assert.ok(!all.includes('"backup_key","value"') && !all.includes('"db_key","value"'));
});

test('تشفير القاعدة: دورة كاملة، كلمة خاطئة، تغيير، إيقاف', () => {
  const { api, dir } = newApi(), db = path.join(dir, 'hr.db'), enc = db + '.enc';
  api.saveEmployee(sampleEmp());
  assert.throws(() => api.setDbPassword('1234567'), /8/);
  api.setDbPassword(PW); assert.ok(fs.existsSync(enc));
  api.saveEmployee(sampleEmp({ full_name: 'بعد التفعيل' })); api.shutdown();
  assert.ok(!fs.existsSync(db) && !isPlain(enc));
  assert.ok(fs.readdirSync(path.join(dir, 'backups')).every(f => f.endsWith('.enc')));
  const b = reopen(dir);
  assert.ok(b.appInfo().sealed);
  for (const f of [() => b.listEmployees({}), () => b.unlock('x'), () => b.exportData(), () => b.setDbPassword('')]) assert.throws(f, /مشفّر/);
  assert.equal(b.runMonthlyBackup(), false);
  assert.throws(() => b.openVault('wrong-password'), /غير صحيحة/); assert.ok(!fs.existsSync(db));
  b.shutdown(); assert.ok(fs.existsSync(enc));
  b.openVault(PW); assert.equal(b.listEmployees({}).length, 2);
  assert.throws(() => b.setDbPassword('new-password', 'bad'), /الحالية/);
  b.setDbPassword('new-password', PW); b.shutdown();
  const c = reopen(dir); assert.throws(() => c.openVault(PW), /غير صحيحة/); c.openVault('new-password');
  c.setDbPassword('', 'new-password'); assert.ok(!fs.existsSync(enc)); c.shutdown();
  const d = reopen(dir); assert.ok(!d.appInfo().sealed); assert.equal(d.listEmployees({}).length, 2); d.shutdown();
});

test('تشفير القاعدة: انقطاع مفاجئ، وملف عمل تالف، ومع PIN', () => {
  const { api, dir } = newApi(); api.setPin('1234'); api.setDbPassword(PW);
  api.saveEmployee(sampleEmp({ full_name: 'قبل الانقطاع' }));
  const crash = fs.mkdtempSync(path.join(os.tmpdir(), 'hr-crash-'));
  const copy = () => { fs.rmSync(crash, { recursive: true, force: true }); fs.cpSync(dir, crash, { recursive: true }); };
  copy(); let a = reopen(crash);
  assert.throws(() => a.openVault('bad-password'), /غير صحيحة/);
  assert.deepEqual(a.openVault(PW), { damaged: false });
  assert.throws(() => a.listEmployees({}), /PIN/); a.unlock('1234');
  assert.equal(a.listEmployees({}).length, 1); a.shutdown();
  copy(); fs.writeFileSync(path.join(crash, 'hr.db'), 'تالف'); a = reopen(crash);
  assert.deepEqual(a.openVault(PW), { damaged: true }); a.unlock('1234');
  assert.equal(a.listEmployees({}).length, 0);
  assert.ok(fs.readdirSync(crash).some(f => f.includes('.damaged-'))); a.shutdown();
  fs.rmSync(crash, { recursive: true, force: true });
});

test('تشفير القاعدة: استعادة نسخة لا تغيّر كلمة السر، وفشل التشفير لا يحذف القاعدة', () => {
  const { api, dir } = newApi(); api.saveEmployee(sampleEmp()); const plain = api.backupNow();
  api.setDbPassword(PW); api.restoreBackup(plain); assert.ok(api.getDbEncryption().enabled);
  api.restoreBackup(api.backupNow(), PW); api.shutdown();
  const b = reopen(dir); b.openVault(PW); assert.equal(b.listEmployees({}).length, 1);
  const real = fs.renameSync; fs.renameSync = (x, y) => { if (String(y).endsWith('hr.db.enc')) throw new Error('disk'); return real(x, y); };
  try { b.saveEmployee(sampleEmp({ full_name: 'مهم' })); b.shutdown(); } finally { fs.renameSync = real; }
  assert.ok(fs.existsSync(path.join(dir, 'hr.db')));
  const c = reopen(dir); c.openVault(PW); assert.equal(c.listEmployees({}).length, 2); c.shutdown();
});
