'use strict';
// الأخطاء العالية الـ11 من فحص النسخة 32. التواريخ نسبية لليوم كي لا تنتهي صلاحية الاختبار
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { newApi, sampleEmp } = require('./helpers');
const { todayISO, addDays, daysInMonth } = require('../src/domain/dates');
const { nameKey } = require('../src/domain/arabic');
const { titleAsOf } = require('../src/domain/roster');

const T = todayISO(), monthOf = iso => { const ym = iso.slice(0, 7); return { from: ym + '-01', to: `${ym}-${daysInMonth(+ym.slice(0, 4), +ym.slice(5))}` }; };
const START = T.slice(0, 8) + '01', PAST = monthOf(addDays(START, -1)), OLDER = monthOf(addDays(PAST.from, -1)), NOW = monthOf(T), NEXT = monthOf(addDays(NOW.to, 1));
const add = (api, name, o = {}) => api.saveEmployee(sampleEmp({ full_name: name, hire_date: '2015-01-01', ...o }));
const row = (api, id, m, group = 'morning') => api.buildForm({ group, ...m }).rows.find(r => r.id === id);

test('1: العنوان الطويل يصغر خطه ولا يكبر الصف، والقصير كما كان، وما فوق 80 حرفاً مرفوض', () => {
  const { api } = newApi();
  add(api, 'قصير الاسم', { title: 'ر. مهندسين أقدم', title_source: 'manual', raw_title: '' });
  add(api, 'طويل الاسم', { title: 'معاون رئيس مهندسين أقدم اختصاص سيطرة وأجهزة دقيقة', title_source: 'manual', raw_title: '' });
  const html = api.formHtml({ group: 'morning', ...NEXT });
  assert.match(html, /<td>ر\. مهندسين أقدم<\/td>/); assert.match(html, /<td class="nm3 t"><div>معاون|<td class="nm3 t"><div>م\.ر\./);
  assert.throws(() => add(api, 'آخر', { title: 'ع'.repeat(81), title_source: 'manual' }), /أطول من 80/);
});

test('2: مسح وحدة موظف منقول لا يطبع undefined', () => {
  const { api } = newApi(), id = add(api, 'منقول', { group: 'shift', section: 'gate' });
  api.setWajbaDates({ 1: '2026-11-01', 2: '2026-11-02', 3: '2026-11-03', 4: '2026-11-04' }, ''); api.assignWajba(id, 1);
  api.setSection(id, 'cameras', addDays(NEXT.from, 9)); api.setSection(id, '');
  const html = api.formHtml({ group: 'shift', ...NEXT });
  assert.ok(!html.includes('undefined')); assert.match(html, /نُقل من الوحدة/);
});

