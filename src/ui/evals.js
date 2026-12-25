'use strict';
const EV = { dirty: false, next: null, tab: 'monthly', year: 0, month: 0, show: 'all', range: 'last3', years: [] };
const EV_MONTHS = ['كانون الثاني', 'شباط', 'آذار', 'نيسان', 'أيار', 'حزيران', 'تموز', 'آب', 'أيلول', 'تشرين الأول', 'تشرين الثاني', 'كانون الأول'];
const evPeriod = (y, m) => `${y}-${String(m).padStart(2, '0')}`;
const evShift = (p, n) => { const [y, m] = p.split('-').map(Number), t = y * 12 + m - 1 + n; return evPeriod(Math.floor(t / 12), t % 12 + 1); };
const evPrev = () => evShift(D.todayISO().slice(0, 7), -1); // الشهر السابق: الافتراضي في التقييم والتصدير
const evSeg = (items, on, pickFn, key) => h('div', { class: 'segs', role: 'group' }, items.map(([k, t]) => h('button', { class: 'seg', type: 'button', 'aria-pressed': String(on === k), [`data-${key}`]: k, onclick: () => pickFn(k) }, t)));
// البحث والمسار والمجموعة: مشتركة بين صفحتي العرض والتقييم، وتبقى بعد الحفظ وعند تغيير الفترة
function evFilters() {
  const q = h('input', { type: 'text', class: 'evq', placeholder: 'بحث بالاسم…', 'aria-label': 'بحث' });
  const track = h('select', { 'aria-label': 'المسار' }, opt('', 'كل المسارات'), S.cat.tracks.map(t => opt(t.id, t.name)));
  const group = h('select', { 'aria-label': 'المجموعة' }, opt('', 'كل المجموعات'), opt('morning', 'صباحي'), opt('shift', 'مناوب'));
  if (EV.kept) { [q.value, track.value, group.value] = EV.kept; EV.kept = null; }
  return { els: [q, track, group], keep: () => { EV.kept = [q.value, track.value, group.value]; }, on: fn => [q, track, group].forEach(el => el.addEventListener('input', fn)),
    match: r => plain(r.name).includes(plain(q.value)) && (!track.value || String(r.track_id) === track.value) && (!group.value || r.group === group.value) };
}
// أسلوب العرض المختار يُحفظ على هذا الجهاز ويعود مع كل دخول. السنة الحالية والسابقة تُحفظان نسبةً إلى اليوم كي تتقدما مع السنين
const evStyle = {
  mem: null,
  load() {
    const now = new Date().getFullYear(), ok = y => Number.isInteger(y) && y >= now - 8 && y <= now;
    let v = this.mem; try { v = JSON.parse(localStorage.getItem('hr-evals')) || v; } catch { /* يبقى ما في الذاكرة */ }
    const abs = x => (x === 'y0' ? now : x === 'y1' ? now - 1 : x), range = abs(v?.range), [a, b] = (Array.isArray(v?.years) ? v.years : []).map(abs);
    return { range: range === 'annual' || ok(range) ? range : 'last3', years: ok(a) && ok(b) && a <= b ? [a, b] : [now - 3, now] };
  },
  save() {
    const now = new Date().getFullYear(), rel = x => (x === now ? 'y0' : x === now - 1 ? 'y1' : x);
    this.mem = { range: rel(EV.range), years: [EV.years[0], EV.years[1] === now ? 'y0' : EV.years[1]] };
    if (EV.years[0] === EV.years[1]) this.mem.years[0] = this.mem.years[1];
    try { localStorage.setItem('hr-evals', JSON.stringify(this.mem)); } catch { /* لهذه الجلسة فقط */ }
  }
};
const evYears = () => Array.from({ length: 9 }, (_, i) => new Date().getFullYear() - 8 + i);
// صفحة العرض هي الأصل. صفحة التقييم تُفتح بزرها، وأي دخول جديد إلى القسم يعود إلى العرض
async function viewEvals(main) {
  const page = EV.next || 'view';
  if (!EV.next) Object.assign(EV, evStyle.load()); // دخول جديد: الأسلوب الذي اختاره المستخدم
  EV.next = null; EV.dirty = false;
  await (page === 'edit' && !isViewer() ? evalEditPage(main) : evalViewPage(main));
}

