'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { newApi, sampleEmp, ROOT } = require('./helpers');
const { createApi } = require('../src/data/api');
const { MIGRATIONS } = require('../src/data/migrations');
const { todayISO, addDays } = require('../src/domain/dates');

const add = (api, o = {}) => api.saveEmployee(sampleEmp(o));
const shiftPair = api => {
  const a = add(api, { full_name: 'أول', group: 'shift' }), b = add(api, { full_name: 'ثان', group: 'shift' });
  api.setWajbaDate(1, '2026-11-01', ''); api.setWajbaDate(2, '2026-11-02', ''); // '' = يشمل الماضي، فوق التاريخ الافتراضي
  api.assignWajba(a, 1); api.assignWajba(b, 2);
  return { a, b };
};
const cells = (api, id, from = '2026-11-01', to = '2026-11-30') => api.buildForm({ group: 'shift', from, to }).rows.find(r => r.id === id)?.cells;

test('تغيير أول دوام للوجبة لا يغيّر ما قبل تاريخ السريان', () => {
  const { api } = newApi(), { a } = shiftPair(api);
  const before = cells(api, a);
  api.setWajbaDate(1, '2026-11-03', '2026-11-16');
  const after = cells(api, a);
  assert.deepEqual(after.slice(0, 15), before.slice(0, 15));
  assert.notDeepEqual(after.slice(15), before.slice(15));
  api.setWajbaDate(1, '2026-11-04', ''); // تصحيح يشمل الماضي
  assert.equal(cells(api, a)[3], 'X');
  assert.equal(cells(api, a)[0], 'س');
});

test('تاريخ أول دوام الخاص بالموظف يسري من تاريخه', () => {
  const { api } = newApi(), { a } = shiftPair(api);
  const before = cells(api, a);
  api.saveEmployee({ id: a, first_x_date: '2026-11-02', first_x_effective: '2026-11-20' });
  assert.deepEqual(cells(api, a).slice(0, 19), before.slice(0, 19));
  assert.equal(cells(api, a)[21], 'X');
});

test('الإخفاء يسري من تاريخه، وخيار الكل يحذف من كل الاستمارات', () => {
  const { api } = newApi(), { a } = shiftPair(api);
  api.setHidden(a, true, undefined, '2026-11-10');
  const c = cells(api, a);
  assert.equal(c[0], 'X'); assert.ok(c.slice(9).every(x => x === '—'));
  assert.equal(cells(api, a, '2026-12-01', '2026-12-31'), undefined);
  api.setHidden(a, false); assert.ok(cells(api, a, '2026-12-01', '2026-12-31'));
  api.setHidden(a, true, undefined, null);
  assert.equal(cells(api, a), undefined);
});

test('تحقق الإجازة: قبل التعيين، بعد انتهاء الخدمة، والطويلة', () => {
  const { api } = newApi();
  const a = add(api, { hire_date: '2020-01-01' }), r = add(api, { full_name: 'متقاعد', status: 'retired', status_end_date: '2025-01-01' });
  const leave = (id, from, to, extra) => api.saveLeave({ employee_id: id, type: 'annual', from_date: from, to_date: to, ...extra });
  assert.throws(() => leave(a, '2019-12-30', '2020-01-05'), /قبل تاريخ التعيين/);
  assert.throws(() => leave(r, '2025-01-01', '2025-01-02'), /انتهاء خدمة/);
  assert.throws(() => leave(a, '2026-01-01', '2026-06-01'), /تحتاج تأكيداً/);
  assert.ok(leave(a, '2026-01-01', '2026-06-01', { allow_long: true }));
});

test('كتاب شكر مكرر يُرفض إلا بتأكيد', () => {
  const { api } = newApi(), id = add(api);
  const l = { number: '7', date: '2026-05-01', issuer: 'x', months: 1, target: { mode: 'selected', ids: [id] } };
  assert.equal(api.previewLetter(l).duplicate, false);
  api.addLetter(l);
  assert.equal(api.previewLetter(l).duplicate, true);
  assert.throws(() => api.addLetter(l), /بالرقم والتاريخ والجهة/);
  assert.ok(api.addLetter({ ...l, allow_duplicate: true }));
});

test('مركز التنبيهات: مدد غير محددة، وجبة ناقصة، علاوة قريبة', () => {
  const { api } = newApi(); api.saveDuration({ grade: 5, months: null });
  add(api, { grade: 5, last_promotion_date: '2015-01-01', increment_enabled: true, last_increment_date: addDays(todayISO(), -360) });
  add(api, { full_name: 'مناوب', group: 'shift' });
  const a = api.getAlerts();
  assert.equal(a.noDuration, 1); assert.equal(a.noWajba.length, 1); assert.equal(a.increments.length, 1);
  assert.match(a.backup, /لم يُحدَّد/);
});

