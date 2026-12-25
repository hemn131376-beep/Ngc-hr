'use strict';
// أخطاء مراجعة النسخة 31.2
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
require('./helpers');
const { createApi } = require('../src/data/api'), C = require('../src/data/crypt');
const SEED = path.join(__dirname, '..', 'seed'), tmp = (d = os.tmpdir()) => fs.mkdtempSync(path.join(d, 'hr-36-'));
const open = dir => createApi({ requireLogin: true, dataDir: dir, seedDir: SEED, initialDir: null, logError() {} });
const ALI = { name: 'علي', password: 'ali-pass-1' }, first = (dir = tmp()) => { const a = open(dir); a.setupLogin(ALI); return a; };
const emp = (a, full_name, o = {}) => a.saveEmployee({ full_name, group: 'morning', ...o });
const breakFile = (f, header) => { const b = fs.readFileSync(f); if (header) b.fill(0, 0, 200); else b[b.length - 60] ^= 1; fs.writeFileSync(f, b); };

test('ملف بيانات تالف: يُستعاد من شاشة الدخول آخر نسخة سليمة، ويُعزل التالف', () => {
  for (const header of [true, false]) {
    const dir = tmp(); let a = first(dir); a.addUser({ name: 'سارة', password: 'sara-pass-1', role: 'viewer' }); emp(a, 'محفوظ'); a.shutdown();
    a = open(dir); a.login('علي', ALI.password); emp(a, 'أحدث'); a.shutdown();
    breakFile(path.join(dir, 'hr.db.enc'), header); const newest = path.join(dir, 'backups', fs.readdirSync(path.join(dir, 'backups')).sort().at(-1)); breakFile(newest, false); // وأحدث نسخة تالفة أيضاً
    a = open(dir); if (!header) { assert.equal(a.authStatus().mode, 'login'); assert.throws(() => a.login('علي', ALI.password), /تالف/); }
    assert.deepEqual(a.authStatus(), { mode: 'damaged', last: 'علي' }); assert.throws(() => a.listEmployees({}));
    assert.throws(() => a.restoreLatest({ name: 'علي', password: 'bad-pass-1' }), /لم تُفتح أي نسخة/);
    const r = a.restoreLatest(ALI); assert.equal(r.role, 'editor'); assert.ok(r.time); assert.deepEqual(a.listEmployees({}).map(e => e.full_name), ['محفوظ']);
    assert.ok(fs.readdirSync(dir).some(f => /^hr\.db\.enc\.damaged-/.test(f))); a.shutdown();
    a = open(dir); assert.equal(a.login('سارة', 'sara-pass-1').role, 'viewer'); assert.throws(() => a.restoreLatest(ALI)); a.shutdown();
  }
});
test('ملف تالف ونسخ لها كلمة سر خاصة، وانقطاع ترك آخر عمل', () => {
  let dir = tmp(), a = first(dir); a.setBackupPassword('copies-pw'); emp(a, 'س'); a.shutdown(); breakFile(path.join(dir, 'hr.db.enc'), true);
  a = open(dir); assert.throws(() => a.restoreLatest(ALI), /لم تُفتح/); a.restoreLatest({ ...ALI, filePassword: 'copies-pw' }); assert.equal(a.listEmployees({}).length, 1); a.shutdown();
  dir = tmp(); a = first(dir); a.backupNow(); emp(a, 'بعد النسخة'); a._internal.db.close(); breakFile(path.join(dir, 'hr.db.enc'), true);
  a = open(dir); assert.throws(() => a.restoreLatest({ ...ALI, password: 'wrong-pass' })); a.restoreLatest(ALI); assert.equal(a.listEmployees({}).length, 1); a.shutdown();
});
test('وجبة تبدأ منتصف الشهر: يبقى في الاستمارة وأيامه الناقصة «—»', () => {
  const a = first(), mk = n => emp(a, n, { group: 'shift', section: 'gate' }), x = mk('كامل'), y = mk('منتصف'); mk('بلا'); emp(a, 'صباحي');
  for (const w of [1, 2, 3, 4]) a.setWajbaDate(w, '2026-11-0' + w, ''); a.assignWajba(x, 1, '2026-12-01'); a.assignWajba(y, 2, '2027-01-15');
  const q = { from: '2027-01-01', to: '2027-01-31' }; assert.throws(() => a.formHtml({ ...q, group: 'shift' }), /بلا وجبة/);
  for (const group of ['shift', 'both']) { const html = a.formHtml({ ...q, group, skip_missing: true }); assert.ok(html.includes('منتصف') && !html.includes('>بلا<') && !html.includes('؟')); assert.equal(/منتصف.*?<\/tr>/.exec(html)[0].match(/>—</g).length, 14); }
  a.shutdown();
});
test('مجلد خارجي مشترك: نسخ الحاسبة الأخرى لا تُشفَّر ولا تُحذف، ونسخنا تُدار كالسابق', () => {
  const ext = tmp(os.homedir());
  try {
    const old = createApi({ dataDir: tmp(), seedDir: SEED, initialDir: null }); emp(old, 'حاسبة ثانية'); const other = path.join(ext, 'hr-daily-20261201-000000001.db'); fs.copyFileSync(path.join(old._internal.backupDir, old.backupNow()), other); old.shutdown();
    const b = first(); b.setExternalBackupDir(ext); const theirs = fs.readdirSync(ext).filter(f => f.endsWith('.enc')); assert.equal(theirs.length, 2); // يومية وشهرية
    const dir = tmp(); let mine = createApi({ dataDir: dir, seedDir: SEED, initialDir: null }); emp(mine, 'أنا'); mine.setExternalBackupDir(ext); mine.shutdown();
    mine = first(dir); for (let i = 0; i < 3; i++) mine.runMonthlyBackup();
    const now = fs.readdirSync(ext); assert.ok(fs.existsSync(other)); for (const f of theirs) assert.ok(now.includes(f), f);
    assert.equal(now.filter(f => /^hr-daily/.test(f)).length, 3); assert.equal(now.filter(f => /^hr-monthly/.test(f)).length, 2); assert.equal(now.filter(f => f.endsWith('.db')).length, 1); // نسخنا المكشوفة شُفّرت
    b.runMonthlyBackup(); assert.equal(fs.readdirSync(ext).filter(f => /^hr-daily/.test(f)).length, 3); b.shutdown(); mine.shutdown();
  } finally { fs.rmSync(ext, { recursive: true, force: true }); }
});
test('كلمة نسخ حاسبة أخرى لا تنتقل بالاستعادة', () => {
  const a = first(); a.setBackupPassword('foreign-pw'); const f = path.join(a._internal.backupDir, a.backupNow()); a.shutdown();
  const b = open(tmp()); b.setupLogin({ name: 'مدير', password: 'other-pass-1' }); b.restoreFromPath(f, 'foreign-pw'); assert.equal(b.getBackupEncryption().enabled, false);
  C.decryptFile(path.join(b._internal.backupDir, b.backupNow()), null, { password: 'other-pass-1' }); b.setBackupPassword('mine-pw'); b.restoreFromPath(f, 'foreign-pw'); assert.equal(b.getBackupEncryption().enabled, true); b.shutdown();
});
test('رمز الاسترداد بالأرقام الهندية، واسم مستخدم من رموز مرفوض', () => {
  const a = open(tmp()); let { recovery } = a.setupLogin(ALI); while (!/\d/.test(recovery)) recovery = a.newRecovery(ALI.password);
  assert.throws(() => a.addUser({ name: 'ــ', password: 'x-pass-123', role: 'editor' }), /اسم المستخدم/); a.lock();
  a.recoverLogin(recovery.replace(/\d/g, d => '٠١٢٣٤٥٦٧٨٩'[d]), 'علي', 'after-rec-1'); a.shutdown();
});
test('الاسم الطويل: الجديد حده 60، والقديم يبقى ويُعدَّل غيره', () => {
  const a = first(), long = 'عبدالرحمن '.repeat(12).trim(); assert.throws(() => emp(a, long), /60 حرفاً/);
  const id = emp(a, 'قصير'); a._internal.db.run('UPDATE employees SET full_name=? WHERE id=?', long, id); a.saveEmployee({ id, phone: '07701234567' }); assert.throws(() => a.saveEmployee({ id, full_name: long + ' س' }), /60/);
  assert.match(a.formHtml({ group: 'morning', from: '2027-01-01', to: '2027-01-31' }), /class="nm3"/); assert.match(a.reportHtml('directory', {}), /class="nm long"/); a.shutdown();
});
