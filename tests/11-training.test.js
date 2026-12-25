'use strict';
process.env.HR_DB_DRIVER = process.env.HR_DB_DRIVER || 'node:sqlite';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { newApi, sampleEmp } = require('./helpers');
const { addDays, todayISO } = require('../src/domain/dates');

function setup() {
  const { api } = newApi();
  const make = (name, o) => api.saveEmployee(sampleEmp({ full_name: name, ...o }));
  return { api, make, a: make('احمد علي حسن', { grade: 5, last_promotion_date: '2019-01-01' }), b: make('سالم كريم جاسم') };
}
const C = (o = {}) => ({ name: 'السلامة المهنية', type: 'specialty', from_date: '2020-03-01', to_date: '2020-03-05', place: 'قاعة التدريب', ...o });

test('الترحيل 8: الجداول والقيود، والتصدير يشمل المشاركين', () => {
  const { api, a } = setup(), db = api._internal.db;
  assert.equal(api.appInfo().schemaVersion, 24);
  assert.deepEqual(db.all('PRAGMA table_info(training_participants)').map(c => c.name), ['course_id', 'employee_id', 'completed_course_id']);
  assert.throws(() => db.run("INSERT INTO training_courses(name,type,from_date,to_date) VALUES ('x','other','2020-01-01','2020-01-01')"));
  api.saveTrainingCourse(C(), [a]);
  assert.equal(api.exportData().tables.training_participants.length, 1);
});

test('إنشاء وتعديل وإلغاء، ورفض المكرر وغير النشط والمخفي', () => {
  const { api, make, a, b } = setup();
  assert.throws(() => api.saveTrainingCourse(C(), []), /مشاركاً واحداً/);
  assert.throws(() => api.saveTrainingCourse(C(), [a, a]), /مكرر/);
  assert.throws(() => api.saveTrainingCourse(C({ to_date: '2020-02-01' }), [a]), /قبل البداية/);
  const gone = make('منقول', { status: 'transferred', status_end_date: '2020-01-01' }), hid = make('مخفي');
  api.setHidden(hid, true);
  for (const x of [gone, hid]) assert.throws(() => api.saveTrainingCourse(C(), [x]), /ليس موظفاً نشطاً/);
  assert.equal(api.listTrainingCourses().length, 0, 'لا يبقى أثر لمحاولة فاشلة');
  const { id } = api.saveTrainingCourse(C(), [a]);
  assert.throws(() => api.addParticipants(id, [a]), /أصلاً/);
  assert.throws(() => api.removeParticipant(id, a), /آخر مشارك/);
  api.addParticipants(id, [b]); api.removeParticipant(id, b);
  api.saveTrainingCourse({ ...C({ place: 'المبنى الإداري' }), id });
  assert.equal(api.listTrainingCourses({ scope: 'past' })[0].place, 'المبنى الإداري');
  assert.equal(api.listTrainingCourses({ scope: 'upcoming' }).length, 0);
  api.cancelTrainingCourse(id, 'أُجّلت');
  assert.equal(api.listTrainingCourses().length, 0);
  assert.equal(api._internal.db.get('SELECT cancelled c FROM training_courses WHERE id=?', id).c, 1);
  const actions = api.listAudit({ entity: 'training_course' }).map(x => x.action);
  for (const x of ['create', 'update', 'add-participants', 'remove-participant', 'cancel']) assert.ok(actions.includes(x), x);
});

test('تحذير التعارض لا يحجب', () => {
  const { api, a, b } = setup();
  api.saveLeave({ employee_id: a, type: 'annual', from_date: '2020-03-04', to_date: '2020-03-08' });
  api.saveLeave({ employee_id: b, type: 'course', from_date: '2020-02-20', to_date: '2020-03-01' });
  const r = api.saveTrainingCourse(C(), [a]);
  assert.deepEqual(r.warnings.map(w => [w.name, w.type, w.from_date]), [['احمد علي حسن', 'annual', '2020-03-04']]);
  assert.equal(api.addParticipants(r.id, [b]).warnings[0].type, 'course');
  assert.equal(api.listTrainingCourses()[0].participants.length, 2);
  assert.equal(api.saveTrainingCourse({ ...C({ from_date: '2020-04-01', to_date: '2020-04-02' }), id: r.id }).warnings.length, 0);
});

