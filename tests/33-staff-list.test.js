'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { newApi, sampleEmp, ROOT } = require('./helpers');
const { createApi } = require('../src/data/api');
const { readZipEntries } = require('../src/data/zip');
const { pagesOf } = require('../src/domain/formhtml');

function staff() {
  const { api } = newApi(), ids = {};
  const add = (full_name, group, section, w, responsibility, list_order) => { ids[full_name] = api.saveEmployee(sampleEmp({ full_name, group, section, responsibility, list_order })); if (w) api.assignWajba(ids[full_name], w); };
  add('تابع كاميرات', 'shift', 'cameras', 1, '', 9); add('قائد كاميرات', 'shift', 'cameras', 1, 'cameras_w1', 8);
  add('أحمد بوابات', 'shift', 'gate', 2, '', 7); add('ياسر بوابات', 'shift', 'gate', 2, 'gate_w2', 6); add('باسم بوابات', 'shift', 'gate', 1, '', 5); add('وليد بوابات', 'shift', 'gate', 1, 'gate_w1', 4);
  add('آدم صباحي', 'morning', '', 0, '', 3); add('كمال صباحي', 'morning', '', 0, 'head', 1);
  return { api, ids };
}
const ORDER = ['كمال صباحي', 'آدم صباحي', 'وليد بوابات', 'باسم بوابات', 'ياسر بوابات', 'أحمد بوابات', 'قائد كاميرات', 'تابع كاميرات'];
const q = { group: 'shift', from: '2026-12-01', to: '2026-12-31' };

