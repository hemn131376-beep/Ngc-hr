'use strict';
// HTML للتقارير. كل نص يمر عبر esc
const { esc, fontCss, logoSymbol, pageCss, tableCss, headHtml, colClass } = require('./print-theme');

function renderReportHtml({ title, sections, company = '', unit = '', date = '', color = false, assets = {} }) {
  const table = s => {
    const cls = s.heads.map(colClass);
    // عمودان (بند وعدد): جدول أضيق كي لا يتباعد الرقم عن بنده
    return `<section><h2>${esc(s.heading)}</h2><table${s.heads.length === 2 ? ' class="two"' : ''}><thead><tr>${s.heads.map(h => `<th${h === 'ت' ? ' class="n"' : ''}>${esc(h)}</th>`).join('')}</tr></thead><tbody>${s.rows.length
      ? s.rows.map(r => `<tr${r[1] === 'المجموع' && !r[0] ? ' class="sum"' : ''}>${r.map((c, i) => `<td${cls[i] ? ` class="${cls[i]}"` : ''}>${esc(c)}</td>`).join('')}</tr>`).join('')
      : `<tr><td colspan="${s.heads.length}">لا توجد بيانات</td></tr>`}</tbody></table></section>`;
  };
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><style>${fontCss(assets.fonts)}
@page{size:A4;margin:10mm 10mm 14mm}${pageCss(color)}${tableCss(color)}
h2{font-size:10.5pt;margin:4mm 0 1.5mm;break-after:avoid}tbody td{height:6.6mm}.n{width:9mm}table.two{width:120mm;margin:0 .3mm;table-layout:fixed}table.two th:last-child{width:35mm}</style></head><body>${logoSymbol(assets.logo, color)}
${headHtml({ logo: assets.logo, company, unit, title, date })}${sections.map(table).join('')}</body></html>`;
}
module.exports = { renderReportHtml };
