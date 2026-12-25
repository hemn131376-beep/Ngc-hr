'use strict';
// الأخطاء المتوسطة والمنخفضة من فحص النسخة 32
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { newApi, sampleEmp } = require('./helpers');
const { createApi } = require('../src/data/api'), { todayISO, addDays, daysInMonth } = require('../src/domain/dates'), { waNumber, name3 } = require('../src/domain/wa');
const T = todayISO(), Y = Number(T.slice(0, 4)), D = n => addDays(T, n);
const month = iso => { const ym = iso.slice(0, 7); return { from: ym + '-01', to: `${ym}-${daysInMonth(+ym.slice(0, 4), +ym.slice(5))}` }; }, NEXT = month(D(32));
let k = 0; const names = 'احمد باسل جمال حازم خالد دريد رامي زيد سامي طارق عادل فادي قاسم كمال لؤي ماجد نبيل هادي وليد ياسر'.split(' ');
const nm = () => { const n = k++; return `${names[n % 20]} ${names[Math.floor(n / 20) % 20]} عمر`; };
const add = (api, o = {}) => api.saveEmployee(sampleEmp({ full_name: nm(), ...o }));
const wajbas = api => api.setWajbaDates({ 1: '2026-11-01', 2: '2026-11-02', 3: '2026-11-03', 4: '2026-11-04' }, '');
const shift = (api, w, o = {}) => { const id = add(api, { group: 'shift', section: 'gate', ...o }); api.assignWajba(id, w); return id; };
const bad = (fn, re) => assert.throws(fn, re);