// ===== صفحة العرض: الاسم والعنوان، ثم الأشهر والسنوي، أو التقدير السنوي لعدة سنوات =====
async function evalViewPage(main) {
  const thisYear = new Date().getFullYear(), now = D.todayISO().slice(0, 7), yearly = EV.range === 'annual';
  const { list, cols } = yearly ? await evalYearsData() : await evalMonthsData();
  const f = evFilters(), wide = cols.length > (yearly ? 5 : 4);
  const chip = (g, r, p) => {
    if (g) return h('span', { class: 'evchip' }, g);
    const out = p > now.slice(0, p.length) || (r.start && r.start.slice(0, p.length) > p) || (r.end && r.end.slice(0, p.length) < p);
    return out ? null : h('span', { class: 'muted', title: 'غير مقيَّم' }, '—');
  };
  const rows = list.map(r => ({ r, el: h('tr', {}, h('td', { class: 'muted evn' }), h('td', { class: 'evname', title: r.name }, r.name), h('td', { class: 'evtitle', title: r.title }, r.title || '—'), cols.map(c => h('td', { class: c.last ? 'evann' : '' }, chip(c.grade(r), r, c.period)))) }));
  const total = h('b', { class: 'evtotal', role: 'status' }), none = h('p', { class: 'muted evnone', hidden: true }, 'لا يوجد موظف بهذا الاختيار.');
  const filter = () => { let n = 0; for (const x of rows) { x.el.hidden = !f.match(x.r); if (!x.el.hidden) x.el.firstChild.textContent = ++n; } total.textContent = staffText(n); none.hidden = n > 0; };
  const show = safe(async (range, years = EV.years) => { f.keep(); Object.assign(EV, { range, years }); evStyle.save(); await render(); });
  const older = evYears().slice(0, -2).reverse(), isOld = older.includes(EV.range);
  // من سنة إلى سنة: الطرف الآخر يتبع إن انقلبت المدة. تساويهما = سنة واحدة
  const yearSel = (label, i) => h('select', { 'aria-label': label, onchange: e => { const v = Number(e.target.value), y = [...EV.years]; y[i] = v; if (y[0] > y[1]) y[1 - i] = v; show('annual', y); } }, evYears().map(y => opt(y, y, y === EV.years[i])));
  clear(main).append(h('div', { class: 'card evcard' },
    h('div', { class: 'evbar' }, isViewer() ? null : evalMenu(f.keep),
      h('button', { type: 'button', class: 'btn sec', id: 'evalPdf', onclick: () => evalExportDialog() }, icon('reports'), 'تصدير PDF'), h('span', { class: 'grow' }), f.els),
    h('div', { class: 'evbar' }, evSeg([['last3', 'آخر 3 أشهر'], [thisYear, `السنة الحالية ${thisYear}`], [thisYear - 1, `السنة السابقة ${thisYear - 1}`], ['annual', 'التقدير السنوي']], EV.range, k => show(k), 'range'),
      yearly ? h('div', { class: 'evperiod evfor' }, h('b', {}, 'من سنة'), yearSel('من سنة', 0), h('b', {}, 'إلى سنة'), yearSel('إلى سنة', 1))
        : h('select', { 'aria-label': 'سنة أقدم', class: isOld ? 'on' : '', onchange: e => { if (e.target.value) show(Number(e.target.value)); } }, opt('', 'سنة أقدم…', !isOld), older.map(y => opt(y, y, y === EV.range))), h('span', { class: 'grow' }), total),
    h('div', { class: 'tablewrap evwrap' }, h('table', { class: `evt evview${wide ? ' wide' : ''}` }, h('thead', {}, h('tr', {}, ['ت', 'الاسم', 'العنوان'].map(t => h('th', {}, t)), cols.map(c => h('th', { class: c.last ? 'evann' : '' }, c.head)))), h('tbody', {}, rows.map(x => x.el))), none)));
  f.on(filter); filter();
}
async function evalYearsData() {
  const s = await call('getEvalYears', ...EV.years);
  return { list: s.rows, cols: s.years.map(y => ({ head: s.years.length > 1 ? y : `التقدير السنوي ${y}`, period: y, grade: r => r.annual[y] })) };
}
async function evalMonthsData() {
  // آخر 3 أشهر مكتملة. وإن قُيّم الشهر الحالي دخل معها كي يظهر ما حُفظ
  const thisYear = new Date().getFullYear(), current = await call('getEvalSheet', thisYear), last = current.rows.some(r => r.months[new Date().getMonth()].grade) ? D.todayISO().slice(0, 7) : evPrev();
  const months = EV.range === 'last3' ? [-2, -1, 0].map(n => evShift(last, n)) : EV_MONTHS.map((_, i) => evPeriod(EV.range, i + 1)), year = months.at(-1).slice(0, 4), wide = months.length > 3;
  const people = new Map(), at = {};
  for (const y of [...new Set(months.map(m => m.slice(0, 4)))].reverse()) {
    const s = Number(y) === thisYear ? current : await call('getEvalSheet', Number(y));
    at[y] = new Map(s.rows.map(r => [r.id, r])); for (const r of s.rows) if (!people.has(r.id)) people.set(r.id, r);
  }
  const month = (r, m) => at[m.slice(0, 4)].get(r.id)?.months[Number(m.slice(5)) - 1].grade;
  // من لم يكن في الخدمة خلال الأشهر المعروضة ولا تقييم له فيها لا يظهر
  const list = [...people.values()].filter(r => months.some(m => month(r, m) || ((!r.start || r.start.slice(0, 7) <= m) && (!r.end || r.end.slice(0, 7) >= m)))).sort((a, b) => HRArabic.compareArabic(a.name, b.name));
  return { list, cols: [...months.map(m => ({ head: EV_MONTHS[Number(m.slice(5)) - 1] + (wide ? '' : ' ' + m.slice(0, 4)), period: m, grade: r => month(r, m) })), { head: wide ? 'السنوي' : `السنوي ${year}`, period: year, grade: r => at[year].get(r.id)?.annual.grade, last: true }] };
}

