'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { newApi, sampleEmp } = require('./helpers');

const cat = api => api.getCatalog();

test('البذور: 3 مسارات، السلالم والحالات كما في الوثيقة', () => {
  const { api } = newApi();
  const c = cat(api);
  assert.deepEqual(c.tracks.map(t => t.name), ['مهندس', 'بكالوريوس', 'معهد']);
  assert.ok(c.tracks.every(t => t.entry_grade === null)); // درجة التعيين إعداد، لا قيمة افتراضية
  const L = n => c.ladders.find(l => l.name === n);
  const row = (n, g) => L(n).rows.find(r => r.grade === g);
  assert.equal(L('مهندس').rows.length, 7);
  assert.deepEqual(L('مهندس').rows.filter(r => r.status === 'verified').map(r => r.grade).sort(), [2, 6]);
  assert.equal(row('مهندس', 1).status, 'unconfirmed');
  assert.deepEqual(L('فنيون').rows.filter(r => r.status === 'verified').map(r => r.grade).sort(), [4, 5, 6, 7]);
  assert.equal(row('فنيون', 1).title, ''); assert.equal(row('فنيون', 1).status, 'unconfirmed');
  assert.equal(row('فنيون', 8).title, 'فني');
  assert.equal(L('إداريون').rows.length, 5);
  assert.equal(L('حرفيون').rows.length, 7); assert.equal(row('حرفيون', 10).title, 'حرفي'); assert.equal(row('حرفيون', 4).title, 'رئيس حرفيين أقدم أول');
  assert.equal(L('حراس').rows.length, 5); assert.equal(row('حراس', 6).title, 'رئيس حراس أقدم');
  assert.equal(row('النمط القياسي', 4).title, 'معاون رئيس {P}');
  assert.equal(L('قانون').rows.length, 7); assert.equal(row('قانون', 1).title, 'مستشار قانوني');
  const eng = c.specialties.filter(s => s.track_id === c.tracks[0].id);
  assert.equal(eng.length, 13);
  const bach = c.specialties.filter(s => s.track_id === c.tracks[1].id);
  assert.equal(bach.length, 14); assert.equal(bach.filter(s => !s.ladder_id).length, 7);
  const inst = c.specialties.filter(s => s.track_id === c.tracks[2].id);
  assert.equal(inst.length, 28);
  for (const l of c.ladders) assert.equal(new Set(l.rows.map(r => r.grade)).size, l.rows.length);
});

test('CRUD: مسار/سلم/صف/اختصاص مع سجل تدقيق (قبل/بعد/سبب)', () => {
  const { api } = newApi();
  const tid = api.saveTrack({ name: 'دبلوم عالٍ', entry_grade: 8 }, 'مسار جديد');
  const lid = api.saveLadder({ track_id: tid, name: 'فئة أ' });
  const rid = api.saveLadderRow({ ladder_id: lid, grade: 8, title: 'مساعد', status: 'suggested' });
  api.saveLadderRow({ ladder_id: lid, grade: 7, title: 'مساعد أول', status: 'verified' });
  const sid = api.saveSpecialty({ track_id: tid, name: 'اختصاص س', ladder_id: lid });
  let c = cat(api);
  assert.equal(c.tracks.find(t => t.id === tid).entry_grade, 8);
  assert.equal(c.ladders.find(l => l.id === lid).rows.length, 2);
  // تعديل
  api.saveLadderRow({ id: rid, ladder_id: lid, grade: 8, title: 'مساعد (معدل)', status: 'verified' }, 'تصحيح من الوثيقة');
  api.saveTrack({ id: tid, name: 'دبلوم عالٍ', entry_grade: 7 }, 'تغيير درجة التعيين');
  api.saveSpecialty({ id: sid, track_id: tid, name: 'اختصاص س', ladder_id: lid, active: false }, 'تعطيل');
  c = cat(api);
  assert.equal(c.ladders.find(l => l.id === lid).rows.find(r => r.id === rid).status, 'verified');
  assert.equal(c.tracks.find(t => t.id === tid).entry_grade, 7);
  assert.equal(c.specialties.find(s => s.id === sid).active, 0);
  const a = api.listAudit({ entity: 'ladder_row', entity_id: rid });
  assert.equal(a.length, 2);
  const upd = a.find(x => x.action === 'update');
  assert.deepEqual(JSON.parse(upd.before), { title: 'مساعد', status: 'suggested' });
  assert.deepEqual(JSON.parse(upd.after), { title: 'مساعد (معدل)', status: 'verified' });
  assert.equal(upd.reason, 'تصحيح من الوثيقة'); assert.ok(upd.ts);
  assert.equal(api.listAudit({ entity: 'track', entity_id: tid }).length, 2);
  // تعديل بلا تغيير لا يكتب سجلاً
  const n = api.listAudit({ limit: 1000 }).length;
  api.saveTrack({ id: tid, name: 'دبلوم عالٍ', entry_grade: 7 });
  assert.equal(api.listAudit({ limit: 1000 }).length, n);
});

