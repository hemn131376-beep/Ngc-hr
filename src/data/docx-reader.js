'use strict';
const { readZipEntries } = require('./zip');

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = s => s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e) => {
  if (e[0] === '#') {
    const cp = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return Number.isInteger(cp) && cp >= 0 && cp <= 0x10FFFF && !(cp >= 0xD800 && cp <= 0xDFFF) ? String.fromCodePoint(cp) : '';
  }
  return ENT[e.toLowerCase()];
});

function cellText(xml) {
  // فقرات: <w:p>…</w:p> ؛ داخلها w:t نص و w:tab/w:br فواصل
  const paras = [];
  const pRe = /<w:p[ >][\s\S]*?<\/w:p>/g;
  let pm;
  while ((pm = pRe.exec(xml))) {
    let out = '';
    const tRe = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:(?:tab|br|cr)\b[^>]*\/>/g;
    let tm;
    while ((tm = tRe.exec(pm[0]))) out += tm[1] !== undefined ? decode(tm[1]) : ' ';
    paras.push(out);
  }
  return paras.join(' ').replace(/\s+/g, ' ').trim();
}

// يعيد الجداول ذات المستوى الأعلى: [ [ [خلية,..], ..صفوف ], ..جداول ]
function parseDocxTables(buffer) {
  const zip = readZipEntries(buffer);
  const doc = zip.read('word/document.xml');
  if (!doc) throw new Error('لا يوجد word/document.xml: الملف ليس مستند Word');
  const xml = doc.toString('utf8');
  const tagRe = /<(\/?)w:(tbl|tr|tc)(?=[\s>\/])[^>]*?(\/?)>/g;
  const tables = [];
  const stack = []; // عناصر {type,start,children}
  let m;
  while ((m = tagRe.exec(xml))) {
    const [full, close, type, selfClose] = m;
    if (selfClose) continue;
    if (!close) { stack.push({ type, start: m.index + full.length, rows: [], cells: [] }); continue; }
    const node = stack.pop();
    if (!node || node.type !== type) throw new Error('بنية جداول Word غير متوازنة');
    const inner = xml.slice(node.start, m.index);
    const parent = stack[stack.length - 1];
    if (type === 'tc') {
      // نص الخلية بعد استبعاد أي جدول متداخل
      const text = cellText(inner.replace(/<w:tbl[\s>][\s\S]*<\/w:tbl>/g, ''));
      if (parent && parent.type === 'tr') parent.cells.push(text);
    } else if (type === 'tr') {
      if (parent && parent.type === 'tbl') parent.rows.push(node.cells);
    } else if (type === 'tbl') {
      if (!stack.some(s => s.type === 'tbl')) tables.push(node.rows);
    }
  }
  return tables;
}

module.exports = { parseDocxTables };