// «تقييم الموظفين»: قائمة منسدلة صغيرة، شهري أو سنوي. الفترة من تاريخ الحاسبة، وتتغيّر من شريط صفحة التقييم
function evalMenu(keep) {
  const [y, m] = D.todayISO().split('-').map(Number);
  const item = (tab, title, period) => h('button', { type: 'button', role: 'menuitem', tabindex: -1, 'data-choose': tab, onclick: safe(async () => { toggle(false); keep(); Object.assign(EV, { next: 'edit', show: 'all', tab, year: y, month: m }); await render(); }) }, h('b', {}, title), h('span', {}, period));
  const items = [item('monthly', 'تقييم شهري', `${EV_MONTHS[m - 1]} ${y}`), item('annual', 'تقييم سنوي', `سنة ${y}`)];
  const list = h('div', { class: 'evmenu', role: 'menu', 'aria-label': 'نوع التقييم', hidden: true }, items);
  const open = h('button', { type: 'button', class: 'btn evmain', id: 'evalOpen', 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: () => toggle(list.hidden) }, icon('evals'), 'تقييم الموظفين', h('span', { class: 'evcaret', 'aria-hidden': 'true' }));
  const outside = e => { if (!box.contains(e.target)) toggle(false); };
  function toggle(on) {
    list.hidden = !on; open.setAttribute('aria-expanded', String(on));
    document[on ? 'addEventListener' : 'removeEventListener']('mousedown', outside);
    if (on) items[0].focus();
  }
  const box = h('div', { class: 'evdrop' }, open, list);
  box.addEventListener('keydown', e => {
    if (list.hidden) { if (e.key === 'ArrowDown') { e.preventDefault(); toggle(true); } return; }
    if (e.key === 'Tab') return toggle(false);
    if (e.key === 'Escape') { toggle(false); open.focus(); } else if (/^Arrow(Up|Down)$/.test(e.key)) items[1 - items.indexOf(document.activeElement)]?.focus(); else return;
    e.preventDefault(); e.stopPropagation();
  });
  return box;
}