test('بيانات الموظف: الحدود والتواريخ والهاتف والنصوص', () => {
  const { api } = newApi(), id = add(api, { hire_date: '2020-01-01' }), set = o => () => api.saveEmployee({ id, ...o }, 'س');
  bad(set({ last_promotion_date: D(5) }), /آخر ترقية في المستقبل/); bad(set({ last_promotion_date: '2010-01-01' }), /قبل تاريخ التعيين/); bad(set({ last_increment_date: '2001-01-01' }), /علاوة قبل/);
  bad(set({ grade: 999 }), /الدرجة من 1 إلى 15/); bad(set({ rank: -5 }), /المرتبة/); bad(set({ full_name: '12345' }), /بالحروف/); bad(set({ hire_date: 'x' }), /تاريخ التعيين: تاريخ غير صالح/); bad(set({ hire_date: '2090-01-01' }), /غير معقول/);
  bad(set({ qualification: 'ش'.repeat(101) }), /أطول من 100/);
  bad(set({ phone: '0770123456' }), /ناقص أو زائد/); for (const phone of ['07701234567', '+9647701234567', '0662123456']) set({ phone })();
  api.saveLeave({ employee_id: id, type: 'annual', from_date: '2026-11-01', to_date: '2026-11-02' }); bad(set({ join_date: '2026-12-01' }), /إجازة مسجلة من 2026-11-01/); set({ join_date: '2026-11-01' })();
  const other = add(api); bad(() => api.saveEmployee({ id: other, full_name: api.getEmployee(id).full_name }), /بنفس الاسم/); api.saveEmployee({ id: other, full_name: api.getEmployee(id).full_name, allow_duplicate: true });
});
test('البحث: كلمتان متفرقتان، والهمزات، وعبد الله، والهاتف', () => {
  const { api } = newApi(); add(api, { full_name: 'احمد جاسم كريم', phone: '07701234567' }); add(api, { full_name: 'رؤوف عبد الله سائد' });
  for (const [q, n] of [['احمد كريم', 1], ['كريم احمد', 1], ['رووف', 1], ['عبدالله', 1], ['عبد الله', 1], ['سايد', 1], ['77012345', 1], ['0770123', 1], ['احمد سائد', 0]]) assert.equal(api.listEmployees({ q }).length, n, q);
  bad(() => add(api, { full_name: 'روؤف عبدالله سائد' }), /بنفس الاسم/);
});
test('تواريخ قادمة لا تظهر قبل موعدها: نقل وحدة، إخفاء، مباشرة، تقاعد المسؤول', () => {
  const { api } = newApi(); wajbas(api);
  const a = shift(api, 1); api.setSection(a, 'cameras', D(20)); assert.equal(api.getDirectory().find(r => r.id === a).section, 'gate'); assert.deepEqual([api.getEmployee(a).section_today, api.getEmployee(a).section], ['gate', 'cameras']);
  api.saveEmployee({ id: a, qualification: 'دبلوم' }); assert.equal(api.getEmployee(a).section_moves.length, 1);
  api.setSection(a, 'gate'); assert.equal(api.getEmployee(a).section_moves.length, 0); // تصحيح = النقل لم يحدث
  const h = add(api, { grade: 7, last_promotion_date: '2020-01-01' }); api.setHidden(h, true, 'س', D(30));
  assert.ok(api.promotionReport({}).rows.some(r => r.id === h)); assert.ok(api.previewLetter({ date: T, target: { mode: 'all' } }).recipients.some(r => r.id === h)); assert.ok(api.getEvalSheet(Y).rows.some(r => r.id === h));
  assert.equal(api.saveEvaluations({ kind: 'monthly', period: T.slice(0, 7), items: [{ employee_id: h, grade: 'جيد' }] }), 1);
  const n = api.getDirectory().length; add(api, { join_date: D(30) }); assert.equal(api.getDirectory().length, n); assert.match(api.getReport('stats').title, new RegExp(`\\(${n}\\)`));
  const head = add(api, { responsibility: 'head' }), next = add(api); api.saveEmployee({ id: head, status: 'retired', status_end_date: D(30) }); bad(() => api.saveEmployee({ id: next, responsibility: 'head' }), /أزل المسؤولية/);
});
test('مسؤول الوجبة: تسقط مسؤوليته يوم النقل، لا قبله ولا يبقى بعده', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hr-39-')), open = () => createApi({ dataDir: dir, seedDir: path.join(__dirname, '../seed') });
  let api = open(); wajbas(api);
  const a = shift(api, 1, { responsibility: 'gate_w1' }), b = shift(api, 2, { responsibility: 'gate_w2' }), c = shift(api, 3, { responsibility: 'gate_w3' });
  api.assignWajba(a, 2, D(5)); api.setSection(b, 'cameras', D(5)); api.saveEmployee({ id: b, qualification: 'معهد' }); // الحفظ لا يُرفض بسبب نقل قادم
  assert.deepEqual([a, b, c].map(x => api.getEmployee(x).responsibility), ['gate_w1', 'gate_w2', 'gate_w3']);
  assert.equal(api.buildForm({ group: 'shift', ...month(D(40)) }).rows.find(r => r.id === a).responsibility, null);
  api.shutdown(); const real = Date; try { global.Date = class extends real { constructor(...x) { if (x.length) super(...x); else super(real.now() + 6 * 864e5); } static now() { return real.now() + 6 * 864e5; } }; api = open(); assert.deepEqual([a, b, c].map(x => api.getEmployee(x).responsibility), [null, null, 'gate_w3']); api.shutdown(); } finally { global.Date = real; }
});
test('الإجازات: تعديل، وتنبيهات، ورصيد، وما بعد نهاية الخدمة', () => {
  const { api } = newApi(); wajbas(api); const id = add(api);
  const l = api.saveLeave({ employee_id: id, type: 'annual', from_date: '2027-01-04', to_date: '2027-01-06', note: 'أ' });
  assert.equal(api.saveLeave({ id: l, employee_id: id, type: 'sick', from_date: '2027-01-05', to_date: '2027-01-07' }), l);
  const now = api.getRosterData().leaves; assert.deepEqual([now.length, now[0].type, now[0].from_date, now[0].note], [1, 'sick', '2027-01-05', 'أ']);
  const l2 = api.saveLeave({ employee_id: id, type: 'annual', from_date: '2027-02-01', to_date: '2027-02-03' }); bad(() => api.saveLeave({ id: l2, employee_id: id, type: 'annual', from_date: '2027-01-07', to_date: '2027-01-08' }), /تتداخل/);
  const w = o => api.leaveWarnings({ employee_id: id, type: 'annual', ...o }).join('|');
  assert.match(w({ from_date: '2027-01-08', to_date: '2027-01-09' }), /راحة أو عطلة/); assert.equal(w({ from_date: '2027-01-11', to_date: '2027-01-12' }), ''); assert.match(w({ from_date: '2027-03-01', to_date: '2027-08-01' }), /مدة الإجازة 154/);
  api.setAnnualLeaveDays(10); assert.match(w({ from_date: '2027-03-01', to_date: '2027-03-08' }), /يتجاوز الرصيد السنوي \(10 يوماً\).*11 يوماً في 2027/); assert.equal(w({ id: l2, from_date: '2027-02-01', to_date: '2027-02-10' }), ''); api.setAnnualLeaveDays(''); assert.equal(api.getRosterData().annualDays, null); bad(() => api.setAnnualLeaveDays(-1), /الرصيد/);
  api.saveTrainingCourse({ name: 'سلامة', type: 'specialty', from_date: '2027-04-05', to_date: '2027-04-06' }, [id]); assert.match(w({ from_date: '2027-04-06', to_date: '2027-04-07' }), /الدورة الحضورية «سلامة»/);
  const a = shift(api, 1), b = shift(api, 1), day = '2027-01-04'; const x = Array.from({ length: 4 }, (_, i) => addDays(day, i)).find(d => api.getHome(d).wajba === 1);
  assert.deepEqual(api.leaveWarnings({ employee_id: a, type: 'annual', from_date: x, to_date: x }), []); api.saveLeave({ employee_id: b, type: 'annual', from_date: x, to_date: x }); assert.match(api.leaveWarnings({ employee_id: a, type: 'annual', from_date: x, to_date: x }).join(), /لا يبقى أحد من الوجبة 1/);
  api.saveEmployee({ id, status: 'retired', status_end_date: '2027-02-02' }); assert.ok(!api.getReport('leaves', '2027-03').sections[0].rows.length); assert.equal(api.getReport('leaves', '2027-02').sections[0].rows[0][2], 2);
});
test('العطل والرموز والتبديل والخلايا', () => {
  const { api } = newApi(); wajbas(api);
  bad(() => api.saveHoliday({ from_date: '2030-01-01', to_date: '2040-01-01' }), /31 يوماً/);
  for (const code of ['؟', '-', '—']) bad(() => api.saveCode({ code, label: 'س' }), /محجوز|1 إلى 3/); bad(() => api.saveCode({ code: 'x', label: 'س' }), /يشبه الرمز «X»/); api.saveCode({ code: 'X', label: 'دوام' });
  const a = shift(api, 1), b = shift(api, 2, { section: 'cameras' }), c = shift(api, 3); const days = Array.from({ length: 8 }, (_, i) => addDays(NEXT.from, i + 4)), of = w => days.find(d => api.getHome(d).wajba === w);
  const w1 = api.swapWarnings({ a_id: a, b_id: b, day_a: of(1) }); assert.match(w1.join('|'), /وحدتين مختلفتين/); assert.match(w1.join('|'), /48 ساعة/);
  assert.deepEqual(api.swapWarnings({ a_id: a, b_id: c, day_a: of(1) }), []);
  const s = api.saveSwap({ a_id: a, b_id: c, day_a: of(1) }); bad(() => api.setCell(c, of(1), 'س'), /تبديل مناوبة/); bad(() => api.setCell(a, of(1), 'X'), /تبديل مناوبة/); api.cancelSwap(s); api.setCell(a, of(1), 'س');
  bad(() => api.saveText({ company: 'ش'.repeat(151) }), /150/); bad(() => api.saveText({ sig_dept: 'ش'.repeat(61) }), /60/);
});
test('الترقية: مرتبة فارغة، وقبل التعيين، وقفز، وتقاعد قادم، واستثناء، وشاغر، وحدود', () => {
  const { api } = newApi(), e = { hire_date: '2015-01-01', grade: 9, last_promotion_date: '2020-01-10' }, id = add(api, e), p = o => api.promote({ employee_id: id, date: '2025-01-01', grade: 8, title: 'فني', rank: '', reason: 'س', ...o });
  bad(() => api.saveDuration({ grade: 500, months: 5 }), /15/); bad(() => api.saveDuration({ grade: 9, months: 1e9 }), /240/); api.saveDuration({ grade: 9, months: 12 });
  bad(() => api.addLetter({ number: '1', date: '2021-01-01', issuer: 'و', months: 1e6, target: { mode: 'all' } }), /36/);
  api.addWaiver(id, 'أمر'); bad(() => api.addWaiver(id, 'أمر'), /استثناء مسجل/); api.saveEmployee({ id, last_promotion_date: '2020-01-11' }, 'تصحيح'); assert.ok(api.getEmployeeFile(id).result.waiver);
  api.saveEmployee({ id, status: 'retired', status_end_date: D(60) }); assert.equal(api.getEmployeeFile(id).result.state, 'eligible'); assert.equal(api.getEmployeeFile(id, D(61)).result.reason, 'ليس على رأس العمل');
  bad(() => p({ grade: 6, reason: '' }), /تقفز 3/); p({}); assert.equal(api.getEmployee(id).rank, null);
  api.setVacancy(id, 'yes'); api.undoPromotion(id, 'خطأ'); assert.equal(api.getEmployee(id).vacancy, 'yes');
  const n = add(api, { hire_date: '2020-01-01' }); bad(() => api.promote({ employee_id: n, date: '2015-01-01', grade: 8, title: 'فني', rank: 1, reason: 'س' }), /قبل تاريخ التعيين/);
  assert.match(JSON.stringify(api.auditView({ employee_id: id }).rows), /يوجد/); assert.ok(!/إلى yes/.test(JSON.stringify(api.auditView({}).rows)));
});
test('كتب الشكر: المستلمون يُعدَّلون بسبب، والاسم الحالي يظهر', () => {
  const { api } = newApi(), [a, b, c] = [add(api), add(api), add(api)], f = { number: '1', date: '2026-01-01', issuer: 'و', months: 1 }, { id } = api.addLetter({ ...f, target: { mode: 'selected', ids: [a, b] } });
  api.editLetter(id, { ...f, ids: [b, c] }, 'تصحيح'); api.saveEmployee({ id: b, full_name: 'اسم مصحح جديد' }); const l = api.listLetters()[0]; assert.deepEqual([l.n, l.ids], [2, [b, c]]); assert.match(l.names, /اسم مصحح جديد/);
  bad(() => api.editLetter(id, { ...f, ids: [] }, 'س'), /مستلماً واحداً/); assert.equal(api.getEmployeeFile(a).result.letters.length, 0); assert.match(JSON.stringify(api.auditView({ section: 'كتب الشكر' }).rows), /مستلمون أُضيفوا/);
});
test('الدورات والتقييم', () => {
  const { api } = newApi(), id = add(api, { hire_date: '2025-03-01' }), c = { employee_id: id, type: 'specialty', name: 'سلامة', date: '2025-05-01', number: '1', issuer: 'ش' };
  bad(() => api.saveCourse({ ...c, date: D(1) }), /المستقبل/); bad(() => api.saveCourse({ ...c, date: '2001-01-01' }), /قبل تعيين/); api.saveCourse({ ...c, date: '2001-01-01', allow_early: true });
  const tc = { name: 'حضورية', type: 'specialty', from_date: '2026-02-01', to_date: '2026-02-02' }; bad(() => api.saveTrainingCourse({ ...tc, to_date: '2076-01-01' }, [id]), /أطول من سنة/);
  const { id: t } = api.saveTrainingCourse(tc, [id]); bad(() => api.saveTrainingCourse(tc, [id]), /مسبقاً/); api.saveTrainingCourse({ ...tc, id: t, place: 'قاعة' });
  api.completeTrainingCourse(t, { number: '9', issuer: 'ش' }); const done = api.getEmployeeFile(id).courses.find(x => x.name === 'حضورية'); bad(() => api.saveCourse({ ...done, date: '2026-01-01' }), /معتمدة/); api.saveCourse({ ...done, number: '10' });
  const g = add(api); api.saveTrainingCourse({ ...tc, name: 'قادمة', from_date: D(60), to_date: D(61) }, [g, id]); api.saveEmployee({ id: g, status: 'resigned', status_end_date: D(10) }); assert.equal(api.listTrainingCourses().find(x => x.name === 'قادمة').participants.length, 1);
  const ev = o => api.saveEvaluation({ employee_id: id, kind: 'monthly', period: '2025-04', grade: 'جيد', ...o }); bad(() => ev({ period: '2025-02' }), /قبل مباشرته/); bad(() => ev({ employee_id: g, kind: 'annual', period: '1900' }), /قديمة/); ev({}); ev({ grade: '' }); assert.equal(api.getEmployeeFile(id).evaluations.length, 0); bad(() => ev({ grade: '' }), /لا يوجد تقييم/);
  const r = add(api, { status: 'retired', status_end_date: '2024-06-30' }); bad(() => ev({ employee_id: r, period: '2026-01' }), /بعد انتهاء خدمته/); assert.ok(!api.evalHtml({ year: 2024 }).includes(api.getEmployee(id).full_name));
});
test('النشاطات والمرفقات والسجل وواتساب والتصدير', () => {
  const { api } = newApi(); api.setActivitiesEnabled(true); api.setAttachmentsEnabled(true); const id = add(api, { join_date: '2026-06-01' }), rid = api.saveActivityReason({ name: 'سبب' }), give = d => api.saveActivityPoints({ date: d, reason_id: rid, items: [{ employee_id: id, points: 2 }] });
  bad(() => give('2026-05-01'), /قبل مباشرته/); bad(() => give('1950-01-01'), /قديم/); give('2026-06-02'); api.saveActivityReason({ id: rid, name: 'سبب جديد' }); give('2026-06-03'); assert.deepEqual(api.employeeActivity(id).reasons.map(r => [r.name, r.total]), [['سبب جديد', 4]]);
  const pdf = Buffer.from('%PDF-1.4 x %%EOF'); api.addAttachment(id, 'أ.pdf', pdf); bad(() => api.addAttachment(id, 'ب.pdf', pdf), /مرفق مسبقاً باسم: أ/); bad(() => api.addAttachment(id, 'ج.pdf', Buffer.from('%PDF-1.4')), /تالف/);
  bad(() => api.auditView({ from: '2026-05-02', to: '2026-05-01' }), /بعد/); bad(() => api.auditView({ from: '2026-5' }), /غير صالح/); assert.match(api.exportData().meta.excluded, /الصور والمرفقات/);
  assert.deepEqual(['عبد الرحمن علي حسن كريم', 'نور الدين محمد علي سعد', 'أبو بكر علي حسن', 'علي حسن كريم سعد'].map(name3), ['عبد الرحمن علي حسن', 'نور الدين محمد علي', 'أبو بكر علي حسن', 'علي حسن كريم']);
  assert.deepEqual(['0770123456', '07701234567', '7701234567', '+441234567890'].map(waNumber), [null, '9647701234567', '9647701234567', '441234567890']);
  api.saveLeave({ employee_id: id, type: 'annual', from_date: D(40), to_date: D(41) }); api.saveEmployee({ id, status: 'resigned', status_end_date: D(10) }); assert.equal(api.getWaMessage(id, 'leave').text, '');
});
test('المستخدمون والنسخ: الفاشلة تُسجَّل، وكلمات ضعيفة، والصلاحية، وحذف اليدوية', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hr-39u-')), a = createApi({ requireLogin: true, dataDir: dir, seedDir: path.join(__dirname, '../seed'), initialDir: null, logError() {} });
  for (const password of ['11111111', '12345678', 'علي حسن محمد']) bad(() => a.setupLogin({ name: 'علي حسن محمد', password }), /سهلة/);
  a.setupLogin({ name: 'علي', password: 'ali-pass-1' }); a.addUser({ name: 'سارة', password: 'sara-pass-1', role: 'viewer' }); a.lock();
  bad(() => a.login('سارة', 'xxxxxxxx1')); bad(() => a.login('my-secret-pass', 'x')); a.login('علي', 'ali-pass-1');
  const log = a.auditView({ section: 'الدخول والمستخدمون' }).rows, text = JSON.stringify(log); assert.equal(log.filter(r => r.actionLabel === 'محاولة دخول فاشلة').length, 2); assert.match(text, /سارة، الوقت/); assert.ok(!text.includes('my-secret') && !fs.readFileSync(path.join(dir, 'login.json'), 'utf8').includes('my-secret-pass"')); assert.ok(log.some(r => r.actionLabel === 'قفل أو خروج'));
  a.resetUserPassword('سارة', 'sara-pass-2', 'editor'); assert.equal(a.listUsers().find(u => u.name === 'سارة').role, 'editor'); bad(() => a.resetUserPassword('علي', 'ali-pass-3', 'viewer'), /لا تتغير/);
  const n = a.backupNow(); bad(() => a.deleteBackup('../hr.db'), /غير موجودة/); a.deleteBackup(n); assert.ok(!a.backups().some(b => b.name === n)); a.lock(); a.login('سارة', 'sara-pass-2'); add(a); a.shutdown();
});
test('ما كشفته المراجعة الثانية: دور مكرر بعد الإظهار، وتبديل مبني على آخر، وبيانات قديمة مخالفة', () => {
  const { api } = newApi(); wajbas(api);
  const a = shift(api, 1, { responsibility: 'gate_w1' }); api.setHidden(a, true, 'س', null); const b = shift(api, 1, { responsibility: 'gate_w1' }); api.setHidden(a, false); assert.deepEqual([a, b].map(x => api.getEmployee(x).responsibility), [null, 'gate_w1']);
  const c = shift(api, 2), d = shift(api, 3), day = Array.from({ length: 8 }, (_, i) => addDays(NEXT.from, i)).find(x => api.getHome(x).wajba === 1), s1 = api.saveSwap({ a_id: b, b_id: c, day_a: day }), s2 = api.saveSwap({ a_id: c, b_id: d, day_a: day });
  bad(() => api.cancelSwap(s1), /ألغِ الأحدث أولاً/); api.cancelSwap(s2); api.cancelSwap(s1);
  api._internal.db.run("UPDATE employees SET rank=-3, last_promotion_date='2090-01-01', phone='0770123' WHERE id=?", d); api.saveEmployee({ id: d, qualification: 'دبلوم' }); assert.deepEqual([api.getEmployee(d).rank, api.getEmployee(d).qualification], [-3, 'دبلوم']); bad(() => api.saveEmployee({ id: d, rank: -4, grade: 50 }), /الدرجة/);
  const h = add(api); api.setHidden(h, true, 'خطأ', null); bad(() => api.saveLeave({ employee_id: h, type: 'annual', from_date: T, to_date: T }), /سجل مخفي/); assert.match(api.leaveWarnings({ employee_id: a, type: 'annual', from_date: D(500), to_date: D(501) }).join(), /أكثر من سنة/);
});
