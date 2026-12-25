'use strict';
// يملأ القالب بتحرير XML مباشرة: الكتلة 1 للصباحيين (توقيعان) والكتلة 3 للمناوبين (ثلاثة)
const { readZipEntries } = require('./zip');
const { writeZip } = require('./zip-write');
const { pagesOf, startNumbers, headPage, pageTitle } = require('../domain/formhtml');
const { shortRole } = require('../domain/roles');
const { DEFAULT_TEXT } = require('./form-defaults');
const { toHindi } = require('../domain/digits');

const esc = s => String(s ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const textOf = x => (x.match(/<w:t(?: [^>]*)?>[^<]*<\/w:t>/g) || []).map(t => t.replace(/<[^>]+>/g, '')).join('');

// العناصر العليا في body
function topElements(body) {
  const re = /<(\/?)([\w:]+)[^>]*?(\/?)>/g, out = []; let m, depth = 0, start = 0;
  while ((m = re.exec(body))) {
    if (m[1]) { if (--depth === 0) out.push(body.slice(start, re.lastIndex)); }
    else if (m[3]) { if (!depth) out.push(m[0]); }
    else if (depth++ === 0) start = m.index;
  }
  return out;
}
// يستبدل نص الفقرة بنص واحد مع الإبقاء على تنسيق الفقرة وأول run فيه نص
function setText(p, text) {
  const runs = p.match(/<w:r[ >][\s\S]*?<\/w:r>/g) || [];
  const src = runs.find(r => /<w:t[ >]/.test(r)) || runs[0] || '';
  let rPr = (src.match(/<w:rPr>[\s\S]*?<\/w:rPr>/) || [''])[0];
  if (/[\u0600-\u06FF]/.test(text) && !rPr.includes('<w:rtl/>')) rPr = rPr ? rPr.replace('</w:rPr>', '<w:rtl/></w:rPr>') : '<w:rPr><w:rtl/></w:rPr>';
  const pPr = (p.match(/<w:pPr>[\s\S]*?<\/w:pPr>/) || [''])[0];
  const open = p.match(/^<w:p(?: [^>]*?)?\/?>/)[0].replace('/>', '>');
  return `${open}${pPr}<w:r>${rPr}<w:t xml:space="preserve">${esc(text)}</w:t></w:r></w:p>`;
}
const cellsOf = tr => tr.match(/<w:tc>[\s\S]*?<\/w:tc>/g);
// عنوان أطول من 16 حرفاً: خط أصغر كي لا يكبر الصف وتخرج التواقيع إلى صفحة ثانية
const sizeRuns = (t, half) => t.replace(/<w:szC?s? w:val="\d+"\/>/g, '').replace(/(<w:r(?: [^>]*)?><w:rPr>[\s\S]*?)(?=<w:(?:highlight|u|effect|bdr|shd|fitText|vertAlign|rtl|cs|em|lang)\b|<\/w:rPr>)/, `$1<w:sz w:val="${half}"/><w:szCs w:val="${half}"/>`);
const titleCell = (tc, text) => { const t = setCell(tc, text), n = String(text ?? '').length; return n > 16 ? sizeRuns(t, n > 40 ? 9 : 12) : t; };
const setCell = (tc, text) => tc.replace(/<w:p[ >][\s\S]*<\/w:p>|<w:p\/>/, p => setText(p.match(/<w:p[ >][\s\S]*?<\/w:p>|<w:p\/>/)[0], text));
// خلية مدموجة (gridSpan) لأيام الإجازة المتتالية، بخط أصغر إن كان في القالب حجم خط صريح
function spanCell(tc, text, n) {
  let t = setCell(tc, text);
  const w = (t.match(/<w:tcW w:w="(\d+)"/) || [])[1];
  if (/<w:tcW [^>]*\/>/.test(t)) {
    if (w) t = t.replace(/<w:tcW [^>]*\/>/, `<w:tcW w:w="${w * n}" w:type="dxa"/>`);
    t = t.replace(/(<w:tcW [^>]*\/>)/, `$1<w:gridSpan w:val="${n}"/>`);
  } else if (t.includes('<w:tcPr>')) t = t.replace('<w:tcPr>', `<w:tcPr><w:gridSpan w:val="${n}"/>`);
  else t = t.replace('<w:tc>', `<w:tc><w:tcPr><w:gridSpan w:val="${n}"/></w:tcPr>`);
  // خلية من يوم إلى ثلاثة: خط صغير دائماً كي لا تنكسر الكلمة
  if (n < 4) { const size = `<w:sz w:val="11"/><w:szCs w:val="11"/>`; return t.replace(/<w:szC?s? w:val="\d+"\/>/g, '').replace(/(<w:r(?: [^>]*)?><w:rPr>[\s\S]*?)(?=<w:(?:highlight|u|effect|bdr|shd|fitText|vertAlign|rtl|cs|em|lang)\b|<\/w:rPr>)/, `$1${size}`); }
  return t.replace(/<w:sz w:val="\d+"\/>/g, '<w:sz w:val="12"/>').replace(/<w:szCs w:val="\d+"\/>/g, '<w:szCs w:val="12"/>');
}
// values: نص أو { text, n } لخلية مدموجة
function row(tr, values, title = false) {
  const cells = cellsOf(tr);
  const head = tr.slice(0, tr.indexOf('<w:tc>'));
  let pos = 0;
  return head + values.map(v => {
    const n = typeof v === 'object' ? v.n : 1, own = cells[Math.min(pos, cells.length - 1)];
    // أيام الموظف كلها بتنسيق خلية اليوم الأول: خلايا القالب متفاوتة الخط فيظهر X عريضاً في عمود ورفيعاً في آخر
    const width = /<w:tcW [^>]*\/>/, tc = title && pos > 3 && cells[3] ? cells[3].replace(width, own.match(width)?.[0] || '$&') : own;
    pos += n;
    return typeof v === 'object' ? spanCell(tc, v.text, n) : pos === 3 && title ? titleCell(tc, v) : setCell(tc, v);
  }).join('') + '</w:tr>';
}
function dayValues(r) {
  const mm = new Map((r.merges || []).map(x => [x.i, x]));
  const out = []; let i = 0;
  while (i < r.cells.length) { const x = mm.get(i); if (x) { out.push({ text: x.label, n: x.n }); i += x.n; } else out.push(r.cells[i++]); }
  return out;
}
// خلفية لكل خلايا الصف
function shadeRow(tr, fill, after = t => t) {
  const shd = `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>`;
  let i = 0;
  return tr.replace(/<w:tc>[\s\S]*?<\/w:tc>/g, tc => {
    let t = tc.replace(/<w:shd [^>]*\/>/g, '');
    if (!t.includes('<w:tcPr>')) t = t.replace('<w:tc>', '<w:tc><w:tcPr></w:tcPr>');
    // ترتيب عناصر tcPr مُلزم: التظليل بعد الحدود وقبل هذه العناصر
    t = t.replace(/<w:tcPr>([\s\S]*?)<\/w:tcPr>/, (_, x) => { const at = x.search(/<w:(noWrap|tcMar|textDirection|tcFitText|vAlign|hideMark)\b/); return `<w:tcPr>${at < 0 ? x + shd : x.slice(0, at) + shd + x.slice(at)}</w:tcPr>`; });
    return after(t, i++);
  });
}
// صف المسؤول: خلفية رمادية، ومسؤوليته بخط صغير تحت اسمه
const leadRow = (tr, role) => shadeRow(tr, 'C9C9C9', (t, i) => { if (i === 1) t = t.replace('</w:tc>', `<w:p><w:pPr><w:bidi/><w:spacing w:before="0" w:after="0" w:line="150" w:lineRule="exact"/><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/><w:bCs/><w:sz w:val="12"/><w:szCs w:val="12"/><w:rtl/></w:rPr><w:t>${esc(role)}</w:t></w:r></w:p></w:tc>`); return t; });
// الإطار أعرض من الخطوط الداخلية
const frame = head => head.replace(/<w:tblBorders>[\s\S]*?<\/w:tblBorders>/, b => b.replace(/(<w:(?:top|left|bottom|right) [^>]*w:sz=")\d+/g, (_, x) => x + '12'));
function table(tbl, model, rows, startNo) {
  const trs = tbl.match(/<w:tr[ >][\s\S]*?<\/w:tr>/g);
  const cols = tbl.match(/<w:gridCol [^>]*\/>/g);
  const n = 3 + model.days.length;
  const grid = Array.from({ length: n }, (_, i) => cols[Math.min(i, cols.length - 1)]).join('');
  let head = tbl.slice(0, tbl.indexOf('<w:tr')).replace(/<w:tblGrid>[\s\S]*<\/w:tblGrid>/, `<w:tblGrid>${grid}</w:tblGrid>`);
  const header = row(trs[0], ['ت', 'الاسم الثلاثي', 'العنوان الوظيفي', ...model.days.map(d => d.slice(8))]);
  return frame(head) + shadeRow(header, 'E6E6E6') + rows.map((r, i) => { const tr = row(trs[1], [String(startNo + i), r.name, r.title, ...dayValues(r)], true); return r.responsibility ? leadRow(tr, shortRole(r.responsibility)) : tr.replace(/<w:shd [^>]*\/>/g, ''); }).join('') + '</w:tbl>';
}

// المناوبون: أعمدة الأيام ضيقة ليتسع الاسم والعنوان بسطر واحد وتبقى الوحدة في صفحة واحدة
const WIDTHS = [400, 2650, 1500], DAY = 345;
function widen(tbl) {
  let i = 0;
  return tbl.replace(/<w:gridCol w:w="\d+"\s*\/>/g, () => `<w:gridCol w:w="${WIDTHS[i++] ?? DAY}"/>`)
    .replace(/<w:tr[ >][\s\S]*?<\/w:tr>/g, tr => { let c = 0; return tr.replace(/<w:tcW [^>]*\/>(<w:gridSpan w:val="(\d+)"\/>)?/g, (_, span, n) => { const w = WIDTHS[c++] ?? DAY * Number(n || 1); return `<w:tcW w:w="${w}" w:type="dxa"/>${span || ''}`; }); })
    .replace(/<w:tblW [^>]*\/>/, '<w:tblW w:w="0" w:type="auto"/>')
    .replace(/<w:tblCellMar>[\s\S]*?<\/w:tblCellMar>/, '')
    .replace('</w:tblPr>', '<w:tblCellMar><w:left w:w="30" w:type="dxa"/><w:right w:w="30" w:type="dxa"/></w:tblCellMar></w:tblPr>');
}
function signatures(t) {
  const p = s => `<w:p><w:pPr><w:bidi/><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/><w:bCs/><w:sz w:val="24"/><w:szCs w:val="24"/><w:rtl/></w:rPr><w:t>${esc(s)}</w:t></w:r></w:p>`;
  const cells = [['مسؤول الوحدة الإدارية', t.sig_admin], ['مسؤول الشعبة', t.sig_section], ['مدير القسم', t.sig_dept]];
  return `<w:tbl><w:tblPr><w:bidiVisual/><w:tblW w:w="5000" w:type="pct"/></w:tblPr><w:tblGrid>${'<w:gridCol w:w="5100"/>'.repeat(3)}</w:tblGrid><w:tr>${cells.map(([a, b]) => `<w:tc><w:tcPr><w:tcW w:w="5100" w:type="dxa"/></w:tcPr>${p(a)}${p(b)}</w:tc>`).join('')}</w:tr></w:tbl>`;
}
// models: استمارة واحدة أو عدة استمارات، كل منها قسم مستقل يبدأ بصفحة جديدة
function buildDocx(template, models, { hindi } = {}) {
  const zip = readZipEntries(template);
  const xml = zip.read('word/document.xml').toString('utf8')
    .replace(/<w:bookmark(Start|End)[^>]*\/>/g, '').replace(/<w:proofErr[^>]*\/>/g, '').replace(/ w14:(paraId|textId)="[^"]*"/g, '');
  const bodyStart = xml.indexOf('<w:body>') + 8, bodyEnd = xml.lastIndexOf('</w:body>');
  const els = topElements(xml.slice(bodyStart, bodyEnd));
  const sect = els[els.length - 1];
  const tables = els.flatMap((e, i) => (e.startsWith('<w:tbl>') ? [i] : []));
  const ends = tables.map(x => els.findIndex((e, i) => i > x && textOf(e).includes(DEFAULT_TEXT.sig_admin)));
  const section = model => {
  const k = model.group === 'morning' ? 0 : 2;
  if (tables.length <= k || ends[k] < 0) throw new Error('بنية القالب غير متوقعة');
  const from = k ? ends[k - 1] + 1 : 0;
  const block = els.slice(from, ends[k] + 1).map(e => e.replace(/<w:br w:type="page"\/>|<w:pageBreakBefore\/>|<w:lastRenderedPageBreak\/>/g, ''));
  const ti = tables[k] - from, end = ends[k] - from;
  const templateRows = block[ti].match(/<w:tr[ >]/g).length - 1;
  const t = model.text, pages = pagesOf(model.rows, model.group), starts = startNumbers(pages);
  const out = pages.map((rows, pi) => {
    const startNo = starts[pi];
    let drop = Math.max(0, rows.length - templateRows) * 2; // فقرات فارغة تُحذف كي تبقى التواقيع في الصفحة نفسها
    let signed = false; // بقية الصباحيين: ثلاثة تواقيع بدل سطري القالب
    const parts = block.map((el, i) => {
      if (i === ti) { const x = table(el, model, rows, startNo); return model.group === 'shift' ? widen(x) + '<w:p/><w:p/><w:p/>' + signatures(t) : x; }
      if (model.group === 'shift' && i > ti) return '';
      // تُقلَّص الفقرات الفارغة قبل الجدول كي تتسع التواقيع في الصفحة نفسها
      if (model.group === 'shift' && i < ti && !textOf(el).trim() && textOf(block[i - 1] || '').trim() === '') return '';
      const s = textOf(el).trim();
      if (i > ti && !s && drop > 0 && !el.includes('<w:sectPr')) { drop--; return ''; }
      if (model.group === 'morning' && !headPage(rows) && i > ti && s && !el.includes('<w:sectPr')) { if (signed) return ''; signed = true; return signatures(t); }
      if (s.startsWith('استمارة')) return setText(el, pageTitle(model, rows));
      if (s.startsWith('شركة') && t.company !== DEFAULT_TEXT.company) return setText(el, t.company);
      if (s.startsWith('من/') && (model.group === 'shift' || t.from !== DEFAULT_TEXT.from)) return setText(el, t.from);
      if (s.startsWith('إلى/') && t.to !== DEFAULT_TEXT.to) return setText(el, t.to);
      const keys = model.group === 'morning' ? ['sig_admin', 'sig_dept'] : ['sig_admin', 'sig_section', 'sig_dept'];
      if (i === end && keys.some(x => t[x] !== DEFAULT_TEXT[x])) return setText(el, keys.map(x => t[x]).join(' '.repeat(model.group === 'morning' ? 90 : 60)));
      return el;
    });
    if (pi) parts.unshift('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
    return parts.join('');
  });
  return out.join('');
  };
  const body = [].concat(models).map(section).join('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
  const shown = hindi ? body.replace(/(<w:t(?: [^>]*)?>)([^<]*)(<\/w:t>)/g, (m, a, t, b) => a + toHindi(t.replace(/&#(\d+);/g, (_, c) => String.fromCharCode(c))) + b) : body;
  const doc = xml.slice(0, bodyStart) + shown + sect + xml.slice(bodyEnd);
  return writeZip(zip.names.filter(n => !n.endsWith('/')).map(n => [n, n === 'word/document.xml' ? Buffer.from(doc) : zip.read(n)]));
}
module.exports = { buildDocx };
