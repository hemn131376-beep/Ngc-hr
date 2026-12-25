'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs'), path = require('node:path');
const { newApi, sampleEmp } = require('./helpers');
const P = require('../src/domain/photo');
const { processPhoto } = require('../src/main/photo');

// JPEG بنيوي: SOI [+ EXIF] + SOF0 + SOS. يكفي للرأس (لا يُفك ترميزه هنا)
function jpeg({ width = 800, height = 600, orientation, extra = 0 } = {}) {
  const seg = (m, body) => { const h = Buffer.from([0xFF, m, 0, 0]); h.writeUInt16BE(body.length + 2, 2); return Buffer.concat([h, body]); };
  const parts = [Buffer.from([0xFF, 0xD8])];
  if (orientation) {
    const t = Buffer.alloc(26); t.write('II'); t.writeUInt16LE(42, 2); t.writeUInt32LE(8, 4); t.writeUInt16LE(1, 8);
    t.writeUInt16LE(0x0112, 10); t.writeUInt16LE(3, 12); t.writeUInt32LE(1, 14); t.writeUInt16LE(orientation, 18);
    parts.push(seg(0xE1, Buffer.concat([Buffer.from('Exif\0\0'), t])));
  }
  const sof = Buffer.alloc(9); sof[0] = 8; sof.writeUInt16BE(height, 1); sof.writeUInt16BE(width, 3);
  parts.push(seg(0xC0, sof), Buffer.from([0xFF, 0xDA]), Buffer.alloc(extra));
  return Buffer.concat(parts);
}
const ON = () => { const x = newApi(); x.id = x.api.saveEmployee(sampleEmp()); x.api.setPhotosEnabled(true); return x; };

test('الصورة: معطّلة افتراضياً والدوال مرفوضة ولا أثر في PDF', () => {
  const { api } = newApi();
  const id = api.saveEmployee(sampleEmp());
  assert.equal(api.getPhotosEnabled(), false);
  for (const fn of [() => api.getEmployeePhoto(id), () => api.saveEmployeePhoto(id, jpeg()), () => api.deleteEmployeePhoto(id)])
    assert.throws(fn, /غير مفعّلة/);
  assert.doesNotMatch(api.employeeReportDocument(id).html, /<img/);
  api.shutdown();
});

