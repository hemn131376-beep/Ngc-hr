'use strict';
// نسخة HTML من الاستمارة (مصدر PDF). A4 أفقي.
const { SECTIONS } = require('./roles');
const PER_PAGE = { morning: 14, shift: 17 };
const esc = s => String(s ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const SHADE = '#d6d6d6', WHITE = new Set(['new', 'move']); // موظف جديد، ومنقول بين الوحدتين: خلفية بيضاء
// الجمعة (5) والسبت (6) من تاريخ العمود نفسه، بلا تأثر بالمنطقة الزمنية
const isWeekend = iso => [5, 6].includes(new Date(iso + 'T00:00:00Z').getUTCDay());
// النمط shaded: الرمادي خلف أيام العطلة داخل الخلية المدمجة (RTL: اليوم الأول في أقصى اليمين)
function mergedShade(days) {
  const flags = days.map(isWeekend);
  if (!flags.includes(true)) return '';
  const at = k => +(k * 100 / flags.length).toFixed(3) + '%';
  return ` style="background:linear-gradient(to left,${flags.map((w, k) => `${w ? SHADE : '#fff'} ${at(k)} ${at(k + 1)}`).join(',')})"`;
}
// خلايا الصف مع دمج أيام الإجازة المتتالية (colspan)
function cellsHtml(r, days, weekendStyle, isOff) {
  const mm = new Map((r.merges || []).map(x => [x.i, x]));
  let out = '', i = 0;
  while (i < r.cells.length) {
    const x = mm.get(i);
    if (x) { out += `<td class="d m${WHITE.has(x.type) ? (x.n > 6 ? ' new wide' : ' new') : ''}" colspan="${x.n}"${weekendStyle === 'shaded' && !WHITE.has(x.type) ? mergedShade(days.slice(i, i + x.n)) : ''}>${esc(x.label)}</td>`; i += x.n; } else { out += `<td class="d${isOff(days[i]) ? ' we' : ''}">${esc(r.cells[i])}</td>`; i++; }
  }
  return out;
}
const isHead = r => r.responsibility === 'head' && r.grp === 'morning';
const headPage = p => p.length > 0 && p.every(isHead);
// التسلسل يبدأ من 1 بعد صفحة مسؤول الشعبة
const startNumbers = pages => { let n = 1; return pages.map(p => { const at = n; n = headPage(p) ? 1 : n + p.length; return at; }); };
// صفحات الاستمارة. المناوبون: كل وحدة تبدأ بصفحة، ولا تُقسم الوجبة بين صفحتين ما أمكن
function pagesOf(rows, group) {
  const max = PER_PAGE[group], pages = [];
  if (group !== 'shift') { // مسؤول الشعبة وحده في الصفحة الأولى، ثم بقية الصباحيين
    const head = rows.filter(isHead), rest = rows.filter(r => !isHead(r));
    if (head.length) pages.push(head);
    for (let i = 0; i < rest.length; i += max) pages.push(rest.slice(i, i + max));
    return pages.length ? pages : [[]];
  }
  let page = [], unit;
  const flush = () => { if (page.length) pages.push(page); page = []; };
  for (let i = 0; i < rows.length;) {
    const r = rows[i]; let j = i;
    while (j < rows.length && (rows[j].section || '') === (r.section || '') && rows[j].wajba === r.wajba) j++;
    if ((r.section || '') !== unit || page.length + (j - i) > max) flush();
    unit = r.section || '';
    for (; i < j; i++) { if (page.length === max) flush(); page.push(rows[i]); }
  }
  flush();
  return pages.length ? pages : [[]];
}
// عنوان الصفحة يذكر وحدتها إن لم تُذكر في عنوان الاستمارة
const pageTitle = (m, rows) => (m.group === 'shift' && rows[0]?.section && !m.title.includes(SECTIONS[rows[0].section]) ? `${m.title} — ${SECTIONS[rows[0].section]}` : m.title);

function renderFormHtml(models, options = {}) {
  const list = [].concat(models), page = list.map(m => formPages(m, options)).join('');
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<style>@page{size:A4 landscape;margin:7mm}body{margin:0;font-family:'Noto Naskh Arabic','Times New Roman',serif;font-weight:700;color:#000;font-size:10pt}
.page{break-after:page;height:192mm;display:flex;flex-direction:column}.page:last-child{break-after:auto}
.hd{font-size:12pt;line-height:1.5}.co{text-align:center;font-size:14pt}h1{font-size:13pt;text-align:center;margin:4mm 0}
table{width:99.6%;margin:0 auto;border-collapse:collapse;table-layout:fixed;border:.55mm solid #000}th,td{border:.15mm solid #555;vertical-align:middle;text-align:center;padding:1px 0;height:7mm;overflow:hidden}
th{background:#e6e6e6}td:nth-child(2){text-align:right;padding-inline:1.2mm}td:nth-child(3):not(.nm2):not(.nm3){font-size:9pt}td.d,th.d{font-size:8.5pt;padding-inline:0;text-align:center}td.m{font-size:6.5pt;line-height:1.15;background:#e8e8e8}${list.map(mergedCss(options)).join('')}.we{background:${SHADE}}
.shift tr.lead td{background:#c9c9c9}.morning th{background:#c9c9c9}tr td.m.new{background:#fff}td.m.wide{font-size:8.5pt}.dense th,.dense td{height:6.7mm;padding:0}td.nm2,td.nm3{font-size:7pt;line-height:1.15;overflow-wrap:anywhere}td.nm3{font-size:5pt;line-height:1.05}td.nm2.t,td.nm3.t{padding:0 1px}td.t>div{max-height:6mm;overflow:hidden}
table{-webkit-print-color-adjust:exact;print-color-adjust:exact}.sig{margin-top:auto;display:flex;justify-content:space-between;text-align:center;padding:0 15mm 6mm;font-size:12pt}</style></head><body>
${page}
</body></html>`;
}
// تمييز الجمعة والسبت للصباحيين فقط؛ استمارة المناوبين تبقى بشكلها الأصلي
const mergedCss = ({ weekendStyle = 'clear', weekendShading = true }) => m => (m.group !== 'morning' || !weekendShading ? '' : `.morning td.m{background:#fff${weekendStyle === 'shaded' ? '' : ';border:2px solid #000'}}`);

// الاسم الطويل بخط أصغر كي لا يكبر الصف ويخرج التوقيع من الصفحة
const nameClass = n => (String(n).length > 60 ? ' class="nm3"' : String(n).length > 34 ? ' class="nm2"' : '');
// العمود 24mm: حتى 16 حرفاً بالخط المعتاد، والحد الأقصى لارتفاع الصف ثابت مهما طال العنوان
const titleCell = t => { const n = String(t ?? '').length; return n > 16 ? `<td class="${n > 40 ? 'nm3' : 'nm2'} t"><div>${esc(t)}</div></td>` : `<td>${esc(t)}</td>`; };
function formPages(m, { weekendStyle = 'clear', weekendShading = true, totals = false } = {}) {
  // مسؤول الشعبة يوقّع على كل الصفحات عدا صفحته
  const sigs = p => (headPage(p)
    ? [['مسؤول الوحدة الإدارية', m.text.sig_admin], ['مدير القسم', m.text.sig_dept]]
    : [['مسؤول الوحدة الإدارية', m.text.sig_admin], ['مسؤول الشعبة', m.text.sig_section], ['مدير القسم', m.text.sig_dept]]);
  const morning = weekendShading && m.group === 'morning', isOff = d => morning && isWeekend(d), style = morning ? weekendStyle : null;
  const pages = pagesOf(m.rows, m.group), starts = startNumbers(pages);
  return pages.map((p, k) => `<div class="page ${m.group}${p.length > 15 ? ' dense' : ''}"><div class="hd"><div class="co">${esc(m.text.company)}</div>${esc(m.text.from)}<br>${esc(m.text.to)}</div><h1>${esc(pageTitle(m, p))}</h1>
<table><colgroup><col style="width:6mm"><col style="width:42mm"><col style="width:24mm">${m.days.map(() => '<col>').join('')}${totals ? '<col style="width:9mm"><col style="width:9mm">' : ''}</colgroup>
<thead><tr><th>ت</th><th>الاسم الثلاثي</th><th>العنوان الوظيفي</th>${m.days.map(d => `<th class="d${isOff(d) ? ' we' : ''}">${d.slice(8)}</th>`).join('')}${totals ? '<th class="d">دوام</th><th class="d">إجازة</th>' : ''}</tr></thead>
<tbody>${p.map((r, i) => `<tr${r.responsibility ? ' class="lead"' : ''}><td>${starts[k] + i}</td><td${nameClass(r.name)}>${esc(r.name)}</td>${titleCell(r.title)}${cellsHtml(r, m.days, style, isOff)}${totals ? `<td class="d">${r.totals?.duty ?? 0}</td><td class="d">${r.totals?.leave ?? 0}</td>` : ''}</tr>`).join('')}</tbody></table>
<div class="sig">${sigs(p).map(([a, b]) => `<div>${a}<br>${esc(b)}</div>`).join('')}</div></div>`).join('');
}
module.exports = { renderFormHtml, pagesOf, startNumbers, headPage, pageTitle, PER_PAGE };
