'use strict';
/* الرئيسية (أول شاشة): وجبة اليوم ومن يداوم، إدخال الإجازات، الترقيات خلال 180 يوماً. DOM فقط بلا innerHTML. */
const daysTo = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
const shortDate = iso => `${iso.slice(8)}/${iso.slice(5, 7)}`;
const leaveChip = t => h('span', { class: 'chip m-' + t }, LEAVE_AR[t] || t);

// العرض الشهري والسنوي لدوران الوجبات. كل خلية تحمل رقم الوجبة ولونها
const isoOf = (y, m, d) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);
const WEEK_AR = ['أحد', 'اثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت'];
const monthName = (y, m) => fmtDate(isoOf(y, m, 1)).replace(/^\S+\s+/, '');

// العرض السنوي: خمسة نماذج يختار المستخدم بينها. الافتراضي «تقويم مصغّر» مع إبراز وجبة اليوم
const YEAR_VIEWS = [['mini', 'تقويم مصغّر'], ['single', 'وجبة واحدة'], ['table', 'جدول الأشهر'], ['wall', 'لوحة الحائط'], ['quarter', 'ربع سنوي']];

function rotationDialog(mode, today, todayWajba) {
  const year = mode === 'year';
  const thisYear = Number(today.slice(0, 4)), thisMonth = Number(today.slice(5, 7)) - 1;
  let y = thisYear, m = thisMonth, days = [];
  let view = 'mini', pick = todayWajba || 1, focus = todayWajba || 0, quarter = Math.floor(thisMonth / 3);
  const title = h('h3', { id: 'rotTitle', 'aria-live': 'polite' }), body = h('div', { class: 'rot-body' });
  const tools = h('div', { class: 'rot-tools' });
  const mark = d => (d.date === today ? ' today' : '');
  const num = n => Digits.show(String(n));
  const dayNo = d => num(Number(d.date.slice(8)));
  const weekNo = d => new Date(d.date + 'T00:00:00Z').getUTCDay();
  const inMonth = mi => days.filter(d => Number(d.date.slice(5, 7)) === mi + 1);
  const shortMonth = mi => monthName(y, mi).replace(/\s+\S+$/, '');
  const MONTHS = Array.from({ length: 12 }, (_, i) => i);
  const tip = d => `${fmtDate(d.date)} — وجبة ${d.wajba || '—'}`;
  const blanks = list => Array.from({ length: weekNo(list[0]) }, () => h('span', {}));
  const calendar = (list, big) => h('div', { class: big ? 'rot-month' : 'rot-mini-grid' },
    (big ? WEEK_AR : ['ح', 'ن', 'ث', 'ر', 'خ', 'ج', 'س']).map(n => h('b', {}, n)), blanks(list),
    list.map(d => (big
      ? h('div', { class: `rot-day w${d.wajba || 0}${mark(d)}` }, h('small', {}, dayNo(d)), h('strong', {}, d.wajba ? `وجبة ${d.wajba}` : '—'))
      : h('span', { class: `w${d.wajba || 0}${mark(d)}`, title: tip(d) }, dayNo(d)))));

  const views = {
    single: () => h('div', { class: 'rot-single' }, MONTHS.map(mi => h('div', { class: 'rot-row' }, h('h4', {}, shortMonth(mi)),
      h('div', { class: 'rot-dates' }, inMonth(mi).filter(d => d.wajba === pick).map(d => h('div', { class: `rot-date w${pick}${mark(d)}` }, h('strong', {}, dayNo(d)), h('small', {}, WEEK_AR[weekNo(d)]))))))),
    table: () => h('table', { class: 'rot-table' },
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'الشهر'), [1, 2, 3, 4].map(w => h('th', { scope: 'col', class: `w${w}` }, `وجبة ${w}`)))),
      h('tbody', {}, MONTHS.map(mi => h('tr', {}, h('th', { scope: 'row' }, shortMonth(mi)),
        [1, 2, 3, 4].map(w => h('td', {}, inMonth(mi).filter(d => d.wajba === w).map(d => h('span', { class: mark(d).trim() || null }, dayNo(d))))))))),
    wall: () => h('div', { class: 'rot-scroll' }, h('table', { class: 'rot-wall' },
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'اليوم'), MONTHS.map(mi => h('th', { scope: 'col' }, shortMonth(mi))))),
      h('tbody', {}, Array.from({ length: 31 }, (_, i) => h('tr', {}, h('th', { scope: 'row' }, num(i + 1)),
        MONTHS.map(mi => { const d = inMonth(mi)[i]; return d ? h('td', { class: `w${d.wajba || 0}${mark(d)}`, title: tip(d) }, h('b', {}, String(d.wajba || '—')), h('small', {}, WEEK_AR[weekNo(d)])) : h('td', {}); })))))),
    quarter: () => h('div', { class: 'rot-quarter' }, [0, 1, 2].map(k => h('section', { class: 'rot-mini' }, h('h4', {}, shortMonth(quarter * 3 + k)), calendar(inMonth(quarter * 3 + k), true)))),
    mini: () => h('div', { class: 'rot-year' }, MONTHS.map(mi => h('section', { class: 'rot-mini' }, h('h4', {}, shortMonth(mi)), calendar(inMonth(mi)))))
  };

  const chip = (attrs, on, cls, label, action) => h('button', { ...attrs, class: `${cls}${on ? ' on' : ''}`, 'aria-pressed': String(on), onclick: () => { action(); paint(); } }, label);
  function paint() {
    if (!year) { body.replaceChildren(calendar(days, true)); return; }
    const row = (label, list) => h('div', { class: 'bar rot-legend' }, h('span', { class: 'muted small' }, label), list);
    const second = {
      single: () => row('الوجبة:', [1, 2, 3, 4].map(w => chip({ 'data-pick': w }, pick === w, `rot-chip w${w}`, `وجبة ${w}`, () => { pick = w; }))),
      mini: () => row('أبرز أيام:', [0, 1, 2, 3, 4].map(w => chip({ 'data-w': w }, focus === w, `rot-chip w${w}`, w ? `وجبة ${w}` : 'الكل', () => { focus = w; }))),
      quarter: () => row('الربع:', ['الأول', 'الثاني', 'الثالث', 'الرابع'].map((t, i) => chip({ 'data-q': i }, quarter === i, 'rot-tab', `الربع ${t}`, () => { quarter = i; })))
    };
    tools.replaceChildren(row('النموذج:', YEAR_VIEWS.map(([k, t]) => chip({ 'data-view-kind': k }, view === k, 'rot-tab', t, () => { view = k; }))), second[view] ? second[view]() : '');
    if (view === 'mini' && focus) body.setAttribute('data-focus', focus); else body.removeAttribute('data-focus');
    body.replaceChildren(views[view]());
  }
  const load = safe(async () => {
    days = await call('getRotation', isoOf(y, year ? 0 : m, 1), year ? isoOf(y, 11, 31) : isoOf(y, m + 1, 0));
    title.textContent = year ? `سنة ${num(y)}` : monthName(y, m);
    paint();
  });
  const move = k => { if (year) y += k; else { m += k; y += Math.floor(m / 12); m = (m + 12) % 12; } load(); };
  modal(year ? 'دوران الوجبات — العرض السنوي' : 'دوران الوجبات — العرض الشهري', h('div', { class: year ? 'rot-wide' : null },
    h('div', { class: 'bar' }, h('button', { class: 'btn sec sm', id: 'rotPrev', onclick: () => move(-1) }, 'السابق'), title,
      h('button', { class: 'btn sec sm', id: 'rotNext', onclick: () => move(1) }, 'التالي'), h('span', { class: 'grow' }),
      h('button', { class: 'btn sec sm', onclick: () => { y = thisYear; m = thisMonth; quarter = Math.floor(thisMonth / 3); load(); } }, 'الحالي')),
    year ? tools : null, body));
  load();
}

