'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { toHindiUi, toLatin } = require('../src/domain/digits');

test('الأرقام: تحويل ذهاباً وإياباً', () => {
  assert.strictEqual(toHindiUi('2026/12/22'), '٢٠٢٦/١٢/٢٢');
  assert.strictEqual(toLatin(toHindiUi('الدرجة 7')), 'الدرجة 7');
});
test('الأرقام: اسم الملف يبقى وباقي الجملة يتحول', () => {
  assert.strictEqual(toHindiUi('حُفظ 3 في form-2026-12.docx'), 'حُفظ ٣ في form-2026-12.docx');
  assert.strictEqual(toHindiUi('C:\\Users\\a1\\hr 2'), 'C:\\Users\\a1\\hr 2');
});