test('الصورة: التعطيل يخفي ولا يحذف، وتظهر في PDF عند التفعيل فقط', () => {
  const { api, id } = ON();
  api.saveEmployeePhoto(id, jpeg());
  assert.match(api.employeeReportDocument(id).html, /<img class="photo" alt="" src="data:image\/jpeg;base64,/);
  assert.doesNotMatch(api.employeeReportDocument(id, { sections: { photo: false } }).html, /<img/);
  api.setPhotosEnabled(false);
  assert.doesNotMatch(api.employeeReportDocument(id).html, /<img/);
  api.setPhotosEnabled(true);
  assert.ok(api.getEmployeePhoto(id));
  api.deleteEmployeePhoto(id);
  assert.equal(api.getEmployeePhoto(id), null);
  // بلا صورة: الشعار مكانها، ويختفي بإلغاء الخيار أو التعطيل
  assert.match(api.employeeReportDocument(id).html, /<div class="photo logo"><img alt="" src="data:image\/png;base64,/);
  assert.doesNotMatch(api.employeeReportDocument(id, { sections: { photo: false } }).html, /<img/);
  api.setPhotosEnabled(false);
  assert.doesNotMatch(api.employeeReportDocument(id).html, /<img/);
  api.shutdown();
});

test('الصورة: لا تدخل JSON ولا بياناتها سجل التدقيق، وتبقى بعد النسخ والاستعادة', () => {
  const { api, id } = ON();
  const data = jpeg({ extra: 500 });
  api.saveEmployeePhoto(id, data);
  api.saveEmployeePhoto(id, jpeg({ extra: 600 }));
  const actions = api.getEmployee(id).audit.map(a => a.action);
  assert.ok(actions.includes('photo-add') && actions.includes('photo-change'));
  const b64 = data.toString('base64').slice(0, 40);
  assert.doesNotMatch(JSON.stringify(api.listAudit()), new RegExp(b64.replace(/[+/]/g, '\\$&')));
  assert.equal(api.exportData().tables.employee_photos, undefined);
  api.backupNow();
  const name = api.backups().find(b => b.kind === 'manual').name;
  const kept = api.getEmployeePhoto(id);
  api.deleteEmployeePhoto(id);
  api.restoreBackup(name);
  assert.equal(api.getEmployeePhoto(id), kept);
  api.shutdown();
});

test('الصورة: الحفظ يرفض غير JPEG والكبير، ويحترم القفل', () => {
  const { api, id } = ON();
  assert.throws(() => api.saveEmployeePhoto(id, Buffer.from('not an image')), { name: 'UserError' });
  assert.throws(() => api.saveEmployeePhoto(id, jpeg({ extra: P.MAX_OUTPUT })), { name: 'UserError' });
  assert.throws(() => api.saveEmployeePhoto(9999, jpeg()), { name: 'UserError' });
  api.setPin('1234'); api.lock();
  assert.throws(() => api.getEmployeePhoto(id), /مقفل/);
  api.shutdown();
});

test('الصورة: الرأس والاتجاه وحذف EXIF والقص', () => {
  const b = jpeg({ width: 800, height: 600, orientation: 6 });
  assert.deepEqual(P.dimensions(b), { width: 800, height: 600 });
  assert.equal(P.orientation(b), 6);
  assert.equal(P.orientation(P.stripExif(b)), 1);
  assert.deepEqual(P.dimensions(P.stripExif(b)), { width: 800, height: 600 });
  assert.equal(P.orientation(jpeg()), 1);
  assert.deepEqual(P.centerCrop(800, 600, 3, 4), { x: 175, y: 0, width: 450, height: 600 });
  assert.deepEqual(P.centerCrop(600, 800, 4, 3), { x: 0, y: 175, width: 600, height: 450 });
});

test('الصورة: تدوير البكسلات ودمج الشفافية على الأبيض', () => {
  // صورة 2×1: أحمر ثم أزرق (BGRA)
  const src = Buffer.from([0, 0, 255, 255, 255, 0, 0, 255]);
  const r = P.orientBitmap(src, 2, 1, 6); // 90° باتجاه الساعة: الأحمر فوق
  assert.deepEqual([r.width, r.height, ...r.data], [1, 2, 0, 0, 255, 255, 255, 0, 0, 255]);
  assert.deepEqual([...P.orientBitmap(Buffer.alloc(4), 1, 1, 1).data], [255, 255, 255, 255]);
});

test('الصورة: المعالجة ترفض التالف والضخم وتُخرج 900×1200 مع اتجاه مصحَّح', () => {
  const made = [];
  const img = (width, height) => ({ isEmpty: () => false, getSize: () => ({ width, height }), crop: c => img(c.width, c.height),
    resize: o => img(o.width, o.height), toBitmap: () => Buffer.alloc(width * height * 4), toJPEG: () => jpeg({ width, height }) });
  const native = { createFromBuffer: b => { assert.equal(P.orientation(b), 1); const d = P.dimensions(b); return img(d.width, d.height); },
    createFromBitmap: (_b, s) => { made.push(s); return img(s.width, s.height); } };
  processPhoto(jpeg({ width: 4000, height: 3000, orientation: 6 }), native);
  assert.deepEqual(made.at(-1), { width: 900, height: 1200 });
  processPhoto(jpeg({ width: 300, height: 400 }), native); // الصغيرة لا تُكبَّر
  assert.deepEqual(made.at(-1), { width: 300, height: 400 });
  assert.throws(() => processPhoto(Buffer.from('x'), native), { name: 'UserError' });
  assert.throws(() => processPhoto(jpeg({ width: 20000, height: 20000 }), native), /أبعاد/);
  assert.throws(() => processPhoto(Buffer.alloc(P.MAX_INPUT + 1), native), /10MB/);
  assert.throws(() => processPhoto(jpeg(), { createFromBuffer: () => ({ isEmpty: () => true }) }), /تالف/);
});