test('إكمال البيانات جماعياً: الكل أو لا شيء، والسبب للحقول الحساسة', () => {
  const { api } = newApi(), a = add(api, { full_name: 'أ' }), b = add(api, { full_name: 'ب', last_promotion_date: '2020-01-01' });
  assert.throws(() => api.bulkUpdateEmployees([{ id: a, hire_date: '2010-01-01' }, { id: b, last_promotion_date: '2021-01-01' }]), /ب: .*سبباً/);
  assert.equal(api.getEmployee(a).hire_date, null);
  api.bulkUpdateEmployees([{ id: a, hire_date: '2010-01-01', rank: '3' }, { id: b, last_promotion_date: '2021-01-01' }], 'تدقيق');
  assert.equal(api.getEmployee(a).rank, 3);
  assert.equal(api.getEmployee(b).last_promotion_date, '2021-01-01');
});

test('الإجازة الجماعية تتخطى المتعذر وتقبل التراجع', () => {
  const { api } = newApi(), a = add(api, { full_name: 'أ' }), b = add(api, { full_name: 'ب', hire_date: '2027-01-01' });
  const r = api.saveLeaveMany({ ids: [a, b], type: 'annual', from_date: '2026-11-01', to_date: '2026-11-03' });
  assert.equal(r.saved.length, 1); assert.equal(r.skipped[0].name, 'ب');
  api.cancelLeaves(r.saved);
  assert.equal(api.getRosterData().leaves.length, 0);
});

test('تبديل المناوبة: يظهر في الاستمارة ويُلغى، ويرفض غير الصحيح', () => {
  const { api } = newApi(), { a, b } = shiftPair(api);
  assert.throws(() => api.saveSwap({ a_id: a, b_id: b, day_a: '2026-11-02' }), /ليس له دوام/);
  const id = api.saveSwap({ a_id: a, b_id: b, day_a: '2026-11-05', day_b: '2026-11-06' });
  assert.equal(cells(api, a)[4], 'س'); assert.equal(cells(api, b)[4], 'X');
  assert.equal(cells(api, a)[5], 'X'); assert.equal(cells(api, b)[5], 'س');
  assert.throws(() => api.saveSwap({ a_id: a, b_id: b, day_a: '2026-11-05' }), /ليس له دوام/);
  assert.throws(() => api.saveLeave({ employee_id: b, type: 'sick', from_date: '2026-11-05', to_date: '2026-11-05' }), /ألغِ التبديل/);
  api.cancelSwap(id);
  assert.equal(cells(api, a)[4], 'X'); assert.equal(cells(api, b)[4], 'س');
});

test('التقارير: أيام تُقص على الشهر، وPDF مهرَّب', () => {
  const { api } = newApi(), a = add(api, { full_name: '<b>س</b>' });
  api.saveLeave({ employee_id: a, type: 'sick', from_date: '2026-10-30', to_date: '2026-11-02' });
  const r = api.getReport('leaves', '2026-11');
  assert.equal(r.sections[0].rows[0][3], 2);
  assert.ok(!api.reportHtml('leaves', '2026-11').includes('<b>'));
  assert.equal(api.getReport('stats').sections.length, 5);
});

test('المرفقات: معطّلة افتراضياً، تحقق النوع، ولا تدخل JSON', () => {
  const { api } = newApi(), id = add(api), pdf = Buffer.from('%PDF-1.4 test %%EOF');
  assert.equal(api.getAttachmentsEnabled(), false);
  assert.throws(() => api.addAttachment(id, 'a.pdf', pdf), /غير مفعّلة/);
  api.setAttachmentsEnabled(true);
  assert.throws(() => api.addAttachment(id, 'a.pdf', Buffer.from('MZ....')), /الأنواع المقبولة/);
  assert.throws(() => api.addAttachment(id, 'a.pdf', Buffer.concat([pdf, Buffer.alloc(5 * 1024 * 1024)])), /5MB/);
  const att = api.addAttachment(id, 'أمر إداري.pdf', pdf);
  assert.equal(api.listAttachments(id)[0].title, 'أمر إداري');
  assert.deepEqual(api.getAttachmentFile(att).data, pdf);
  assert.equal(api.exportData().tables.employee_attachments, undefined);
  api.deleteAttachment(att);
  assert.equal(api.listAttachments(id).length, 0);
});

test('ترقية قاعدة v11 فيها بيانات إلى v12 بلا فقد', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hr-up-'));
  const last = MIGRATIONS.pop();
  let id;
  try {
    const old = createApi({ dataDir: dir, seedDir: path.join(ROOT, 'seed') });
    // الإصدار القديم: لا أعمدة جديدة
    old._internal.db.run("INSERT INTO employees(full_name,name_norm,custom,review_notes,created_at,updated_at,is_hidden) VALUES ('قديم','قديم','{}','[]','t','t',1)");
    id = 1; old._internal.db.close();
  } finally { MIGRATIONS.push(last); }
  const api = createApi({ dataDir: dir, seedDir: path.join(ROOT, 'seed') });
  assert.equal(api.appInfo().schemaVersion, 24);
  assert.equal(api.getEmployee(id).hidden_from, null);
  assert.ok(api.backups().some(b => b.kind === 'pre-migrate'));
  api.shutdown();
});
