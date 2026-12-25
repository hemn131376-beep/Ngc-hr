'use strict';
process.env.HR_DB_DRIVER = process.env.HR_DB_DRIVER || 'node:sqlite';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { createApi } = require('../src/data/api');
const { waNumber, name3 } = require('../src/domain/wa');
const FIX = path.join(__dirname, 'fixtures/employees.docx');
function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hr-wa-'));
  const api = createApi({ dataDir: dir, seedDir: path.join(__dirname, '..', 'seed') });
  const plan = api.importPreviewFile(FIX); api.importCommit(plan.token);
  return { api, dir };
}

test('1 رقم واتساب الدولي من صيغ مختلفة', () => {
  for (const p of ['07701234567', '+964 770 123 4567', '00964-770-123-4567', '7701234567', '(0770) 123 4567']) assert.equal(waNumber(p), '9647701234567', p);
  assert.equal(waNumber('+14155550123'), '14155550123');
  for (const p of ['', null, '123', 'abc', '0770']) assert.equal(waNumber(p), null, String(p));
  assert.equal(name3('احمد   علي عبدالله سمين'), 'احمد علي عبدالله');
});

test('2 حقل الهاتف: يُحفظ ويُرفض غير الصالح ويُدقَّق', () => {
  const { api, dir } = setup();
  const id = api.listEmployees({})[0].id;
  api.saveEmployee({ id, phone: '0770 123 4567' });
  assert.equal(api.getEmployee(id).phone, '07701234567');
  assert.throws(() => api.saveEmployee({ id, phone: '12ab' }), /رقم الهاتف/);
  api.saveEmployee({ id, phone: '' });
  assert.equal(api.getEmployee(id).phone, null);
  api.shutdown(); fs.rmSync(dir, { recursive: true, force: true });
});

test('3 قالب الدورة يجلب التاريخ من البرنامج، وبقية القوالب وتوفرها', () => {
  const { api, dir } = setup();
  const e = api.listEmployees({})[0];
  api.saveEmployee({ id: e.id, phone: '07701234567' });
  const today = '2026-12-22';
  // بلا دورة: القالب غير متاح وتُعاد رسالة سبب، والرسالة الحرة متاحة
  let r = api.getWaMessage(e.id, 'course', { today });
  assert.equal(r.text, ''); assert.match(r.missing, /دورة/);
  assert.equal(r.templates.find(t => t.id === 'free').available, true);
  assert.equal(r.wa, '9647701234567');
  // دورة قادمة: تاريخ واحد، ثم فترة
  const l1 = api.saveLeave({ employee_id: e.id, type: 'course', from_date: '2026-12-25', to_date: '2026-12-25' });
  r = api.getWaMessage(e.id, 'course', { today });
  const n3 = name3(e.full_name);
  assert.equal(r.text, `مرحباً ${n3}،\nعندك دورة في تاريخ 25/12/2026.\nشعبة المراقبة الالكترونية`);
  assert.equal(r.missing, null);
  api.cancelLeave(l1);
  api.saveLeave({ employee_id: e.id, type: 'course', from_date: '2026-12-28', to_date: '2026-12-31' });
  assert.match(api.getWaMessage(e.id, 'course', { today }).text, /في الفترة من 28\/12\/2026 إلى 31\/12\/2026/);
  // دورة منتهية لا تُعتمد
  assert.equal(api.getWaMessage(e.id, 'course', { today: '2027-02-01' }).text, '');
  // الاختيار الافتراضي = أول قالب متاح، وإجازة غير الدورة لقالب «إجازة»
  assert.equal(api.getWaMessage(e.id, null, { today }).template, 'course');
  api.saveLeave({ employee_id: e.id, type: 'annual', from_date: '2027-01-05', to_date: '2027-01-07' });
  assert.match(api.getWaMessage(e.id, 'leave', { today }).text, /إجازتك \(اعتيادية\) في الفترة من 05\/01\/2027 إلى 07\/01\/2027/);
  // بلا رقم: wa = null
  api.saveEmployee({ id: e.id, phone: '' });
  assert.equal(api.getWaMessage(e.id, 'free', { today }).wa, null);
  // تسجيل فتح واتساب في التدقيق
  api.logWaOpen(e.id, 'course');
  assert.ok(api.listAudit({}).some(x => x.action === 'whatsapp' && x.entity_id === String(e.id)));
  api.shutdown(); fs.rmSync(dir, { recursive: true, force: true });
});
