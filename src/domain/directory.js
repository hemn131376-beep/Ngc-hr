'use strict';
// تخطيط صفحة PDF لدليل الموظفين (دالة نقية). الترتيب: الصباحيون، البوابات 1–4، الكاميرات 1–4، وصف المسؤول رمادي
const { SECTIONS, ROLES, TITLE_NAMES } = require('./roles');
const { esc, fontCss, logoSymbol, pageCss, tableCss, headHtml } = require('./print-theme');
const wajbaText = r => (r.grp === 'morning' ? 'صباحي' : r.wajba ? `الوجبة ${r.wajba}` : 'غير محددة');
const COLUMNS = ['title', 'role', 'no', 'staff', 'wajba', 'section'];

function renderDirectoryHtml({ rows, company, unit, date, color, cols, grouped, digits = v => v, assets = {} }) {
  const on = { title: false, role: true, no: true, staff: false, wajba: true, section: false, ...cols };
  const t = v => esc(digits(String(v))), num = v => `<bdi>${v ? t(v) : '—'}</bdi>`;
  const defs = {
    title: ['العنوان', 't', r => esc(r.title) || '—'], role: ['المنصب', 'r', r => esc(ROLES[r.responsibility] || '')], no: ['الرقم الوظيفي', 'c', r => num(r.employee_no)], staff: ['رقم الموظف', 'c', r => num(r.staff_no)],
    wajba: ['الوجبة', 'c', r => t(wajbaText(r))], section: ['الوحدة', 'c', r => esc(SECTIONS[r.section] || '—')]
  };
  const list = COLUMNS.filter(k => on[k]).map(k => defs[k]);
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><style>${fontCss(assets.fonts)}
@page{size:A4;margin:10mm}${pageCss(color)}${tableCss(color)}
tbody td{height:6.4mm;padding-block:.3mm}.n{width:9mm}.c{white-space:nowrap}.t:not(.nm){font-size:8.5pt}.nm{white-space:nowrap}.nm.long{white-space:normal;min-width:42mm}.r{font-size:8pt}.nm small{font-weight:500}tr.grp td{text-align:start}</style></head><body>${logoSymbol(assets.logo, color)}
${headHtml({ logo: assets.logo, company, unit, title: 'دليل الموظفين', sub: `العدد: ${digits(String(rows.length))}`, date: digits(String(date).split('-').reverse().join('/')) })}
${rows.length ? `<table><thead><tr><th class="n">ت</th><th>الاسم الثلاثي</th>${list.map(d => `<th>${d[0]}</th>`).join('')}</tr></thead><tbody>${rows.map((r, i) => `${grouped && r.title_group !== rows[i - 1]?.title_group ? `<tr class="grp"><td colspan="${list.length + 2}">${esc(TITLE_NAMES[r.title_group])} (${t(rows.filter(x => x.title_group === r.title_group).length)})</td></tr>` : ''}<tr${r.responsibility ? ' class="lead"' : ''}><td class="n">${t(i + 1)}</td><td class="nm${r.name.length > 34 ? ' long' : ''}">${esc(r.name)}${r.responsibility && !on.role ? `<br><small>${esc(ROLES[r.responsibility])}</small>` : ''}</td>${list.map(d => `<td class="${d[1]}">${d[2](r)}</td>`).join('')}</tr>`).join('')}</tbody></table>` : '<p>لا توجد بيانات</p>'}</body></html>`;
}
module.exports = { ROLES, SECTIONS, COLUMNS, renderDirectoryHtml, wajbaText };
