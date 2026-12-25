'use strict';
const { tableCss } = require('./print-theme');
const { ROLES, SECTIONS: UNITS } = require('./directory');
// «ملف الموظف» للطباعة (مصدر PDF). دوال نقية: لا DB ولا UI. A4 عمودي.
const { MONTHS_AR, formatDateAr } = require('./dates');
const { toHindi } = require('./digits');
const { ladderOne } = require('./ladder');
const { ITEM_KEYS, LABELS: ITEM_LABELS } = require('./report-items');

const LEAVE_TYPES = { annual: 'اعتيادية', sick: 'مرضية', dispatch: 'إفادة', course: 'دورة خارج الشركة' };
const COURSE_TYPES = { specialty: 'اختصاص', development: 'تطويرية' };
const LEAVE_STAT = { annual: 'إجازات اعتيادية', sick: 'إجازات مرضية', dispatch: 'إفادة', course: 'دورة خارج الشركة' };
const COURSE_STAT = { specialty: 'دورات الاختصاص', development: 'الدورات التطويرية' };
const STATE_AR = { eligible: 'مستحق للترقية', waiting: 'بانتظار تاريخ الاستحقاق' };
const SECTIONS = {
  personal: 'البيانات الشخصية والوظيفية', phone: 'رقم الهاتف', leaves: 'الإجازات', evals: 'التقييمات', courses: 'الدورات',
  letters: 'كتب الشكر', promotion: 'الترقية', history: 'سجل المجموعة والوجبة', photo: 'الصورة', notes: 'ملاحظات الإجازات', summary: 'الخلاصة'
};

const DAY = 86400000;
const utc = iso => Date.parse(iso + 'T00:00:00Z');
const daysInclusive = (from, to) => Math.round((utc(to) - utc(from)) / DAY) + 1;

// المدة: from/to بصيغة ISO، وnull تعني بلا حد من ذلك الطرف
const overlapsPeriod = (a, b, from, to) => (!from || b >= from) && (!to || a <= to);

// أيام تقويمية شاملة للطرفين؛ الإجازة العابرة لحدود المدة تُقص عليها قبل العدّ
function summarizeLeaves(leaves, from = null, to = null) {
  const rows = [], totals = Object.fromEntries(Object.keys(LEAVE_TYPES).map(k => [k, { count: 0, days: 0 }]));
  for (const l of [...leaves].sort((a, b) => a.from_date.localeCompare(b.from_date))) {
    if (l.cancelled || !overlapsPeriod(l.from_date, l.to_date, from, to)) continue;
    const start = from && l.from_date < from ? from : l.from_date, end = to && l.to_date > to ? to : l.to_date;
    const days = daysInclusive(start, end);
    rows.push({ type: l.type, from: start, to: end, days, note: l.note || '', clipped: start !== l.from_date || end !== l.to_date });
    if (totals[l.type]) { totals[l.type].count++; totals[l.type].days += days; }
  }
  return { rows, totals };
}

// سطر لكل سنة: 12 شهراً + السنوي. الشهري يدخل إن وقع شهره في المدة، والسنوي إن تقاطعت سنته معها
function groupEvaluations(list, from = null, to = null) {
  const years = new Map();
  for (const x of list.filter(v => v.grade).sort((a, b) => a.period.localeCompare(b.period))) {
    const y = x.period.slice(0, 4), m = x.kind === 'monthly' ? Number(x.period.slice(5, 7)) : 0;
    const n = m ? 7 : 4; // YYYY-MM للشهري وYYYY للسنوي
    if ((from && x.period < from.slice(0, n)) || (to && x.period > to.slice(0, n))) continue;
    if (!years.has(y)) years.set(y, { year: y, months: Array(12).fill(''), annual: '' });
    const row = years.get(y);
    if (m) row.months[m - 1] = x.grade; else row.annual = x.grade;
  }
  return { years: [...years.values()].reverse() };
}

