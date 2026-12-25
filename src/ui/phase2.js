'use strict';
/* شاشات المرحلة 2 (تستعمل أدوات app.js وقت التشغيل) */
const LEAVE_AR = { annual: 'اعتيادية', sick: 'مرضية', dispatch: 'إفادة', course: 'دورة خارج الشركة' };
const table2 = (heads, rows, none = 'لا توجد بيانات بعد') => h('div', { class: 'tablewrap' }, h('table', {}, h('thead', {}, h('tr', {}, heads.map(t => h('th', {}, t)))), rows.length ? lazyRows(h('tbody', {}), rows, r => h('tr', {}, r.map(c => h('td', {}, c))), heads.length) : h('tbody', {}, h('tr', {}, h('td', { class: 'empty', colspan: heads.length }, none)))));
const card = (title, ...kids) => h('div', { class: 'card' }, h('h2', {}, title), ...kids);
// بطاقة قليلة الاستعمال تحت جدول: مطوية كي يبقى الارتفاع للجدول
const foldCard = (title, ...kids) => h('details', { class: 'card foldcard' }, h('summary', {}, title), ...kids);
// الضغط الثاني قبل انتهاء الأول يُهمل، كي لا يُحفظ الشيء مرتين
const once = fn => { let busy = false; return async (...a) => { if (busy) return; busy = true; try { return await fn(...a); } finally { busy = false; } }; };
const btn = (text, fn, attrs) => h('button', { class: 'btn sm', onclick: safe(once(fn)), ...attrs }, text);

// اختيار الموظف: يبدأ فارغاً كي لا تُسجَّل الإجازة لأول اسم في القائمة سهواً
const personSelect = (list, attrs) => h('select', { 'aria-label': 'الموظف', ...attrs }, opt('', '— اختر الموظف —', true), list.map(p => opt(p.id, p.full_name || p.name)));
// Enter في أي حقل من الشريط يضغط زره الأخير
const enterSaves = bar => { bar.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('input')) { e.preventDefault(); [...bar.querySelectorAll(':scope > .btn')].pop()?.click(); } }); return bar; };
const leaveText = l => `${LEAVE_AR[l.type]} من ${fmtDate(l.from_date)}${l.to_date === l.from_date ? '' : ` إلى ${fmtDate(l.to_date)}`}`;
async function cancelLeaveAsk(l, name, done) {
  if (!await confirmBox(`هل تريد إلغاء هذه الإجازة؟ ${name} — ${leaveText(l)}`, 'إلغاء الإجازة')) return;
  await call('cancelLeave', l.id); toast('أُلغيت الإجازة'); await done();
}
function editLeave(l, name, done) {
  const type = h('select', { id: 'elType' }, Object.entries(LEAVE_AR).map(([v, t]) => opt(v, t, v === l.type))), from = dateField('من', l.from_date), to = dateField('إلى', l.to_date), note = h('input', { type: 'text', value: l.note || '' });
  const m = modal(`تعديل إجازة: ${name}`, h('div', {}, h('div', { class: 'grid' }, field('النوع', type), from, to, field('ملاحظة', note)), h('div', { class: 'actions' }, btn('حفظ التعديل', async () => {
    if (!await saveLeaveAsk({ id: l.id, employee_id: l.employee_id, type: type.value, from_date: from.get(), to_date: to.get() || from.get(), note: note.value })) return;
    m.close(); toast('حُفظ التعديل'); await done();
  }, { class: 'btn', id: 'elSave' }), h('button', { class: 'btn sec', onclick: () => m.close() }, 'إغلاق'))), { narrow: true });
}
const leaveButtons = (l, name, done) => h('span', { class: 'acts' }, isViewer() ? null : btn('تعديل', () => editLeave(l, name, done), { class: 'btn sm sec' }), isViewer() ? null : btn('إلغاء', () => cancelLeaveAsk(l, name, done), { class: 'btn sm sec' }));

const DAY_LETTER = ['ح', 'ن', 'ث', 'ر', 'خ', 'ج', 'س'];

