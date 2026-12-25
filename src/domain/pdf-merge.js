'use strict';
// دمج ملفات PDF التي يولّدها محرك الطباعة (جدول xref تقليدي) في ملف واحد. بنية غير متوقعة = خطأ، ولا يُنتج ملفاً مشكوكاً فيه
const bad = m => { throw new Error('PDF merge: ' + m); };

function parse(buf) {
  const tail = buf.toString('latin1', Math.max(0, buf.length - 2048)), at = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(tail) || bad('startxref');
  const pos = Number(at[1]), table = buf.toString('latin1', pos), head = /^xref\s+0 (\d+)\s*\n/.exec(table) || bad('xref');
  const count = Number(head[1]), rows = [];
  for (let i = 0; i < count; i++) {
    const r = /^(\d{10}) (\d{5}) ([nf])/.exec(table.substr(head[0].length + i * 20, 20)) || bad('entry');
    if (r[3] === 'n') rows.push({ num: i, at: Number(r[1]) });
  }
  const root = /\/Root (\d+) 0 R/.exec(table.slice(head[0].length + count * 20)) || bad('root');
  const sorted = [...rows].sort((a, b) => a.at - b.at), objects = new Map();
  sorted.forEach((o, i) => {
    const raw = buf.subarray(o.at, i + 1 < sorted.length ? sorted[i + 1].at : pos), start = /^\d+ 0 obj\s*/.exec(raw.toString('latin1', 0, 32)) || bad('obj');
    const end = raw.lastIndexOf('endobj'); if (end < 0) bad('endobj');
    const body = raw.subarray(start[0].length, end), s = body.indexOf('stream');
    // القاموس يسبق البيانات الثنائية: الأرقام تُبدَّل فيه وحده
    const split = s >= 0 && /^stream\r?\n/.test(body.toString('latin1', s, s + 8)) ? s : body.length;
    objects.set(o.num, { dict: body.toString('latin1', 0, split), data: body.subarray(split) });
  });
  const catalog = Number(root[1]), pages = /\/Pages (\d+) 0 R/.exec(objects.get(catalog)?.dict || '') || bad('pages');
  const tree = Number(pages[1]), n = /\/Count (\d+)/.exec(objects.get(tree)?.dict || '') || bad('count');
  return { objects, catalog, tree, pages: Number(n[1]), size: count };
}

function mergePdf(files) {
  if (files.length === 1) return files[0];
  const chunks = [Buffer.from('%PDF-1.4\n%\xd3\xeb\xe9\xe1\n', 'latin1')], offsets = [0, 0, 0];
  let length = chunks[0].length, base = 2, total = 0;
  const push = b => { chunks.push(b); length += b.length; }, kids = [];
  const object = (num, ...parts) => { offsets[num] = length; push(Buffer.from(`${num} 0 obj\n`)); parts.forEach(push); push(Buffer.from('\nendobj\n')); };
  for (const f of files) {
    const p = parse(f), move = s => s.replace(/\b(\d+) 0 R\b/g, (_, k) => `${Number(k) + base} 0 R`);
    for (const [num, o] of p.objects) {
      if (num === p.catalog) continue;
      let dict = move(o.dict);
      if (num === p.tree) dict = dict.replace('<<', '<</Parent 2 0 R ');
      object(num + base, Buffer.from(dict, 'latin1'), o.data);
    }
    kids.push(`${p.tree + base} 0 R`); total += p.pages; base += p.size;
  }
  object(2, Buffer.from(`<</Type /Pages /Kids [${kids.join(' ')}] /Count ${total}>>`));
  object(1, Buffer.from('<</Type /Catalog /Pages 2 0 R>>'));
  const size = base + 1, start = length;
  let xref = `xref\n0 ${size}\n0000000000 65535 f \n`;
  for (let i = 1; i < size; i++) xref += offsets[i] ? `${String(offsets[i]).padStart(10, '0')} 00000 n \n` : '0000000000 00000 f \n';
  push(Buffer.from(`${xref}trailer\n<</Size ${size} /Root 1 0 R>>\nstartxref\n${start}\n%%EOF\n`));
  return Buffer.concat(chunks);
}
module.exports = { mergePdf };