// اسم ملف صالح في Windows
function reportFileName(name, date) {
  const clean = String(name || '').replace(/[<>:"/\\|?*\u0000-\u001F\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80).replace(/[. ]+$/, '');
  return `ملف-موظف-${clean || 'بلا-اسم'}-${date}.pdf`;
}

const esc = s => String(s ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const val = v => (v === null || v === undefined || v === '' ? '—' : v);
const txt = v => `<bdi>${esc(val(v))}</bdi>`;
const ltr = v => `<bdi dir="ltr">${esc(val(v))}</bdi>`;
const date = iso => (iso && formatDateAr(iso) ? ltr(formatDateAr(iso).short) : '—');
const EMPTY = '<p class="none">لا يوجد</p>';

// cells تحوي HTML جاهزاً ومُهرَّباً
const table = (heads, rows, cls = '') => (rows.length
  ? `<table class="${cls}"><thead><tr>${heads.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`
  : EMPTY);
// القسم القصير لا ينقسم بين صفحتين
const section = (title, body, rows = 0) => `<section class="${rows <= 6 ? 'keep' : ''}"><h2>${esc(title)}</h2>${body}</section>`;

// بطاقات بثلاثة أعمدة؛ المسار يأخذ عمودين لطول نصه. الاسم بعرض السطر
const personalCells = list => {
  const full = k => k === 'name' || k === 'responsibility';
  const span = k => (full(k) ? 3 : 1);
  const rest = list.reduce((n, [, , k]) => n + (full(k) ? 0 : span(k)), 0) % 3; // آخر بطاقة تملأ ما بقي من السطر
  return list.map(([k, v, key], i) => {
    const n = span(key) + (rest && i === list.length - 1 ? 3 - rest : 0);
    return `<div${full(key) ? ' class="full"' : ''} style="grid-column:span ${Math.min(n, 3)}${key === 'responsibility' ? ';text-align:center' : ''}">${key === 'responsibility' ? '' : `<span>${esc(k)}</span>`}<b>${v}</b></div>`;
  }).join('');
};

function personal(m) {
  const e = m.employee, on = m.items;
  const list = [
    ['name', 'الاسم الكامل', txt(e.full_name)], ...(e.responsibility ? [['responsibility', 'المسؤولية', txt(ROLES[e.responsibility])]] : []), ['section', 'الوحدة', txt(UNITS[(e.section_today ?? e.section)])], ['title', 'العنوان الوظيفي', txt(e.title || e.raw_title)],
    ['employee_no', 'الرقم الوظيفي', ltr(e.employee_no)], ['staff_no', 'رقم الموظف', ltr(e.staff_no)], ['qualification', 'الشهادة', txt(e.qualification)],
    ['ladder', 'السلم / الفئة', txt(ladderOne(e.ladder_name))],
    ['grade', 'الدرجة', txt(e.grade)],
    ['hire_date', 'تاريخ التعيين', date(e.hire_date)], ['last_promotion', 'تاريخ آخر ترقية', date(e.last_promotion_date)],
    ['last_increment', 'تاريخ آخر علاوة', date(e.last_increment_date)], ['increment', 'العلاوة السنوية', e.increment_enabled ? 'مفعّلة' : 'غير مفعّلة'],
    ['group', 'المجموعة الحالية', txt(m.labels.group[m.currentGroup])], ['wajba', 'الوجبة الحالية', txt(m.currentGroup === 'shift' ? m.currentWajba : null)]
  ];
  if (m.sections.phone) list.push(['phone', 'رقم الهاتف', ltr(e.phone)]);
  m.custom.forEach(c => list.push([`custom_${c.id}`, c.label, txt(c.value)]));
  const shown = list.filter(([k]) => on[k] !== false).map(([key, k, v]) => [k, v, key]);
  return shown.length ? section('البيانات الأساسية', `<div class="basic">${personalCells(shown)}</div>`) : '';
}

function stats(m) {
  const s = m.sections, on = m.items, out = [];
  if (!s.summary) return '';
  if (s.leaves) for (const [k, label] of Object.entries(LEAVE_TYPES)) if (on['leave_' + k]) out.push([LEAVE_STAT[k] || label, `${m.leaves.totals[k].days} يوم`, `${m.leaves.totals[k].count} مرة`]);
  if (s.courses && on.course_done) for (const k of Object.keys(COURSE_TYPES)) out.push([COURSE_STAT[k], m.courses.filter(c => c.type === k).length, 'منجزة']);
  if (s.letters) out.push(['كتب الشكر', m.letters.filter(l => !l.voided).length, `${m.promotion.lettersMonths} شهر محتسب للترقية الحالية`]);
  if (s.evals && on.eval_annual) { const a = m.evals.years.find(y => y.annual); out.push(['آخر تقييم سنوي', a ? a.annual : '—', a ? `لسنة ${a.year}` : '']); }
  return out.length ? section('الخلاصة', `<div class="stats">${out.map(([a, b, c]) => `<div><span>${esc(a)}</span><b>${esc(b)}</b><small>${esc(c)}</small></div>`).join('')}</div>`) : '';
}

function leaves(m) {
  const notes = m.sections.notes && m.items.leave_notes, rows = m.leaves.rows.filter(r => m.items['leave_' + r.type] !== false);
  if (!Object.keys(LEAVE_TYPES).some(k => m.items['leave_' + k])) return '';
  const only = Object.keys(LEAVE_TYPES).filter(k => m.items['leave_' + k]), part = only.length < 4 ? `<p class="hint">الأنواع المعروضة: ${only.map(k => esc(LEAVE_TYPES[k])).join('، ')}.</p>` : '';
  const body = table(['ت', 'النوع', 'من', 'إلى', 'الأيام', ...(notes ? ['الملاحظة'] : [])],
    rows.map((r, i) => [String(i + 1), txt(LEAVE_TYPES[r.type] || r.type), date(r.from), date(r.to), String(r.days) + (r.clipped ? ' *' : ''), ...(notes ? [txt(r.note)] : [])]), 'leaves');
  const hint = rows.length ? `<p class="hint">الأيام تقويمية وتشمل أيام الراحة والعطل.${rows.some(r => r.clipped) ? ' * إجازة تمتد خارج المدة المختارة، وحُسب ما يقع داخلها فقط.' : ''}</p>` : '';
  return section('الإجازات', body + part + hint, rows.length);
}

function evals(m) {
  const { monthly, annual } = { monthly: m.items.eval_monthly, annual: m.items.eval_annual };
  const years = m.evals.years.filter(y => (monthly && y.months.some(Boolean)) || (annual && y.annual));
  if (!monthly && !annual) return '';
  let body = table(['السنة', ...(monthly ? MONTHS_AR.map((_, i) => String(i + 1)) : []), ...(annual ? ['السنوي'] : [])],
    years.map(y => [esc(y.year), ...(monthly ? y.months.map(g => txt(g)) : []), ...(annual ? [`<b>${txt(y.annual)}</b>`] : [])]), monthly ? 'evals' + (annual ? '' : ' no-annual') : '');
  if (years.length && monthly) body += '<p class="hint">الأعمدة 1–12 هي أشهر السنة.</p>';
  return section('التقييمات', body, years.length);
}

function courses(m) {
  const done = m.items.course_done, open = m.items.course_open && m.training.length;
  if (!done && !open) return '';
  let body = !done ? '' : table(['اسم الدورة', 'النوع', 'التاريخ', 'رقم الكتاب', 'الجهة'], m.courses.map(c => [txt(c.name), txt(COURSE_TYPES[c.type]), date(c.date), txt(c.number), txt(c.issuer)]), 'courses');
  if (open) body += '<h3>دورات حضورية لم تُعتمد بعد</h3>' + table(['اسم الدورة', 'النوع', 'من', 'إلى', 'المكان'], m.training.map(c => [txt(c.name), txt(COURSE_TYPES[c.type]), date(c.from_date), date(c.to_date), txt(c.place)]), 'courses');
  return section('الدورات', body, (done ? m.courses.length : 0) + (open ? m.training.length : 0));
}

function letters(m) {
  const list = [...m.letters].sort((a, b) => b.date.localeCompare(a.date));
  return section('كتب الشكر', table(['رقم الكتاب', 'التاريخ', 'الجهة', 'الأشهر', 'الاحتساب للترقية'],
    list.map(l => [txt(l.number), date(l.date), txt(l.issuer), esc(l.months), `<span class="badge ${l.counted ? 'ok' : 'no'}">${txt(l.counted ? 'محتسب' : 'غير محتسب: ' + l.why)}</span>`]), 'letters'), list.length);
}

// بطاقة لكل ترقية: التاريخ ثم الدرجة والعنوان قبل ← بعد
const promotionLog = list => (list.length
  ? `<div class="steps">${list.map(x => `<div><time>${date(x.date)}</time><p><span>الدرجة</span>${txt(x.from_grade)} <i>←</i> <b>${txt(x.to_grade)}</b></p><p class="grow"><span>العنوان</span>${txt(x.from_title)} <i>←</i> <b>${txt(x.to_title)}</b></p></div>`).join('')}</div>`
  : EMPTY);

function promotion(m) {
  const p = m.promotion;
  const info = [['حالة الاستحقاق', txt(p.reason || STATE_AR[p.state])], ['تاريخ الاستحقاق', date(p.due)],
    ['استثناء من الدورات', txt(p.waiver ? p.waiver.reason : 'لا يوجد')], ['الدورات الناقصة', txt(p.courses.missing.join('، ') || 'لا يوجد'), 'name']];
  // تنبيهات نوع التوظيف لا تدخل الملف
  const shown = p.warnings.filter(w => !w.includes('نوع التوظيف'));
  const warn = (shown.length ? `<p class="hint">${shown.map(esc).join('، ')}</p>` : '');
  const { promo_status: status, promo_log: log } = m.items;
  if (!status && !log) return '';
  return section('الترقية', (status ? `<div class="basic">${personalCells(info)}</div>` + warn : '') + (!log ? '' : '<h3>سجل الترقيات</h3>' + promotionLog(m.promotions)), (log ? m.promotions.length : 0) + 4);
}

function history(m) {
  const { hist_group: grp, hist_wajba: waj } = m.items;
  if (!grp && !(waj && m.wajbas.length)) return '';
  let body = !grp ? '' : table(['المجموعة', 'من', 'إلى'], m.groups.map(g => [txt(m.labels.group[g.grp]), g.from_date ? date(g.from_date) : 'منذ البداية', g.to_date ? date(g.to_date) : 'حتى الآن']), 'history');
  if (waj && m.wajbas.length) body += '<h3>الوجبة</h3>' + table(['الوجبة', 'من', 'إلى'], m.wajbas.map(w => [txt(w.wajba), w.from_date ? date(w.from_date) : 'منذ البداية', w.to_date ? date(w.to_date) : 'حتى الآن']), 'history');
  return section('سجل المجموعة والوجبة', body, m.groups.length + m.wajbas.length);
}

const CSS = `@page{size:A4 portrait;margin:11mm 10mm 17mm}
*{box-sizing:border-box}body{margin:0;font-family:'Noto Naskh Arabic',Arial,Tahoma,sans-serif;color:#111;font-size:10pt;line-height:1.45}
header{text-align:center;border-bottom:2px solid #111;padding-bottom:2mm;margin-bottom:3mm}header p{margin:0;font-weight:bold;font-size:12pt}
header.has-photo{position:relative;min-height:39mm;padding-inline:31mm}.photo{position:absolute;inset-inline-end:0;top:0;width:27mm;height:36mm;object-fit:cover;border:1px solid #888;border-radius:3mm}
.photo.logo{overflow:hidden}.photo.logo img{display:block;width:100%;height:100%;object-fit:cover}
h1{margin:1mm 0;font-size:16pt}.meta{font-size:9pt;color:#444}
h2{font-size:12pt;margin:4mm 0 2mm;padding:1mm 2mm;background:#e4e4e4;border-inline-start:3px solid #111;break-after:avoid}h3{font-size:10.5pt;margin:3mm 0 1mm;break-after:avoid}
section.keep{break-inside:avoid}
.basic{display:grid;grid-template-columns:repeat(3,1fr);grid-auto-flow:dense;gap:1.5mm}.basic div{border:1px solid #c4c4c4;border-radius:1.5mm;padding:1mm 2.5mm 1.5mm;display:flex;flex-direction:column;break-inside:avoid;min-width:0}.basic .full{background:#f5f5f5}
.basic span{font-size:8pt;color:#555}.basic b{font-size:10.5pt;overflow-wrap:anywhere}
.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:2mm}.stats div{border:1px solid #888;text-align:center;padding:1.5mm;display:flex;flex-direction:column;break-inside:avoid}
.stats span,.stats small{font-size:8.5pt;color:#444}.stats b{font-size:13pt}
table.evals{table-layout:fixed;font-size:7.5pt}table.evals th:first-child{width:11mm}table.evals:not(.no-annual) th:last-child{width:15mm}table.evals td{overflow-wrap:normal;padding:1mm 0}
table.courses td:first-child,table.letters td:first-child{font-weight:bold}
.badge{display:inline-block;border:1px solid;border-radius:3mm;padding:0 2.5mm;font-size:8pt}.badge.ok{color:#14633a;background:#e7f4ec}.badge.no{color:#8a4b00;background:#fdf0dc}
.steps>div{display:flex;align-items:center;gap:5mm;border:1px solid #c4c4c4;border-inline-start:3px solid #555;border-radius:1.5mm;padding:1.5mm 3mm;margin-bottom:1.5mm;break-inside:avoid}
.steps time{font-weight:bold;flex:0 0 22mm}.steps p{margin:0;min-width:0;overflow-wrap:anywhere}.steps p.grow{flex:1}.steps span{display:block;font-size:8pt;color:#555}.steps i{font-style:normal;color:#777;padding:0 1mm}
.hint{font-size:8pt;color:#444;margin:1mm 0}.none{margin:0;padding:2mm;text-align:center;color:#666;border:1px dashed #bbb;border-radius:1.5mm}`;

// طبعة ملونة اختيارية: تُلحق فوق الأسود والأبيض، ألوان فقط بلا تغيير في الترتيب
const COLOR_CSS = `
body{color:#1d2633}
header{border-bottom:0;padding-bottom:3mm;background:linear-gradient(90deg,#b8892d,#e6c77a,#b8892d) bottom/100% 1mm no-repeat}
header p{color:#0f3557}h1{color:#0f3557}.meta{color:#6b7482}.photo{border:0.6mm solid #b8892d}
h2{color:#fff;background:#0f3557;border-inline-start:1.6mm solid #c9a14a;border-radius:1.5mm;padding:1.3mm 3mm}h3{color:#0f3557;border-bottom:0.4mm solid #c9a14a;padding-bottom:0.8mm}
.basic div{border-color:#cfdbe8;background:#f7fafd}.basic .full{background:#e9f1f9;border-inline-start:1mm solid #c9a14a}.basic span{color:#2f6690}.basic b{color:#12263f}
.stats div{border-color:#cfdbe8;border-top:1mm solid #1f7a8c;border-radius:1.5mm;background:#f4fafb}.stats b{color:#0f5d6e}.stats div:nth-child(even){border-top-color:#c9a14a;background:#fdf9ef}.stats div:nth-child(even) b{color:#86621a}
.steps>div{border-color:#cfdbe8;border-inline-start:1.2mm solid #c9a14a;background:#fbfdff}.steps time,.steps b{color:#0f3557}.steps span{color:#2f6690}.steps i{color:#b8892d}
.none{border-color:#b9c9da;background:#f8fbfe;color:#5c6b7e}`;

const periodLabel = m => (!m.from && !m.to ? 'كل السجل' : `${m.from ? 'من ' + date(m.from) : 'من البداية'} ${m.to ? 'إلى ' + date(m.to) : 'وما بعد'}`);

function renderEmployeeHtml(m) {
  const s = m.sections;
  const parts = [
    s.personal && personal(m), stats(m), s.leaves && leaves(m), s.evals && evals(m), s.courses && courses(m),
    s.letters && letters(m), s.promotion && promotion(m), s.history && history(m)
  ].filter(Boolean);
  const html = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">
<style>${tableCss(m.color)}${CSS}${m.color ? COLOR_CSS : ''}</style></head><body>
<header class="${m.photo || m.placeholder ? 'has-photo' : ''}">${m.photo ? `<img class="photo" alt="" src="${esc(m.photo)}">` : m.placeholder ? `<div class="photo logo"><img alt="" src="${esc(m.placeholder)}"></div>` : ''}<p>${esc(m.company)}</p><p>${esc(m.unit)}</p><h1>ملف الموظف: ${txt(m.employee.full_name)}</h1>
<div class="meta">تاريخ الإصدار: ${date(m.today)} — المدة: ${periodLabel(m)}</div></header>
${parts.join('\n')}
</body></html>`;
  // تُحوَّل النصوص فقط، لا الوسوم ولا CSS
  return m.hindi ? html.replace(/(<style[\s\S]*?<\/style>|<[^>]*>)|([^<]+)/g, (x, tag, text) => tag || toHindi(text)) : html;
}

// تذييل printToPDF. أرقام الصفحات يملؤها Chromium بأرقام 0–9 ولا يمكن تحويلها
function renderFooter(m) {
  const name = m.hindi ? toHindi(m.employee.full_name) : m.employee.full_name;
  return `<div style="width:100%;padding:0 10mm;font-family:Arial,Tahoma,sans-serif;font-size:10px;color:#333;display:flex;justify-content:space-between;direction:rtl">
<bdi>${esc(name)}</bdi><span>صفحة <span class="pageNumber"></span> من <span class="totalPages"></span></span></div>`;
}

module.exports = { SECTIONS, ITEM_KEYS, ITEM_LABELS, LEAVE_TYPES, overlapsPeriod, summarizeLeaves, groupEvaluations, reportFileName, renderEmployeeHtml, renderFooter };