test('الاعتماد: سجل واحد لكل مشارك، بلا تكرار، ونقص الدورات يقلّ', () => {
  const { api, a, b } = setup(), db = api._internal.db;
  const missing = () => JSON.stringify(api.getEmployeeFile(a, todayISO()).result.courses.missing);
  const before = missing();
  const { id } = api.saveTrainingCourse(C(), [a, b]);
  assert.equal(api.completeTrainingCourse(id, { number: '12', issuer: 'التدريب', employeeIds: [a] }).certified, 1);
  assert.equal(api.completeTrainingCourse(id, { number: '12', issuer: 'التدريب' }).certified, 1);
  assert.equal(api.completeTrainingCourse(id, { number: '12', issuer: 'التدريب' }).certified, 0);
  assert.equal(db.get('SELECT COUNT(*) n FROM courses').n, 2);
  assert.deepEqual({ ...db.get('SELECT name,type,date,number,issuer FROM courses WHERE employee_id=?', a) }, { name: 'السلامة المهنية', type: 'specialty', date: '2020-03-05', number: '12', issuer: 'التدريب' });
  assert.notEqual(missing(), before);
  assert.throws(() => api.cancelTrainingCourse(id), /معتمدة/);
  assert.throws(() => api.removeParticipant(id, a), /اعتُمدت/);
  assert.throws(() => api.saveTrainingCourse({ ...C({ name: 'اسم آخر' }), id }), /بعد اعتمادها/);
  // سجل أُلغي من ملف الموظف يمكن اعتماده من جديد
  api.cancelCourse(db.get('SELECT id FROM courses WHERE employee_id=?', a).id, 'خطأ بالرقم');
  assert.equal(api.completeTrainingCourse(id, { number: '13', issuer: 'التدريب' }).certified, 1);
  const future = addDays(todayISO(), 5);
  const f = api.saveTrainingCourse(C({ from_date: future, to_date: future }), [a]).id;
  assert.throws(() => api.completeTrainingCourse(f, { number: '1', issuer: 'ش' }), /قبل انتهائها/);
});

test('خلية X والاستمارة المطبوعة لا تتأثران، والعلامات منفصلة', () => {
  const { api, a } = setup();
  const q = { group: 'morning', from: '2026-12-01', to: '2026-12-31' };
  const form = api.buildForm(q), html = api.formHtml(q), out = n => path.join(path.dirname(api._internal.dbPath), n);
  const docx = fs.readFileSync(api.exportFormDocx(q, out('1.docx')));
  api.saveTrainingCourse(C({ from_date: '2026-11-29', to_date: '2026-12-02' }), [a]);
  assert.deepEqual(api.buildForm(q), form);
  assert.equal(api.formHtml(q), html);
  assert.ok(fs.readFileSync(api.exportFormDocx(q, out('2.docx'))).equals(docx));
  assert.deepEqual(Object.keys(api.getTrainingMarks(q.from, q.to)[a]), ['2026-12-01', '2026-12-02']);
});

test('بطاقة الرئيسية: اليوم و14 يوماً', () => {
  const { api, a } = setup(), t = '2026-12-22';
  const add = (name, f, to) => api.saveTrainingCourse(C({ name, from_date: f, to_date: to }), [a]);
  add('منتهية', '2026-12-01', '2026-12-21'); add('جارية', '2026-12-20', '2026-12-22'); add('حد', '2027-01-05', '2027-01-06'); add('بعيدة', '2027-01-06', '2027-01-07');
  const list = api.getTrainingHome(t);
  assert.deepEqual(list.map(c => [c.name, c.state]), [['جارية', 'current'], ['حد', 'upcoming']]);
  assert.equal(list[0].participants[0].name, 'احمد علي حسن');
});

