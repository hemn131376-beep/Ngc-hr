'use strict';
// معالجة نتائج اختبار التحمّل: التقاعد القادم، بلا وجبة، التبديلات، التشفير على دفعات، الفهارس، الطباعة أجزاءً، رسائل النظام
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto');
const { newApi, sampleEmp } = require('./helpers');
const { todayISO, addDays } = require('../src/domain/dates');
const { systemMessage } = require('../src/domain/system-errors');
const { splitPages, splitRows, needMB } = require('../src/domain/print-parts');
const { mergePdf } = require('../src/domain/pdf-merge');
const { createCapacity } = require('../src/data/capacity');
const C = require('../src/data/crypt');

const add = (api, o = {}) => api.saveEmployee(sampleEmp(o));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'hr-34-'));

test('من تنتهي خدمته بتاريخ قادم باقٍ في الدليل والإحصاء حتى آخر يوم له', () => {
  const { api } = newApi(), t = todayISO();
  const later = add(api, { full_name: 'يتقاعد لاحقا' }), today = add(api, { full_name: 'آخر يوم' }), gone = add(api, { full_name: 'متقاعد' });
  for (const [id, d] of [[later, addDays(t, 60)], [today, t], [gone, addDays(t, -1)]]) api.saveEmployee({ id, status: 'retired', status_end_date: d });
  const names = l => l.map(e => e.name || e.full_name);
  for (const list of [names(api.getDirectory()), names(api.listEmployees({ inService: true }))]) {
    assert.ok(list.includes('يتقاعد لاحقا') && list.includes('آخر يوم')); assert.ok(!list.includes('متقاعد'));
  }
});

test('موظف بلا وجبة لا يوقف الاستمارة: تصدر بدونه بموافقة، وتُرفض بلا موافقة', () => {
  const { api } = newApi(), q = { group: 'shift', from: '2027-01-01', to: '2027-01-31' };
  const a = add(api, { full_name: 'له وجبة', group: 'shift' }); add(api, { full_name: 'بلا وجبة', group: 'shift' }); add(api, { full_name: 'صباحي' });
  api.setWajbaDate(1, '2026-11-01', ''); api.assignWajba(a, 1);
  assert.throws(() => api.formHtml(q), /موظفون بلا وجبة \(1\): بلا وجبة/);
  for (const group of ['shift', 'both']) {
    const html = api.formHtml({ ...q, group, skip_missing: true });
    assert.ok(html.includes('له وجبة') && !html.includes('بلا وجبة') && !html.includes('؟'));
  }
});

test('الحفظ لا يفحص إلا تبديلات الموظف نفسه، ويبقى يمنع ما يكسرها', () => {
  const { api } = newApi();
  const [a, b, c] = ['أ', 'ب', 'ج'].map(n => add(api, { full_name: 'موظف ' + n, group: 'shift' }));
  api.setWajbaDate(1, '2026-11-01', ''); api.setWajbaDate(2, '2026-11-02', '');
  api.setWajbaDate(3, '2026-11-03', ''); api.assignWajba(a, 1); api.assignWajba(b, 2); api.assignWajba(c, 1);
  const rows = api.buildForm({ group: 'shift', from: '2027-01-01', to: '2027-01-31' }), of = id => rows.rows.find(r => r.id === id).cells;
  const day = rows.days.find((_, i) => of(a)[i] === 'X' && of(b)[i] === 'س');
  api.saveSwap({ a_id: a, b_id: b, day_a: day });
  assert.throws(() => api.assignWajba(a, 3, '2026-12-25'), /تبديل/);
  assert.throws(() => api.changeGroup(b, 'morning', '2026-12-25'), /تبديل/);
  assert.throws(() => api.setWajbaDate(1, '2026-11-03', ''), /تبديل/); // دوران الوجبات يفحص الكل
  api.assignWajba(c, 3, '2026-12-25'); api.saveEmployee({ id: a, phone: '07701234567' });
});

test('القراءة المجمّعة تعطي نفس الاستمارة، والفهارس مستعملة', () => {
  const { api } = newApi(), db = api._internal.db;
  add(api, { group: 'morning' });
  for (const [t, w] of [['leaves', 'employee_id=1'], ['employee_groups', 'employee_id=1'], ['employee_wajbas', 'employee_id=1'], ['promotions', 'employee_id=1'], ['duty_swaps', 'a_id=1 OR b_id=1'], ['duty_anchor_history', "scope='employee' AND ref_id=1"]])
    assert.match(db.all(`EXPLAIN QUERY PLAN SELECT * FROM ${t} WHERE ${w}`).map(r => r.detail).join(), /USING INDEX/, t);
});

