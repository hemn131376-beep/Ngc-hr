'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { normalizeArabic, compareArabic } = require('../src/domain/arabic');
const { expandTitle } = require('../src/domain/titles');
const { newApi, sampleEmp } = require('./helpers');

test('تطبيع الحروف: أإآ→ا، ى→ي، إزالة التشكيل والتطويل', () => {
  assert.equal(normalizeArabic('أحمد'), 'احمد');
  assert.equal(normalizeArabic('إيمان'), 'ايمان');
  assert.equal(normalizeArabic('آدم'), 'ادم');
  assert.equal(normalizeArabic('مصطفى'), 'مصطفي');
  assert.equal(normalizeArabic('مُحَمَّد'), 'محمد');
  assert.equal(normalizeArabic('محـــمد'), 'محمد');
  assert.equal(normalizeArabic('  علي   عبد  الجبار '), 'علي عبد الجبار');
  assert.equal(normalizeArabic('مهندس تقني \nاقدم'), 'مهندس تقني اقدم');
  assert.equal(normalizeArabic(null), '');
});

test('تطبيع لا يغيّر الحروف الأخرى (ة، ه، ؤ، ئ)', () => {
  assert.equal(normalizeArabic('فاطمة'), 'فاطمة');
  assert.notEqual(normalizeArabic('فاطمة'), normalizeArabic('فاطمه'));
});

test('اختصارات العناوين: ر. = رئيس ، م. = معاون', () => {
  assert.equal(expandTitle('ر. مهندسين'), 'رئيس مهندسين');
  assert.equal(expandTitle('ر.ملاحظين فني'), 'رئيس ملاحظين فني');
  assert.equal(expandTitle('م.ر.مبرمجين'), 'معاون رئيس مبرمجين');
  assert.equal(expandTitle('م. ر.مبرمجين'), 'معاون رئيس مبرمجين');
  assert.equal(expandTitle('م.ر. حراس'), 'معاون رئيس حراس');
  assert.equal(expandTitle('م. مدير'), 'معاون مدير');
  assert.equal(expandTitle('مهندس اقدم'), 'مهندس اقدم');
  assert.equal(expandTitle('مهندس'), 'مهندس'); // لا نقطة = لا استبدال
});

test('الفرز العربي لا ينهار', () => {
  assert.deepEqual(['ياسر', 'احمد', 'بلال'].sort(compareArabic), ['احمد', 'بلال', 'ياسر']);
});

test('منع التكرار: نفس الاسم بعد التطبيع + نفس المجموعة مرفوض، وفي المجموعة الأخرى يحتاج تأكيداً', () => {
  const { api } = newApi();
  api.saveEmployee(sampleEmp({ full_name: 'أحمد علي' }));
  assert.throws(() => api.saveEmployee(sampleEmp({ full_name: 'احمد  عَلي' })), /بنفس الاسم/);
  assert.throws(() => api.saveEmployee(sampleEmp({ full_name: 'احمد علي', group: 'shift' })), /بنفس الاسم.*صباحي/);
  assert.ok(api.saveEmployee(sampleEmp({ full_name: 'احمد علي', allow_duplicate: true })));
});