test('CRUD: قيود الفرادة والتحقق وإنشاء مسار كامل دفعة واحدة', () => {
  const { api } = newApi();
  assert.throws(() => api.saveTrack({ name: 'مهندس' }), /موجود مسبقاً/);
  assert.throws(() => api.saveTrack({ name: ' ' }), /مطلوب/);
  assert.throws(() => api.saveTrack({ name: 'س', entry_grade: 0 }), /رقم صحيح/);
  const c0 = cat(api); const eng = c0.ladders.find(l => l.name === 'مهندس');
  assert.throws(() => api.saveLadderRow({ ladder_id: eng.id, grade: 6, title: 'x', status: 'suggested' }), /موجودة مسبقاً/);
  assert.throws(() => api.saveLadderRow({ ladder_id: eng.id, grade: 12, title: 'x', status: 'bad' }), /حالة/);
  const other = c0.tracks.find(t => t.name === 'معهد');
  assert.throws(() => api.saveSpecialty({ track_id: other.id, name: 'ز', ladder_id: eng.id }), /نفس مسار/);
  const r = api.createTrackFull({ name: 'مسار تجريبي', entry_grade: 5, ladders: [{ name: 'فئة 1', rows: [{ grade: 5, title: 'عنوان 5' }, { grade: 4, title: 'عنوان 4', status: 'verified' }] }, { name: 'فئة 2', rows: [{ grade: 3, title: 'عنوان 3' }] }] });
  const c = cat(api);
  assert.equal(c.ladders.filter(l => l.track_id === r.track_id).length, 2);
  assert.equal(c.ladders.filter(l => l.track_id === r.track_id).flatMap(l => l.rows).length, 3);
  // فشل في المنتصف يتراجع بالكامل
  const before = cat(api).tracks.length;
  assert.throws(() => api.createTrackFull({ name: 'مسار فاشل', ladders: [{ name: 'ف', rows: [{ grade: 1, title: 'a' }, { grade: 1, title: 'b' }] }] }));
  assert.equal(cat(api).tracks.length, before);
  // حقل مخصص
  const fid = api.saveCustomFieldDef({ label: 'رقم الهاتف' });
  assert.throws(() => api.saveCustomFieldDef({ label: 'رقم  الهاتف' }), /موجود/);
  const eid = api.saveEmployee(sampleEmp({ custom: { [fid]: '0750' } }));
  assert.deepEqual(api.getEmployee(eid).custom, { [fid]: '0750' });
});