// أسهم لوحة المفاتيح بين أيام الاستمارة، وTab يدخل الجدول مرة واحدة. Enter يعمل كالنقرتين
function gridKeys(table) {
  const cells = tr => [...tr.querySelectorAll('button.cell')];
  const first = table.querySelector('button.cell');
  table.querySelectorAll('button.cell').forEach(b => { b.tabIndex = b === first ? 0 : -1; });
  new MutationObserver(list => list.forEach(m => m.addedNodes.forEach(n => n.querySelectorAll?.('button.cell').forEach(b => { b.tabIndex = -1; })))).observe(table.tBodies[0], { childList: true });
  table.addEventListener('focusin', e => { if (!e.target.matches('button.cell')) return; table.querySelectorAll('button.cell[tabindex="0"]').forEach(b => { b.tabIndex = -1; }); e.target.tabIndex = 0; });
  table.addEventListener('keydown', e => {
    const b = e.target; if (!b.matches('button.cell')) return;
    const tr = b.closest('tr'), row = cells(tr), at = row.indexOf(b);
    const go = { ArrowLeft: () => row[at + 1], ArrowRight: () => row[at - 1], Home: () => row[0], End: () => row[row.length - 1],
      ArrowDown: () => tr.nextElementSibling && cells(tr.nextElementSibling), ArrowUp: () => tr.previousElementSibling && cells(tr.previousElementSibling) }[e.key];
    if (!go) return;
    e.preventDefault();
    let to = go(); if (Array.isArray(to)) { const x = b.getBoundingClientRect(); to = to.reduce((best, c) => { const n = Math.abs(c.getBoundingClientRect().right - x.right); return !best || n < best[1] ? [c, n] : best; }, null)?.[0]; }
    to?.focus();
  });
}