test('التشفير على دفعات: نفس الصيغة القديمة بالاتجاهين، والعبث وكلمة السر الخاطئة لا يتركان ملفاً', () => {
  const dir = tmp(), f = n => path.join(dir, n), password = 'secret-1';
  for (const size of [0, 5, 4 * 1024 * 1024, 9 * 1024 * 1024 + 7]) {
    const data = crypto.randomBytes(size), hash = crypto.createHash('sha256').update(data).digest('hex');
    fs.writeFileSync(f('a'), data);
    assert.equal(C.encryptFile(f('a'), f('b'), { password }), hash);
    assert.ok(C.decryptBuffer(fs.readFileSync(f('b')), password).equals(data));
    fs.writeFileSync(f('old'), C.encryptBuffer(data, password)); // ملف بالطريقة السابقة
    assert.equal(C.decryptFile(f('old'), f('c'), { password }), hash);
    assert.ok(fs.readFileSync(f('c')).equals(data));
  }
  const bad = fs.readFileSync(f('b')); bad[bad.length >> 1] ^= 1; fs.writeFileSync(f('bad'), bad);
  assert.throws(() => C.decryptFile(f('bad'), f('x'), { password }), /كلمة السر غير صحيحة أو الملف تالف/);
  assert.throws(() => C.decryptFile(f('b'), f('x'), { password: 'other-pass' }), /كلمة السر/);
  assert.throws(() => C.decryptFile(f('a'), f('x'), { password }), /ليس نسخة مشفّرة/);
  assert.ok(!fs.existsSync(f('x')));
  fs.rmSync(dir, { recursive: true });
});

test('الطباعة أجزاءً: لا تضيع صفحة ولا سطر', () => {
  const pages = Array.from({ length: 103 }, (_, i) => `<div class="page p">ص${i}</div>`).join(''), html = `<html><head></head><body>${pages}</body></html>`;
  const parts = splitPages(html);
  assert.ok(parts.length > 1); assert.equal(parts.map(p => p.replace(/^<html><head><\/head><body>|<\/body><\/html>$/g, '')).join(''), pages);
  const rows = Array.from({ length: 2500 }, (_, i) => `<tr><td>${i}</td></tr>`).join(''), log = `<header><h1>س</h1><p>ت</p></header><table><thead><tr><th>ع</th></tr></thead><tbody>${rows}</tbody></table>`;
  const cut = splitRows(log);
  assert.equal(cut.map(p => p.slice(p.indexOf('<tbody>') + 7, p.indexOf('</tbody>'))).join(''), rows);
  assert.equal(cut.filter(p => p.includes('<h1>')).length, 1); assert.ok(cut.every(p => p.includes('<thead>')));
  assert.deepEqual(splitPages('<body><div class="page ">1</div></body>').length, 1);
  assert.ok(needMB(parts) >= 400);
});

test('دمج PDF: صفحات كل الأجزاء بترتيبها وفهرس صحيح، والبنية الغريبة مرفوضة', () => {
  const pdf = text => {
    const objs = ['<</Type /Catalog /Pages 2 0 R>>', '<</Type /Pages /Kids [3 0 R] /Count 1>>', '<</Type /Page /Parent 2 0 R /Contents 4 0 R>>', `<</Length ${text.length}>>\nstream\n${text}\nendstream`];
    let s = '%PDF-1.4\n'; const at = objs.map((o, i) => { const p = s.length; s += `${i + 1} 0 obj\n${o}\nendobj\n`; return p; }), x = s.length;
    return Buffer.from(`${s}xref\n0 5\n0000000000 65535 f \n${at.map(p => String(p).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<</Size 5 /Root 1 0 R>>\nstartxref\n${x}\n%%EOF\n`, 'latin1');
  };
  const out = mergePdf([pdf('A 9 0 R'), pdf('B'), pdf('C')]).toString('latin1');
  assert.match(out, /\/Count 3>>/); assert.ok(out.includes('A 9 0 R')); // بيانات الصفحة لا تُمس
  assert.ok(out.indexOf('stream\nA') < out.indexOf('stream\nB') && out.indexOf('stream\nB') < out.indexOf('stream\nC'));
  const x = Number(/startxref\s+(\d+)/.exec(out)[1]); assert.equal(out.substr(x, 4), 'xref');
  out.slice(x).split('\n').slice(3).forEach((l, i) => { if (/ n $/.test(l)) assert.ok(out.startsWith(`${i + 1} 0 obj`, Number(l.slice(0, 10))), 'object ' + (i + 1)); });
  assert.throws(() => mergePdf([pdf('A'), Buffer.from('not a pdf')]), /PDF merge/);
});

