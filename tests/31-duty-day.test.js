'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { dutyDay } = require('../src/domain/dates');
const { newApi, sampleEmp } = require('./helpers');

test('تسليم الوجبات الساعة 7 صباحاً', () => {
  const at = (d, h, m) => dutyDay(new Date(2026, 11, d, h, m));
  assert.equal(at(23, 0, 0), '2026-12-22'); assert.equal(at(23, 6, 59), '2026-12-22');
  assert.equal(at(23, 7, 0), '2026-12-23'); assert.equal(at(23, 23, 59), '2026-12-23');
  assert.equal(dutyDay(new Date(2027, 0, 1, 3)), '2026-12-31');
  const { api } = newApi();
  assert.equal(api.getHome(at(23, 6, 59)).wajba, 2); assert.equal(api.getHome(at(23, 7, 0)).wajba, 3);
});

test('دليل PDF يتبع الأعمدة المختارة', () => {
  const { api } = newApi(); api.saveEmployee(sampleEmp({ employee_no: '555', section: 'gate' }));
  const html = cols => api.reportHtml('directory', { cols });
  const a = html({ no: true, wajba: true, section: false }); assert.match(a, /555/); assert.match(a, /الوجبة<\/th>/); assert.doesNotMatch(a, /الوحدة<\/th>/);
  const b = html({ no: false, wajba: false, section: true }); assert.doesNotMatch(b, />555<|الوجبة<\/th>/); assert.match(b, /وحدة البوابات الإلكترونية<\/td>/);
});

test('استمارة الدوام حسب الوحدة والوجبة', () => {
  const { api } = newApi(), q = { group: 'shift', from: '2026-12-01', to: '2026-12-31' };
  const add = (full_name, section, w) => { const id = api.saveEmployee(sampleEmp({ full_name, section, group: 'shift' })); api.assignWajba(id, w); return id; };
  add('كامل', 'cameras', 1); add('باسل', 'gate', 2); add('كريم', 'cameras', 2); add('نبيل', '', 1);
  const names = f => api.buildForm({ ...q, ...f }).rows.map(r => r.name).sort();
  assert.equal(names({}).length, 4);
  assert.deepEqual(names({ section: 'cameras' }), ['كامل', 'كريم']); assert.deepEqual(names({ section: 'gate' }), ['باسل']);
  assert.deepEqual(names({ section: 'cameras', wajba: '2' }), ['كريم']);
  assert.deepEqual(api.buildForm({ ...q, section: 'gate' }).noUnit, ['نبيل']); assert.deepEqual(api.buildForm(q).noUnit, []);
  const html = api.formHtml({ ...q, section: 'cameras', wajba: 2 }); assert.match(html, /وحدة الكاميرات — الوجبة 2/); assert.doesNotMatch(html, /باسل/);
  assert.throws(() => api.buildForm({ ...q, section: 'x' }), /وحدة/); assert.throws(() => api.buildForm({ ...q, wajba: 9 }), /وجبة/);
  const f = require('node:path').join(require('node:os').tmpdir(), `u-${process.pid}.docx`);
  api.exportFormDocx({ ...q, group: 'both', section: 'gate' }, f); assert.ok(require('node:fs').statSync(f).size > 5000); require('node:fs').unlinkSync(f);
});
