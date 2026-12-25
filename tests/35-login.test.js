'use strict';
// الدخول بالمستخدمين: إلزامي، والبيانات والنسخ مشفّرة، والترقية من PIN أو كلمة سر قديمة، ولا طريق حول كلمة السر
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
require('./helpers');
const { createApi } = require('../src/data/api');
const { createAccounts } = require('../src/data/accounts');
const C = require('../src/data/crypt');
const { prepareData } = require('../tools/employee-data');
const SEED = path.join(__dirname, '..', 'seed'), tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'hr-login-'));
const open = (dir, o = {}) => createApi({ requireLogin: true, dataDir: dir, seedDir: SEED, initialDir: null, logError() {}, ...o });
const old = dir => createApi({ dataDir: dir, seedDir: SEED, initialDir: null, logError() {} });
const ALI = { name: 'علي', password: 'ali-pass-1' }, SARA = { name: 'سارة', password: 'sara-pass-1', role: 'viewer' };
const files = d => fs.readdirSync(d), plainFiles = d => files(d).filter(f => fs.statSync(path.join(d, f)).isFile() && fs.readFileSync(path.join(d, f)).subarray(0, 15).toString() === 'SQLite format 3');

test('لا يعمل شيء قبل الدخول، وأول تشغيل يطلب إنشاء حساب', () => {
  const dir = tmp(), a = open(dir);
  assert.deepEqual(a.authStatus(), { mode: 'setup' });
  for (const k of Object.keys(a).filter(k => typeof a[k] === 'function' && !['restoreLatest', 'shutdown', 'authStatus', 'login', 'setupLogin', 'recoverLogin', 'openVault', 'appInfo', 'pinStatus', 'runMonthlyBackup'].includes(k))) assert.throws(() => a[k](), /سجّل الدخول/, k);
  assert.deepEqual(a.appInfo(), { locked: true });
  assert.throws(() => a.setupLogin({ name: 'ع', password: 'x'.repeat(8) }), /اسم المستخدم/); assert.throws(() => a.setupLogin({ name: 'علي', password: 'short' }), /8 أحرف/);
  assert.equal(a.setupLogin(ALI).recovery.length, 24); a.saveEmployee({ full_name: 'موظف', group: 'morning' });
  assert.throws(() => a.setupLogin(SARA), /موجود/);
  a.shutdown();
  assert.deepEqual(plainFiles(dir), []); assert.deepEqual(plainFiles(path.join(dir, 'backups')), []);
});

test('بعد إعادة التشغيل: الاسم محفوظ، ومستخدم آخر يدخل باسمه، والسجل باسم الداخل', () => {
  const dir = tmp(); let a = open(dir); a.setupLogin(ALI); a.addUser(SARA); a.addUser({ name: 'عمر', password: 'omar-pass-1', role: 'editor' }); a.shutdown();
  a = open(dir); assert.deepEqual(a.authStatus(), { mode: 'login', last: 'علي' });
  assert.throws(() => a.login('علي', 'wrong-pass'), /غير صحيحة/); assert.throws(() => a.login('غريب', 'ali-pass-1'), /غير صحيحة/);
  assert.equal(a.login('عمر', 'omar-pass-1').role, 'editor'); a.saveEmployee({ full_name: 'أضافه عمر', group: 'morning' });
  assert.equal(a.auditView({ q: 'أضافه عمر' }).rows[0].user, 'عمر');
  a.lock(); assert.throws(() => a.listEmployees({}), /سجّل الدخول/); assert.equal(a.authStatus().last, 'عمر');
  a.login('سارة', SARA.password); assert.equal(a.listEmployees({}).length, 1); assert.throws(() => a.saveEmployee({ full_name: 'x', group: 'morning' }), /مشاهدة فقط/); assert.throws(() => a.listUsers(), /مشاهدة فقط/);
  a.shutdown(); a = open(dir); assert.equal(a.authStatus().last, 'سارة'); a.shutdown();
});

test('إدارة الحسابات: تغيير الاسم وكلمة السر والحذف والاسترداد', () => {
  const dir = tmp(); let a = open(dir); const { recovery } = a.setupLogin(ALI); a.addUser(SARA);
  assert.throws(() => a.addUser({ ...SARA, name: ' سارة ' }), /موجود/); assert.throws(() => a.removeUser('علي'), /حسابك/); assert.throws(() => a.addUser({ name: 'زيد', password: 'zaid-pass-1', role: 'admin' }), /الصلاحية/);
  assert.throws(() => a.updateMe({ name: 'علي حسن', current: 'bad-pass-1' }), /غير صحيحة/);
  a.updateMe({ name: 'علي حسن', password: 'ali-new-22', current: ALI.password }); a.resetUserPassword('سارة', 'sara-new-22'); a.shutdown();
  a = open(dir); assert.throws(() => a.login('علي', ALI.password)); assert.throws(() => a.login('سارة', SARA.password)); a.login('سارة', 'sara-new-22'); a.lock(); a.login('علي حسن', 'ali-new-22');
  a.removeUser('سارة'); a.shutdown();
  a = open(dir); assert.throws(() => a.login('سارة', 'sara-new-22'), /غير صحيحة/);
  assert.throws(() => a.recoverLogin('AAAA-AAAA-AAAA-AAAA-AAAA', 'علي حسن', 'after-rec-1'), /رمز الاسترداد/); assert.throws(() => a.recoverLogin(recovery, 'خطأ', 'after-rec-1'), /الأسماء: علي حسن/);
  a.recoverLogin(recovery.toLowerCase().replace(/-/g, ' '), 'علي حسن', 'after-rec-1'); const next = a.newRecovery('after-rec-1'); a.shutdown();
  a = open(dir); assert.throws(() => a.recoverLogin(recovery, 'علي حسن', 'after-rec-2')); a.recoverLogin(next, 'علي حسن', 'after-rec-2'); a.shutdown();
});