test('أخطاء النظام بالعربية من أي عملية، ورسائل المستخدم كما هي', () => {
  for (const [m, re] of [['database or disk is full', /القرص ممتلئ/], ['ENOSPC: no space left on device', /القرص ممتلئ/], ['disk I/O error', /القراءة من القرص/], ['attempt to write a readonly database', /للقراءة فقط/], ['database is locked', /مشغول/], ['Array buffer allocation failed', /ذاكرة/]])
    assert.match(systemMessage(new Error(m)), re);
  assert.equal(systemMessage(new Error('شيء آخر')), null);
  assert.equal(systemMessage(Object.assign(new Error('disk is full'), { name: 'UserError' })), null);
  const { api } = newApi(), db = api._internal.db, id = add(api);
  db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); db.exec(`PRAGMA max_page_count=${Object.values(db.get('PRAGMA page_count'))[0]}`);
  const big = 'س'.repeat(400000);
  assert.throws(() => api.saveEmployee({ id, review_notes: [big] }), e => /القرص ممتلئ/.test(e.message) && !/full/i.test(e.message));
  assert.throws(() => { for (let i = 0; i < 5000; i++) api.bulkUpdateEmployees([{ id, qualification: 'ش'.repeat(90) + i }]); }, e => /^القرص ممتلئ/.test(e.message));
});

test('تنبيه قدرة الحاسبة: القرص والذاكرة والبطء، ولا تنبيه في الحال الطبيعي', () => {
  const dir = tmp(), GB = 1024 ** 3; fs.writeFileSync(path.join(dir, 'hr.db'), Buffer.alloc(1000));
  const make = s => createCapacity({ dbPath: path.join(dir, 'hr.db'), backupDir: dir, getDb: () => ({ get: () => ({ n: 34 }) }), system: { total: () => 4 * GB, free: () => 2 * GB, disk: () => 50 * GB, ...s } });
  assert.deepEqual(make({}).getCapacity().messages, []);
  assert.match(make({ disk: () => 50 * 1024 * 1024 }).getCapacity().messages[0].text, /المساحة الفارغة/);
  assert.match(make({ free: () => 100 * 1024 * 1024 }).getCapacity().messages[0].text, /الذاكرة المتاحة/);
  assert.deepEqual(make({ disk: () => { throw new Error('x'); } }).getCapacity().messages, []);
  const c = make({}); c.noteTime('getHome', 4000); c.noteTime('unknown', 90000); assert.equal(c.getCapacity().messages.length, 0);
  c.noteTime('getHome', 9000); assert.match(c.getCapacity().messages[0].text, /يفوق قدرة هذه الحاسبة: «فتح الرئيسية» استغرق 9 ثانية/);
  assert.equal(c.printWarning(1000), null); assert.match(c.printWarning(3000), /يفوق قدرة هذه الحاسبة/);
  c.acceptPrint(3000); assert.equal(c.printWarning(3000), null); assert.ok(c.printWarning(4000));
  fs.rmSync(dir, { recursive: true });
});

test('نسخة الإغلاق إن فشلت يُنبَّه عنها عند التشغيل التالي', () => {
  const { createApi } = require('../src/data/api');
  const { api, dir } = newApi(); add(api); api.shutdown();
  const opts = { dataDir: dir, seedDir: path.join(__dirname, '..', 'seed'), initialDir: null };
  let b = createApi(opts); assert.ok(!b.getCapacity().messages.some(m => /آخر إغلاق/.test(m.text))); b.shutdown();
  const later = Date.now() / 1000 + 3600; fs.utimesSync(path.join(dir, 'hr.db'), later, later);
  b = createApi(opts); assert.ok(b.getCapacity().messages.some(m => /لم تُحفظ نسخة احتياطية عند آخر إغلاق/.test(m.text))); b.shutdown();
});