test('واتساب: أقرب دورة (حضورية أو خارجية) و courseId', () => {
  const { api, a, b } = setup(), today = '2026-12-22';
  const near = api.saveTrainingCourse(C({ from_date: '2026-12-27', to_date: '2026-12-27' }), [a]).id;
  const far = api.saveTrainingCourse(C({ name: 'الحاسوب', from_date: '2027-02-01', to_date: '2027-02-03', place: '' }), [a]).id;
  assert.equal(api.getWaMessage(a, 'course', { today }).text, 'مرحباً احمد علي حسن، عندك دورة حضورية (السلامة المهنية) في تاريخ 27/12/2026 في قاعة التدريب.\nشعبة المراقبة الالكترونية');
  assert.match(api.getWaMessage(a, 'course', { today, courseId: far }).text, /\(الحاسوب\) في الفترة من 01\/02\/2027 إلى 03\/02\/2027\./);
  api.saveLeave({ employee_id: a, type: 'course', from_date: '2026-12-24', to_date: '2026-12-24' });
  assert.equal(api.getWaMessage(a, 'course', { today }).text, 'مرحباً احمد علي حسن،\nعندك دورة في تاريخ 24/12/2026.\nشعبة المراقبة الالكترونية');
  assert.throws(() => api.getWaMessage(b, 'course', { today, courseId: near }), /ليس مشاركاً/);
});

test('Word موحّد: قسم للصباحيين ثم قسم للمناوبين', () => {
  const { api, make } = setup();
  for (let w = 1; w <= 4; w++) api.setWajbaDate(w, `2026-12-0${w}`);
  api.assignWajba(make('موظف مناوب', { group: 'shift' }), 1);
  const file = path.join(path.dirname(api._internal.dbPath), 'both.docx');
  api.exportFormDocx({ group: 'both', from: '2026-12-01', to: '2026-12-31' }, file);
  const { readZipEntries } = require('../src/data/zip');
  const xml = readZipEntries(fs.readFileSync(file)).read('word/document.xml').toString('utf8');
  const [m, s, name] = ['الصباحيين', 'المناوبين', 'موظف مناوب'].map(t => xml.indexOf(t));
  assert.ok(m >= 0 && m < s && s < name);
  assert.ok(xml.slice(m, s).includes('w:type="page"'));
});

test('الأرقام الهندية: Word وPDF وواتساب، والتخزين يبقى 0-9', () => {
  const { api, a } = setup(), q = { group: 'morning', from: '2026-12-01', to: '2026-12-31' };
  const { readZipEntries } = require('../src/data/zip');
  const text = () => { const f = path.join(path.dirname(api._internal.dbPath), 'n.docx'); api.exportFormDocx(q, f); return (readZipEntries(fs.readFileSync(f)).read('word/document.xml').toString('utf8').match(/<w:t(?: [^>]*)?>[^<]*/g) || []).map(x => x.replace(/<[^>]+>/, '')).join(' '); };
  assert.equal(api.getDigits(), 'latin');
  api.setDigits('hindi');
  assert.doesNotMatch(text(), /[0-9]/);
  assert.match(text(), /٣١\/١٢\/٢٠٢٦/);
  const html = api.formHtml(q);
  assert.doesNotMatch(html.replace(/<style[\s\S]*?<\/style>|<[^>]*>/g, ''), /[0-9]/);
  assert.match(html, /charset="?utf-8/i);
  api.saveTrainingCourse(C({ from_date: '2026-12-27', to_date: '2026-12-27' }), [a]);
  assert.match(api.getWaMessage(a, 'course', { today: '2026-12-22' }).text, /٢٧\/١٢\/٢٠٢٦/);
  assert.equal(api.listTrainingCourses()[0].from_date, '2026-12-27');
  api.setDigits('latin');
  assert.match(text(), /31\/12\/2026/);
  assert.throws(() => api.setDigits('x'));
});