test('الترقية: PIN القديم لا يُطلب ويُحذف، والنسخ المكشوفة تُشفَّر ولا يضيع محتواها', () => {
  const dir = tmp(); let a = old(dir); a.saveEmployee({ full_name: 'من قبل', group: 'morning' }); a.setPin('1234'); a.setViewerPin('2222', '1234'); const name = a.backupNow(); a.shutdown();
  assert.ok(plainFiles(path.join(dir, 'backups')).length >= 2);
  a = open(dir); assert.deepEqual(a.authStatus(), { mode: 'setup' });
  a.setupLogin(ALI); assert.equal(a._internal.db.get("SELECT COUNT(*) n FROM settings WHERE key IN ('pin','viewer_pin')").n, 0); assert.equal(a.listEmployees({}).length, 1);
  assert.deepEqual(plainFiles(path.join(dir, 'backups')), []); assert.ok(files(path.join(dir, 'backups')).includes(name + '.enc'));
  a.saveEmployee({ full_name: 'بعد', group: 'morning' }); a.restoreBackup(name + '.enc'); assert.equal(a.listEmployees({}).length, 1); assert.ok(a.checkLastBackup().employees >= 1); a.shutdown();
  a = open(dir); a.login('علي', ALI.password); assert.equal(a.listEmployees({}).length, 1); a.shutdown();
});

test('الترقية من ملف بكلمة سر قديمة: تُطلب مرة، ولا تفتح الملف بعدها', () => {
  const dir = tmp(); let a = old(dir); a.saveEmployee({ full_name: 'قديم', group: 'morning' }); a.setDbPassword('old-pass-99'); a.shutdown();
  a = open(dir); assert.equal(a.authStatus().mode, 'old-password'); assert.throws(() => a.openVault('bad-pass-99'), /غير صحيحة/); a.openVault('old-pass-99'); assert.equal(a.authStatus().mode, 'setup'); assert.throws(() => a.listEmployees({}), /سجّل/); a.setupLogin(ALI); a.shutdown();
  assert.throws(() => C.decryptFile(path.join(dir, 'hr.db.enc'), null, { password: 'old-pass-99' })); C.decryptFile(path.join(dir, 'hr.db.enc'), null, { password: ALI.password });
});

test('نسخة تُستعاد على حاسبة أخرى بكلمة سر مستخدمها، ويبقى مستخدمو هذه الحاسبة', () => {
  const d1 = tmp(), d2 = tmp(), a = open(d1); a.setupLogin(ALI); a.saveEmployee({ full_name: 'منقول', group: 'morning' }); const f = path.join(d1, 'backups', a.backupNow()); a.shutdown();
  let b = open(d2); b.setupLogin({ name: 'مدير', password: 'other-pass-1' });
  assert.throws(() => b.restoreFromPath(f), /كلمة السر/); assert.throws(() => b.restoreFromPath(f, 'bad-pass-1'), /غير صحيحة/); b.restoreFromPath(f, ALI.password); assert.equal(b.listEmployees({})[0].full_name, 'منقول'); b.shutdown();
  b = open(d2); assert.throws(() => b.login('علي', ALI.password)); b.login('مدير', 'other-pass-1'); assert.equal(b.listEmployees({}).length, 1); b.shutdown();
});

test('بيانات مضمّنة: مشفّرة بمستخدميها أو بكلمة سر، وتُعرض فروقها بعد كلمة السر', () => {
  const d = tmp(), a = open(d); a.setupLogin(ALI); a.saveEmployee({ full_name: 'مضمّن', group: 'morning', section: 'gate' }); a.shutdown();
  const initialDir = path.join(tmp(), 'initial'); assert.deepEqual(prepareData(path.join(d, 'hr.db.enc'), initialDir), { encrypted: true });
  const b = open(tmp(), { initialDir }); assert.deepEqual(b.authStatus(), { mode: 'login', last: null }); b.login('علي', ALI.password); assert.equal(b.listEmployees({}).length, 1); assert.equal(b.getBundledUpdate(), null); b.shutdown();
  const d3 = tmp(); let c = open(d3); c.setupLogin(ALI); c.shutdown(); c = open(d3, { initialDir }); c.login('علي', ALI.password); assert.deepEqual(c.getBundledUpdate(), { encrypted: true });
  assert.throws(() => c.unlockBundledUpdate('bad-pass-1'), /غير صحيحة/); c.unlockBundledUpdate(ALI.password); assert.deepEqual(c.getBundledUpdate().added, ['مضمّن']); c.applyBundledUpdate(); assert.equal(c.listEmployees({}).length, 1); c.shutdown();
});