async function viewForm(main) {
  const data = await call('getRosterData');
  const now = D.todayISO(), ym = S.formQ ? null : now.slice(0, 7);
  S.formQ = S.formQ || { group: 'morning', from: ym + '-01', to: ym + '-' + D.daysInMonth(+ym.slice(0, 4), +ym.slice(5)) };
  const q = S.formQ;
  const grp = h('select', { id: 'fGroup', 'aria-label': 'المجموعة' }, opt('morning', 'الصباحيون', q.group === 'morning'), opt('shift', 'المناوبون', q.group === 'shift'));
  const unit = h('select', { id: 'fUnit', 'aria-label': 'الوحدة' }, opt('', 'كلتا الوحدتين'), Object.entries(UNIT_NAMES).map(([v, t]) => opt(v, t)));
  const wajba = h('select', { id: 'fWajba', 'aria-label': 'الوجبة' }, opt('', 'كل الوجبات'), [1, 2, 3, 4].map(w => opt(w, `الوجبة ${w}`)));
  unit.value = q.section || ''; wajba.value = q.wajba || '';
  const from = dateField('من', q.from), to = dateField('إلى', q.to), out = h('div');
  for (const x of [grp, unit, wajba]) x.addEventListener('change', () => show());
  // الاستمارة شهر كامل دائماً: أي يوم يُختار يحدد شهره، من 1 إلى آخر يوم فيه
  const snap = () => {
    const day = [from, to].find((f, i) => D.isValidISO(f.get()) && f.get() !== [q.from, q.to][i]);
    if (!day) return;
    const ym = day.get().slice(0, 7), last = D.daysInMonth(+ym.slice(0, 4), +ym.slice(5));
    for (const [f, v] of [[from, `${ym}-01`], [to, `${ym}-${last}`]]) { const x = f.querySelector('input'); if (f.get() !== v) { x.value = Digits.show(v); x.dispatchEvent(new Event('input')); } }
  };
  const show = safe(async () => {
    snap();
    wajba.hidden = grp.value !== 'shift';
    Object.assign(q, { group: grp.value, section: unit.value, wajba: grp.value === 'shift' ? wajba.value : '', from: from.get(), to: to.get() });
    const m = await call('buildForm', q);
    const marks = await call('getTrainingMarks', q.from, q.to), nowDay = q.group === 'shift' ? D.dutyDay() : D.todayISO(); // للشاشة فقط
    const markOf = (r, i, n = 1) => {
      const names = [...new Set(m.days.slice(i, i + n).map(d => (marks[r.id] || {})[d]).filter(Boolean))];
      return r.cells[i] !== '—' && names.length ? 'دورة حضورية: ' + names.join('، ') : null;
    };
    // نقرتان على اليوم: إعطاء إجازة أو إلغاؤها. أيام الراحة (س) والعطل الرسمية (ط) لا تتغير
    const editCell = async (row, i) => {
      const day = m.days[i], code = row.cells[i];
      if (row.start && day < row.start) return toast(`${row.name}: باشر في ${fmtDate(row.start)}. يُعدَّل التاريخ من بيانات الموظف`);
      const moved = (row.merges || []).find(x => x.type === 'move' && i >= x.i && i < x.i + x.n);
      if (moved) return toast(`${row.name}: ${moved.label}. دوام هذه الأيام في صفه بالوحدة الأخرى`);
      const { leaves } = await call('getRosterData');
      const leave = leaves.find(l => l.employee_id === row.id && l.from_date <= day && day <= l.to_date);
      const manual = (row.manual || []).includes(i);
      if (manual) {
        if (await confirmBox(`رمز ${fmtDate(day)} للموظف ${row.name} معدّل يدوياً (${code}). إرجاعه للحساب التلقائي؟`, 'إرجاع')) { await call('setCell', row.id, day, '', 'إرجاع للحساب التلقائي'); await show(); }
        return;
      }
      // الإجازة المسجلة تُلغى من أي يوم ظاهر فيها (خلية مدمجة أو «ع»)
      const inMerge = (row.merges || []).some(x => i >= x.i && i < x.i + x.n);
      if (leave && (inMerge || code === 'ع')) {
        await cancelLeaveAsk(leave, row.name, show);
        return;
      }
      if (code === 'X') openLeave(row, i, 1);
    };
    const openLeave = (row, i, days) => {
      const day = m.days[i];
      const type = h('select', { id: 'qlType', 'aria-label': 'النوع' }, Object.entries(LEAVE_AR).map(([v, t]) => opt(v, t)));
      const n = h('input', { id: 'qlDays', type: 'number', min: '1', max: '365', value: String(days), 'aria-label': 'عدد الأيام' });
      const count = () => { const v = Number(n.value); return Number.isInteger(v) && v >= 1 && v <= 365 ? v : null; };
      const until = h('p', { class: 'muted small', id: 'qlUntil' });
      const update = () => { until.textContent = count() ? `إلى: ${fmtDate(D.addDays(day, count() - 1))}` : 'عدد الأيام من 1 إلى 365'; };
      n.addEventListener('input', update); update();
      const ok = btn('موافق', async () => {
        if (!count()) return toast('عدد الأيام من 1 إلى 365', true);
        ok.disabled = true;
        let id;
        try { id = await saveLeaveAsk({ employee_id: row.id, type: type.value, from_date: day, to_date: D.addDays(day, count() - 1) }); } finally { ok.disabled = false; }
        if (!id) return;
        d.close(); await show(); leaveSaved(id, 'حُفظت الإجازة', show);
      }, { id: 'qlOk' });
      const d = modal(`إعطاء إجازة للموظف: ${row.name}`, h('div', {}, h('p', {}, `التاريخ: ${fmtDate(day)}`), field('النوع', type), field('عدد الأيام', n), until,
        h('div', { class: 'actions' }, ok, h('button', { class: 'btn sec sm', onclick: () => d.close() }, 'إلغاء'))), { narrow: true });
    };
    // السحب على صف الموظف يحدد أيام إجازة واحدة
    let drag = null;
    const paint = () => {
      out.querySelectorAll('td.sel').forEach(td => td.classList.remove('sel'));
      if (!drag || drag.a === drag.b) return;
      drag.tr.querySelectorAll('td[data-i]').forEach(td => { const i = Number(td.dataset.i); if (i >= Math.min(drag.a, drag.b) && i <= Math.max(drag.a, drag.b)) td.classList.add('sel'); });
    };
    const finish = safe(async () => {
      if (!drag) return;
      const { row, a, b } = drag; drag = null; paint();
      if (a === b) return;
      const lo = Math.min(a, b), hi = Math.max(a, b);
      if (row.cells[lo] !== 'X') return toast('الإجازة لا تبدأ من يوم راحة أو عطلة', true);
      openLeave(row, lo, hi - lo + 1);
    });
    const startDrag = (e, row, i) => {
      if (!S.feat.drag || e.button !== 0 || row.cells[i] !== 'X') return;
      drag = { row, a: i, b: i, tr: e.currentTarget.closest('tr') };
      window.addEventListener('mouseup', finish, { once: true });
    };
    const overDay = (row, i) => { if (drag && drag.row === row) { drag.b = i; paint(); } };
    // إعادة رسم الشهر نفسه (بعد تعديل يوم): يبقى الجدول حيث كان
    const wrap = out.querySelector('.duty-wrap'), view = JSON.stringify(q), at = wrap && out.dataset.view === view ? { top: wrap.scrollTop, left: wrap.scrollLeft, rows: wrap.querySelectorAll('tbody tr').length } : null;
    out.dataset.view = view;
    clear(out);
    if (m.excluded.length) out.append(h('div', { class: 'warnbox' }, `استُبعد ${m.excluded.length} (ليسوا على رأس العمل): ${m.excluded.join('، ')}`));
    if (m.past) out.append(h('div', { class: 'warnbox', id: 'pastMonth' }, m.past.live
      ? 'هذا الشهر منتهٍ، ويُعرض بالأسماء والعناوين والتواقيع الحالية. '
      : `هذا الشهر منتهٍ، ويُعرض كما كان: ${[m.past.changed ? `${staffText(m.past.changed)} تغيّر الاسم أو العنوان أو المسؤولية بعده` : '', m.past.text ? 'تغيّر نص الرأس أو أسماء المسؤولين بعده' : ''].filter(Boolean).join('، و')}. `,
      isViewer() ? null : btn(m.past.live ? 'إرجاعه كما كان' : 'استعمال البيانات الحالية', async () => { await call('setFormMonthLive', m.past.month, !m.past.live); await show(); }, { class: 'btn sm sec' })));
    if (m.noUnit.length) out.append(h('div', { class: 'warnbox', id: 'noUnit' }, `${staffText(m.noUnit.length)} بلا وحدة محددة، فلا تظهر أسماؤهم هنا. `, isViewer() ? null : btn('تحديد الوحدات', () => directoryDialog({ unset: true, onChange: show }))));
    if (!m.rows.length) { out.append(h('h2', { class: 'form-title' }, m.title), h('p', { class: 'muted' }, 'لا يوجد موظفون بهذا الاختيار')); return; }
    if (m.missing.length) out.append(h('div', { class: 'warnbox' }, `بلا وجبة (${m.missing.length}): ${m.missing.slice(0, 20).join('، ')}${m.missing.length > 20 ? ` و${m.missing.length - 20} آخرون` : ''}. حدّد وجباتهم، أو يُسأل عنهم عند الحفظ ويصدر الباقي بدونهم.`));
    // الأيام المتتالية من إجازة واحدة تُعرض خلية مدمجة بنص صغير؛ غيرها خلايا عادية قابلة للتعديل
    // الجمعة والسبت واليوم مميَّزة على الشاشة فقط
    const dayClass = d => [[5, 6].includes(new Date(d + 'T00:00:00Z').getUTCDay()) ? 'we' : '', d === nowDay ? 'now' : ''].filter(Boolean).join(' ');
    const dayCells = r => {
      const mm = new Map((r.merges || []).map(x => [x.i, x])), tds = [];
      let i = 0;
      while (i < r.cells.length) {
        const k = i, x = mm.get(k);
        if (x) {
          const t = markOf(r, k, x.n), kind = x.type === 'new' ? `موظف جديد في الشعبة، باشر في ${fmtDate(r.start)}` : x.type === 'move' ? x.label : LEAVE_AR[x.type];
          tds.push(h('td', { colspan: x.n, class: 'merge m-' + x.type + (t ? ' train' : ''), title: `${kind} — ${x.n} أيام${t ? ' · ' + t : ''}` },
            h('button', { class: 'cell', 'aria-label': `${r.name}، ${fmtDate(m.days[k])}، ${kind} ${x.n} أيام`, ondblclick: safe(() => editCell(r, k)), onkeydown: safe(async e => { if (e.key === 'Enter') { e.preventDefault(); await editCell(r, k); } }) }, x.label))); i += x.n;
        } else {
          const t = markOf(r, k), swapped = (r.swapped || []).includes(k);
          tds.push(h('td', { class: [t ? 'train' : '', swapped ? 'swap' : '', dayClass(m.days[k]), r.cells[k] === 'X' ? 'work' : 'rest'].join(' ').trim() || null, title: [t, swapped ? 'تبديل مناوبة' : ''].filter(Boolean).join(' · ') || null, 'data-i': k, onmouseenter: () => overDay(r, k) }, h('button', { class: 'cell', 'aria-label': `${r.name}، ${fmtDate(m.days[k])}، ${r.cells[k]}`, onmousedown: e => startDrag(e, r, k), ondblclick: safe(() => editCell(r, k)), onkeydown: safe(async e => { if (e.key === 'Enter') { e.preventDefault(); await editCell(r, k); } }) }, r.cells[k]))); i++;
        }
      }
      return tds;
    };
    out.append(h('h2', { class: 'form-title' }, m.title), h('div', { class: 'tablewrap duty-wrap' }, h('table', { class: 'duty' },
      h('thead', {}, h('tr', {}, ['ت', 'الاسم', 'العنوان'].map(t => h('th', {}, t)), m.days.map(d => h('th', { class: dayClass(d) || null, title: fmtDate(d) }, h('small', {}, DAY_LETTER[new Date(d + 'T00:00:00Z').getUTCDay()]), d.slice(8))))),
      lazyRows(h('tbody', {}), m.rows, (r, n) => h('tr', { class: [r.responsibility ? 'lead' : '', n && r.section !== m.rows[n - 1].section && q.group === 'shift' ? 'unit-start' : ''].join(' ').trim() || null }, h('td', {}, n + 1), h('td', {}, r.name, r.responsibility ? h('small', { class: 'lead-role', title: ROLE_NAMES[r.responsibility] }, HRRoles.shortRole(r.responsibility)) : null), h('td', {}, r.title), dayCells(r)), m.days.length + 3, at?.rows))));
    gridKeys(out.querySelector('table.duty'));
    if (at) Object.assign(out.querySelector('.duty-wrap'), { scrollTop: at.top, scrollLeft: at.left });
  });
  const save = async (kind, what) => { const r = await waiting(window.hr.exportForm(kind, what)); if (!r.ok) toast(r.error, true); else if (r.data) toast('تم الحفظ'); };
  // من بلا وجبة لا يوقف الاستمارة كلها: يُسأل المستخدم ثم تصدر بدونهم. null = تراجع
  const askMissing = async what => {
    if (what.group === 'morning') return what;
    const { missing, rows } = await call('buildForm', { ...what, group: 'shift' });
    if (!missing.length) return what;
    const part = new Set(rows.filter(r => r.cells.includes('؟') && r.cells.some(c => c !== '؟' && c !== '—')).map(r => r.name)), none = missing.filter(n => !part.has(n));
    const names = l => l.slice(0, 10).join('، ') + (l.length > 10 ? ` و${l.length - 10} آخرون` : '');
    const text = [none.length ? `لن يظهر من لا وجبة له طوال الشهر (${none.length}): ${names(none)}.` : '', part.size ? `ومن تبدأ وجبته خلال الشهر (${part.size}) يظهر، وأيامه الناقصة «—»: ${names([...part])}.` : ''].filter(Boolean).join(' ');
    return await confirmBox(`${text} متابعة؟`, none.length ? 'إصدار بدونهم' : 'إصدار') ? { ...what, skip_missing: true, content: `${missing.length} وجباتهم ناقصة` } : null;
  };
  const produce = async (kind, query) => {
    const what = await askMissing(query);
    if (!what) return;
    if (kind === 'pdf') await previewThen('form', [what], () => save(kind, what)); else await save(kind, what);
  };
  const exp = kind => async () => { await show(); await produce(kind, { ...q }); };
  // الموحّد: الصباحيون، ثم البوابات وجبة 1–4، ثم الكاميرات وجبة 1–4
  const both = kind => async () => { await show(); await produce(kind, { ...q, group: 'both', wajba: '' }); };
  const texts = Object.entries({ company: 'الشركة', from: 'من/', to: 'إلى/' })
    .map(([k, t]) => [k, t, h('input', { type: 'text', value: data.text[k] })]);
  main.append(h('div', { class: 'bar' }, grp, unit, wajba, from, to, btn('معاينة', show, { id: 'fShow' }), btn('حفظ Word', exp('docx'), { class: 'btn sm sec' }), btn('حفظ PDF', exp('pdf'), { class: 'btn sm sec' }), btn('Word موحّد', both('docx'), { class: 'btn sm sec', title: 'الصباحيون ثم البوابات ثم الكاميرات' }), btn('PDF موحّد', both('pdf'), { class: 'btn sm sec', id: 'fBothPdf', title: 'الصباحيون ثم البوابات ثم الكاميرات' })), out,
    foldCard('إعدادات الاستمارة', h('div', { class: 'grid' }, texts.map(([, t, i]) => field(t, i))), isViewer() ? null : h('p', { class: 'muted small' }, `التواقيع: ${data.text.sig_admin}، ${data.text.sig_section}، ${data.text.sig_dept}. تُغيَّر من «الإعدادات ← أسماء المسؤولين».`), btn('حفظ الإعدادات', async () => { await call('saveText', Object.fromEntries(texts.map(([k, , i]) => [k, i.value]))); toast('حُفظت'); })));
  for (const f of [from, to]) f.querySelector('input').addEventListener('change', () => { if (D.isValidISO(f.get())) show(); });
  await show();
}