// ===== صفحة التقييم: اختر الشهر، ثم التقدير من القائمة أمام كل موظف =====
async function evalEditPage(main) {
  const s = await call('getEvalSheet', EV.year), annual = EV.tab === 'annual', now = D.todayISO(), grades = s.grades;
  const period = annual ? String(s.year) : evPeriod(EV.year, EV.month), early = period > now.slice(0, period.length), rank = [...grades].reverse(); // من الأدنى إلى الأعلى
  const leave = () => !EV.dirty || window.hr.confirmLeave(), f = evFilters();
  const go = safe(async (set, page = 'edit') => { if (!leave()) return; f.keep(); set(); EV.next = page; await render(); });
  const pick = (label, value, items, set) => h('select', { 'aria-label': label, onchange: async e => { const v = Number(e.target.value); if (!leave()) { e.target.value = value; return; } EV.dirty = false; await go(() => set(v)); } }, items.map(([v, t]) => opt(v, t, v === value)));
  const first = new Date().getFullYear() - 8, years = Array.from({ length: 9 }, (_, i) => first + i).map(y => [y, y]);
  const step = n => go(() => { if (annual) EV.year += n; else [EV.year, EV.month] = evShift(period, n).split('-').map(Number); });
  const canStep = n => { const y = annual ? EV.year + n : Number(evShift(period, n).slice(0, 4)); return y >= first && y < first + 9; };

  const rows = s.rows.map((r, i) => {
    const saved = (annual ? r.annual : r.months[EV.month - 1]).grade;
    const why = early ? 'هذه الفترة لم تبدأ بعد' : r.start && r.start.slice(0, period.length) > period ? 'قبل مباشرته' : r.end && r.end.slice(0, period.length) < period ? 'بعد انتهاء خدمته' : '';
    const x = { r, saved, grade: saved, why };
    const box = h('input', { type: 'checkbox', 'aria-label': 'تحديد ' + r.name, disabled: !!why, onchange: () => update() });
    const sel = h('select', { 'aria-label': `تقدير ${r.name}`, class: 'evsel', disabled: !!why && !saved, title: why || null, onchange: () => { if (!x.set(sel.value)) x.set(x.grade); update(); } }, opt('', '— اختر التقدير —'), rank.map(g => opt(g, g)));
    const was = h('small', { class: 'evwas' });
    const el = h('tr', {}, h('td', {}, box), h('td', { class: 'muted' }, i + 1), h('td', { class: 'evname', title: r.name }, r.name), h('td', { class: 'evtitle', title: r.title }, r.title || '—'), h('td', {}, h('div', { class: 'evcell' }, sel, was)));
    x.set = g => {
      if (why && g && g !== saved) return false;
      x.grade = g; sel.value = g; sel.classList.toggle('set', !!g); el.classList.toggle('changed', g !== saved); was.textContent = saved && g !== saved ? `بدل ${saved}` : '';
      return true;
    };
    x.set(saved);
    return Object.assign(x, { el, box, sel });
  });
  const visible = () => rows.filter(x => !x.el.hidden), changed = () => rows.filter(x => x.grade !== x.saved);

  const nav = (n, t, sign) => h('button', { type: 'button', class: 'btn sec sm evstep', 'aria-label': t, title: t, disabled: !canStep(n), onclick: () => step(n) }, sign);
  const line1 = h('div', { class: 'evbar' }, h('button', { type: 'button', class: 'btn sec sm', id: 'evalBack', onclick: () => go(() => {}, 'view') }, '› رجوع إلى العرض'),     evSeg([['monthly', 'شهري'], ['annual', 'سنوي']], EV.tab, k => k !== EV.tab && go(() => { EV.tab = k; }), 'eval'),
    h('div', { class: 'evperiod evfor' }, h('b', {}, annual ? 'التقييم لسنة:' : 'التقييم لشهر:'), nav(-1, annual ? 'السنة السابقة' : 'الشهر السابق', '›'),
      annual ? null : pick('الشهر', EV.month, EV_MONTHS.map((t, i) => [i + 1, t]), v => { EV.month = v; }), pick('السنة', EV.year, years, v => { EV.year = v; }), nav(1, annual ? 'السنة التالية' : 'الشهر التالي', '‹')),
    h('span', { class: 'grow' }), f.els[0]);
  const showSeg = evSeg([['all', ''], ['none', ''], ['done', '']], EV.show, k => { EV.show = k; filter(); }, 'evshow');
  const bulkSel = h('select', { id: 'evalBulk', 'aria-label': 'تقدير للمحددين', onchange: () => { const g = bulkSel.value; bulkSel.value = ''; if (!g) return; for (const x of visible()) if (x.box.checked) { x.set(g); x.box.checked = false; } update(); } }, opt('', 'اختر تقديراً للمحددين'), rank.map(g => opt(g, g)));
  const bulk = h('div', { class: 'evbulk' }, h('span', {}), bulkSel);
  const copy = btn('نسخ الشهر السابق', async () => {
    const jan = EV.month === 1, prev = new Map((jan ? await call('getEvalSheet', EV.year - 1) : s).rows.map(r => [r.id, r.months[jan ? 11 : EV.month - 2].grade]));
    let n = 0;
    for (const x of visible()) if (!x.grade && prev.get(x.r.id) && x.set(prev.get(x.r.id))) n++;
    update(); toast(n ? `مُلئ ${n} من الشهر السابق. راجعها ثم اضغط «حفظ».` : 'لا يوجد فارغ له تقدير في الشهر السابق');
  }, { id: 'evalCopy', class: 'btn sec sm', title: 'يملأ الفارغ فقط من تقديرات الشهر السابق' });
  const saveBtn = btn('حفظ التقييم', async () => {
    const items = changed().map(x => ({ employee_id: x.r.id, grade: x.grade }));
    if (!items.length) return toast('لا يوجد تغيير لحفظه');
    const replaced = changed().filter(x => x.saved && x.grade).length, n = await call('saveEvaluations', { kind: EV.tab, period, items });
    // ما حُفظ يظهر عند الرجوع إلى العرض ولو كان خارج المدة المعروضة، لهذه المرة فقط: الأسلوب المحفوظ لا يتغيّر
    if (EV.range === 'annual') { if (annual) EV.years = [Math.min(EV.years[0], EV.year), Math.max(EV.years[1], EV.year)]; }
    else if (EV.range === 'last3' ? (annual ? period !== evPrev().slice(0, 4) : period < evShift(now.slice(0, 7), -2)) : EV.range !== EV.year) EV.range = EV.year;
    EV.dirty = false; f.keep(); EV.next = 'edit'; const top = wrap.scrollTop; toast(`حُفظ تقييم ${staffText(n)}${replaced ? `، منهم ${replaced} استُبدل تقديره القديم` : ''}`); await render();
    const again = document.querySelector('.evwrap'); if (again) again.scrollTop = top;
  }, { id: 'evalSave', class: 'btn evmain' });
  const line2 = h('div', { class: 'evbar' }, showSeg, bulk, h('span', { class: 'grow' }), f.els[1], f.els[2], annual ? null : copy, saveBtn);
  const all = h('input', { type: 'checkbox', 'aria-label': 'تحديد الظاهرين', disabled: early, onchange: e => { for (const x of visible()) if (!x.box.disabled) x.box.checked = e.target.checked; update(); } });
  const none = h('p', { class: 'muted evnone', hidden: true }, rows.length ? 'لا يوجد موظف بهذا الاختيار.' : 'لا يوجد موظفون في هذه السنة.');
  const wrap = h('div', { class: 'tablewrap evwrap' }, h('table', { class: 'evt evedit' }, h('thead', {}, h('tr', {}, h('th', {}, all), ['ت', 'الاسم', 'العنوان الوظيفي', annual ? `التقدير السنوي ${s.year}` : `تقدير ${EV_MONTHS[EV.month - 1]} ${s.year}`].map(t => h('th', {}, t)))), h('tbody', {}, rows.map(x => x.el))), none);

  function update() {
    const done = rows.filter(x => x.grade).length, n = changed().length, picked = visible().filter(x => x.box.checked).length;
    EV.dirty = n > 0;
    const [a, b, c] = showSeg.children; a.textContent = `الكل ${rows.length}`; b.textContent = `غير المقيَّمين ${rows.length - done}`; c.textContent = `المقيَّمون ${done}`;
    saveBtn.classList.toggle('idle', !n); saveBtn.textContent = n ? `حفظ التقييم (${n})` : 'حفظ التقييم';
    line2.classList.toggle('picking', picked > 0); bulk.firstChild.textContent = `المحددون ${picked}`;
    all.checked = picked > 0 && picked === visible().filter(x => !x.box.disabled).length;
  }
  function filter() {
    for (const x of rows) {
      x.el.hidden = !(f.match(x.r) && (EV.show === 'all' || !!x.grade === (EV.show === 'done')));
      if (x.el.hidden) x.box.checked = false; // لا يتأثر من لا يظهر
    }
    for (const b of showSeg.children) b.setAttribute('aria-pressed', String(b.dataset.evshow === EV.show));
    none.hidden = visible().length > 0;
    update();
  }
  // لوحة المفاتيح: 1–4 للتقدير ثم الموظف التالي، 0 أو Delete للمسح، Enter للتالي
  wrap.addEventListener('keydown', e => {
    const x = rows.find(y => y.sel === e.target);
    if (!x || e.ctrlKey || e.altKey || e.metaKey) return;
    const digit = /^(?:Digit|Numpad)(\d)$/.exec(e.code)?.[1], next = () => { const list = visible().filter(y => !y.sel.disabled), y = list[list.indexOf(x) + 1]; if (y) { y.sel.focus(); y.el.scrollIntoView({ block: 'nearest' }); } };
    if (e.key === 'Delete' || digit === '0') { x.set(''); update(); } else if (digit && grades[digit - 1]) { x.set(grades[digit - 1]); update(); next(); } else if (e.key === 'Enter') next(); else return;
    e.preventDefault();
  });
  clear(main).append(h('div', { class: 'card evcard' }, line1, line2, wrap, h('p', { class: 'evhint' }, 'أسرع من لوحة المفاتيح: 1 ممتاز، 2 جيد جداً، 3 جيد، 4 متوسط، 0 مسح، Ctrl+S حفظ')));
  f.on(filter); filter();
}
// Ctrl+S في شاشة التقييم، بأي لغة لوحة مفاتيح
document.addEventListener('keydown', e => {
  if (!(e.ctrlKey || e.metaKey) || e.code !== 'KeyS' || document.getElementById('main')?.dataset.view !== 'evals') return;
  e.preventDefault();
  if (!document.querySelector('.modal-bg')) document.getElementById('evalSave')?.click();
});

