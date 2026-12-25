'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const Z = require('../src/domain/zoom');
test('حجم الواجهة: حتى 500%، ولا يتجاوز الحدين، والاختصارات بأي لوحة مفاتيح', () => {
  let v = 100; for (let i = 0; i < 30; i++) v = Z.next(v, 'in'); assert.equal(v, 500); for (let i = 0; i < 30; i++) v = Z.next(v, 'out'); assert.equal(v, 50);
  assert.deepEqual([Z.next(300, 'reset'), Z.next(300), Z.next('bad', 'in'), Z.valid(9999)], [100, 300, 110, 100]);
  const k = o => Z.stepOf({ type: 'keyDown', control: true, ...o });
  assert.deepEqual([k({ key: '+' }), k({ key: '=', code: 'Equal' }), k({ key: 'x', code: 'NumpadAdd' }), k({ key: '-' }), k({ key: '٠', code: 'Digit0' }), k({ key: 'a' })], ['in', 'in', 'in', 'out', 'reset', null]);
  assert.equal(Z.stepOf({ type: 'keyDown', key: '+' }), null); assert.equal(Z.stepOf({ type: 'keyUp', control: true, key: '+' }), null);
});
test('الواجهة بلا صور نقطية: الشعار وصورة «بلا صورة» رسم متجه خالص', () => {
  const ui = path.join(__dirname, '../src/ui');
  for (const f of ['logo.svg', 'photo-placeholder.svg']) { const s = fs.readFileSync(path.join(ui, f), 'utf8'); assert.match(s, /^<svg/); assert.ok(!/<image|data:|<script|href/.test(s)); }
  for (const f of fs.readdirSync(ui).filter(f => /\.(js|css|html)$/.test(f))) for (const m of fs.readFileSync(path.join(ui, f), 'utf8').matchAll(/[\w-]+\.(png|jpe?g|gif|webp)/g)) assert.fail(`${f}: ${m[0]}`);
});