// عطلة تمس شهراً منتهياً: تأكيد، وبعد 15 يوماً من نهايته كلمة سر الأدمن. run ينفّذ الحفظ. يعيد true إن تم
async function guardPastHoliday(from, what, run) {
  if (!D.isValidISO(from) || from >= D.todayISO().slice(0, 8) + '01') { await run({}); return true; }
  const text = `${what} من ${fmtDate(from)} تغيّر استمارة شهر منتهٍ، وقد تختلف عن النسخة المطبوعة.`;
  if (!D.oldMonth(from, D.todayISO())) { if (!await confirmBox(text + ' متابعة؟', what)) return false; await run({ confirm_past: true }); return true; }
  const admin = (await call('appInfo')).admin;
  return new Promise(done => {
    const pw = secret('adminPw', 'كلمة سر الأدمن');
    const ok = btn(what, async () => { if (!pw.value) return toast('اكتب كلمة سر الأدمن', true); await run({ confirm_past: true, admin_password: pw.value }); m.close(); done(true); }, { class: 'btn', id: 'adminOk' });
    pw.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); ok.click(); } });
    const m = modal('موافقة الأدمن', h('div', {}, h('p', {}, text), h('p', {}, 'مضى على نهاية هذا الشهر أكثر من 15 يوماً، فيحتاج التغيير موافقة الأدمن.'), field(`كلمة سر الأدمن${admin ? ` (${admin})` : ''}`, pw),
      h('div', { class: 'actions' }, ok, h('button', { class: 'btn sec', onclick: () => { m.close(); done(false); } }, 'إلغاء'))), { narrow: true, onDismiss: () => done(false) });
    pw.focus();
  });
}

