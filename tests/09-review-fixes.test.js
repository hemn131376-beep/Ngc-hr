'use strict';
// اختبارات إصلاحات المراجعة (R-ZIP, R-PIN, R-ENC, R-DRV)
const test = require('node:test'), assert = require('node:assert/strict');
const zlib = require('node:zlib'), fs = require('node:fs'), path = require('node:path');
const { newApi, DOCX } = require('./helpers');
const { readZipEntries } = require('../src/data/zip');

function forgedZip(payload, { usize, crc = 0, lho = 0 } = {}) {
  const name = Buffer.from('a.xml'), c = zlib.deflateRawSync(payload);
  const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(8, 8); lh.writeUInt16LE(name.length, 26);
  const cd = Buffer.alloc(46); cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(8, 10); cd.writeUInt32LE(crc, 16); cd.writeUInt32LE(c.length, 20); cd.writeUInt32LE(usize, 24); cd.writeUInt16LE(name.length, 28); cd.writeUInt32LE(lho, 42);
  const e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(1, 10); e.writeUInt32LE(cd.length + name.length, 12); e.writeUInt32LE(30 + name.length + c.length, 16);
  return Buffer.concat([lh, name, c, cd, name, e]);
}
test('R-ZIP: قنبلة ضغط تُرفض برسالة عربية', () => {
  const z = forgedZip(Buffer.alloc(60 * 1024 * 1024), { usize: 60 * 1024 * 1024 });
  assert.throws(() => readZipEntries(z), /يتجاوز الحد/);
  const z2 = forgedZip(Buffer.alloc(10 * 1024 * 1024), { usize: 10 });
  assert.throws(() => readZipEntries(z2).read('a.xml'), /تالف/);
});
test('R-ZIP: CRC خاطئ وإزاحة خارج الحدود ترفضان بعربية', () => {
  const p = Buffer.from('hello');
  assert.throws(() => readZipEntries(forgedZip(p, { usize: 5, crc: 123 })).read('a.xml'), /تالف/);
  assert.throws(() => readZipEntries(forgedZip(p, { usize: 5, lho: 0x7fffffff })), /تالف/);
});
test('R-ZIP: docx سليم ما زال يُقرأ', () => {
  const z = readZipEntries(fs.readFileSync(DOCX));
  assert.ok(z.read('word/document.xml').length > 100);
});
test('R-PIN: عدّاد المحاولات يبقى بعد إعادة التشغيل', () => {
  const { api, dir } = newApi();
  api.setPin('4321');
  for (let i = 0; i < 5; i++) assert.throws(() => api.unlock('0000'), /غير صحيح/);
  assert.throws(() => api.unlock('4321'), /محاولات كثيرة/);
  api.shutdown();
  const { createApi } = require('../src/data/api');
  const api2 = createApi({ dataDir: dir, seedDir: path.join(__dirname, '..', 'seed') });
  assert.throws(() => api2.unlock('4321'), /محاولات كثيرة/, 'الحظر يجب أن يبقى بعد إعادة التشغيل');
  api2.shutdown();
});
test('R-ENC: نسخة مشفّرة اختيارية وتُستعاد بكلمة السر فقط', () => {
  const { api, dir } = newApi();
  api.saveEmployee({ full_name: 'سري تجريبي', group: 'morning' });
  const name = api.backupNow('secret123');
  assert.ok(name.endsWith('.enc'));
  const raw = fs.readFileSync(path.join(dir, 'backups', name));
  assert.ok(!raw.includes(Buffer.from('SQLite format')) && !raw.includes(Buffer.from('سري تجريبي', 'utf8')));
  assert.ok(api.backups().find(b => b.name === name).encrypted);
  assert.throws(() => api.restoreBackup(name), /كلمة السر/);
  assert.throws(() => api.restoreBackup(name, 'wrongpass'), /غير صحيحة/);
  assert.equal(api.restoreBackup(name, 'secret123'), true);
  const plain = api.backupNow();
  assert.ok(plain.endsWith('.db'), 'الافتراضي بلا تشفير');
  api.shutdown();
});
test('R-ENC: كلمة سر قصيرة ترفض', () => {
  const { api } = newApi();
  assert.throws(() => api.backupNow('123'), /6 أحرف/);
  api.shutdown();
});
test('R-ENC: كلمة سر قصيرة لا تترك نسخة غير مشفّرة', () => {
  const { api, dir } = newApi();
  const n0 = fs.existsSync(path.join(dir, 'backups')) ? fs.readdirSync(path.join(dir, 'backups')).length : 0;
  assert.throws(() => api.backupNow('12'), /6 أحرف/);
  const n1 = fs.existsSync(path.join(dir, 'backups')) ? fs.readdirSync(path.join(dir, 'backups')).length : 0;
  assert.equal(n1, n0);
  api.shutdown();
});
test('R-XML: أحرف التحكم تُزال من الاستمارة', () => {
  const { renderFormHtml } = require('../src/domain/formhtml');
  const src = fs.readFileSync(path.join(__dirname, '..', 'src/domain/formhtml.js'), 'utf8');
  const esc = new Function(src.match(/const esc = .*;/)[0] + '; return esc;')();
  assert.equal(esc('أ\u0001ب\u000B<&>'), 'أب&lt;&amp;&gt;');
  assert.equal(esc('سطر\nجديد\tتبويب'), 'سطر\nجديد\tتبويب');
  assert.equal(typeof renderFormHtml, 'function');
});
