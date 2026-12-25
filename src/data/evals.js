'use strict';
const P = require('../domain/promotion');
const { cleanSpaces, compareArabic } = require('../domain/arabic');
const { compareTitles, compareWajbas } = require('../domain/roles');
const { toHindi } = require('../domain/digits');
const { todayISO } = require('../domain/dates');
const { logAudit } = require('./audit');
const { writeZip } = require('./zip-write');
const { renderEvalHtml, evalDocxFiles, isLandscape, MONTHS } = require('../domain/evalprint');
const { splitPages } = require('../domain/print-parts');
const fs = require('node:fs');
const { getAssets } = require('./print-assets');
const { DEFAULT_TEXT } = require('./form-defaults');
const { GROUP_ROW, SERVING, WAJBA, SECTION } = require('./current');
const { checkServed, startedBy } = require('./served');

const TEXT = { company: 'شركة غاز الشمال - الهيئة الإدارية', unit: 'شعبة المراقبة الالكترونية', show: true, everyPage: true, sigs: [{ key: 'sig_admin', title: 'مسؤول الوحدة الإدارية' }, { key: 'sig_section', title: 'مسؤول الشعبة' }, { key: 'sig_dept', title: 'مدير القسم' }] };

function createEvals({ getDb, UserError }) {
  const fail = m => { throw new UserError(m); };
  // الشاشة: الفعّالون، ومن انتهت خدمته خلال السنة أو بعدها أو له تقييم فيها
  const served = (db, year) => db.all(`SELECT e.*, g.grp AS work_group FROM employees e LEFT JOIN employee_groups g ON g.id=${GROUP_ROW()} WHERE (e.is_hidden=0 OR e.hidden_from>date('now','localtime')) AND (e.status='active' OR e.status_end_date>=? OR EXISTS (SELECT 1 FROM evaluations v WHERE v.employee_id=e.id AND substr(v.period,1,4)=?))`, `${year}-01-01`, year).sort((a, b) => compareArabic(a.full_name, b.full_name));
  // أول يوم وآخر يوم خدمة: خارجهما لا يُقيَّم
  const span = e => ({ start: e.join_date || e.hire_date || '', end: e.status === 'active' ? '' : e.status_end_date || '0000' });
  const servedIn = ({ start, end }, p) => (!start || start.slice(0, p.length) <= p) && (!end || end.slice(0, p.length) >= p);
  const checkPeriod = (kind, period) => {
    if (!['monthly', 'annual'].includes(kind)) fail('نوع التقييم غير صالح');
    if (!(kind === 'monthly' ? /^\d{4}-(0[1-9]|1[0-2])$/ : /^\d{4}$/).test(period || '')) fail('الفترة غير صالحة');
  };
  const getText = () => {
    const r = getDb().get("SELECT value FROM settings WHERE key='eval_form'"), v = r ? JSON.parse(r.value) : {};
    // الاسم الفارغ يُجلب من توقيع استمارة الدوام والإجازات
    const auto = k => (k in DEFAULT_TEXT ? getDb().get('SELECT value FROM settings WHERE key=?', 'form_' + k)?.value || DEFAULT_TEXT[k] : '');
    const sigs = (v.sigs ?? TEXT.sigs).map(x => (typeof x === 'string' ? { key: TEXT.sigs.find(d => d.title === x)?.key, title: x } : x))
      .map(x => ({ key: x.key || '', title: x.title, name: x.name || '', auto: auto(x.key) }));
    return { company: v.company ?? TEXT.company, unit: (v.unit ?? TEXT.unit).replace('المراقبة الرقمية', 'المراقبة الالكترونية'), show: v.show ?? TEXT.show, everyPage: v.everyPage ?? TEXT.everyPage, sigs };
  };
  function saveEvalText(t) {
    const db = getDb();
    const sigs = (Array.isArray(t.sigs) ? t.sigs : []).map(x => ({ key: x.key || '', title: cleanSpaces(x.title), name: cleanSpaces(x.name) })).filter(x => x.title || x.name);
    if (sigs.length > 8) fail('الحد الأقصى 8 تواقيع');
    for (const x of [t.company, t.unit, ...sigs.flatMap(s => [s.title, s.name])]) if (cleanSpaces(x).length > 150) fail('النص أطول من 150 حرفاً');
    const v = { company: cleanSpaces(t.company), unit: cleanSpaces(t.unit), show: !!t.show, everyPage: !!t.everyPage, sigs };
    return db.tx(() => {
      const before = getText();
      db.run("INSERT INTO settings(key,value) VALUES('eval_form',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify(v));
      logAudit(db, { entity: 'settings', entity_id: 'eval_form', action: 'update', before, after: v });
      return true;
    });
  }
  // جدول سنة كاملة: لكل موظف 12 شهراً + التقدير السنوي
  function getEvalSheet(year) {
    year = String(year); checkPeriod('annual', year);
    const db = getDb(), map = new Map();
    for (const x of db.all('SELECT * FROM evaluations WHERE substr(period,1,4)=?', year)) map.set(`${x.employee_id}:${x.period}`, x);
    const cell = (id, p) => { const x = map.get(`${id}:${p}`); return { grade: x?.grade || '', note: x?.note || '' }; };
    return { year, grades: P.GRADES_AR, rows: served(db, year).filter(e => startedBy(e, year) || [...map.keys()].some(k => k.startsWith(e.id + ':'))).map(e => ({
      id: e.id, name: e.full_name, title: e.title || e.raw_title || '', track_id: e.track_id, group: e.work_group, ...span(e),
      months: MONTHS.map((_, i) => cell(e.id, `${year}-${String(i + 1).padStart(2, '0')}`)), annual: cell(e.id, year)
    })) };
  }
  const readYears = (a, b) => {
    const [from, to] = [String(a), String(b)]; checkPeriod('annual', from); checkPeriod('annual', to);
    if (from > to) fail('سنة البداية بعد سنة النهاية');
    if (to - from > 9) fail('أطول مدة للتقدير السنوي 10 سنوات');
    return Array.from({ length: to - from + 1 }, (_, i) => String(Number(from) + i));
  };
  // التقدير السنوي لعدة سنوات: صف لكل موظف وعمود لكل سنة
  function getEvalYears(from, to) {
    const years = readYears(from, to), db = getDb(), map = new Map(), people = new Map();
    for (const x of db.all("SELECT employee_id, period, grade FROM evaluations WHERE kind='annual' AND grade<>'' AND period BETWEEN ? AND ?", years[0], years.at(-1))) (map.get(x.employee_id) || map.set(x.employee_id, {}).get(x.employee_id))[x.period] = x.grade;
    for (const y of years) for (const e of served(db, y)) if (!people.has(e.id) && (map.has(e.id) || (startedBy(e, years.at(-1)) && (!span(e).end || span(e).end.slice(0, 4) >= years[0])))) people.set(e.id, e);
    return { years, rows: [...people.values()].sort((a, b) => compareArabic(a.full_name, b.full_name)).map(e => ({ id: e.id, name: e.full_name, title: e.title || e.raw_title || '', track_id: e.track_id, group: e.work_group, ...span(e), annual: map.get(e.id) || {} })) };
  }
  // حفظ دفعة واحدة. تقدير فارغ مع ملاحظة = تُحفظ الملاحظة؛ فارغان = يُمسح السجل إن وُجد
  function saveEvaluations({ kind, period, items }) {
    checkPeriod(kind, period);
    const db = getDb();
    if (!Array.isArray(items)) fail('لا توجد بيانات');
    return db.tx(() => {
      let n = 0;
      for (const { employee_id, grade, note } of items) {
        if (grade && !P.GRADES_AR.includes(grade)) fail('التقدير غير صالح');
        const e = db.get("SELECT * FROM employees WHERE id=? AND (is_hidden=0 OR hidden_from>date('now','localtime'))", employee_id) || fail('الموظف غير موجود أو غير فعّال');
        const b = db.get('SELECT * FROM evaluations WHERE employee_id=? AND kind=? AND period=?', employee_id, kind, period);
        const nt = note === undefined ? b?.note ?? null : cleanSpaces(note) || null, g = grade || '';
        if (!b && !g && !nt) continue;
        if (b && b.grade === g && b.note === nt) continue;
        if ((nt || '').length > 300) fail(`${e.full_name}: الملاحظة أطول من 300 حرف`);
        if (g || nt) checkServed(e, period, fail);
        if (!(!g && !nt) && period > todayISO().slice(0, period.length)) fail('لا يمكن التقييم لفترة لم تأتِ بعد');
        const removed = !g && !nt;
        if (removed) db.run('DELETE FROM evaluations WHERE id=?', b.id);
        else if (b) db.run('UPDATE evaluations SET grade=?, note=? WHERE id=?', g, nt, b.id);
        else db.run('INSERT INTO evaluations(employee_id,kind,period,grade,note) VALUES (?,?,?,?,?)', employee_id, kind, period, g, nt);
        logAudit(db, { entity: 'evaluation', entity_id: `${employee_id}:${period}`, action: removed ? 'delete' : b ? 'update' : 'create', before: b, after: removed ? null : { kind, period, grade: g, note: nt } });
        n++;
      }
      return n;
    });
  }
  // المدة: {from:'YYYY-MM', to:'YYYY-MM'} حتى 12 شهراً ولو عبرت سنتين، أو {year, from:1..12, to:1..12}
  // أو {years: [من, إلى]} للتقدير السنوي وحده
  function readRange(q) {
    if (q.years) { const ys = readYears(...q.years); return { from: ys[0] + '-01', to: ys.at(-1) + '-12', months: [], years: ys }; }
    let { from, to } = q;
    if (!/^\d{4}-/.test(from || '')) [from, to] = [from ?? 1, to ?? 12].map(m => `${q.year}-${String(m).padStart(2, '0')}`);
    checkPeriod('monthly', from); checkPeriod('monthly', to);
    if (from > to) fail('بداية المدة بعد نهايتها');
    const months = [];
    for (let [y, m] = from.split('-').map(Number); `${y}-${String(m).padStart(2, '0')}` <= to; m === 12 ? (y++, m = 1) : m++) {
      if (months.length === 12) fail('أطول مدة للتصدير 12 شهراً');
      months.push(`${y}-${String(m).padStart(2, '0')}`);
    }
    return { from, to, months, year: months.length === 12 && from.endsWith('-01') ? from.slice(0, 4) : null };
  }
  // q: المدة + {content: 'both'|'monthly'|'annual', track_id, group, sort: 'name'|'wajba'|'title', color: true = ملوّن}
  function printModel(q) {
    const { track_id, group, sort } = q, content = q.years ? 'annual' : q.content ?? 'both', r = readRange(q), db = getDb(), now = todayISO().slice(0, 7);
    if (!['both', 'monthly', 'annual'].includes(content)) fail('نوع المطبوع غير صالح');
    if (content === 'annual' && !r.year && !r.years) fail('التقييم السنوي يحتاج سنة كاملة: من كانون الثاني إلى كانون الأول');
    const months = content === 'annual' ? [] : r.months, annual = r.years || (content !== 'monthly' && r.year ? [r.year] : []), map = new Map();
    for (const x of db.all("SELECT * FROM evaluations WHERE grade<>'' AND ((kind='monthly' AND period BETWEEN ? AND ?) OR (kind='annual' AND period BETWEEN ? AND ?))", months[0] || 'x', months.at(-1) || 'x', annual[0] || 'x', annual.at(-1) || 'x')) map.set(`${x.employee_id}:${x.period}`, x.grade);
    const has = new Set([...map.keys()].map(k => Number(k.split(':')[0])));
    // من في الخدمة الآن، ومن له تقييم في المدة ولو انتهت خدمته أو أُخفي بعد بدايتها
    const list = db.all(`SELECT e.*, g.grp AS work_group, ${WAJBA()} AS wajba_now, ${SECTION()} AS section_now, ${SERVING()} AS serving FROM employees e LEFT JOIN employee_groups g ON g.id=${GROUP_ROW()}`)
      .filter(e => (has.has(e.id) ? !e.is_hidden || e.hidden_from > r.from + '-01' : e.serving && (!span(e).start || span(e).start.slice(0, 7) <= r.to)))
      .filter(e => (!track_id || e.track_id === Number(track_id)) && (!group || e.work_group === group))
      .sort((a, b) => compareArabic(a.full_name, b.full_name));
    if (sort === 'title') list.sort((a, b) => compareTitles(a.title || a.raw_title, b.title || b.raw_title));
    if (sort === 'wajba') {
      const by = compareWajbas(compareArabic), row = e => ({ grp: e.work_group, wajba: e.work_group === 'shift' ? e.wajba_now : null, section: e.section_now, responsibility: e.responsibility, list_order: e.list_order, name: e.full_name });
      list.sort((a, b) => by(row(a), row(b)));
    }
    // «—» = خدم فيه ولم يُقيَّم. فارغ = قبل مباشرته أو بعد انتهاء خدمته أو شهر لم يأتِ
    const count = Object.fromEntries(P.GRADES_AR.map(g => [g, 0])); let none = 0;
    const cell = (e, p) => {
      const g = map.get(`${e.id}:${p}`);
      if (g) { count[g]++; return g; }
      if (p > now.slice(0, p.length) || !servedIn(span(e), p)) return '';
      none++; return '—';
    };
    const name = m => `${MONTHS[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`, cross = r.from.slice(0, 4) !== r.to.slice(0, 4);
    const kind = !months.length ? 'السنوي' : annual.length ? 'الشهري والسنوي' : 'الشهري';
    const t = getText(), hindi = (db.get("SELECT value FROM settings WHERE key='digits'") || {}).value === 'hindi', d = x => (hindi ? toHindi(x) : String(x));
    const rows = list.map((e, i) => [d(i + 1), d(e.full_name), d(e.title || e.raw_title || ''), ...months.map(m => cell(e, m)), ...annual.map(y => cell(e, y))]);
    return {
      color: q.color === true, annual: months.length > 0 && annual.length > 0, yearly: !months.length, title: `استمارة التقييم ${kind}`, period: d(annual.length > 1 ? `للسنوات من ${annual[0]} إلى ${annual.at(-1)}` : r.years ? `لسنة ${r.years[0]}` : r.year ? `لسنة ${r.year}` : months.length === 1 ? `لشهر ${name(r.from)}` : `من ${name(r.from)} إلى ${name(r.to)}`),
      text: { ...t, company: d(t.company), unit: d(t.unit), sigs: t.sigs.map(x => ({ title: d(x.title), name: d(x.name || x.auto) })) },
      heads: ['ت', 'الاسم', 'العنوان', ...months.map(m => MONTHS[Number(m.slice(5)) - 1]), ...(annual.length > 1 ? annual.map(d) : annual.length ? [months.length ? 'السنوي' : 'التقدير السنوي'] : [])],
      years: cross && months.length ? [...new Set(months.map(m => m.slice(0, 4)))].map(y => [d(y), months.filter(m => m.startsWith(y)).length]) : null,
      rows, grades: P.GRADES_AR, date: d(todayISO().split('-').reverse().join('/')), digits: d,
      summary: [['الموظفون', d(list.length)], ...P.GRADES_AR.map(g => [g, d(count[g])]), ['غير مقيَّم', d(none)]]
    };
  }
  const evalHtml = q => renderEvalHtml(printModel(q), getAssets());
  const evalDocument = q => { const m = printModel(q); return { parts: splitPages(renderEvalHtml(m, getAssets())), landscape: isLandscape(m) }; };
  const exportEvalDocx = (q, file) => { fs.writeFileSync(file, writeZip(evalDocxFiles(printModel(q)))); return file; };
  const evalFileName = q => { const r = readRange(q); if (r.years) return `evaluation-annual-${[...new Set([r.years[0], r.years.at(-1)])].join('_')}`; return `evaluation-${r.year || (r.from === r.to ? r.from : `${r.from}_${r.to}`)}`; };
  return { getEvalText: getText, saveEvalText, getEvalSheet, getEvalYears, saveEvaluations, evalHtml, evalDocument, evalFileName, exportEvalDocx };
}
module.exports = { createEvals };
