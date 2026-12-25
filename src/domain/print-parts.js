'use strict';
// المطبوع الكبير يُطبع أجزاءً ثم يُدمج: محرك الطباعة يحتاج نحو 1.3GB لكل 1MB من HTML (قياس)، فالملف الواحد يفوق حاسبة 4GB
const PAGES = 25, ROWS = 1000;
const chunk = (list, n) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, (i + 1) * n));

// الاستمارة: كل صفحة عنصر مستقل
function splitPages(html, size = PAGES) {
  const at = html.indexOf('<div class="page '), end = html.lastIndexOf('</body>');
  if (at < 0 || end < 0) return [html];
  const pages = html.slice(at, end).split(/(?=<div class="page )/);
  return pages.length <= size ? [html] : chunk(pages, size).map(p => html.slice(0, at) + p.join('') + html.slice(end));
}
// جدول واحد طويل: رأس الجدول يتكرر، والعنوان في الجزء الأول فقط
function splitRows(html, size = ROWS) {
  const at = html.indexOf('<tbody>') + 7, end = html.lastIndexOf('</tbody>');
  if (at < 7 || end < 0) return [html];
  const rows = html.slice(at, end).split(/(?<=<\/tr>)/);
  if (rows.length <= size) return [html];
  const head = html.slice(0, at), next = head.replace(/<header>[\s\S]*?<\/header>/, '').replace(/<svg width=\"0\"[\s\S]*?<\/symbol><\/svg>/, '');
  return chunk(rows, size).map((r, i) => (i ? next : head) + r.join('') + html.slice(end));
}
// الذاكرة المطلوبة لأكبر جزء
const needMB = parts => Math.round(400 + 1300 * Math.max(...parts.map(p => p.length)) / 1e6);
module.exports = { splitPages, splitRows, needMB };
