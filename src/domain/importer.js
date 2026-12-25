'use strict';
const { cleanSpaces, normalizeArabic, nameKey } = require('./arabic');
const { matchTitle } = require('./titles');

const isHeaderRow = cells => /الاسم/.test(normalizeArabic(cells[1] ?? ''));

// tables: مصفوفة جداول، كل جدول مصفوفة صفوف، كل صف مصفوفة نصوص خلايا.
// existing: [{name_norm, grp}]   index: فهرس العناوين   rules: seed/import_rules.json
function planImport({ tables, existing, index, rules }) {
  const groupByTable = rules.group_by_table_index || {};
  const existingKeys = new Set(existing.map(e => `${e.name_norm}|${e.grp}`));
  const seenInFile = new Set();
  const rows = [];
  tables.forEach((table, ti) => {
    const grp = groupByTable[String(ti)];
    if (!grp) return;
    table.forEach((cells, ri) => {
      if (ri === 0 && isHeaderRow(cells)) return;
      const name = cleanSpaces(cells[1]);
      if (!name || isHeaderRow(cells)) return;
      const rawTitle = cleanSpaces(cells[2]);
      const nameNorm = nameKey(name);
      const key = `${nameNorm}|${grp}`;
      const m = matchTitle(index, rawTitle, rules);
      const notes = [];
      let action = 'create';
      if (existingKeys.has(key)) { action = 'duplicate'; notes.push('موجود مسبقاً في قاعدة البيانات'); }
      else if (seenInFile.has(key)) { action = 'duplicate-in-file'; notes.push('مكرر داخل الملف'); }
      seenInFile.add(key);
      if (m.kind === 'ambiguous') notes.push('عنوان غامض: يحتاج اختيارك');
      if (m.kind === 'unmatched') notes.push('عنوان غير معروف في السلالم');
      if (m.employmentHint) notes.push('نوع التوظيف مستنتج من العنوان: يحتاج تأكيد');
      rows.push({
        id: `${ti}:${ri}`, table: ti, row: ri, name, name_norm: nameNorm, group: grp,
        raw_title: rawTitle, expanded_title: m.expanded, match: m.kind, candidates: m.candidates,
        employment_hint: m.employmentHint, action, notes
      });
    });
  });
  const counts = {
    total: rows.length,
    create: rows.filter(r => r.action === 'create').length,
    duplicate: rows.filter(r => r.action !== 'create').length,
    morning: rows.filter(r => r.action === 'create' && r.group === 'morning').length,
    shift: rows.filter(r => r.action === 'create' && r.group === 'shift').length,
    matched: rows.filter(r => r.action === 'create' && r.match === 'matched').length,
    needsChoice: rows.filter(r => r.action === 'create' && r.match !== 'matched').length
  };
  return { rows, counts };
}

module.exports = { planImport };
