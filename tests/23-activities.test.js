'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { newApi, ROOT, sampleEmp } = require('./helpers');
const { todayISO, addDays } = require('../src/domain/dates');
const T = todayISO();
function ready() {
  const { api, dir } = newApi();
  const ids = ['أحمد', 'كريم', 'سعد'].map(full_name => api.saveEmployee(sampleEmp({ full_name })));
  return { api, dir, ids, reason: api.saveActivityReason({ name: 'مبادرة في العمل' }) };
}
const give = (x, points, more = {}) => x.api.saveActivityPoints({ date: T, reason_id: x.reason, items: points.map((p, i) => ({ employee_id: x.ids[i], points: p })), ...more });

test('الظهور: ظاهر افتراضياً، والإخفاء يرفض العمل ولا يحذف، ويبقى بعد إعادة التشغيل', () => {
  const { api } = newApi();
  assert.equal(api.getActivitiesEnabled(), true); assert.deepEqual(api.listActivityReasons(), []);
  api.setActivitiesEnabled(false);
  for (const k of ['listActivityReasons', 'saveActivityReason', 'getActivitySheet', 'saveActivityPoints', 'listActivities', 'activitySummary', 'cancelActivity', 'cancelActivityBatch', 'activityRepeats']) assert.throws(() => api[k]({}), /مخفي/, k);
  assert.throws(() => api.reportHtml('activities', {}), /مخفي/);
  const x = ready(); give(x, [3]); x.api.setActivitiesEnabled(false); x.api.shutdown();
  const again = require('../src/data/api').createApi({ dataDir: x.dir, seedDir: path.join(ROOT, 'seed') });
  assert.equal(again.getActivitiesEnabled(), false);
  again.setActivitiesEnabled(true); assert.equal(again.listActivities({}).total, 1); again.shutdown();
});
test('الدفعة: نقاط مختلفة، الكل أو لا شيء، وتراجع', () => {
  const x = ready(), r = give(x, [5, 3, 1]);
  assert.equal(r.count, 3);
  assert.deepEqual(x.api.getActivitySheet(T).map(e => e.total).sort(), [1, 3, 5]);
  assert.throws(() => give(x, [5, 9], { allow_repeat: true }), /كريم: النقاط من 1 إلى 5/);
  assert.equal(x.api.listActivities({}).total, 3);
  x.api.cancelActivityBatch(r.batch, 'تراجع');
  assert.equal(x.api.listActivities({}).total, 0); assert.deepEqual([x.api.listActivities({ cancelled: true }).sum, x.api.listActivities({ cancelled: true }).total], [0, 3]);
  assert.throws(() => x.api.cancelActivityBatch(r.batch, 'تراجع'), /ملغاة/);
});
test('النقاط: 1–5 صحيحة في api وفي القاعدة', () => {
  const x = ready();
  for (const p of [0, 6, -1, 2.5, '3', null, undefined, NaN]) assert.throws(() => give(x, [p]), /من 1 إلى 5/, String(p));
  const db = x.api._internal.db;
  for (const p of [0, 6, 2.5, 'x']) assert.throws(() => db.run("INSERT INTO activity_points(batch_id,employee_id,points,date,reason_id,reason_text,created_at) VALUES (1,?,?,'2026-01-01',?,'x','x')", x.ids[0], p, x.reason), /CHECK/);
});
test('التحقق: تاريخ قادم، قبل التعيين، بعد الخدمة، مخفي، مكرر', () => {
  const x = ready(), { api } = x;
  assert.throws(() => give(x, [3], { date: addDays(T, 1) }), /قادم/);
  assert.throws(() => give(x, [3], { date: 'x' }), /غير صالح/);
  assert.throws(() => give(x, []), /لم تُعطَ/);
  assert.throws(() => give(x, [3], { reason_id: null }), /اختر السبب/);
  assert.throws(() => api.saveActivityPoints({ date: T, reason_id: x.reason, items: [{ employee_id: x.ids[0], points: 1 }, { employee_id: x.ids[0], points: 2 }] }), /مكرر/);
  api.saveEmployee({ id: x.ids[0], hire_date: addDays(T, -10) });
  assert.throws(() => give(x, [3], { date: addDays(T, -11) }), /أحمد: التاريخ قبل تعيينه/);
  api.saveEmployee({ id: x.ids[0], status: 'retired', status_end_date: addDays(T, -5) });
  assert.throws(() => give(x, [3]), /أحمد: التاريخ بعد انتهاء خدمته/);
  assert.equal(give(x, [3], { date: addDays(T, -5) }).count, 1);
  assert.ok(!api.getActivitySheet(T).some(e => e.id === x.ids[0]));
  api.setHidden(x.ids[1], true, 'س'); assert.throws(() => give(x, [3, 3], { date: addDays(T, -6) }), /كريم: موظف مخفي/);
});
test('التكرار للسبب واليوم نفسيهما يحتاج تأكيداً، ولسبب آخر مسموح', () => {
  const x = ready(); give(x, [2]);
  assert.deepEqual(x.api.activityRepeats({ date: T, reason_id: x.reason, ids: x.ids }), ['أحمد']);
  assert.throws(() => give(x, [2]), /للسبب نفسه/);
  give(x, [2], { allow_repeat: true }); give(x, [4], { reason_id: x.api.saveActivityReason({ name: 'عمل إضافي' }) });
  assert.equal(x.api.activitySummary({})[0].total, 8);
});
test('الأسباب: لا تكرار بعد التطبيع، والتعطيل، والسجل يحفظ النص القديم', () => {
  const x = ready(), { api } = x; give(x, [2]);
  assert.throws(() => api.saveActivityReason({ name: 'مبادره في  العمل' }), /موجود مسبقاً/);
  assert.throws(() => api.saveActivityReason({ name: ' ' }), /مطلوب/);
  api.saveActivityReason({ id: x.reason, name: 'مبادرة مميزة' });
  assert.equal(api.listActivities({}).rows[0].reason_text, 'مبادرة في العمل');
  api.saveActivityReason({ id: x.reason, name: 'مبادرة مميزة', active: false });
  assert.throws(() => give(x, [2]), /معطّل/);
  assert.deepEqual(api.listActivityReasons().map(r => [r.active, r.used]), [[0, 1]]);
});
test('السجل: تصفية وصفحات وإلغاء بسبب إلزامي', () => {
  const x = ready(), { api } = x; give(x, [5, 3]); give(x, [1], { date: addDays(T, -40) });
  assert.equal(api.listActivities({ employee_id: x.ids[0] }).total, 2);
  assert.equal(api.listActivities({ from: addDays(T, -1), to: T }).total, 2);
  assert.equal(api.listActivities({ reason_id: 999 }).total, 0);
  assert.throws(() => api.listActivities({ from: T, to: addDays(T, -1) }), /قبل البداية/);
  const row = api.listActivities({}).rows[0];
  assert.throws(() => api.cancelActivity(row.id, ' '), /سبب الإلغاء مطلوب/);
  api.cancelActivity(row.id, 'خطأ'); assert.equal(api.listActivities({ cancelled: true }).rows.find(r => r.id === row.id).cancel_reason, 'خطأ');
  for (let i = 0; i < 120; i++) give(x, [1], { allow_repeat: true });
  const p = api.listActivities({ page: 2 }); assert.deepEqual([p.pages, p.page, p.rows.length], [2, 2, 22]);
});
test('الملخص وPDF: مرتب، معدل، وتنظيف النص، وأرقام هندية', () => {
  const x = ready(), { api } = x; api.saveEmployee({ id: x.ids[2], full_name: '<b>سعد' });
  give(x, [2, 5, 4]); give(x, [1], { allow_repeat: true });
  assert.deepEqual(api.activitySummary({ from: T, to: T }).map(r => [r.total, r.times, r.average]), [[5, 1, 5], [4, 1, 4], [3, 2, 1.5]]);
  const html = api.reportHtml('activities', { from: T, to: T });
  assert.ok(html.includes('&lt;b&gt;سعد') && !html.includes('<b>سعد') && html.includes('ترتيب الموظفين حسب نقاط النشاطات'));
  api.setDigits('hindi'); assert.ok(api.reportHtml('activities', {}).includes('١٫٥') || api.reportHtml('activities', {}).includes('١.٥'));
});
test('لا أثر على الترقية والتقييم، والسجل عربي، والنسخ والتصدير يشملانها', () => {
  const x = ready(), { api } = x, before = JSON.stringify([api.promotionReport({}), api.getEvalSheet(2026)]);
  give(x, [5, 4]); assert.equal(JSON.stringify([api.promotionReport({}), api.getEvalSheet(2026)]), before);
  const log = api.auditView({ employee_id: x.ids[1] }).rows[0];
  assert.equal(log.section, 'النشاطات'); assert.match(log.details, /مبادرة في العمل: أحمد 5، كريم 4/);
  assert.equal(api.exportData().tables.activity_points.length, 2);
  const n = api.backupNow(); give(x, [1], { allow_repeat: true }); api.restoreBackup(n); assert.equal(api.listActivities({}).total, 2);
});
test('الواجهة: كل دالة مستدعاة في قائمة السماح', () => {
  const allowed = /ALLOWED = new Set\(\[([\s\S]*?)\]\)/.exec(fs.readFileSync(path.join(ROOT, 'src/main/main.js'), 'utf8'))[1];
  for (const f of fs.readdirSync(path.join(ROOT, 'src/ui')).filter(n => n.endsWith('.js')))
    for (const m of fs.readFileSync(path.join(ROOT, 'src/ui', f), 'utf8').matchAll(/\bcall\('(\w+)'/g)) assert.ok(allowed.includes(`'${m[1]}'`), `${f}: ${m[1]}`);
});
test('الترتيب الافتراضي: الأعلى نقاطاً أولاً، والمتساوون بالمركز نفسه، حسب الشهر أو السنة أو الكل', () => {
  const x = ready(), { api } = x, d = '2026-03-10';
  const at = (day, pts) => api.saveActivityPoints({ date: day, reason_id: x.reason, items: pts.map((p, i) => ({ employee_id: x.ids[i], points: p })).filter(i => i.points), allow_repeat: true });
  at(d, [1, 5, 5]); at('2026-02-01', [5, 0, 0]); at('2025-05-05', [5, 0, 0]);
  const view = span => api.getActivitySheet(d, span).map(e => [e.name, e.total, e.rank]);
  assert.deepEqual(view('month'), [['سعد', 5, 1], ['كريم', 5, 1], ['أحمد', 1, 3]]);
  assert.deepEqual(view('year')[0], ['أحمد', 6, 1]); assert.deepEqual(view('all')[0], ['أحمد', 11, 1]);
  assert.throws(() => api.getActivitySheet(d, 'x'), /مدة/);
  const none = api.saveEmployee(sampleEmp({ full_name: 'بلا نقاط' }));
  assert.equal(api.activitySummary({}).length, 3);
  const all = api.activitySummary({ all: true }); assert.deepEqual([all.length, all.at(-1).id, all.at(-1).rank], [4, none, null]);
});
test('التصحيح: يغيّر المجموع ويحفظ القديم في السجل، والملغى لا يُصحَّح', () => {
  const x = ready(), { api } = x; give(x, [2, 4]);
  const row = api.listActivities({ employee_id: x.ids[0] }).rows[0];
  for (const p of [0, 6, '3']) assert.throws(() => api.editActivity(row.id, { points: p }), /من 1 إلى 5/);
  api.editActivity(row.id, { points: 5, note: 'تصحيح' });
  assert.equal(api.activitySummary({})[0].total, 5);
  assert.match(api.auditView({ employee_id: x.ids[0] }).rows[0].details, /تصحيح نقاط أحمد .*من 2 إلى 5، الملاحظة: تصحيح/);
  api.cancelActivity(row.id, 'س'); assert.throws(() => api.editActivity(row.id, { points: 1 }), /ملغاة/);
});
test('نقاط موظف واحد: المركز والتوزيع على الأسباب', () => {
  const x = ready(), { api } = x; give(x, [3, 5]); give(x, [4], { reason_id: api.saveActivityReason({ name: 'عمل إضافي' }) });
  const r = api.employeeActivity(x.ids[0]);
  assert.deepEqual([r.total, r.times, r.average, r.rank, r.of, r.rows.length], [7, 2, 3.5, 1, 2, 2]);
  assert.deepEqual(r.reasons.map(q => [q.name, q.total]), [['عمل إضافي', 4], ['مبادرة في العمل', 3]]);
});
test('النقاط لا تدخل ملف الموظف PDF', () => {
  const x = ready(); give(x, [5], { note: 'ملاحظة-نشاط' });
  const { html } = x.api.employeeReportDocument(x.ids[0], { from: '', to: '' });
  assert.ok(!html.includes('مبادرة في العمل') && !html.includes('ملاحظة-نشاط') && !html.includes('النشاطات'));
});
test('العروض: كل وجبة والصباحي، أبجدي أو الأعلى، والمركز داخل العرض، وPDF مطابق', () => {
  const x = ready(), { api } = x;
  const add = (full_name, w) => { const id = api.saveEmployee(sampleEmp({ full_name, group: 'shift' })); if (w) api.assignWajba(id, w); return id; };
  const [a, b, c] = [add('باسم', 1), add('ياسر', 1), add('هادي', null)];
  api.saveActivityPoints({ date: T, reason_id: x.reason, items: [[a, 2], [b, 5], [c, 1], [x.ids[0], 4], [x.ids[1], 5]].map(([employee_id, points]) => ({ employee_id, points })) });
  const view = f => api.activitySummary(f).map(r => [r.name, r.rank]);
  assert.deepEqual(view({ unit: '1' }), [['ياسر', 1], ['باسم', 2]]);
  assert.deepEqual(view({ unit: '1', sort: 'name' }), [['باسم', 2], ['ياسر', 1]]);
  assert.deepEqual(view({ unit: 'morning' }), [['كريم', 1], ['أحمد', 2]]);
  assert.deepEqual(view({ unit: 'none' }), [['هادي', 1]]); assert.deepEqual(view({ unit: '3' }), []);
  assert.deepEqual(view({ sort: 'name' }).map(r => r[0]), ['أحمد', 'باسم', 'كريم', 'هادي', 'ياسر']);
  assert.throws(() => api.activitySummary({ unit: '9' }), /عرض/); assert.throws(() => api.activitySummary({ sort: 'z' }), /ترتيب/);
  assert.equal(api.getActivitySheet(T).find(e => e.id === b).unit, '1');
  api.assignWajba(b, 2, T); assert.deepEqual(view({ unit: '2' }), [['ياسر', 1]]);
  const r = api.getReport('activities', { grouped: true });
  assert.deepEqual(r.sections.map(s => s.heading.split('،')[0]), ['الوجبة 1', 'الوجبة 2', 'الصباحي', 'بلا وجبة']);
  const one = api.reportHtml('activities', { unit: '1', sort: 'name' }); assert.ok(one.includes('باسم') && !one.includes('كريم') && one.includes('الأبجدي'));
});