test('الترتيب الرسمي: الصباحيون ثم البوابات ثم الكاميرات، والمسؤول قبل جماعته', () => {
  const { api } = staff();
  assert.deepEqual(api.getDirectory().map(r => r.name), ORDER);
  assert.deepEqual(api.listEmployees({ sort: 'staff' }).map(r => r.full_name), ORDER);
  assert.deepEqual(api.buildForm(q).rows.map(r => r.name), ORDER.slice(2));
  const html = api.formHtml({ ...q, group: 'both' }), at = ORDER.map(n => html.indexOf(`<td>${n}`));
  assert.ok(at.every((p, i) => p > 0 && (!i || p > at[i - 1])));
  assert.equal(html.match(/<tr class="lead">/g).length, 4); assert.doesNotMatch(html, /مسؤول (الوجبة|وحدة|شعبة)|<small>/); // المسؤولية في PDF بالخلفية الرمادية فقط
  assert.equal(html.match(/<div class="page /g).length, 4, 'مسؤول الشعبة، صباحي، بوابات، كاميرات');
  assert.deepEqual(html.split('<div class="page ').slice(1).map(p => p.includes('<div>مسؤول الشعبة<br>')), [false, true, true, true], 'توقيع مسؤول الشعبة على غير صفحته');
  assert.match(html, /<td>1<\/td><td>كمال صباحي[\s\S]*<div class="page morning">[\s\S]*<td>1<\/td><td>آدم صباحي/);
  const f = path.join(os.tmpdir(), `st-${process.pid}.docx`); api.exportFormDocx({ ...q, group: 'both' }, f);
  const x = readZipEntries(fs.readFileSync(f)).read('word/document.xml').toString('utf8'); fs.unlinkSync(f);
  const w = ORDER.map(n => x.indexOf(n)); assert.ok(w.every((p, i) => p > 0 && (!i || p > w[i - 1]))); assert.match(x, /w:fill="C9C9C9"/); assert.equal(x.split('مسؤول الشعبة<').length - 1, 3);
  const dir = api.reportHtml('directory', {}); assert.equal(dir.match(/<tr class="lead">/g).length, 4); assert.match(dir, /مسؤول الوجبة الأولى \(كاميرات المراقبة\)/);
});

test('صفحات المناوبين: وحدة لكل صفحة، ولا تُقسم الوجبة', () => {
  const rows = (section, w, n) => Array.from({ length: n }, () => ({ section, wajba: w }));
  assert.deepEqual(pagesOf([...rows('gate', 1, 4), ...rows('gate', 2, 3), ...rows('gate', 3, 4), ...rows('gate', 4, 4), ...rows('cameras', 1, 14)], 'shift').map(p => p.length), [15, 14]);
  assert.deepEqual(pagesOf([...rows('gate', 1, 8), ...rows('gate', 2, 10)], 'shift').map(p => p.length), [8, 10]);
  assert.deepEqual(pagesOf(rows('gate', 1, 20), 'shift').map(p => p.length), [17, 3]);
  assert.deepEqual(pagesOf([], 'shift'), [[]]);
});

test('قواعد المسؤوليات: واحد لكل مسؤولية، والوحدة مطابقة، والنقل يزيلها', () => {
  const { api, ids } = staff();
  assert.throws(() => api.saveEmployee({ id: ids['باسم بوابات'], responsibility: 'gate_w1' }), /حالياً وليد بوابات/);
  assert.throws(() => api.saveEmployee({ id: ids['باسم بوابات'], responsibility: 'cameras_w2' }), /وحدة الكاميرات/);
  api.assignWajba(ids['وليد بوابات'], 3, '2026-01-01');
  assert.equal(api.getEmployee(ids['وليد بوابات']).responsibility, null);
  api.saveEmployee({ id: ids['باسم بوابات'], staff_no: '55' });
  assert.throws(() => api.saveEmployee({ id: ids['أحمد بوابات'], staff_no: '55' }), /رقم الموظف مستعمل/);
  assert.equal(api.listEmployees({ q: '55' }).length, 1);
});

test('القائمة المضمّنة على حاسوب فيه بيانات: معاينة ثم دمج بلا حذف', () => {
  const { api: src } = staff(), initial = fs.mkdtempSync(path.join(os.tmpdir(), 'hr-b-')), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hr-c-'));
  fs.copyFileSync(path.join(src._internal.backupDir, src.backupNow()), path.join(initial, 'hr.db'));
  const open = i => createApi({ dataDir: dir, seedDir: path.join(ROOT, 'seed'), initialDir: i });
  let api = open(null);
  const a = api.saveEmployee(sampleEmp({ full_name: 'باسم بوابات', group: 'shift', responsibility: 'gate_w1' })), extra = api.saveEmployee(sampleEmp({ full_name: 'غير موجود بالقائمة' }));
  api.saveLeave({ employee_id: a, type: 'annual', from_date: '2026-12-01', to_date: '2026-12-02' }); api.shutdown();
  api = open(initial);
  const u = api.getBundledUpdate(); assert.equal(u.added.length, 7); assert.deepEqual(u.missing, ['غير موجود بالقائمة']);
  assert.deepEqual(api.applyBundledUpdate(), { added: 7, changed: 1 });
  assert.equal(api.getBundledUpdate(), null); assert.equal(api.getEmployee(a).responsibility, null); assert.ok(api.getEmployee(extra));
  assert.equal(api.getRosterData().leaves.length, 1); assert.deepEqual(api.getDirectory().filter(r => r.section).map(r => r.name), ORDER.slice(2));
  assert.ok(api.backups().some(b => b.kind === 'pre-restore')); api.shutdown();
  for (const d of [initial, dir]) fs.rmSync(d, { recursive: true, force: true });
});

test('الترتيب حسب العناوين: مهندس، مبرمج، فني، حرفي، حارس، والأعلى أولاً', () => {
  const { api } = newApi(), T = ['رئيس حراس أقدم', 'معاون ملاحظ', 'معاون مهندس', 'رئيس مهندسين أقدم', 'حرفي', 'مبرمج أقدم', 'معاون رئيس مهندسين', 'معاون مدير فني', 'رئيس ملاحظين', 'مهندس', 'محاسب', 'مهندس أقدم'];
  T.forEach((title, i) => api.saveEmployee(sampleEmp({ full_name: `موظف رقم ${'ابتثجحخدذرزس'[i]}`, title, list_order: i + 1 })));
  const want = ['رئيس مهندسين أقدم', 'معاون رئيس مهندسين', 'مهندس أقدم', 'مهندس', 'معاون مهندس', 'مبرمج أقدم', 'معاون مدير فني', 'رئيس ملاحظين', 'معاون ملاحظ', 'حرفي', 'رئيس حراس أقدم', 'محاسب'];
  assert.deepEqual(api.listEmployees({ sort: 'title' }).map(e => e.title), want);
  assert.deepEqual(api.getDirectory({ sort: 'title' }).map(e => e.full_title), want);
  assert.deepEqual(api.listEmployees({ title_group: 'guard' }).map(e => e.title), ['رئيس حراس أقدم']);
  assert.equal(api.reportHtml('directory', { sort: 'title' }).match(/<tr class="grp">/g).length, 6);
  assert.ok(!api.reportHtml('directory', {}).includes('<tr class="grp">'));
  const { titleLevel, titleGroup } = require('../src/domain/roles');
  assert.equal(titleLevel('م.ر.مهندسين'), titleLevel('معاون رئيس مهندسين')); assert.equal(titleLevel('ر.حراس اقدم'), titleLevel('رئيس حراس أقدم')); assert.equal(titleGroup('حارس'), 'guard');
});

test('موظف جديد: الأيام قبل المباشرة خلية واحدة بشكل الإجازة، والدوام يبدأ من يوم المباشرة', () => {
  const { api } = staff();
  const add = (full_name, x) => { const id = api.saveEmployee(sampleEmp({ full_name, group: 'shift', section: 'gate', hire_date: '', ...x })); api.assignWajba(id, 1); return id; };
  const id = add('سالم مباشر', { join_date: '2026-12-15', hire_date: '2015-01-01' }); add('سعد معين', { hire_date: '2026-12-02' }); add('سمير لاحق', { join_date: '2027-01-05' }); add('ساري أول', { join_date: '2026-12-01' });
  const rows = api.buildForm(q).rows, by = n => rows.find(r => r.name === n);
  assert.deepEqual(by('سالم مباشر').merges, [{ i: 0, n: 14, type: 'new', label: 'موظف جديد في الشعبة' }]);
  const old = by('وليد بوابات'); assert.deepEqual(by('سالم مباشر').cells.slice(14), old.cells.slice(14)); assert.deepEqual(old.merges, []);
  assert.equal(by('سالم مباشر').totals.duty, old.cells.slice(14).filter(c => c === 'X').length);
  assert.deepEqual(by('سعد معين').merges, [{ i: 0, n: 1, type: 'new', label: 'جديد' }]);
  assert.equal(by('سمير لاحق'), undefined); assert.deepEqual(by('ساري أول').merges, []);
  assert.match(api.formHtml(q), /<td class="d m new wide" colspan="14">موظف جديد في الشعبة<\/td>/);
  const f = path.join(os.tmpdir(), `nw-${process.pid}.docx`); api.exportFormDocx(q, f);
  const x = readZipEntries(fs.readFileSync(f)).read('word/document.xml').toString('utf8'); fs.unlinkSync(f);
  assert.match(x, /<w:gridSpan w:val="14"\/>[\s\S]{0,900}موظف جديد/); assert.ok(!x.includes('[object'));
  assert.throws(() => api.saveLeave({ employee_id: id, type: 'annual', from_date: '2026-12-10', to_date: '2026-12-16' }), /المباشرة/);
  assert.throws(() => api.saveEmployee({ id, join_date: '2014-01-01' }), /المباشرة قبل/);
  assert.deepEqual(api.buildForm({ ...q, from: '2027-01-01', to: '2027-01-31' }).rows.find(r => r.name === 'سالم مباشر').merges, []);
});

test('الاستمارة شهر واحد كامل، ورمادي المسؤولين للمناوبين فقط', () => {
  const { api } = staff();
  for (const [from, to, n] of [['2026-11-01', '2026-11-30', 30], ['2026-12-01', '2026-12-31', 31], ['2027-02-01', '2027-02-28', 28], ['2028-02-01', '2028-02-29', 29]]) assert.equal(api.buildForm({ group: 'morning', from, to }).days.length, n);
  for (const [from, to] of [['2026-11-15', '2026-12-14'], ['2026-11-01', '2026-12-01'], ['2026-12-01', '2026-12-30'], ['2026-12-02', '2026-12-31']]) assert.throws(() => api.buildForm({ group: 'morning', from, to }), /شهر واحد/);
  const css = api.formHtml({ ...q, group: 'both' });
  assert.ok(css.includes('.shift tr.lead td{') && css.includes('.morning th{') && !/[}>]tr\.lead td\{/.test(css));
});

test('منقول بين الوحدتين: يظهر في الطرفين، والدوام مقسوم بينهما بلا تكرار', () => {
  const { api, ids } = staff(), id = ids['باسم بوابات'], base = api.buildForm(q).rows.find(r => r.id === id);
  api.saveLeave({ employee_id: id, type: 'annual', from_date: '2026-12-13', to_date: '2026-12-18' });
  assert.throws(() => api.setSection(id, 'cameras', '2026-13-01'), /تاريخ/);
  api.setSection(id, 'cameras', '2026-12-16');
  const two = () => api.buildForm(q).rows.filter(r => r.id === id), [g, c] = two();
  assert.deepEqual([g.section, c.section], ['gate', 'cameras']);
  assert.deepEqual(g.merges, [{ i: 12, n: 3, type: 'annual', label: 'اعتيادية' }, { i: 15, n: 16, type: 'move', label: 'تم نقله إلى وحدة الكاميرات' }]);
  assert.deepEqual(c.merges, [{ i: 0, n: 15, type: 'move', label: 'تم نقله من وحدة البوابات' }, { i: 15, n: 3, type: 'annual', label: 'اعتيادية' }]);
  assert.deepEqual(g.cells.slice(0, 12), base.cells.slice(0, 12)); assert.deepEqual(c.cells.slice(18), base.cells.slice(18));
  assert.equal(g.totals.leave + c.totals.leave, 6); assert.equal(g.totals.duty + c.totals.duty, [...base.cells.slice(0, 12), ...base.cells.slice(18)].filter(x => x === 'X').length);
  // التصفية بالوحدة، والأشهر الأخرى مرة واحدة في الوحدة الصحيحة
  for (const s of ['gate', 'cameras']) assert.equal(api.buildForm({ ...q, section: s }).rows.filter(r => r.id === id).length, 1);
  assert.deepEqual([['2026-11-01', '2026-11-30'], ['2027-01-01', '2027-01-31']].map(([from, to]) => api.buildForm({ group: 'shift', from, to }).rows.filter(r => r.id === id).map(r => [r.section, r.merges.length])), [[['gate', 0]], [['cameras', 0]]]);
  const html = api.formHtml({ ...q, group: 'both' });
  assert.match(html, /<td class="d m new wide" colspan="16">تم نقله إلى وحدة الكاميرات<\/td>/); assert.match(html, /<td class="d m new wide" colspan="15">تم نقله من وحدة البوابات<\/td>/);
  const f = path.join(os.tmpdir(), `mv-${process.pid}.docx`); api.exportFormDocx({ ...q, group: 'both' }, f);
  const x = readZipEntries(fs.readFileSync(f)).read('word/document.xml').toString('utf8'); fs.unlinkSync(f);
  assert.ok(x.includes('تم نقله إلى وحدة الكاميرات') && x.includes('تم نقله من وحدة البوابات'));
  // رجوع في الشهر نفسه، ثم إلغاء النقلين
  assert.throws(() => api.setSection(id, 'gate', '2026-12-16'), /السابق/);
  api.saveEmployee({ id, section: 'gate', section_from: '2026-12-21' });
  assert.deepEqual(two().map(r => r.merges.filter(m => m.type === 'move').map(m => [m.i, m.n, m.label])), [[[15, 5, 'تم نقله إلى وحدة الكاميرات']], [[0, 15, 'تم نقله من وحدة البوابات'], [20, 11, 'تم نقله إلى وحدة البوابات']]]);
  const [m1, m2] = api.getEmployee(id).section_moves;
  assert.throws(() => api.cancelSectionMove(m1.id), /آخر نقل/); api.cancelSectionMove(m2.id); api.cancelSectionMove(m1.id);
  assert.deepEqual(two().map(r => [r.section, r.merges.length]), [['gate', 1]]); assert.equal(api.getEmployee(id).section, 'gate');
  // التصحيح بلا تاريخ لا يُسجّل نقلاً
  api.setSection(id, 'cameras'); assert.deepEqual(two().map(r => r.section), ['cameras']); assert.equal(api.getEmployee(id).section_moves.length, 0);
});

test('نقل مسؤول وجبة يُسقط مسؤوليته، والوجبة الجديدة في الوحدة الجديدة، والموظف الجديد المنقول', () => {
  const { api, ids } = staff(), id = ids['وليد بوابات'];
  api.saveEmployee({ id, section: 'cameras', responsibility: 'gate_w1', section_from: '2026-12-10' }); api.assignWajba(id, 3, '2026-12-10');
  assert.equal(api.getEmployee(id).responsibility, null);
  assert.deepEqual(api.buildForm(q).rows.filter(r => r.id === id).map(r => [r.section, r.wajba]), [['gate', 1], ['cameras', 3]]);
  assert.equal(api.buildForm({ ...q, wajba: 3 }).rows.filter(r => r.id === id).length, 1);
  const n = api.saveEmployee(sampleEmp({ full_name: 'سامي جديد', group: 'shift', section: 'gate', hire_date: '', join_date: '2026-12-05' })); api.assignWajba(n, 1);
  assert.throws(() => api.setSection(n, 'cameras', '2026-12-05'), /مباشرة/); api.setSection(n, 'cameras', '2026-12-20');
  assert.deepEqual(api.buildForm(q).rows.filter(r => r.id === n).map(r => r.merges.map(m => [m.type, m.i, m.n])), [[['new', 0, 4], ['move', 19, 12]], [['new', 0, 4], ['move', 4, 15]]]);
  // الصباحي بلا وحدات في استمارته: مرة واحدة
  const m = ids['آدم صباحي']; api.setSection(m, 'gate'); api.setSection(m, 'cameras', '2026-12-10');
  assert.deepEqual(api.buildForm({ ...q, group: 'morning' }).rows.filter(r => r.id === m).map(r => r.merges.length), [0]);
});