// العطلة المتداخلة جزئياً مع أخرى تُحفظ بعد تأكيد
async function holidayCall(data) {
  const r = await window.hr.call('saveHoliday', { ...data, reason: HRDigits.toLatin(data.reason || '') });
  if (!r.ok && /تتداخل مع عطلة/.test(r.error)) { if (await confirmBox(r.error.replace(/: تحتاج تأكيداً$/, '') + '. هل تريد الحفظ؟', 'نعم، احفظ')) return call('saveHoliday', { ...data, allow_overlap: true }); return null; }
  if (!r.ok) { toast(r.error, true); throw Object.assign(new Error(r.error), { handled: true }); }
  typedIn.clear(); return r.data;
}

async function viewDuty(main) {
  const data = await call('getRosterData'), emps = await call('listEmployees', { inService: true });
  const quota = h('input', { type: 'text', class: 'ltr', id: 'annualDays', value: data.annualDays ?? '', placeholder: 'فارغ = بلا رصيد' });
  const hf = dateField('من'), ht = dateField('إلى (اختياري)'), hr = h('input', { type: 'text', placeholder: 'السبب', 'aria-label': 'سبب العطلة' });
  const who = personSelect(emps), type = h('select', { 'aria-label': 'النوع' }, Object.entries(LEAVE_AR).map(([v, t]) => opt(v, t)));
  const lf = dateField('من'), lt = dateField('إلى'), rerender = () => render();
  main.append(
    card('العطل الرسمية', isViewer() ? null : enterSaves(h('div', { class: 'bar' }, hf, ht, hr, btn('إضافة', async () => { if (await guardPastHoliday(hf.get(), 'إضافة العطلة', o => holidayCall({ from_date: hf.get(), to_date: ht.get(), reason: hr.value, ...o }))) rerender(); }))),
      table2(['من', 'إلى', 'السبب', ''], data.holidays.map(x => [fmtDate(x.from_date), fmtDate(x.to_date), x.reason, btn('إلغاء', async () => { if (x.from_date >= D.todayISO().slice(0, 8) + '01' && !await confirmBox('إلغاء العطلة؟')) return; if (await guardPastHoliday(x.from_date, 'إلغاء العطلة', o => call('cancelHoliday', x.id, null, o))) rerender(); })]), 'لا توجد عطل مسجلة. أضف أول عطلة من الحقول أعلاه.')),
    card('الإجازات', isViewer() ? null : enterSaves(h('div', { class: 'bar' }, btn('إجازة جماعية', groupLeaveForm, { class: 'btn sm sec' }), who, type, lf, lt, btn('إضافة', async () => { const id = await saveLeaveAsk({ employee_id: Number(who.value), type: type.value, from_date: lf.get(), to_date: lt.get() }); if (!id) return; await rerender(); leaveSaved(id, 'حُفظت الإجازة', rerender); }))),
      table2(['الموظف', 'النوع', 'من', 'إلى', ''], data.leaves.map(x => [x.full_name, leaveChip(x.type), fmtDate(x.from_date), fmtDate(x.to_date), leaveButtons(x, x.full_name, rerender)]), 'لا توجد إجازات مسجلة. اختر الموظف والتاريخ أعلاه ثم «إضافة».')),
    isViewer() ? null : foldCard('الرصيد السنوي للإجازة الاعتيادية', h('p', { class: 'muted small' }, 'اكتب عدد الأيام في السنة فيُنبَّه عند تجاوزه، ويظهر المتبقي في ملف الموظف. الحساب بالأيام التقويمية. اتركه فارغاً لإيقافه.'),
      enterSaves(h('div', { class: 'bar' }, quota, btn('حفظ الرصيد', async () => { await call('setAnnualLeaveDays', quota.value.trim()); toast('حُفظ الرصيد'); await render(); })))));
}

