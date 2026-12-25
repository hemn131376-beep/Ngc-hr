'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { newApi, sampleEmp } = require('./helpers');
const { readZipEntries } = require('../src/data/zip');
const q = { from: '2026-12-01', to: '2026-12-31' };
const docx = f => { const x = readZipEntries(fs.readFileSync(f)).read('word/document.xml').toString('utf8'); fs.unlinkSync(f); return x; };

test('أسماء المسؤولين: الأصلية، ثم الجديدة في كل المطبوعات', () => {
  const { api } = newApi(), tmp = path.join(os.tmpdir(), `off-${process.pid}.docx`);
  const m = api.saveEmployee(sampleEmp({ full_name: 'سامي', group: 'morning' })), s = api.saveEmployee(sampleEmp({ full_name: 'رامي', group: 'shift' })); api.assignWajba(s, 1);
  const all = () => { const out = [api.formHtml({ ...q, group: 'morning' }), api.formHtml({ ...q, group: 'shift' }), api.evalHtml({ year: 2026, content: 'annual' })];
    for (const group of ['morning', 'shift']) { api.exportFormDocx({ ...q, group }, tmp); out.push(docx(tmp)); } api.exportEvalDocx({ year: 2026, content: 'annual' }, tmp); out.push(docx(tmp)); return out; };
  for (const x of all()) for (const n of ['أركان نجم رشيد', 'وريا جلال محمد']) assert.ok(x.includes(n), n);
  // اسم قديم مكتوب في إعدادات التقييم لا يبقى
  const t = api.getEvalText(); api.saveEvalText({ ...t, sigs: t.sigs.map(x => ({ ...x, name: 'اسم قديم' })) });
  api.saveOfficials({ sig_dept: '  مدير   جديد <&> ', sig_admin: 'إداري "جديد"', sig_section: 'شعبة جديد' });
  const esc = v => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  all().forEach((x, i) => { assert.ok(x.includes(esc('مدير جديد <&>')), 'dept ' + i); assert.ok(x.includes('إداري "جديد"') || x.includes('إداري &quot;جديد&quot;'), 'admin ' + i);
    assert.doesNotMatch(x, /أركان نجم رشيد|وريا جلال محمد|غسان كمال توفيق|اسم قديم/, 'old ' + i); });
  api.saveOfficials({ sig_dept: '', sig_admin: '', sig_section: '' });
  for (const x of all()) assert.ok(x.includes('أركان نجم رشيد'));
  assert.throws(() => api.saveOfficials({ sig_dept: 'ا'.repeat(61) }), /60/);
});

test('تغيير مسؤول الشعبة ينقل المسؤولية إن كان موظفاً', () => {
  const { api } = newApi();
  const a = api.saveEmployee(sampleEmp({ full_name: 'غسان كمال توفيق', responsibility: 'head' })), b = api.saveEmployee(sampleEmp({ full_name: 'بلال رمضان نورالدين' }));
  assert.equal(api.saveOfficials({ sig_section: 'بلال رمضان' }).head.state, 'moved');
  assert.equal(api.getEmployee(a).responsibility, null); assert.equal(api.getEmployee(b).responsibility, 'head');
  assert.deepEqual(api.saveOfficials({ sig_section: 'شخص خارجي' }).head, { state: 'none', current: 'بلال رمضان نورالدين' });
  assert.equal(api.getEmployee(b).responsibility, 'head');
  assert.equal(api.saveOfficials({ sig_dept: 'x' }).head.state, 'same');
});
