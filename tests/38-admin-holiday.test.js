'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
require('./helpers');
const { createApi } = require('../src/data/api'), { todayISO, addDays, oldMonth } = require('../src/domain/dates');

test('مضى أكثر من 15 يوماً على نهاية الشهر: الحد بالضبط', () => {
  assert.equal(oldMonth('2026-11-03', '2026-12-15'), false); assert.equal(oldMonth('2026-11-03', '2026-12-16'), true);
  assert.equal(oldMonth('2026-12-31', '2027-01-15'), false); assert.equal(oldMonth('2026-12-01', '2027-01-16'), true); assert.equal(oldMonth('2026-12-01', '2026-12-31'), false);
});
test('عطلة على شهر قديم: كلمة سر الأدمن إضافةً وإلغاءً، ولو كان الداخل غيره', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hr-38-')), a = createApi({ requireLogin: true, dataDir: dir, seedDir: path.join(__dirname, '../seed'), initialDir: null, logError() {} });
  a.setupLogin({ name: 'علي', password: 'ali-pass-1' }); a.addUser({ name: 'سارة', password: 'sara-pass-1', role: 'editor' }); a.lock(); a.login('سارة', 'sara-pass-1');
  const old = { from_date: addDays(todayISO(), -80), reason: 'عيد', confirm_past: true };
  assert.throws(() => a.saveHoliday(old), /كلمة سر الأدمن \(علي\)/);
  for (const admin_password of ['sara-pass-1', 'x']) assert.throws(() => a.saveHoliday({ ...old, admin_password }), /الأدمن غير صحيحة/);
  assert.throws(() => a.saveHoliday({ ...old, confirm_past: false, admin_password: 'ali-pass-1' }), /تأكيداً/);
  assert.equal(a.getRosterData().holidays.length, 0);
  const id = a.saveHoliday({ ...old, admin_password: 'ali-pass-1' });
  assert.throws(() => a.cancelHoliday(id, null, { confirm_past: true }), /الأدمن/); a.cancelHoliday(id, null, { confirm_past: true, admin_password: 'ali-pass-1' });
  const log = a.listAudit({}); const text = JSON.stringify(log); assert.ok(!text.includes('ali-pass-1')); assert.match(text, /approved_by/);
  a.saveHoliday({ from_date: todayISO() }); // الشهر الجاري بلا سؤال
  for (const f of [() => a.removeUser('علي'), () => a.resetUserPassword('علي', 'new-pass-1'), () => a.addUser({ name: 'ثالث', password: 'third-pass', role: 'viewer' }), () => a.newRecovery('sara-pass-1')]) assert.throws(f, /للأدمن فقط/);
  assert.deepEqual([a.appInfo().admin, a.listUsers().filter(u => u.admin).map(u => u.name)], ['علي', ['علي']]);
  a.lock(); a.login('علي', 'ali-pass-1'); a.updateMe({ name: 'علي ع', password: 'ali-pass-2', current: 'ali-pass-1' }); a.saveHoliday({ ...old, admin_password: 'ali-pass-2' }); assert.equal(a.appInfo().admin, 'علي ع');
  a.shutdown();
});
