'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { newApi, sampleEmp } = require('./helpers');

const sqlite = f => fs.readFileSync(f).subarray(0, 15).toString() === 'SQLite format 3';

test('بند 1: النسخ التلقائية تُشفَّر عند التفعيل وتُستعاد بكلمة السر', () => {
  const { api, dir } = newApi();
  const ext = fs.mkdtempSync(path.join(os.tmpdir(), 'hr-ext-'));
  const id = api.saveEmployee(sampleEmp());
  assert.throws(() => api.setBackupPassword('123'), /6/);
  api.setBackupPassword('secret123');
  api.setExternalBackupDir(ext);
  const external = fs.readdirSync(ext);
  assert.ok(external.length >= 2 && external.every(f => f.endsWith('.db.enc') && !sqlite(path.join(ext, f))));
  assert.throws(() => api.setBackupPassword('', 'wrong'), /غير صحيحة/);
  assert.ok(!JSON.stringify(api.exportData()).includes('backup_key","value'));
  const name = api.backupNow();
  assert.ok(name.endsWith('.db.enc'));
  api.saveEmployee({ id, full_name: 'اسم متغير' });
  assert.throws(() => api.restoreBackup(name, 'bad-pass'), /كلمة السر/);
  api.restoreBackup(name, 'secret123');
  assert.strictEqual(api.getEmployee(id).full_name, 'موظف تجريبي');
  assert.ok(api.getBackupEncryption().enabled);
  api.shutdown();
  const backups = path.join(dir, 'backups');
  assert.ok(fs.readdirSync(backups).every(f => f.endsWith('.enc') && !sqlite(path.join(backups, f))));
  assert.ok(!fs.readdirSync(dir).some(f => f.includes('tmp')));
  fs.rmSync(ext, { recursive: true, force: true });
});

test('بند 3: تعديل المدة خارج الحد مرفوض، والقيمة القديمة لا تجعل الموظف مستحقاً', () => {
  const { api } = newApi();
  assert.throws(() => api.saveEmployee(sampleEmp({ manual_months_adjust: -100000, manual_adjust_reason: 'س' })), /خارج الحد/);
  assert.ok(api.saveEmployee(sampleEmp({ manual_months_adjust: -600, manual_adjust_reason: 'س' })));
  const P = require('../src/domain/promotion');
  const r = P.evaluatePromotion({ employee: { status: 'active', employment_type: 'permanent', grade: 5, last_promotion_date: '2022-01-15', manual_months_adjust: -100000 },
    durations: [{ grade: 5, track_id: null, months: 48 }], waiver: {}, today: '2026-12-22' });
  assert.strictEqual(r.state, 'waiting');
});

test('بند 9: لا يُقبل تغيير يُبطل تبديلاً قائماً', () => {
  const { api } = newApi();
  const a = api.saveEmployee(sampleEmp({ full_name: 'أحمد', group: 'shift' })), b = api.saveEmployee(sampleEmp({ full_name: 'كريم', group: 'shift' }));
  api.setWajbaDate(1, '2026-12-01', ''); api.setWajbaDate(2, '2026-12-02', '');
  api.assignWajba(a, 1); api.assignWajba(b, 2);
  const swap = api.saveSwap({ a_id: a, b_id: b, day_a: '2026-12-05' });
  assert.throws(() => api.setWajbaDate(1, '2026-12-03', ''), /تبديل/);
  assert.throws(() => api.assignWajba(a, 3, '2026-12-04'), /تبديل/);
  assert.throws(() => api.changeGroup(b, 'morning', '2026-12-04'), /تبديل/);
  assert.throws(() => api.saveEmployee({ id: a, first_x_date: '2026-12-02', first_x_effective: '' }), /تبديل/);
  assert.strictEqual(api.getRosterData().wajbas[0].first_x_date, '2026-12-01');
  api.changeGroup(b, 'morning', '2026-12-10'); // بعد يوم التبديل: مسموح
  api.cancelSwap(swap);
  api.setWajbaDate(1, '2026-12-03', '');
});

test('بند 10: تقييمات سنة سابقة تبقى لمن تقاعد بعدها', () => {
  const { api } = newApi();
  const id = api.saveEmployee(sampleEmp({ full_name: 'متقاعد لاحقاً' }));
  api.saveEvaluations({ kind: 'annual', period: '2025', items: [{ employee_id: id, grade: 'جيد' }] });
  api.saveEmployee({ id, status: 'retired', status_end_date: '2026-06-01' });
  assert.ok(api.evalHtml({ year: 2025 }).includes('متقاعد لاحقاً'));
  assert.ok(!api.evalHtml({ year: 2026 }).includes('متقاعد لاحقاً'));
});