test('موظف: العنوان من السلم، المسار/الاختصاص/الدرجة، تدقيق التعديل، إخفاء بلا حذف', () => {
  const { api } = newApi();
  const c = cat(api);
  const tr = c.tracks.find(t => t.name === 'بكالوريوس');
  const sp = c.specialties.find(s => s.name === 'كيمياوي');
  const id = api.saveEmployee(sampleEmp({ full_name: 'سارة كريم', track_id: tr.id, specialty_id: sp.id, ladder_id: sp.ladder_id, grade: 4, rank: 12, hire_date: '2020-02-29', employee_no: 'E-1' }));
  let e = api.getEmployee(id);
  assert.equal(e.title, 'معاون رئيس كيمياويين'); assert.equal(e.title_source, 'ladder'); assert.equal(e.rank, 12);
  api.saveEmployee({ ...e, grade: 3, grade_confirm: 'confirmed', title_source: undefined }, 'ترقية يدوي لاختبار التدقيق');
  e = api.getEmployee(id);
  assert.equal(e.title, 'رئيس كيمياويين');
  const upd = e.audit.find(a => a.action === 'update');
  assert.equal(upd.reason, 'ترقية يدوي لاختبار التدقيق');
  assert.equal(JSON.parse(upd.before).grade, 4); assert.equal(JSON.parse(upd.after).grade, 3);
  // قيود
  assert.throws(() => api.saveEmployee(sampleEmp({ full_name: 'آخر', employee_no: 'E-1' })), /الرقم الوظيفي/);
  assert.throws(() => api.saveEmployee(sampleEmp({ full_name: 'خطأ', hire_date: '2021-02-30' })), /تاريخ غير صالح/);
  assert.throws(() => api.saveEmployee(sampleEmp({ full_name: 'خطأ2', manual_months_adjust: 3 })), /سبباً/);
  assert.throws(() => api.saveEmployee(sampleEmp({ full_name: 'خطأ3', track_id: c.tracks[0].id, specialty_id: sp.id })), /لا يتبع/);
  assert.throws(() => api.saveEmployee({ full_name: 'بلا مجموعة' }), /المجموعة/);
  // مرتبة يدوية من 0 إلى 99 + عنوان يدوي عندما لا يوجد في السلم
  const law = c.ladders.find(l => l.name === 'قانون');
  const eid = api.saveEmployee(sampleEmp({ full_name: 'عنوان يدوي', track_id: tr.id, ladder_id: c.ladders.find(l => l.name === 'النمط القياسي').id, grade: 4, title: 'عنوان خاص', title_source: 'manual', rank: 99 }));
  assert.equal(api.getEmployee(eid).title, 'عنوان خاص');
  assert.ok(law);
  // لا حذف نهائي: إخفاء فقط
  api.setHidden(id, true, 'اختبار');
  assert.ok(!api.listEmployees({}).some(x => x.id === id));
  assert.ok(api.listEmployees({ includeHidden: true }).some(x => x.id === id));
  assert.ok(api.listAudit({ entity: 'employee', entity_id: id }).some(a => a.action === 'hide'));
  assert.equal(typeof api.deleteEmployee, 'undefined');
});

test('سجل المجموعة بتواريخ سريان: النقل لا يغيّر الماضي', () => {
  const { api } = newApi();
  const { groupOn } = require('../src/domain/employee');
  const id = api.saveEmployee(sampleEmp({ full_name: 'نقل تجريبي', group: 'morning', group_from: '2024-01-01' }));
  api.changeGroup(id, 'shift', '2026-06-15', 'نقل إلى المناوبين');
  const e = api.getEmployee(id);
  assert.equal(e.grp, 'shift'); assert.equal(e.groups.length, 2);
  assert.equal(e.groups[0].to_date, '2026-06-14');
  assert.equal(groupOn(e.groups, '2026-06-14'), 'morning');
  assert.equal(groupOn(e.groups, '2026-06-15'), 'shift');
  assert.equal(groupOn(e.groups, '2023-12-31'), null);
  assert.throws(() => api.changeGroup(id, 'shift', '2026-07-01'), /أصلاً/);
  assert.throws(() => api.changeGroup(id, 'morning', '2026-06-15'), /يلي بداية/);
  api.changeGroup(id, 'morning', '2026-07-01');
  assert.equal(api.getEmployee(id).groups.length, 3);
  assert.equal(api.listEmployees({ group: 'morning' }).length, 1);
});
