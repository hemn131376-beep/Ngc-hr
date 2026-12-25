'use strict';
/* واتساب نصف آلي: اختيار قالب ← نص قابل للتعديل ← فتح محادثة واتساب. المستخدم يضغط «إرسال» بنفسه. */
async function waDialog(empId, templateId, leaveId, courseId) {
  const opts = leaveId ? { leaveId } : courseId ? { courseId } : undefined;
  let info = await call('getWaMessage', empId, templateId || null, opts);
  const tpl = h('select', { 'aria-label': 'القالب' }), ta = h('textarea', { rows: 6, class: 'wa-text' });
  const note = h('div', { class: 'warnbox small' }), openBtn = h('button', { class: 'btn', id: 'waOpen' }, 'فتح واتساب');
  const phoneLine = h('p', { class: 'small' });
  function paint() {
    clear(tpl).append(...info.templates.map(t => opt(t.id, t.title + (t.available ? '' : ' (غير متاح)'), t.id === info.template)));
    ta.value = info.text;
    note.hidden = !info.missing; note.textContent = info.missing || '';
    phoneLine.textContent = info.wa ? `الرقم: ${info.employee.phone} ← واتساب ${info.wa}` : 'لا يوجد رقم هاتف صالح لهذا الموظف — أضفه من «تعديل» في ملف الموظف.';
    openBtn.disabled = !info.wa;
  }
  paint();
  tpl.addEventListener('change', safe(async () => { info = await call('getWaMessage', empId, tpl.value, opts); paint(); }));
  openBtn.addEventListener('click', safe(async () => {
    const r = await window.hr.openWhatsApp(info.wa, ta.value);
    if (!r.ok) throw new Error(r.error);
    await call('logWaOpen', empId, info.template);
    toast('فُتح واتساب — اضغط «إرسال» هناك');
  }));
  const m = modal('واتساب: ' + info.employee.name, h('div', {},
    phoneLine, field('القالب', tpl), note, field('نص الرسالة (يمكنك تعديله قبل الفتح)', ta),
    h('div', { class: 'actions' }, openBtn, h('button', { class: 'btn sec', onclick: () => m.close() }, 'إغلاق'))), { narrow: true });
}