test('3: الشهر المنتهي يبقى بالاسم والعنوان والمسؤولية والتواقيع القديمة، ويمكن اختيار الحالية', () => {
  const { api } = newApi(), id = add(api, 'الاسم القديم', { title: 'فني', title_source: 'manual', raw_title: '' }), other = add(api, 'ثابت');
  const text = api.buildForm({ group: 'morning', ...PAST }).text;
  api.saveEmployee({ id, full_name: 'الاسم الجديد', title: 'رئيس فنيين', title_source: 'manual', responsibility: 'head' });
  api.saveEmployee({ id, full_name: 'الاسم الأخير' }); // تعديل ثانٍ في الشهر نفسه لا يضيع القيمة المطبوعة
  api.saveOfficials({ sig_dept: 'مدير جديد' });
  for (const m of [PAST, OLDER]) { const r = row(api, id, m); assert.deepEqual([r.name, r.title, r.responsibility], ['الاسم القديم', 'فني', null]); }
  for (const m of [NOW, NEXT]) assert.deepEqual([row(api, id, m).name, row(api, id, m).responsibility], ['الاسم الأخير', 'head']);
  const past = api.buildForm({ group: 'morning', ...PAST });
  assert.deepEqual(past.text, text); assert.deepEqual(past.past, { month: PAST.from.slice(0, 7), live: false, changed: 1, text: true });
  assert.equal(api.buildForm({ group: 'morning', ...NOW }).text.sig_dept, 'مدير جديد'); assert.equal(api.buildForm({ group: 'morning', ...NOW }).past, null);
  assert.equal(row(api, other, PAST).name, 'ثابت');
  api.setFormMonthLive(PAST.from.slice(0, 7), true);
  assert.equal(row(api, id, PAST).name, 'الاسم الأخير'); assert.equal(row(api, id, OLDER).name, 'الاسم القديم'); assert.equal(api.buildForm({ group: 'morning', ...PAST }).text.sig_dept, 'مدير جديد');
  api.setFormMonthLive(PAST.from.slice(0, 7), false); assert.equal(row(api, id, PAST).name, 'الاسم القديم');
  assert.throws(() => api.setFormMonthLive('2026-13', true), /شهر/);
});
test('3: إكمال عنوان كان فارغاً يظهر في الأشهر السابقة، والترقية مع التعديل اليدوي بترتيبهما', () => {
  const { api } = newApi(), id = api.saveEmployee({ full_name: 'بلا عنوان', group: 'morning' });
  api.saveEmployee({ id, full_name: 'بلا عنوان أ' }); api.saveEmployee({ id, title: 'فني', title_source: 'manual' });
  assert.equal(row(api, id, PAST).title, 'فني');
  const p = (n, date, from, to) => ({ id: n, date, from_title: from, to_title: to, before_state: JSON.stringify({ title: from }) }), kept = { title: 'ب', promo_id: 1 };
  const emp = { title: 'ج' };
  assert.equal(titleAsOf(emp, [p(1, '2027-01-05', 'أ', 'ب')], '2026-12-31', kept), 'أ'); // ترقية ثم تعديل
  assert.equal(titleAsOf(emp, [p(1, '2027-01-05', 'أ', 'ب')], '2027-01-31', kept), 'ب');
  assert.equal(titleAsOf(emp, [p(2, '2026-12-15', 'ب', 'ج')], '2026-12-31', kept), 'ج'); // ترقية سُجّل بعده بتاريخ سابق
  assert.equal(titleAsOf(emp, [p(2, '2026-12-15', 'ب', 'ج')], '2026-11-30', kept), 'ب');
});

test('4: عطلة على شهر منتهٍ، وإلغاؤها، يحتاجان تأكيداً', () => {
  const { api } = newApi(), h = { from_date: PAST.from };
  assert.throws(() => api.saveHoliday(h), /شهراً منتهياً/);
  const id = api.saveHoliday({ ...h, confirm_past: true });
  assert.throws(() => api.cancelHoliday(id), /شهراً منتهياً/); api.cancelHoliday(id, null, { confirm_past: true });
  api.cancelHoliday(api.saveHoliday({ from_date: START }));
});

test('5: وجبتان في اليوم نفسه مرفوضة، والأربع المتتالية مقبولة، والمرفوض لا يغيّر شيئاً', () => {
  const { api } = newApi(), before = JSON.stringify(api.getRosterData().wajbas);
  assert.throws(() => api.setWajbaDates({ 1: '2026-12-01', 2: '2026-12-05', 3: '2026-12-03', 4: '2026-12-04' }, ''), /الوجبتان 1 و2 .*بلا وجبة/);
  assert.equal(JSON.stringify(api.getRosterData().wajbas), before);
  api.setWajbaDates({ 1: '2026-12-04', 2: '2026-12-01', 3: '2026-12-02', 4: '2026-12-03' }, '');
  assert.ok(api.getRotation('2026-12-01', '2026-12-31').every(d => d.wajba));
});

test('6: إلغاء نقل وجبة قادم أو سارٍ يعيد ما قبله، والتبديل القائم يمنع', () => {
  const { api } = newApi(), id = add(api, 'مناوب', { group: 'shift' }), b = add(api, 'مناوب ثان', { group: 'shift' });
  api.setWajbaDates({ 1: '2026-11-01', 2: '2026-11-02', 3: '2026-11-03', 4: '2026-11-04' }, ''); api.assignWajba(id, 1); api.assignWajba(b, 2);
  const cells = row(api, id, NEXT, 'shift').cells;
  api.assignWajba(id, 3, NEXT.from); assert.notDeepEqual(row(api, id, NEXT, 'shift').cells, cells);
  api.undoWajbaChange(id); assert.deepEqual(row(api, id, NEXT, 'shift').cells, cells);
  api.assignWajba(id, 2, addDays(T, 1)); api.undoWajbaChange(id); // تصحيح بتاريخ أقرب صار ممكناً
  const days = Array.from({ length: 8 }, (_, i) => addDays(NEXT.from, i)), day = days.find((d, i) => row(api, id, NEXT, 'shift').cells[i] === 'X');
  const swap = api.saveSwap({ a_id: id, b_id: b, day_a: day });
  assert.throws(() => api.undoWajbaChange(id), /تبديل/); api.cancelSwap(swap);
  api.undoWajbaChange(id); assert.equal(api.getEmployee(id).wajbas.length, 0); assert.throws(() => api.undoWajbaChange(id), /لا توجد وجبة/);
});