// عند الساعة 7 صباحاً (أو منتصف الليل) تتحدث الشاشة وحدها، ما لم تكن نافذة مفتوحة أو إدخال جارٍ
let dutyShown = '';
setInterval(() => {
  if (S.view !== 'home' || !dutyShown || dutyShown === D.dutyDay() + D.todayISO()) return;
  if (document.querySelector('.modal-bg, .lock') || /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName || '')) return;
  render();
}, 20000);

async function viewHome(main) {
  // المناوبون حسب يوم الدوام (7 صباحاً إلى 7 صباحاً)، والصباحيون والتنبيهات حسب التاريخ
  const today = D.todayISO(), duty = D.dutyDay();
  dutyShown = duty + today;
  const [home, calendar, rep, data, emps, training] = await Promise.all([call('getHome', duty), call('getHome', today), call('promotionReport', { lead: 180 }), call('getRosterData'), call('listEmployees', {}), call('getTrainingHome', today)]);
  const alerts = await call('getAlerts', today), capacity = await call('getCapacity');
  const titleOf = new Map(emps.map(e => [e.id, e.title || '']));
  const shiftIds = new Set(emps.filter(e => e.grp === 'shift').map(e => e.id)), dayOf = l => (shiftIds.has(l.employee_id) ? duty : today);
  const live = data.leaves.filter(l => l.to_date >= dayOf(l)).sort((a, b) => a.from_date.localeCompare(b.from_date));
  const awayNow = live.filter(l => l.from_date <= dayOf(l));
  const who = e => h('button', { class: e.responsibility ? 'linkbtn lead-chip' : 'linkbtn', title: ROLE_NAMES[e.responsibility] || null, onclick: () => profile(e.id) }, e.name);
  // مسؤولا الوجبة في الوحدتين
  const leads = w => ['gate', 'cameras'].map(k => { const e = emps.find(x => x.responsibility === `${k}_w${w}`); return e ? `${k === 'gate' ? 'البوابات' : 'الكاميرات'}: ${e.full_name}` : null; }).filter(Boolean);
  const leadLines = w => leads(w).map(t => h('p', { class: 'lead-line' }, t));
  const names = list => (list.length ? h('div', { class: 'names' }, list.map(who)) : h('p', { class: 'muted small' }, 'لا أحد'));
  const byUnit = list => { const parts = [['gate', 'البوابات'], ['cameras', 'الكاميرات'], ['', 'بلا وحدة']].map(([k, t]) => [t, list.filter(e => (e.section || '') === k)]).filter(p => p[1].length); return parts.length > 1 ? h('div', {}, parts.map(([t, l]) => h('div', { class: 'crew-unit' }, h('small', {}, t), names(l)))) : names(list); };
  const shiftNow = home.onDuty.filter(r => r.group === 'shift'), morningNow = calendar.onDuty.filter(r => r.group === 'morning');

  // ① اليوم: الوجبة، دوران الوجبات الأربع، ومن يداوم
  const dayCell = d => ({ num: d.date.slice(8), name: ['أحد', 'اثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت'][new Date(d.date + 'T00:00:00Z').getUTCDay()], now: d.date === duty });
  const rotation = h('table', { class: 'rotation' }, h('caption', {}, 'دوران الوجبات'),
    h('thead', {}, h('tr', {}, h('td', {}), home.strip.map(d => { const c = dayCell(d); return h('th', { scope: 'col', class: c.now ? 'now' : null }, h('small', {}, c.now ? 'الآن' : c.name), c.num); }))),
    h('tbody', {}, [1, 2, 3, 4].map(w => h('tr', {}, h('th', { scope: 'row' }, `وجبة ${w}`), home.strip.map(d => h('td', { class: [d.wajba === w ? 'on' : '', d.date === duty ? 'now' : ''].join(' ').trim() || null }, d.wajba === w ? h('span', { class: 'sr' }, 'دوام') : null))))));
  // تغيير وجبة اليوم: يعيد ترتيب الأربع متتالية ابتداءً من اليوم، والأيام السابقة كما هي
  const shiftPick = h('select', { id: 'todayWajba', 'aria-label': 'الوجبة المداومة الآن' }, [1, 2, 3, 4].map(w => opt(w, `الوجبة ${w}`)));
  if (home.wajba) shiftPick.value = String(home.wajba);
  shiftPick.addEventListener('change', safe(async () => {
    const n = Number(shiftPick.value), at = k => new Date(Date.parse(duty + 'T00:00:00Z') + k * 86400000).toISOString().slice(0, 10);
    if (!await confirmBox(`اجعل الوجبة ${n} هي المداومة الآن (منذ 7 صباح ${fmtDate(duty)})؟ يتغير دوران الوجبات من هذا اليوم فصاعداً.`, 'تغيير')) { shiftPick.value = String(home.wajba || 1); return; }
    try { await call('setWajbaDates', Object.fromEntries([1, 2, 3, 4].map(w => [w, at((w - n + 4) % 4)])), duty); } finally { await render(); }
  }));
  const group = (title, n, body) => h('div', { class: 'crew' }, h('h3', {}, title, h('b', {}, n)), body);
  const dirCard = h('button', { class: 'dir-open', id: 'openDirectory', onclick: safe(() => directoryDialog()) },
    h('span', { class: 'dir-text' }, h('b', {}, 'دليل الموظفين'), h('span', {}, 'الأسماء، الأرقام الوظيفية، الوحدات والوجبات')), h('span', { class: 'dir-go' }, 'فتح'));
  const dutyCard = h('section', { class: 'today' },
    h('div', { class: 'today-top' },
      h('div', { class: 'today-now' }, h('p', {}, fmtDate(today)), h('strong', {}, home.wajba ? `الوجبة ${home.wajba}` : 'لا وجبة اليوم'), home.wajba ? leadLines(home.wajba) : null,
        h('p', {}, home.wajba ? `يداوم ${shiftNow.length + morningNow.length} وفي إجازة ${awayNow.length}` : 'تحقق من تواريخ أول دوام في «الوجبات والرموز»'), home.wajba ? h('p', { class: 'handover', id: 'handover' }, `تستلم الوجبة ${home.next[0].wajba || '—'} الساعة 7:00 صباحاً، ${WEEK_AR[new Date(home.next[0].date + 'T00:00:00Z').getUTCDay()]} ${shortDate(home.next[0].date)}`) : null, home.next[0].wajba ? leadLines(home.next[0].wajba) : null,
        h('label', { class: 'today-pick' }, 'المداومة الآن ', shiftPick)),
      h('div', { class: 'rotation-wrap' }, h('div', { class: 'bar rot-views' }, h('span', { class: 'grow' }),
        h('button', { class: 'btn sec sm', id: 'rotMonth', onclick: () => rotationDialog('month', duty, home.wajba) }, 'عرض شهري'),
        h('button', { class: 'btn sec sm', id: 'rotYear', onclick: () => rotationDialog('year', duty, home.wajba) }, 'عرض سنوي')), rotation)),
    h('div', { class: 'crews' }, group('المناوبون', shiftNow.length, byUnit(shiftNow)), group('الصباحيون', morningNow.length, names(morningNow)),
      group('في إجازة', awayNow.length, awayNow.length ? h('div', { class: 'names' }, awayNow.map(l => h('span', {}, h('button', { class: 'linkbtn', onclick: () => profile(l.employee_id) }, l.full_name), ' ', leaveChip(l.type)))) : h('p', { class: 'muted small' }, 'لا أحد'))));

  // ② إدخال إجازة
  const pick = personSelect(emps.filter(e => e.status === 'active' || e.status_end_date >= today));
  const type = h('select', { 'aria-label': 'النوع' }, Object.entries(LEAVE_AR).map(([v, t]) => opt(v, t)));
  const lf = dateField('من'), lt = dateField('إلى');
  const leaveCard = card('إدخال إجازة',
    enterSaves(h('div', { class: 'bar' }, pick, type, lf, lt, btn('حفظ', async () => {
      const from = lf.get(), to = lt.get() || from;
      const id = await saveLeaveAsk({ employee_id: Number(pick.value), type: type.value, from_date: from, to_date: to });
      if (!id) return;
      await render(); leaveSaved(id, `تم حفظ الإجازة (${daysTo(from, to) + 1} يوماً)`, render);
    }))),
    live.length ? table2(['الموظف', 'النوع', 'من', 'إلى', 'الأيام', ''], live.map(l => [l.full_name, leaveChip(l.type), fmtDate(l.from_date), fmtDate(l.to_date), daysTo(l.from_date, l.to_date) + 1,
      h('span', { class: 'acts' }, btn('واتساب', () => waDialog(l.employee_id, l.type === 'course' ? 'course' : 'leave', l.id)),
        leaveButtons(l, l.full_name, render))])) : h('p', { class: 'muted small' }, 'لا توجد إجازات حالية أو قادمة'));

  // ③ ترقيات خلال 180 يوماً (الأقرب أولاً)
  const incomplete = rep.rows.filter(r => r.state === 'incomplete').length;
  const promoCard = card(`ترقيات قريبة — خلال 180 يوماً (${rep.due.length})`,
    incomplete ? h('div', { class: 'warnbox' }, `لا يمكن حساب موعد الترقية لنقص البيانات: ${staffText(incomplete)}.`) : null,
    rep.due.length ? table2(['الاسم', 'العنوان', 'الاستحقاق', 'المتبقي', 'ملاحظة', ''], rep.due.map(r => {
      const n = r.due ? daysTo(today, r.due) : null;
      return [h('button', { class: 'linkbtn', onclick: () => profile(r.id) }, r.name), titleOf.get(r.id), r.due ? fmtDate(r.due) : '—',
        n == null ? '—' : badge(n <= 0 ? 'مستحق' : `${n} يوماً`, n <= 30 ? 'b-missing' : n <= 90 ? 'b-confirm' : 'b-unconfirmed'), r.reason || '', btn('واتساب', () => waDialog(r.id, 'promotion'))];
    })) : h('p', { class: 'muted small' }, 'لا ترقيات خلال 180 يوماً'));

  const update = await bundledCard();
  main.append(
    h('div', { class: 'bar' }, h('button', { class: 'btn', id: 'newEmp', onclick: () => employeeForm(null) }, '+ موظف جديد'),
      h('button', { class: 'btn sec', id: 'newLeave', onclick: () => { leaveCard.scrollIntoView(); pick.focus(); } }, '+ إجازة'),
      h('button', { class: 'btn sec', id: 'groupLeave', onclick: safe(groupLeaveForm) }, '+ إجازة جماعية')),
    capacityCard(capacity), update || '', dirCard, dutyCard, alertsCard(alerts), leaveCard, trainingHomeCard(training), promoCard);
}
