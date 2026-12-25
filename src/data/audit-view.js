'use strict';
// قراءة سجل الحركات مع التصفية والصفحات، وطباعته. لا يكتب إلا سطر «تصدير».
const { describe, SECTIONS, ACTIONS } = require('../domain/audit-view');
const { toHindi } = require('../domain/digits');
const { nameKey } = require('../domain/arabic');
const { logAudit } = require('./audit');
const { splitRows } = require('../domain/print-parts');

const PAGE = 100;
const pad = n => String(n).padStart(2, '0');
// التاريخ والوقت بتوقيت الجهاز
function stamp(ts) {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return { date: ts, time: '' };
  return { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}` };
}
const { esc, fontCss, logoSymbol, pageCss, tableCss, headHtml } = require('../domain/print-theme');
const { getAssets } = require('./print-assets');

function createAuditView({ getEvalText = () => ({}), getDb, getDigits, UserError = Error }) {
  const map = (sql, v = 'name') => Object.fromEntries(getDb().all(sql).map(r => [r.id, r[v]]));
  function filtered(f = {}) {
    for (const [k, label] of [['from', 'من تاريخ'], ['to', 'إلى تاريخ']]) if (f[k] && !/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(f[k])) throw new UserError(`${label}: تاريخ غير صالح`);
    if (f.from && f.to && f.from > f.to) throw new UserError('«من تاريخ» بعد «إلى تاريخ»');
    const ctx = {
      names: map('SELECT id, full_name AS name FROM employees'), tracks: map('SELECT id, name FROM tracks'), ladders: map('SELECT id, name FROM ladders'),
      specialties: map('SELECT id, name FROM specialties'), custom: map('SELECT id, label AS name FROM custom_field_defs')
    };
    const q = f.q ? nameKey(String(f.q)) : '';
    return getDb().all('SELECT * FROM audit_log ORDER BY id DESC').map(r => ({ ...describe(r, ctx), ...stamp(r.ts) })).filter(r =>
      (!f.from || r.date >= f.from) && (!f.to || r.date <= f.to) &&
      (!f.employee_id || r.employeeIds.includes(Number(f.employee_id))) &&
      (!f.section || r.section === f.section) && (!f.action || r.actionLabel === f.action) &&
      (!q || nameKey(`${r.user} ${r.employee} ${r.section} ${r.actionLabel} ${r.details}`).includes(q)));
  }
  function auditView(f = {}) {
    const all = filtered(f), pages = Math.max(1, Math.ceil(all.length / PAGE));
    const page = Math.min(pages, Math.max(1, Number(f.page) || 1));
    return {
      rows: all.slice((page - 1) * PAGE, page * PAGE), total: all.length, page, pages,
      sections: [...new Set(Object.values(SECTIONS))], actions: [...new Set(Object.values(ACTIONS))]
    };
  }
  function auditHtml(f = {}) {
    const color = f.color === true, assets = getAssets(), t = getEvalText();
    const rows = filtered(f), now = stamp(new Date().toISOString()), byUser = rows.some(r => r.user);
    const html = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:">
<style>${fontCss(assets.fonts)}@page{size:A4 landscape;margin:9mm 9mm 14mm}${pageCss(color)}${tableCss(color)}table{table-layout:fixed}td{font-size:8.5pt}td:last-child{text-align:start}</style></head><body>${logoSymbol(assets.logo, color)}
${headHtml({ logo: assets.logo, company: t.company, unit: t.unit, title: 'سجل الحركات', sub: `عدد الحركات: ${rows.length}`, date: `${now.date} ${now.time}` })}
<table><colgroup><col style="width:9%"><col style="width:7%"><col style="width:11%"><col style="width:10%"><col style="width:14%">${byUser ? '<col style="width:10%">' : ''}<col></colgroup>
<thead><tr><th>التاريخ</th><th>الوقت</th><th>القسم</th><th>الإجراء</th><th>الموظف</th>${byUser ? '<th>المستخدم</th>' : ''}<th>التفاصيل</th></tr></thead>
<tbody>${rows.map(r => `<tr>${[r.date, r.time, r.section, r.actionLabel, r.employee || '—', ...(byUser ? [r.user || '—'] : []), r.details || '—'].map(c => `<td><bdi>${esc(c)}</bdi></td>`).join('')}</tr>`).join('')}</tbody></table></body></html>`;
    return getDigits() === 'hindi' ? html.replace(/(<style[\s\S]*?<\/style>|<[^>]*>)|([^<]+)/g, (m, tag, text) => tag || toHindi(text)) : html;
  }
  const auditHtmlParts = f => splitRows(auditHtml(f));
  // تستدعيها العملية الرئيسية بعد نجاح كتابة الملف (ليست في قائمة الواجهة)
  function logExport(kind, query) {
    const { group, from, to, year, content } = query || {};
    const db = getDb();
    return db.tx(() => { logAudit(db, { entity: 'export', entity_id: String(kind), action: 'export', after: { group, from, to, year, content } }); return true; });
  }
  return { auditView, auditHtml, auditHtmlParts, logExport };
}
module.exports = { createAuditView, PAGE };
