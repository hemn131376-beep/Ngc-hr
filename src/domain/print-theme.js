'use strict';
// الشكل الموحّد لجداول المطبوعات: رأس بالشعار، إطار أعرض من الخطوط الداخلية، رأس جدول هادئ، والنص في وسط الخلية. الأبيض والأسود هو الأصل
const esc = v => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const gray = (r, g, b) => Math.round(.299 * r + .587 * g + .114 * b);
// الشعار نفسه بدرجات الرمادي، ويبقى رسماً متجهاً
const grayLogo = svg => svg.replace(/rgb\((\d+), ?(\d+), ?(\d+)\)/g, (_, r, g, b) => { const v = gray(+r, +g, +b); return `rgb(${v},${v},${v})`; })
  .replace(/#([0-9a-f]{6})\b/gi, (_, x) => { const v = gray(...[0, 2, 4].map(i => parseInt(x.slice(i, i + 2), 16))); return `rgb(${v},${v},${v})`; });
// يُعرَّف مرة في أول الملف، ثم <use> في كل صفحة
const logoSymbol = (logo, color) => (logo ? `<svg width="0" height="0" style="position:absolute">${(color ? logo : grayLogo(logo)).replace(/^<svg[^>]*viewBox="([^"]+)"[^>]*>/, '<symbol id="logo" viewBox="$1">').replace(/<\/svg>\s*$/, '</symbol>')}</svg>` : '');
const logoMark = logo => (logo ? '<svg class="logo"><use href="#logo"/></svg>' : '<span class="logo"></span>');
const fontCss = (fonts = []) => fonts.map((f, i) => `@font-face{font-family:HRCairo;font-weight:200 900;src:url(data:font/woff2;base64,${f}) format('woff2');unicode-range:${i ? 'U+0000-00FF,U+2000-206F' : 'U+0600-06FF,U+0750-077F,U+FB50-FDFF,U+FE80-FEFC'}}`).join('');
const FONT = "HRCairo,Cairo,'Segoe UI',Tahoma,Arial,sans-serif";
const PALETTE = color => (color ? { line: '#c3d0d4', frame: '#7f979e', head: '#dbe8ec', headInk: '#143b45', title: '#0b5564', ink: '#16262c', soft: '#40555c', lead: '#e4e9eb' } : { line: '#555', frame: '#000', head: '#e6e6e6', headInk: '#000', title: '#000', ink: '#000', soft: '#000', lead: '#d9d9d9' });
// ما دون 2 بكسل (‎.53mm) يقرّبه Chrome إلى خط عادي
const tableCss = color => { const c = PALETTE(color); return `
table{width:calc(100% - .6mm);margin:0 auto;border-collapse:collapse;border:.55mm solid ${c.frame};font-size:9pt}thead{display:table-header-group}tr{break-inside:avoid}
th,td{border:.15mm solid ${c.line};padding:.8mm 1.2mm;text-align:center;vertical-align:middle;line-height:1.25;overflow-wrap:anywhere}
th{background:${c.head};color:${c.headInk};font-weight:700;font-size:8.5pt;overflow-wrap:normal;padding-block:1.3mm}
td.nm{text-align:start;font-weight:600}td.tx{text-align:start}td.no{white-space:nowrap}tr.sum td,tr.grp td{background:${c.head};font-weight:700}tr.lead td{background:${c.lead};font-weight:700}`; };
const pageCss = color => { const c = PALETTE(color); return `
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}body{margin:0;background:#fff;color:${c.ink};font:9pt/1.3 ${FONT}}
header{display:grid;grid-template-columns:34mm 1fr 34mm;align-items:start;text-align:center;margin-bottom:3mm}.logo{width:19mm;height:19mm;display:block}
header p{margin:0;font-weight:700;font-size:10.5pt;line-height:5mm}header p+p{font-weight:500;color:${c.soft}}h1{margin:1mm 0 0;font-size:13pt;line-height:6.4mm;font-weight:800;color:${c.title}}header h3{margin:0;font-size:10pt;line-height:5mm;font-weight:600}.dt{text-align:left;font-size:8.5pt;color:${c.soft}}`; };
const headHtml = ({ logo, company, unit, title, sub, date }) => `<header>${logoMark(logo)}<div><p>${esc(company)}</p><p>${esc(unit)}</p><h1>${esc(title)}</h1>${sub ? `<h3>${esc(sub)}</h3>` : ''}</div><div class="dt">تاريخ الإصدار<br><bdi>${esc(date)}</bdi></div></header>`;
// أعمدة الأسماء تبدأ من اليمين بخط أعرض، والنصوص الحرة تبدأ من اليمين، وما عداها في الوسط
const NAME = /^(الاسم|الاسم الثلاثي|الموظف)$/, TEXT = /^(التفاصيل|السبب|الملاحظة|ملاحظة)$/;
const colClass = head => (NAME.test(head) ? 'nm' : TEXT.test(head) ? 'tx' : '');
module.exports = { esc, grayLogo, logoSymbol, logoMark, fontCss, FONT, tableCss, pageCss, headHtml, colClass };
