'use strict';
const { logoSymbol, logoMark, fontCss } = require('./print-theme');
const MONTHS = ['كانون الثاني', 'شباط', 'آذار', 'نيسان', 'أيار', 'حزيران', 'تموز', 'آب', 'أيلول', 'تشرين الأول', 'تشرين الثاني', 'كانون الأول'];
const esc = s => String(s ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const sigs = t => (t.show ? t.sigs : []);
const isLandscape = m => m.heads.length > (m.yearly ? 8 : 6); // عمودي حتى 3 أشهر أو 5 سنوات
const lines = (s, per) => Math.max(1, Math.ceil(String(s || '').length / per));

// الأبعاد بالمليمتر. الصفحة تُحسب مسبقاً: لا صف مقطوع ولا ورقة فارغة، ومكان التواقيع والخلاصة محجوز
function layout(m, row = isLandscape(m) ? 6.8 : 7.4) {
  const land = isLandscape(m), W = land ? 276 : 189, H = land ? 190 : 277, n = m.heads.length - 3;
  const [num, name, title] = land ? [9, 49, 42] : n > 1 ? [9, 66, 46] : [10, 76, 58];
  const headH = m.years ? 13.5 : 9.5;
  const list = sigs(m.text), groups = [];
  for (let i = 0; i < list.length; i += 4) groups.push(list.slice(i, i + 4));
  const per = Math.floor(W / Math.min(4, list.length || 1) / 2.1);
  const sigH = groups.length ? 2 + groups.reduce((t, g) => t + 7.6 + 4.6 * Math.max(...g.map(x => lines(x.name, per) + lines(x.title, per))), 0) : 0;
  const top = 25 + 5 * (lines(m.text.company, land ? 80 : 45) + lines(m.text.unit, land ? 80 : 45) - 2);
  const body = H - top - headH - 8, every = m.text.everyPage ? sigH : 0;
  return { land, W, H, row, headH, top, groups, widths: [num, name, title, ...Array(n).fill((W - 1 - num - name - title) / n)], mid: body - every, last: body - sigH - 12,
    // ارتفاع الصف: يكبر مع الاسم أو العنوان الطويل
    tall: r => Math.max(row, .6 + 3.7 * lines(r[1], Math.floor(name / 1.75)), .6 + 3.5 * lines(r[2], Math.floor(title / 1.65))) };
}
// يضيق الصف قليلاً (حتى 6.2 ملم) إن كان ذلك يوفّر ورقة: 32 موظفاً لشهر واحد في ورقة واحدة
function fit(m) {
  const best = layout(m), n = paginate(m, best).length;
  let out = best, min = n;
  if (n > 1 && n < 9) for (let row = best.row - .2; row >= 6.2 - 1e-9; row -= .2) { const L = layout(m, row), k = paginate(m, L).length; if (k < min) { min = k; out = L; } }
  return out;
}
function paginate(m, L = fit(m)) {
  const pages = [[]], size = rows => rows.reduce((t, r) => t + L.tall(r), 0);
  for (const r of m.rows) { const page = pages[pages.length - 1]; if (page.length && size(page) + L.tall(r) > L.mid) pages.push([r]); else page.push(r); }
  // الأخيرة تحمل الخلاصة والتواقيع: ما لا يسعه مكانها ينتقل إلى ورقة بعدها، ولا تبقى بصف أو صفين
  if (size(pages[pages.length - 1]) > L.last) pages.push([]);
  const last = pages[pages.length - 1], before = pages[pages.length - 2];
  while (before && last.length < 3 && before.length > 3) last.unshift(before.pop());
  return pages;
}

function renderEvalHtml(m, { logo = '', fonts = [] } = {}) {
  const L = fit(m), pages = paginate(m, L), d = m.digits || String;
  const an = i => (m.annual && i === m.heads.length - 1 && i > 3 ? ' class="an"' : ''); // خط يفصل السنوي عن الأشهر
  const mark = logoMark(logo);
  const head = `<colgroup>${L.widths.map(w => `<col style="width:${w.toFixed(2)}mm">`).join('')}</colgroup><thead>${m.years
    ? `<tr class="y">${m.heads.slice(0, 3).map(h => `<th rowspan="2">${esc(h)}</th>`).join('')}${m.years.map(([y, n]) => `<th colspan="${n}">${esc(y)}</th>`).join('')}</tr><tr class="h">${m.heads.slice(3).map(h => `<th>${esc(h)}</th>`).join('')}</tr>`
    : `<tr class="h">${m.heads.map((h, i) => `<th${an(i)}>${esc(h)}</th>`).join('')}</tr>`}</thead>`;
  const row = r => `<tr${L.tall(r) > L.row ? ` style="height:${L.tall(r).toFixed(1)}mm"` : ''}><td>${esc(r[0])}</td><td class="nm">${esc(r[1])}</td><td class="tt">${esc(r[2])}</td>${r.slice(3).map((c, i) => `<td${an(i + 3)}>${c ? `<i>${esc(c)}</i>` : ''}</td>`).join('')}</tr>`;
  const sig = L.groups.map(g => `<div class="s">${g.map(x => `<span>${esc(x.name) || '&nbsp;'}<br><br>${esc(x.title)}</span>`).join('')}</div>`).join('');
  const total = `<div class="sum"><b>الخلاصة</b>${m.summary.map(([k, n]) => `<span><i>${esc(k)}</i> <b>${esc(n)}</b></span>`).join('')}</div>`;
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><style>
${fontCss(fonts)}
@page{size:A4 ${L.land ? 'landscape' : 'portrait'};margin:10mm}*{box-sizing:border-box}
body{margin:0;background:#fff;color:#16262c;font:9pt/1.3 HRCairo,Cairo,'Segoe UI',Tahoma,Arial,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.page{width:${L.W + 1}mm;height:${L.H - .5}mm;display:flex;flex-direction:column;padding:0 .5mm}.page+.page{break-before:page}
header{height:${L.top}mm;display:grid;grid-template-columns:34mm 1fr 34mm;align-items:start;text-align:center}.logo{width:19mm;height:19mm;display:block}
header p{margin:0;font-weight:700;font-size:10.5pt;line-height:5mm}header p+p{font-weight:500;color:#40555c}h1{margin:1mm 0 0;font-size:13pt;line-height:6.4mm;font-weight:800;color:#0b5564}h2{margin:0;font-size:10pt;line-height:5mm;font-weight:600}
.dt{text-align:left;font-size:8.5pt;color:#40555c}
table{width:100%;table-layout:fixed;border-collapse:collapse;border:.55mm solid #7f979e}tbody tr{height:${L.row.toFixed(1)}mm}
th,td{border:.15mm solid #c3d0d4;padding:0 .6mm;text-align:center;vertical-align:middle;line-height:1.15}td{overflow-wrap:anywhere}
th{background:#dbe8ec;color:#143b45;font-weight:700;font-size:8.5pt;overflow-wrap:normal}tr.h{height:${m.years ? 8 : L.headH}mm}tr.y{height:${m.years ? L.headH - 8 : 0}mm}
.nm{font-weight:600;font-size:9pt;text-align:start;padding-inline:1.5mm}.tt{font-size:8.5pt;color:#16262c;padding-top:.35mm}
i{font-style:normal;font-size:${L.land ? 8.5 : 9}pt;font-weight:600;color:#000;white-space:nowrap}.an{border-inline-start:.55mm solid #7f979e}
.sum{display:flex;gap:5mm;align-items:center;height:8mm;margin-top:3mm;padding:0 3mm;border:.2mm solid #c3d0d4;border-radius:1.5mm;font-size:9pt;white-space:nowrap}
.sg{margin-top:auto}.s{display:flex;justify-content:space-around;text-align:center;font-size:9.5pt;font-weight:700;line-height:4.6mm;padding-top:3mm}.s span{flex:1;padding:0 1mm;overflow-wrap:anywhere}
footer{height:6mm;margin-top:1.5mm;border-top:.2mm solid #c3d0d4;display:flex;justify-content:center;align-items:end;font-size:8pt;color:#40555c}.nosg{margin-top:auto}
.none{height:20mm;color:#6b7d83}
${m.color ? '' : `body,header p+p,h1,h2,.dt,.tt,th,footer,.none td{color:#000}table,.an{border-color:#000}th,td,.sum{border-color:#555}th{background:#e6e6e6}footer{border-color:#555}`}
</style></head><body>${logoSymbol(logo, m.color)}${pages.map((rows, k) => {
    const last = k === pages.length - 1, sign = sig && (m.text.everyPage || last);
    return `<div class="page "><header>${mark}<div><p>${esc(m.text.company)}</p><p>${esc(m.text.unit)}</p><h1>${esc(m.title)}</h1><h2>${esc(m.period)}</h2></div><div class="dt">تاريخ الإصدار<br>${esc(m.date)}</div></header>
<table>${head}<tbody>${rows.length ? rows.map(row).join('') : `<tr class="none"><td colspan="${m.heads.length}">لا يوجد موظفون في هذه المدة</td></tr>`}</tbody></table>${last ? total : ''}
${sign ? `<div class="sg">${sig}</div>` : ''}<footer${sign ? '' : ' class="nosg"'}>صفحة ${d(k + 1)} من ${d(pages.length)}</footer></div>`;
  }).join('')}</body></html>`;
}

// ملف Word مستقل (رأس الجدول يتكرر، وعمودي حتى 3 أشهر)
function evalDocxFiles(m) {
  // حجم علامة الفقرة أيضاً: بدونه يكبر صف فيه خانة فارغة
  const p = (s, size = 22, jc = 'start', keep, bold = true) => `<w:p><w:pPr>${keep ? '<w:keepNext/>' : ''}<w:bidi/><w:jc w:val="${jc}"/><w:rPr><w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr></w:pPr><w:r><w:rPr><w:rtl/>${bold ? '<w:b/><w:bCs/>' : ''}<w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr><w:t xml:space="preserve">${esc(s)}</w:t></w:r></w:p>`;
  const land = isLandscape(m), W = land ? 15700 : 10700, fixed = land ? [500, 2800, 1900] : [560, 3700, 2700], rest = m.heads.length - 3;
  const heads = m.years ? m.heads.map((x, i) => { let k = i - 3; const y = m.years.find(([, n]) => k >= 0 && (k -= n) < 0); return y ? `${x} ${y[0]}` : x; }) : m.heads;
  const widths = [...fixed, ...Array(rest).fill(Math.floor((W - fixed.reduce((a, b) => a + b)) / rest))];
  const row = (cells, head, keep) => `<w:tr><w:trPr>${head ? '<w:tblHeader/>' : ''}<w:cantSplit/><w:trHeight w:val="${head ? 440 : 340}" w:hRule="atLeast"/></w:trPr>${cells.map((c, i) => `<w:tc><w:tcPr><w:tcW w:w="${widths[i]}" w:type="dxa"/>${head ? '<w:shd w:val="clear" w:color="auto" w:fill="E6E6E6"/>' : ''}<w:vAlign w:val="center"/></w:tcPr>${p(c, land ? 16 : 18, i === 1 && !head ? 'start' : 'center', keep, head || (i !== 0 && i !== 2))}</w:tc>`).join('')}</w:tr>`;
  const border = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(s => `<w:${s} w:val="single" w:sz="${s.startsWith('inside') ? 4 : 12}"/>`).join('');
  const paged = m.text.everyPage && sigs(m.text).length;
  const table = rows => `<w:tbl><w:tblPr><w:bidiVisual/><w:tblW w:w="${widths.reduce((a, b) => a + b)}" w:type="dxa"/><w:tblBorders>${border}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="40" w:type="dxa"/><w:right w:w="40" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${widths.map(w => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${row(heads, true)}${rows.map((r, i) => row(r, false, sigs(m.text).length && i >= rows.length - 2)).join('')}</w:tbl>`;
  // التواقيع: جدول بلا حدود، أربعة في كل سطر
  const sigTable = () => {
    const list = sigs(m.text);
    if (!list.length) return p('');
    const n = Math.min(4, list.length), w = Math.floor(W / n);
    const lines = [];
    for (let i = 0; i < list.length; i += n) lines.push(`<w:tr><w:trPr><w:cantSplit/></w:trPr>${Array.from({ length: n }, (_, k) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/></w:tcPr>${p(list[i + k]?.name || '', 22, 'center', true)}${p(list[i + k]?.title || '', 22, 'center')}</w:tc>`).join('')}</w:tr>`);
    return p('', 22, 'start', true) + `<w:tbl><w:tblPr><w:bidiVisual/><w:tblW w:w="${w * n}" w:type="dxa"/><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>${`<w:gridCol w:w="${w}"/>`.repeat(n)}</w:tblGrid>${lines.join('')}</w:tbl>` + (paged ? '' : p(''));
  };
  const gap = (x, side) => x.replace('<w:jc ', `<w:spacing w:${side}="120"/><w:jc `); // مسافة عن الجدول
  const head = p(m.text.company, 24, 'center') + p(m.text.unit, 24, 'center') + p(m.title, 28, 'center') + gap(p(m.period, 22, 'center'), 'after');
  const total = gap(p('الخلاصة — ' + m.summary.map(x => x.join(': ')).join('، '), 18, 'center'), 'before');
  const pages = paged ? paginate(m) : [m.rows];
  const body = pages.map((rows, i) => head + table(rows) + (i === pages.length - 1 ? total : '') + sigTable()).join('<w:p><w:r><w:br w:type="page"/></w:r></w:p>') +
    '<w:sectPr>' + (land ? '<w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/>' : '<w:pgSz w:w="11906" w:h="16838"/>') + '<w:pgMar w:top="567" w:right="567" w:bottom="567" w:left="567"/><w:bidi/></w:sectPr>';
  const x = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  return [
    ['[Content_Types].xml', `${x}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`],
    ['_rels/.rels', `${x}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`],
    ['word/document.xml', `${x}<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`]
  ].map(([n, s]) => [n, Buffer.from(s)]);
}
module.exports = { MONTHS, isLandscape, paginate, renderEvalHtml, evalDocxFiles };