async function viewWajbas(main) {
  const data = await call('getRosterData'), emps = await call('listEmployees', {}).then(l => l.filter(e => e.grp === 'shift' || e.next_grp === 'shift'));
  const eff = dateField('تاريخ سريان النقل (اكتبه قبل تغيير الوجبة)'), out = h('div');
  const wsel = (cur, label) => h('select', { 'aria-label': label }, opt('', '—', !cur), [1, 2, 3, 4].map(w => opt(w, `وجبة ${w}`, cur === w)));
  const propose = async () => {
    const r = await window.hr.pickWajbas(); if (!r.ok) return toast(r.error, true); if (!r.data) return;
    const sels = r.data.rows.map(x => wsel(x.wajba, x.name));
    clear(out).append(card('تأكيد التوزيع (لم يُحفظ شيء بعد)', table2(['الاسم', 'الوجبة', 'ملاحظة'], r.data.rows.map((x, i) => [x.name, sels[i], x.needsDecision ? badge('يحتاج قراري: ' + x.irregular.join('، '), 'b-confirm') : ''])),
      btn('تأكيد وحفظ', async () => { const res = await call('commitWajbas', { start: r.data.start, rows: r.data.rows.map((x, i) => ({ employee_id: x.employee_id, wajba: Number(sels[i].value) || null })) }); toast(`وُزّع ${res.assigned}`); render(); }, { id: 'commitWajbas' })));
  };
  const since = dateField('يسري التغيير من (فارغ = تصحيح يشمل الماضي)', D.todayISO());
  const firsts = data.wajbas.map(w => [w.id, dateField(`وجبة ${w.id}: أول دوام`, w.first_x_date)]);
  const code = h('input', { type: 'text', placeholder: 'الرمز', 'aria-label': 'الرمز', maxlength: 3 }), label = h('input', { type: 'text', placeholder: 'الوصف', 'aria-label': 'وصف الرمز' });
  main.append(
    card('تواريخ الوجبات', h('p', { class: 'muted small' }, 'تغيير تاريخ مسجَّل لا يمس ما قبل تاريخ السريان.'), h('div', { class: 'bar' }, firsts.map(([, f]) => f), since, btn('حفظ', async () => {
      await call('setWajbaDates', Object.fromEntries(firsts.filter(([id, f]) => f.get() && (!since.get() || f.get() !== data.wajbas.find(w => w.id === id).first_x_date)).map(([id, f]) => [id, f.get()])), since.get());
      toast('حُفظت'); await render(); })),
      btn('اقتراح التوزيع من ملف Word', propose, { id: 'pickWajbas', class: 'btn sm sec' })), out,
    card('توزيع المناوبين', eff, h('div', { class: 'tablewrap compact' }, h('table', {}, h('thead', {}, h('tr', {}, ['ت', 'الاسم', 'المنصب', 'الوحدة', 'الوجبة'].map(t => h('th', {}, t)))),
      h('tbody', {}, emps.map(e => ({ ...e, name: e.full_name, list: data.members.filter(m => m.employee_id === e.id) })).map(e => ({ ...e, member: e.list.find(m => m.from_date > D.todayISO()), wajba: e.list[0]?.wajba })).sort(HRRoles.compareStaff((a, b) => a.localeCompare(b, 'ar'))).map((e, i) => {
        const cur = e.wajba, s = wsel(cur, e.full_name), lead = HRRoles.wajbaRole(e.responsibility);
        s.addEventListener('change', safe(async () => {
          try {
            if (s.value && lead && Number(s.value) !== lead.wajba && !await confirmBox(`${e.full_name} هو ${ROLE_NAMES[e.responsibility]}. نقله إلى الوجبة ${s.value} يزيل عنه هذه المسؤولية. متابعة؟`, 'نقل')) { s.value = cur ? String(cur) : ''; return; }
            if (s.value) { if (e.member && e.list.length > 1) throw Object.assign(new Error('له نقل قادم'), { handled: !toast('له نقل قادم: اضغط «إلغاء النقل» أولاً', true) }); await call('assignWajba', e.id, Number(s.value), eff.get()); }
          } catch (err) { s.value = cur ? String(cur) : ''; throw err; }
          render();
        }));
        return h('tr', { class: e.responsibility ? 'lead' : null }, h('td', {}, i + 1), h('td', {}, h('b', {}, e.full_name)), h('td', {}, ROLE_NAMES[e.responsibility] || ''), h('td', {}, UNIT_NAMES[e.section] || '—'), h('td', {}, s, e.member?.from_date > D.todayISO() ? h('span', { class: 'small muted' }, e.list.length > 1 ? ` ← الوجبة ${e.member.wajba} من ${fmtDate(e.member.from_date)} ` : ` تبدأ ${fmtDate(e.member.from_date)} `, isViewer() ? null : btn('إلغاء النقل', async () => { const f = await call('getEmployee', e.id); if (await undoWajba(e.full_name, e.id, f.wajbas)) await render(); }, { class: 'btn sm sec' })) : null));
      }))))),
    card('جدول الرموز', h('div', { class: 'bar' }, code, label, btn('إضافة / تعديل الوصف', async () => { await call('saveCode', { code: code.value, label: label.value }); render(); })),
      table2(['الرمز', 'الوصف', ''], data.codes.map(c => [c.code, c.label, c.builtin ? 'أساسي' : btn(c.active ? 'تعطيل' : 'تفعيل', async () => { await call('saveCode', { code: c.code, label: c.label, active: !c.active }); render(); })]))));
}