test('انقطاع أثناء العمل: كلمة السر مطلوبة ولا يضيع آخر حفظ، وتغيير الملف من الخارج لا يعطي صلاحية', () => {
  const dir = tmp(); let a = open(dir); a.setupLogin(ALI); a.addUser(SARA); a.saveEmployee({ full_name: 'قبل الانقطاع', group: 'morning' }); a._internal.db.close();
  a = open(dir); assert.equal(a.authStatus().mode, 'login'); assert.throws(() => a.listEmployees({})); a.login('علي', ALI.password); assert.equal(a.listEmployees({}).length, 1); a.shutdown();
  const f = path.join(dir, 'hr.db.enc'), raw = fs.readFileSync(f), size = raw.readUInt32LE(6), text = raw.subarray(10, 10 + size).toString();
  const forged = Buffer.from(text.replace('"viewer"', '"editor"')), len = Buffer.alloc(4); len.writeUInt32LE(forged.length); fs.writeFileSync(f, Buffer.concat([raw.subarray(0, 6), len, forged, raw.subarray(10 + size)]));
  a = open(dir); assert.equal(a.login('سارة', SARA.password).role, 'viewer'); a.shutdown();
  assert.ok(!JSON.stringify((a = open(dir), a.login('علي', ALI.password), a.exportData())).includes('login_users')); a.shutdown();
});

test('انتظار المحاولات لا يتأثر بساعة الحاسبة ولا بإعادة التشغيل', () => {
  const dir = tmp(); let t = 0; class UserError extends Error {}
  const make = () => createAccounts({ dataDir: dir, UserError, now: () => t }); let a = make(); const bad = () => a.attempt(() => a.wrong('خطأ'));
  for (let i = 0; i < 5; i++) assert.throws(bad, /خطأ/);
  assert.throws(() => a.attempt(() => 1), /انتظر 30/);
  const real = Date.now; Date.now = () => real() + 1e10; try { assert.throws(() => a.attempt(() => 1), /انتظر 30/); } finally { Date.now = real; }
  t = 20000; a = make(); assert.throws(() => a.attempt(() => 1), /انتظر 30/); t = 51000; assert.equal(a.attempt(() => 1), 1); a = make(); assert.equal(a.attempt(() => 1), 1);
});

test('الواجهة لا تصل إلى أي دالة تتجاوز الدخول، والبناء محصّن', () => {
  const main = fs.readFileSync(path.join(__dirname, '../src/main/main.js'), 'utf8'), allowed = /ALLOWED = new Set\(\[([\s\S]*?)\]\)/.exec(main)[1];
  for (const k of ['setPin', 'removePin', 'unlock', 'setDbPassword', 'setUserName', 'setViewerPin']) assert.ok(!allowed.includes(`'${k}'`), k);
  assert.match(main, /requireLogin: !SELF_TEST/); const f = require('../package.json').build.electronFuses; assert.equal(f.runAsNode, false); assert.equal(f.enableEmbeddedAsarIntegrityValidation, true);
});

test('فشل نسخة الإغلاق يُنبَّه عنه والملف مشفّر، ولا تنبيه بعد إغلاق سليم', () => {
  const dir = tmp(); let a = open(dir); a.setupLogin(ALI); a.shutdown(); const late = () => a.getCapacity().messages.some(m => /آخر إغلاق/.test(m.text));
  a = open(dir); a.login('علي', ALI.password); assert.equal(late(), false); a.shutdown();
  const t = Date.now() / 1000 + 3600; fs.utimesSync(path.join(dir, 'hr.db.enc'), t, t); a = open(dir); a.login('علي', ALI.password); assert.equal(late(), true); a.shutdown();
});
test('المشاهد يغيّر كلمة سره بالحالية، ولا يغيّر اسمه', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hr-me-')), a = createApi({ dataDir: dir, seedDir: path.join(__dirname, '..', 'seed'), requireLogin: true });
  a.setupLogin(ALI); a.addUser(SARA); a.lock(); a.login(SARA.name, SARA.password);
  assert.throws(() => a.updateMe({ name: 'سارة', password: 'new-pass-22', current: 'غلط' }), /غير صحيحة/);
  assert.equal(a.updateMe({ name: 'علي الثاني', password: 'new-pass-22', current: SARA.password }).name, 'سارة');
  assert.equal(a.appInfo().role, 'viewer'); a.lock();
  assert.throws(() => a.login(SARA.name, SARA.password), /غير صحيحة/); a.login(SARA.name, 'new-pass-22'); assert.equal(a.appInfo().role, 'viewer');
  a.shutdown(); fs.rmSync(dir, { recursive: true, force: true });
});
