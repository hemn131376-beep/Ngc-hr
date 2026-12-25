'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { newApi, sampleEmp } = require('./helpers');

test('التقييم: حفظ جماعي وتعديل دون تكرار، ولا يمس الترقية', () => {
  const { api } = newApi();
  api.saveEmployee(sampleEmp());
  const id = api.listEmployees({})[0].id, before = JSON.stringify(api.promotionReport({ lead: 180 }).rows);
  const save = grade => api.saveEvaluations({ kind: 'monthly', period: '2026-03', items: [{ employee_id: id, grade, note: 'x' }] });
  assert.equal(save('جيد'), 1); assert.equal(save('ممتاز'), 1); assert.equal(save('ممتاز'), 0);
  api.saveEvaluations({ kind: 'annual', period: '2026', items: [{ employee_id: id, grade: 'متوسط' }] });
  const r = api.getEvalSheet(2026).rows[0];
  assert.equal(r.months[2].grade, 'ممتاز'); assert.equal(r.annual.grade, 'متوسط');
  assert.equal(JSON.stringify(api.promotionReport({ lead: 180 }).rows), before);
  assert.match(api.evalHtml({ year: 2026 }), /كانون الأول/);
  assert.doesNotMatch(api.evalHtml({ year: 2026, from: 1, to: 3 }), /نيسان/);
  assert.throws(() => api.evalHtml({ year: 2026, from: 5, to: 2 }));
  api.shutdown();
});

test('التقييم: التواقيع ظاهرة افتراضياً بالأسماء وتتكرر في كل ورقة عند الطلب', () => {
  const { api } = newApi();
  for (let i = 0; i < 30; i++) api.saveEmployee(sampleEmp({ full_name: `موظف تجريبي ${i}`, employee_no: null, allow_duplicate: true }));
  const count = () => api.evalHtml({ year: 2026 }).split('class="s"').length - 1;
  assert.equal(count(), 2);
  assert.match(api.evalHtml({ year: 2026 }), /غسان كمال توفيق/);
  api.saveEvalText({ ...api.getEvalText(), show: false });
  assert.equal(count(), 0);
  const base = api.getEvalText();
  api.saveEvalText({ ...base, show: true, sigs: [...base.sigs, { title: 'نص إضافي' }] });
  assert.equal(count(), 2);
  api.saveEvalText({ ...api.getEvalText(), everyPage: false });
  assert.equal(count(), 1);
  assert.match(api.evalHtml({ year: 2026 }), /نص إضافي/);
  api.shutdown();
});

test('التقييم: الاسم فوق العنوان في التوقيع', () => {
  const { api } = newApi();
  assert.match(api.evalHtml({ year: 2026 }), /غسان كمال توفيق<br><br>مسؤول الشعبة/);
  api.shutdown();
});
