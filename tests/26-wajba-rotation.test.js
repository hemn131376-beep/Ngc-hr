'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { newApi } = require('./helpers');
const { addDays } = require('../src/domain/dates');
const day = '2026-12-22', on = (api, d) => api.getHome(d).wajba;
test('الافتراضي: 22/12/2026 للوجبة 2 ثم 3 و4 و1، ولا يوم بلا وجبة', () => {
  const { api } = newApi();
  assert.deepEqual([0, 1, 2, 3, 4].map(i => on(api, addDays(day, i))), [2, 3, 4, 1, 2]);
  for (let i = -400; i <= 400; i++) assert.ok(on(api, addDays(day, i)), addDays(day, i));
});
test('تغيير وجبة اليوم يرتب الأربع من اليوم فصاعداً ويبقي الأيام السابقة', () => {
  const { api } = newApi(), before = on(api, addDays(day, -1));
  api.setWajbaDates({ 1: addDays(day, 2), 2: addDays(day, 3), 3: day, 4: addDays(day, 1) }, day);
  assert.deepEqual([0, 1, 2, 3].map(i => on(api, addDays(day, i))), [3, 4, 1, 2]);
  assert.equal(on(api, addDays(day, -1)), before);
});
test('عرض الفترة: يطابق الدوران لسنة كاملة ويرفض الفترة الأطول', () => {
  const { api } = newApi(), year = api.getRotation('2027-01-01', '2027-12-31');
  assert.equal(year.length, 365);
  for (const d of year) assert.equal(d.wajba, on(api, d.date), d.date);
  year.slice(1).forEach((d, i) => assert.equal(d.wajba, year[i].wajba % 4 + 1, d.date));
  assert.throws(() => api.getRotation('2027-01-01', '2028-06-01'), /فترة غير صالحة/);
});