// ===== التصدير: شهر إلى 12 شهراً، ولكل الموظفين دفعة واحدة =====
function evalExportDialog() {
  const last = evPrev(), base = new Date().getFullYear(), full_ = last.slice(0, 4), years = evYears();
  let yearly = EV.range === 'annual'; // يبدأ بما هو معروض
  const pair = label => { const m = h('select', { 'aria-label': `${label}: الشهر` }, EV_MONTHS.map((t, i) => opt(i + 1, t))), y = h('select', { 'aria-label': `${label}: السنة` }, years.map(v => opt(v, v)));
    return { el: h('label', { class: 'f' }, label, h('div', { class: 'evpair' }, m, y)), get: () => evPeriod(y.value, Number(m.value)), set: p => { y.value = String(Number(p.slice(0, 4))); m.value = String(Number(p.slice(5))); }, m, y }; };
  const from = pair('من شهر'), to = pair('إلى شهر');
  const quick = [['الشهر السابق', 0], ['شهران', -1], ['3 أشهر', -2], ['6 أشهر', -5], ['12 شهراً', -11]].map(([t, n]) => [t, evShift(last, n), last, 'monthly']).concat([[`سنة ${full_} كاملة`, `${full_}-01`, `${full_}-12`, 'both']]);
  const chips = h('div', { class: 'evquick' }, quick.map(([t, a, b, c]) => h('button', { type: 'button', class: 'btn sec sm', 'aria-pressed': 'false', onclick: () => { from.set(a); to.set(b); content.value = c; check(); } }, t)));
  // التقدير السنوي: سنة أو مجموعة سنوات
  const ySel = label => h('select', { 'aria-label': `${label} للتصدير` }, years.map(v => opt(v, v))), yFrom = ySel('من سنة'), yTo = ySel('إلى سنة');
  const setYears = (a, b) => { yFrom.value = String(a); yTo.value = String(b); };
  const type = evSeg([['monthly', 'التقييم الشهري'], ['annual', 'التقدير السنوي']], yearly ? 'annual' : 'monthly', k => { yearly = k === 'annual'; check(); }, 'report');
  // أبيض وأسود هو الأصل في كل مرة
  let color = false;
  const tone = toneSeg(v => { color = v; });
  const content = h('select', { id: 'evContent' }, opt('monthly', 'الأشهر فقط'), opt('both', 'الأشهر والسنوي'));
  const who = h('select', { id: 'evWho' }, opt('', 'كل الموظفين'), opt('g:morning', 'الصباحيون'), opt('g:shift', 'المناوبون'), S.cat.tracks.map(t => opt('t:' + t.id, 'مسار ' + t.name)));
  const sort = h('select', { id: 'evSort' }, opt('name', 'أبجدي'), opt('wajba', 'حسب الوجبات'), opt('title', 'حسب العنوان'));
  const info = h('p', { class: 'evinfo', role: 'status' });
  const count = () => { const [a, b] = [from.get(), to.get()].map(p => { const [y, m] = p.split('-').map(Number); return y * 12 + m; }); return b - a + 1; };
  const full = () => count() === 12 && from.get().endsWith('-01');
  function check() {
    for (const b of type.children) b.setAttribute('aria-pressed', String((b.dataset.report === 'annual') === yearly));
    monthPart.hidden = yearly; yearPart.hidden = !yearly; contentField.hidden = yearly; three.classList.toggle('two', yearly);
    const n = count(), wantYear = content.value !== 'monthly' && !full();
    const yn = yTo.value - yFrom.value + 1;
    const bad = yearly ? (yn < 1 ? 'سنة البداية بعد سنة النهاية.' : '') : n < 1 ? 'بداية المدة بعد نهايتها.' : n > 12 ? `المدة ${n} شهراً. أطول مدة 12 شهراً.` : '';
    info.textContent = bad || (yearly ? `${yn === 1 ? `سنة ${yTo.value}` : `${yn === 2 ? 'سنتان' : yn <= 10 ? `${yn} سنوات` : yn}: من ${yFrom.value} إلى ${yTo.value}`} — ورقة ${yn <= 5 ? 'عمودية' : 'أفقية'}، ملف واحد.` : `${n === 1 ? 'شهر واحد' : n === 2 ? 'شهران' : n <= 10 ? `${n} أشهر` : `${n} شهراً`} — ورقة ${n <= 3 ? 'عمودية' : 'أفقية'}، ملف واحد.${wantYear ? ' عمود السنوي يظهر عند اختيار سنة كاملة فقط.' : ''}`);
    info.classList.toggle('bad', !!bad); actions.querySelectorAll('.evgo').forEach(b => { b.disabled = !!bad; });
    [...chips.children].forEach((b, i) => b.setAttribute('aria-pressed', String(quick[i][1] === from.get() && quick[i][2] === to.get())));
  }
  const run = kind => safe(async () => {
    const [k, v] = who.value.split(':'), query = { ...(yearly ? { years: [Number(yFrom.value), Number(yTo.value)] } : { from: from.get(), to: to.get(), content: content.value }), sort: sort.value, color, group: k === 'g' ? v : '', track_id: k === 't' ? Number(v) : '' };
    const save = async () => { const r = await waiting(window.hr.exportEval(kind, query)); if (!r.ok) return toast(r.error, true); if (r.data) { toast('تم الحفظ'); m.close(); } };
    if (kind === 'pdf') await previewThen('eval', [query], save); else await save();
  });
  const actions = h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn evgo', id: 'evalGoPdf', onclick: run('pdf') }, 'تصدير PDF'), h('button', { type: 'button', class: 'btn sec evgo', id: 'evalDocx', onclick: run('docx') }, 'تصدير Word'));
  const monthPart = h('div', { class: 'evpart' }, chips, h('div', { class: 'evtwo' }, from.el, to.el)), yearPart = h('div', { class: 'evpart' }, h('div', { class: 'evtwo' }, field('من سنة', yFrom), field('إلى سنة', yTo)));
  const contentField = field('المحتوى', content), three = h('div', { class: 'evthree' }, contentField, field('الموظفون', who), field('الترتيب', sort));
  const m = modal('تصدير التقييمات', h('div', { class: 'evexport' }, type, monthPart, yearPart, h('b', {}, 'الطباعة'), tone, three, info, actions), { narrow: true });
  from.set(last); to.set(last); setYears(...EV.years);
  [from.m, from.y, to.m, to.y, content, yFrom, yTo].forEach(el => el.addEventListener('change', check));
  check();
}
// بطاقة الإعدادات: عنوان استمارة التقييم وتواقيعها
async function evalSettingsCard() {
  const t = await call('getEvalText');
  const company = h('input', { type: 'text', value: t.company, 'aria-label': 'اسم الشركة' });
  const unit = h('input', { type: 'text', value: t.unit, 'aria-label': 'الشعبة' });
  const show = h('input', { type: 'checkbox', id: 'sigShow', checked: t.show });
  const every = h('input', { type: 'checkbox', id: 'sigEvery', checked: t.everyPage });
  const list = h('div', {});
  const add = x => {
    const title = h('input', { type: 'text', class: 'sig', value: x.title || '', placeholder: 'العنوان', 'aria-label': 'عنوان التوقيع' });
    const name = h('input', { type: 'text', class: 'signame', value: x.name || '', placeholder: x.auto || 'الاسم', 'aria-label': 'اسم الموقّع' });
    const line = h('div', { class: 'bar' }, title, name, btn('حذف', () => line.remove()));
    line.dataset.key = x.key || '';
    list.append(line);
  };
  t.sigs.forEach(add);
  return card('استمارة التقييم: العنوان والتواقيع',
    h('div', { class: 'bar' }, company, unit),
    h('label', { class: 'chk' }, show, 'إظهار التواقيع في الاستمارة'),
    h('label', { class: 'chk' }, every, 'تكرار التواقيع في كل ورقة'),
    h('p', { class: 'muted small' }, 'الاسم الفارغ يُؤخذ من «أسماء المسؤولين» في الإعدادات.'),
    list,
    h('div', { class: 'bar' }, btn('إضافة نص', () => { if (list.children.length < 8) add({}); }, { id: 'sigAdd' }),
      btn('حفظ', async () => { await call('saveEvalText', { company: company.value, unit: unit.value, show: show.checked, everyPage: every.checked, sigs: [...list.children].map(l => ({ key: l.dataset.key, title: l.querySelector('.sig').value, name: l.querySelector('.signame').value })) }); toast('تم الحفظ'); await render(); }, { id: 'sigSave' })));
}