test('7 و8: النقل القادم لا يظهر قبل موعده في أي شاشة، ويمكن إلغاؤه', () => {
  const { api } = newApi(), id = add(api, 'صباحي سينتقل'), day = addDays(T, 40);
  api.setActivitiesEnabled(true);
  const seen = () => [api.getEmployee(id).grp, api.listEmployees({ group: 'morning' }).length, api.getDirectory()[0].grp, JSON.stringify(api.activitySummary({})), api.getAlerts().noWajba.length, api.previewLetter({ date: T, target: { mode: 'category', filter: 'group', value: 'morning' } }).recipients.length];
  const before = seen(); assert.equal(before[0], 'morning');
  api.changeGroup(id, 'shift', day); assert.deepEqual(seen(), before); assert.equal(api.getEmployee(id).next_grp, 'shift');
  assert.throws(() => api.changeGroup(id, 'morning', addDays(T, 1)), /بداية المجموعة/);
  api.undoGroupChange(id); assert.equal(api.getEmployee(id).next_grp, 'morning'); assert.equal(api.getEmployee(id).groups.length, 1);
  assert.throws(() => api.undoGroupChange(id), /لا يوجد نقل/);
  api.changeGroup(id, 'shift', T); assert.equal(api.getEmployee(id).grp, 'shift'); api.undoGroupChange(id); assert.equal(api.getEmployee(id).grp, 'morning');
  const later = add(api, 'يبدأ لاحقاً', { group: 'shift', group_from: day }); assert.equal(api.getEmployee(later).grp, 'shift'); // لا يبقى بلا مجموعة
});

test('9: الحروف الكردية والفارسية تجد الاسم وتمنع تكراره، والأسماء القديمة تُحدَّث بالترحيل', () => {
  const { api } = newApi(); add(api, 'علي كريم حسن');
  for (const q of ['علی', 'کریم', 'علي', 'كريم', 'حه‌سەن'.slice(0, 1)]) assert.equal(api.listEmployees({ q }).length, 1, q);
  assert.throws(() => add(api, 'علی کریم حسن'), /بنفس الاسم/);
  assert.equal(nameKey('ڕێبوار ئەحمەد'), nameKey('ريبوار ئهحمهد'));
  const { MIGRATIONS } = require('../src/data/migrations'), db = api._internal.db;
  db.run("UPDATE employees SET name_norm='قديم'"); db.exec('DROP TABLE printed_history'); MIGRATIONS.find(m => m.version === 22).up(db);
  assert.equal(api.listEmployees({ q: 'کریم' }).length, 1);
});

test('10: الدورة المكررة مرفوضة، والمكررة قديماً تُحتسب مرة', () => {
  const { api } = newApi(), id = add(api, 'موظف', { last_promotion_date: '2020-01-01', grade: 7 }), c = { employee_id: id, type: 'specialty', name: 'سلامة', date: '2021-01-01', number: '1', issuer: 'ش' };
  const first = api.saveCourse(c); assert.throws(() => api.saveCourse({ ...c, number: '2' }), /مسجلة للموظف مسبقاً/);
  api.saveCourse({ ...c, id: first, issuer: 'أخرى' }); api.saveCourse({ ...c, date: '2022-01-01' });
  api._internal.db.run("INSERT INTO courses(employee_id,name,type,date,number,issuer) VALUES (?,'سلامة','specialty','2021-01-01','1','ش')", id);
  assert.equal(api.getEmployeeFile(id).result.courses.have.specialty, 2);
});

test('11: الإغلاق مع كتابة غير محفوظة يسأل، والقاعدة لا تُغلق قبل القرار', () => {
  const main = fs.readFileSync(path.join(__dirname, '../src/main/main.js'), 'utf8'), ui = fs.readFileSync(path.join(__dirname, '../src/ui/app.js'), 'utf8');
  assert.match(main, /will-prevent-unload/); assert.match(main, /app\.on\('will-quit', finish\)/); assert.ok(!main.includes("app.on('before-quit'")); assert.match(ui, /beforeunload/);
});
