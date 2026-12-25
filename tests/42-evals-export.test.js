'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { newApi, sampleEmp } = require('./helpers');
const { paginate, renderEvalHtml } = require('../src/domain/evalprint');
const { todayISO } = require('../src/domain/dates');
const Y = Number(todayISO().slice(0, 4)) - 1; // سنة ماضية: كل أشهرها متاحة
const setup = () => { const { api } = newApi(), id = api.saveEmployee(sampleEmp({ full_name: 'سالم كاظم', hire_date: '2010-01-01' })); return { api, id, save: (period, grade, extra = {}) => api.saveEvaluations({ kind: period.length === 4 ? 'annual' : 'monthly', period, items: [{ employee_id: id, grade, ...extra }] }) }; };

test('الملاحظة القديمة تبقى في قاعدة البيانات بعد الحفظ والإلغاء، ولا تجعل الموظف مقيَّماً', () => {
  const { api, id, save } = setup(), db = api._internal.db, row = () => ({ ...db.get('SELECT grade, note FROM evaluations WHERE employee_id=?', id) });
  save(`${Y}-05`, 'جيد', { note: 'قديمة' }); save(`${Y}-05`, 'ممتاز'); assert.deepEqual(row(), { grade: 'ممتاز', note: 'قديمة' });
  save(`${Y}-05`, ''); assert.deepEqual(row(), { grade: '', note: 'قديمة' });
  save(`${Y}-05`, 'جيد'); api.saveEvaluation({ employee_id: id, kind: 'monthly', period: `${Y}-05`, grade: '' }); assert.deepEqual(row(), { grade: '', note: 'قديمة' });
  const html = api.evalHtml({ from: `${Y}-05`, to: `${Y}-05` }); assert.match(html, /غير مقيَّم<\/i> <b>1</); assert.doesNotMatch(html, /قديمة/);
  assert.doesNotMatch(api.employeeReportDocument(id, { from: '', to: '' }).html, /قديمة/);
});
test('المدة: شهر، و3، و12 تعبر سنتين، ويُرفض 13 شهراً والمعكوسة والسنوي لغير سنة كاملة', () => {
  const { api, save } = setup(); save(`${Y - 1}-10`, 'ممتاز'); save(`${Y}-03`, 'متوسط'); save(`${Y}-04`, 'جيد'); save(String(Y), 'جيد جداً');
  const doc = (from, to, o) => api.evalDocument({ from, to, ...o }), one = doc(`${Y}-03`, `${Y}-03`), cross = doc(`${Y - 1}-10`, `${Y}-03`);
  assert.equal(one.landscape, false); assert.match(one.parts[0], new RegExp(`لشهر آذار ${Y}`)); assert.equal(doc(`${Y}-01`, `${Y}-03`).landscape, false);
  assert.equal(cross.landscape, true); assert.match(cross.parts[0], new RegExp(`<th colspan="3">${Y - 1}</th><th colspan="3">${Y}</th>`)); assert.match(cross.parts[0], />ممتاز<\/i><\/td>/); assert.doesNotMatch(cross.parts[0], /<th[^>]*>السنوي<\/th>/);
  assert.match(doc(`${Y}-01`, `${Y}-12`).parts[0], /<th[^>]*>السنوي<\/th>/); assert.ok(doc(`${Y - 1}-04`, `${Y}-03`));
  assert.throws(() => doc(`${Y - 1}-03`, `${Y}-03`), /12 شهراً/); assert.throws(() => doc(`${Y}-05`, `${Y}-04`), /بعد نهايتها/); assert.throws(() => doc(`${Y}-01`, `${Y}-11`, { content: 'annual' }), /سنة كاملة/); assert.throws(() => doc('x', 'y'), /الفترة/);
  assert.deepEqual([[`${Y}-03`, `${Y}-03`], [`${Y}-01`, `${Y}-12`], [`${Y - 1}-10`, `${Y}-03`]].map(([from, to]) => api.evalFileName({ from, to })), [`evaluation-${Y}-03`, `evaluation-${Y}`, `evaluation-${Y - 1}-10_${Y}-03`]);
  const f = path.join(os.tmpdir(), `ev-${process.pid}.docx`); api.exportEvalDocx({ from: `${Y - 1}-10`, to: `${Y}-03` }, f); assert.ok(fs.statSync(f).size > 1000); fs.rmSync(f);
});
test('من انتهت خدمته وله تقييم في المدة يظهر، ومن باشر بعدها لا يظهر، والخانة خارج خدمته فارغة', () => {
  const { api, id, save } = setup(); save(`${Y}-02`, 'جيد'); api.saveEmployee({ ...api.getEmployee(id), status: 'retired', status_end_date: `${Y}-03-15` });
  api.saveEmployee(sampleEmp({ full_name: 'باشر لاحقاً', hire_date: `${Y}-06-01` }));
  const at = (a, b) => api.evalHtml({ from: `${Y}-${a}`, to: `${Y}-${b}` });
  assert.match(at('01', '05'), /سالم كاظم/); assert.doesNotMatch(at('01', '05'), /باشر لاحقاً/); assert.doesNotMatch(at('04', '06'), /سالم كاظم/); assert.match(at('04', '06'), /باشر لاحقاً/);
  assert.match(at('01', '05'), /غير مقيَّم<\/i> <b>2</); // كانون الثاني وآذار فقط
});
test('الفرز والتصفية والأرقام الهندية', () => {
  const { api } = newApi(), db = api._internal.db;
  for (const [n, t, g] of [['أحمد', 'حرفي', 'morning'], ['زيد', 'رئيس مهندسين', 'shift']]) db.run('UPDATE employees SET title=? WHERE id=?', t, api.saveEmployee(sampleEmp({ full_name: n + ' كريم', group: g })));
  const names = q => [...api.evalHtml({ from: `${Y}-01`, to: `${Y}-01`, ...q }).matchAll(/class="nm">([^<]+)/g)].map(m => m[1]);
  assert.deepEqual(names(), ['أحمد كريم', 'زيد كريم']); assert.deepEqual(names({ sort: 'title' }), ['زيد كريم', 'أحمد كريم']); assert.deepEqual(names({ group: 'shift' }), ['زيد كريم']); assert.deepEqual(names({ track_id: 999 }), []);
  api.setDigits('hindi'); assert.doesNotMatch(api.evalHtml({ from: `${Y}-01`, to: `${Y}-06` }).replace(/^[\s\S]*<\/symbol><\/svg>/, '').replace(/<[^>]+>/g, ''), /[0-9]/);
});
test('تقسيم الأوراق: لا يضيع صف ولا ورقة فارغة، والأخيرة فيها 3 صفوف على الأقل', () => {
  const text = { company: 'ش', unit: 'و', show: true, everyPage: true, sigs: [{ title: 'أ', name: 'ب' }] };
  for (const n of [0, 1, 15, 16, 17, 18, 19, 20, 21, 22, 33, 34, 35, 60, 500]) for (const cols of [1, 3, 6, 13]) for (const t of [text, { ...text, everyPage: false }, { ...text, show: false }]) {
    const m = { title: 't', period: 'p', text: t, heads: Array(3 + cols).fill('x'), rows: Array.from({ length: n }, (_, i) => [String(i), 'اسم '.repeat(i % 9 ? 3 : 14), 'ع', ...Array(cols).fill('جيد')]), summary: [], date: '' };
    const pages = paginate(m); assert.deepEqual(pages.flat(), m.rows); if (n) assert.ok(pages.every(p => p.length)); if (pages.length > 1) assert.ok(pages.at(-1).length >= 3, `${n}/${cols}`);
    assert.equal(renderEvalHtml(m).split('<thead>').length - 1, pages.length);
  }
});
test('الأبيض والأسود هو الأصل، والملوّن عند طلبه فقط', () => {
  const { api, save } = setup(); save(`${Y}-05`, 'ممتاز'); const q = { from: `${Y}-05`, to: `${Y}-05` };
  const colored = s => [...s.replace(/^[\s\S]*?<\/head>/, '').matchAll(/rgb\((\d+),\s?(\d+),\s?(\d+)\)|#([0-9a-f]{6})\b/gi)].some(m => { const c = m[4] ? [0, 2, 4].map(i => parseInt(m[4].slice(i, i + 2), 16)) : m.slice(1, 4).map(Number); return Math.max(...c) - Math.min(...c) > 2; });
  const bw = api.evalHtml(q), color = api.evalHtml({ ...q, color: true }); assert.ok(!colored(bw)); assert.ok(colored(color)); for (const x of [bw, color]) { assert.match(x, /<td><i>ممتاز<\/i><\/td>/); assert.match(x, /i\{[^}]*color:#000/); } assert.equal(api.evalHtml({ ...q, color: 'x' }), bw);
});
test('التقدير السنوي لعدة سنوات: العرض والتصدير، سنة واحدة أو مجموعة', () => {
  const { api, id, save } = setup(); save(String(Y - 2), 'ممتاز'); save(String(Y), 'جيد'); save(`${Y - 1}-05`, 'متوسط');
  const late = api.saveEmployee(sampleEmp({ full_name: 'باشر لاحقاً', hire_date: `${Y}-06-01` })), gone = api.saveEmployee(sampleEmp({ full_name: 'متقاعد قديم', hire_date: '2000-01-01', status: 'retired', status_end_date: `${Y - 5}-03-01` }));
  const v = api.getEvalYears(Y - 2, Y); assert.deepEqual(v.years, [Y - 2, Y - 1, Y].map(String)); assert.deepEqual({ ...v.rows.find(r => r.id === id).annual }, { [Y - 2]: 'ممتاز', [Y]: 'جيد' }); assert.ok(v.rows.some(r => r.id === late)); assert.ok(!v.rows.some(r => r.id === gone)); assert.ok(!api.getEvalYears(Y - 2, Y - 1).rows.some(r => r.id === late));
  const cells = (a, b) => { const html = api.evalHtml({ years: [a, b] }), row = html.match(/<tr[^>]*><td>\d+<\/td><td class="nm">سالم كاظم.*?<\/tr>/)[0]; return [...row.matchAll(/<td>(?:<i>([^<]*)<\/i>)?<\/td>/g)].map(m => m[1] ?? ''); };
  assert.deepEqual(cells(Y - 2, Y), ['ممتاز', '—', 'جيد']); assert.deepEqual(cells(Y, Y), ['جيد']); assert.match(api.evalHtml({ years: [Y - 2, Y] }), new RegExp(`للسنوات من ${Y - 2} إلى ${Y}`)); assert.match(api.evalHtml({ years: [Y, Y] }), new RegExp(`لسنة ${Y}<`)); assert.doesNotMatch(api.evalHtml({ years: [Y - 2, Y] }), /متوسط<\/i><\/td>/);
  assert.equal(api.evalDocument({ years: [Y - 4, Y] }).landscape, false); assert.equal(api.evalDocument({ years: [Y - 5, Y] }).landscape, true);
  assert.deepEqual([api.evalFileName({ years: [Y, Y] }), api.evalFileName({ years: [Y - 3, Y] })], [`evaluation-annual-${Y}`, `evaluation-annual-${Y - 3}_${Y}`]);
  assert.throws(() => api.getEvalYears(Y, Y - 1), /بعد سنة النهاية/); assert.throws(() => api.evalDocument({ years: [Y - 12, Y] }), /10 سنوات/); assert.throws(() => api.evalDocument({ years: ['x', Y] }), /الفترة/);
});
test('ترتيب حسب الوجبات: مسؤول الشعبة، ثم الصباحيون، ثم المناوبون وجبة 1–4', () => {
  const { api } = newApi(), db = api._internal.db;
  const add = (name, grp, wajba, section, role) => { const id = api.saveEmployee(sampleEmp({ full_name: name, group: grp })); db.run('UPDATE employees SET section=?, responsibility=?, list_order=NULL WHERE id=?', section || null, role || null, id); if (wajba) { db.run('DELETE FROM employee_wajbas WHERE employee_id=?', id); db.run("INSERT INTO employee_wajbas(employee_id,wajba,from_date) VALUES (?,?,'2020-01-01')", id, wajba); } return id; };
  add('أحمد ثالثة', 'shift', 3, 'gate'); add('باسم أولى', 'shift', 1, 'cameras'); add('زيد أولى', 'shift', 1, 'gate'); add('ياسر مسؤول أولى', 'shift', 1, 'gate', 'gate_w1'); add('أمير بلا وجبة', 'shift', null, 'gate'); add('تامر صباحي', 'morning'); add('هاني وحدة', 'morning', null, null, 'cameras_lead'); const head = add('وليد الشعبة', 'morning', null, null, 'head');
  const names = q => [...api.evalHtml({ years: [Y, Y], sort: 'wajba', ...q }).matchAll(/class="nm">([^<]+)/g)].map(m => m[1]), rest = ['هاني وحدة', 'تامر صباحي', 'ياسر مسؤول أولى', 'زيد أولى', 'باسم أولى', 'أحمد ثالثة', 'أمير بلا وجبة'];
  assert.deepEqual(names(), ['وليد الشعبة', ...rest]); assert.deepEqual(names({ years: undefined, from: `${Y}-01`, to: `${Y}-01` }), ['وليد الشعبة', ...rest]);
  db.run("UPDATE employee_groups SET grp='shift' WHERE employee_id=?", head); assert.equal(names()[0], 'وليد الشعبة'); db.run('UPDATE employees SET is_hidden=1 WHERE id=?', head); assert.deepEqual(names(), rest);
});
test('شكل موحّد: التقارير والسجل والدليل برأس الشعار، أبيض وأسود أصلاً والملوّن عند طلبه', () => {
  const { api } = newApi(); api.saveEmployee(sampleEmp({ full_name: 'سالم <b>', section: 'gate' }));
  const body = s => s.replace(/^[\s\S]*?<\/head>/, ''), hue = s => [...s.matchAll(/rgb\((\d+),\s?(\d+),\s?(\d+)\)|#([0-9a-f]{6})\b/gi)].some(m => { const c = m[4] ? [0, 2, 4].map(i => parseInt(m[4].slice(i, i + 2), 16)) : m.slice(1, 4).map(Number); return Math.max(...c) - Math.min(...c) > 2; });
  for (const f of [c => api.reportHtml('stats', undefined, { color: c }), c => api.reportHtml('leaves', `${Y}-05`, { color: c }), c => api.reportHtml('directory', { color: c }), c => api.auditHtml({ color: c })]) {
    const bw = f(false), color = f(true); assert.ok(!hue(bw)); assert.ok(hue(color)); assert.ok(!hue(f('x')));
    for (const x of [bw, color]) { assert.match(x, /border:\.55mm solid/); assert.match(body(x), /<header><svg class="logo">/); assert.match(x, /تاريخ الإصدار/); assert.doesNotMatch(x, /<b>/); }
  }
});
