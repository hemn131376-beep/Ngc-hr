'use strict';
// بطاقة الإعدادات: أسماء المسؤولين. تُكتب مرة واحدة وتظهر في كل المطبوعات
const OFFICIALS = [['sig_dept', 'مدير القسم'], ['sig_admin', 'مسؤول الوحدة الإدارية'], ['sig_section', 'مسؤول شعبة المراقبة الإلكترونية']];
async function officialsCard() {
  const [now, emps] = await Promise.all([call('getOfficials'), call('listEmployees', {})]);
  const inputs = Object.fromEntries(OFFICIALS.map(([k]) => [k, h('input', { type: 'text', id: k, value: now[k].name, placeholder: now[k].original, maxlength: '60', ...(k === 'sig_section' ? { list: 'headNames' } : {}) })]));
  const save = async values => {
    const { head } = await call('saveOfficials', values);
    if (head.state === 'moved') toast(`حُفظت الأسماء. انتقلت مسؤولية الشعبة إلى ${head.name}${head.from ? ` بدلاً من ${head.from}` : ''}`);
    else if (head.state === 'none') toast(`حُفظت الأسماء. الاسم الجديد لمسؤول الشعبة ليس في قائمة الموظفين${head.current ? `، فبقيت المسؤولية في ملف ${head.current}` : ''}`);
    else toast('حُفظت الأسماء');
    await render();
  };
  return h('div', { class: 'card', id: 'officials' }, h('h2', {}, 'أسماء المسؤولين'),
    h('p', { class: 'muted small' }, 'تظهر في تواقيع استمارة الدوام والتقييم (PDF وWord). الخانة الفارغة ترجع إلى الاسم الأصلي.'),
    h('div', { class: 'grid' }, OFFICIALS.map(([k, t]) => field(t, inputs[k]))),
    h('datalist', { id: 'headNames' }, emps.map(e => h('option', { value: e.full_name }))),
    h('div', { class: 'actions' }, btn('حفظ الأسماء', () => save(Object.fromEntries(OFFICIALS.map(([k]) => [k, inputs[k].value]))), { class: 'btn', id: 'saveOfficials' }),
      OFFICIALS.some(([k]) => now[k].name !== now[k].original) ? btn('إرجاع الأسماء الأصلية', async () => { if (await confirmBox('إرجاع الأسماء الأصلية الثلاثة؟', 'إرجاع')) await save(Object.fromEntries(OFFICIALS.map(([k]) => [k, '']))); }, { class: 'btn sec', id: 'resetOfficials' }) : null));
}
