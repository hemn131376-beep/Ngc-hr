'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const { newApi, DOCX } = require('./helpers');
const { renderFormHtml } = require('../src/domain/formhtml');
const R = require('../src/domain/roster');

const model = (from, to, merges = []) => {
  const days = R.periodDays(from, to);
  return { group: 'morning', days, title: 't', text: {}, rows: [{ name: 'n', title: 't', merges, cells: days.map(() => 'X') }] };
};
const headDays = html => [...html.matchAll(/<th class="d we">(\d\d)<\/th>/g)].map(m => m[1]);

test('الجمعة والسبت تُظلَّل في الرأس والخلايا، ولو عبرت الفترة شهرين', () => {
  const html = renderFormHtml(model('2026-11-25', '2026-12-24'));
  assert.deepEqual(headDays(html), ['27', '28', '04', '05', '11', '12', '18', '19']);
  assert.equal((html.match(/<td class="d we">X<\/td>/g) || []).length, 8);
});

test('النمطان مع إجازة تبدأ أو تنتهي في عطلة', () => {
  // من الجمعة 4 إلى الاثنين 7، ومن الأربعاء 9 إلى السبت 12
  const m = model('2026-12-01', '2026-12-31', [{ i: 3, n: 4, label: 'أ' }, { i: 8, n: 4, label: 'ب' }]);
  const clear = renderFormHtml(m);
  assert.match(clear, /<td class="d m" colspan="4">أ<\/td>/);
  assert.match(clear, /td\.m\{[^}]*border:2px solid #000/);
  const shaded = renderFormHtml(m, { weekendStyle: 'shaded' });
  assert.doesNotMatch(shaded, /border:2px solid/);
  assert.ok(shaded.includes('to left,#d6d6d6 0% 25%,#d6d6d6 25% 50%,#fff 50% 75%,#fff 75% 100%)">أ</td>'));
  assert.ok(shaded.includes('to left,#fff 0% 25%,#fff 25% 50%,#d6d6d6 50% 75%,#d6d6d6 75% 100%)">ب</td>'));
});

test('استمارة المناوبين بلا تظليل في النمطين', () => {
  const m = { ...model('2026-12-01', '2026-12-31', [{ i: 3, n: 4, label: 'أ' }]), group: 'shift' };
  for (const weekendStyle of ['clear', 'shaded']) {
    const html = renderFormHtml(m, { weekendStyle });
    assert.doesNotMatch(html, /class="d we"|linear-gradient|border:2px/);
    assert.match(html, /td\.m\{[^}]*background:#e8e8e8\}/);
    assert.match(html, /<td class="d m" colspan="4">أ<\/td>/);
  }
});

test('إعداد weekend_leave_style: الافتراضي، الحفظ، ورفض غير الصالح', () => {
  const { api, dir } = newApi();
  assert.equal(api.getWeekendStyle(), 'clear');
  api.setWeekendStyle('shaded');
  assert.equal(api.getWeekendStyle(), 'shaded');
  assert.throws(() => api.setWeekendStyle('x'), /غير صالح/);
  api.shutdown(); fs.rmSync(dir, { recursive: true, force: true });
});

test('يمكن إيقاف التظليل فتعود الاستمارة لشكلها الأصلي', () => {
  const m = model('2026-12-01', '2026-12-31', [{ i: 3, n: 4, label: 'أ' }]);
  const html = renderFormHtml(m, { weekendShading: false, weekendStyle: 'shaded' });
  assert.doesNotMatch(html, /class="d we"|linear-gradient|border:2px solid/);
  assert.match(html, /td\.m\{[^}]*background:#e8e8e8\}/);
  const { api, dir } = newApi();
  assert.equal(api.getWeekendShading(), true);
  api.setWeekendShading(false);
  assert.equal(api.getWeekendShading(), false);
  assert.throws(() => api.setWeekendShading('off'), /غير صالح/);
  api.shutdown(); fs.rmSync(dir, { recursive: true, force: true });
});
