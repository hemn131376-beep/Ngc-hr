'use strict';
/* ملف الموظف: نافذة واحدة بتبويبات. كل تبويب يُحمَّل عند فتحه فقط. DOM فقط بلا innerHTML. */
const PROFILE_TABS = [['data', 'البيانات'], ['promo', 'الترقية'], ['courses', 'الدورات'], ['evals', 'التقييم'], ['leaves', 'الإجازات'], ['activities', 'النشاطات'], ['files', 'المرفقات'], ['log', 'السجل']];
const profile = (id, tab) => safe(openProfile)(id, tab);
const employeeFile = id => profile(id, 'promo');
// يحدّث الشاشة خلف الملف، ولا يمسها إن كان فيها إدخال غير محفوظ
const refreshBehind = async () => { if (!EV.dirty) await render(); };

async function openProfile(id, tab = 'data') {
  let e = await call('getEmployee', id), current = null, turn = 0;
  const [photos, files] = await Promise.all([call('getPhotosEnabled'), call('getAttachmentsEnabled')]);
  const tabs = PROFILE_TABS.filter(([k]) => (k !== 'activities' || S.activities) && (k !== 'files' || files));
  const head = h('div', { class: 'pf-head' }), foot = h('div', { class: 'actions' }), panel = h('div', { class: 'pf-panel', role: 'tabpanel', id: 'pfPanel', tabindex: -1 });
  const buttons = tabs.map(([k, t]) => h('button', { type: 'button', role: 'tab', id: 'pf-' + k, 'data-pf': k, 'aria-controls': 'pfPanel', onclick: () => show(k) }, t));
  const strip = h('div', { class: 'pf-tabs', role: 'tablist', 'aria-label': 'أقسام ملف الموظف' }, buttons);
  // الأسهم تتنقل بين التبويبات (اليسار = التالي في العربية)
  strip.addEventListener('keydown', ev => {
    const step = { ArrowLeft: 1, ArrowRight: -1 }[ev.key];
    if (!step) return;
    ev.preventDefault();
    const next = buttons[(buttons.indexOf(document.activeElement) + step + buttons.length) % buttons.length];
    next.focus(); next.click();
  });
  const show = safe(async k => {
    const mine = ++turn, same = k === current;
    current = k;
    buttons.forEach(b => { const on = b.dataset.pf === k; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; });
    panel.setAttribute('aria-labelledby', 'pf-' + k);
    const content = await PROFILE_VIEWS[k](ctx);
    if (mine !== turn) return; // ضُغط تبويب آخر قبل اكتمال هذا
    clear(panel).append(...[content].flat(Infinity).filter(Boolean));
    if (!same) m.box.scrollTop = 0;
  });
  const drawFrame = async () => {
    const photo = photos ? await call('getEmployeePhoto', id) : null;
    clear(head).append(...[photos ? photoBox(id, photo, drawFrame) : null, h('div', { class: 'pf-who' },
      h('p', { class: 'who-line' }, [e.title || e.raw_title, e.grade ? 'الدرجة ' + e.grade : null, L().group[e.grp], L().status[e.status], e.phone ? h('span', {}, h('bdi', { dir: 'ltr' }, e.phone)) : null].filter(Boolean).map(t => (t.nodeType ? t : h('span', {}, t)))),
      h('div', { class: 'bar' }, e.is_hidden ? badge('مخفي', 'b-unconfirmed') : null, e.missing.length ? h('span', { class: 'state part' }, 'ناقص: ' + e.missing.join('، ')) : h('span', { class: 'state full' }, 'البيانات مكتملة'),
        e.grade_confirm === 'needs_confirm' ? badge('الدرجة والعنوان تحتاج تأكيداً', 'b-confirm') : null))].filter(Boolean));
    clear(foot).append(
      h('button', { class: 'btn', id: 'editEmp', onclick: () => { m.close(); employeeForm(e, async () => { await refreshBehind(); await profile(id, current); }); } }, 'تعديل البيانات'),
      h('button', { class: 'btn sec', id: 'empPdf', onclick: () => employeePdfDialog(e, photos) }, 'تنزيل PDF'),
      h('button', { class: 'btn sec', id: 'waBtn', onclick: safe(() => waDialog(id)) }, 'واتساب'),
      h('button', { class: 'btn sec', id: 'empHide', onclick: safe(async () => {
        if (!e.is_hidden) return hideDialog(e, m);
        if (await confirmBox('إظهار الموظف مجدداً؟')) { await call('setHidden', id, false); await ctx.changed(); }
      }) }, e.is_hidden ? 'إظهار' : 'إخفاء'),
      h('span', { class: 'grow' }), h('button', { class: 'btn sec', onclick: () => m.close() }, 'إغلاق'));
  };
  // بعد أي حفظ: تُقرأ البيانات من جديد ويبقى التبويب نفسه مفتوحاً
  const ctx = { id, get e() { return e; }, changed: async () => { e = await call('getEmployee', id); await drawFrame(); await show(current); await refreshBehind(); } };
  const m = modal(e.full_name, h('div', { class: 'pf' }, head, strip, panel, foot));
  await drawFrame();
  await show(tabs.some(t => t[0] === tab) ? tab : 'data');
}

function photoBox(id, photo, redraw) {
  return h('div', { class: 'photobox' }, photo ? h('img', { class: 'emp-photo', src: photo, alt: 'صورة الموظف' }) : h('div', { class: 'emp-photo logo' }, h('img', { src: 'photo-placeholder.svg', alt: 'لا توجد صورة' })),
    h('div', { class: 'bar' },
      h('button', { class: 'btn sec sm', id: 'photoPick', onclick: safe(async () => { const r = await window.hr.pickPhoto(id); if (!r.ok) return toast(r.error, true); if (r.data) { await redraw(); toast('حُفظت الصورة'); } }) }, photo ? 'تغيير الصورة' : 'إضافة صورة'),
      photo ? h('button', { class: 'btn sec sm', id: 'photoDel', onclick: safe(async () => { if (!(await confirmBox('حذف صورة الموظف؟', 'حذف'))) return; await call('deleteEmployeePhoto', id); await redraw(); toast('حُذفت الصورة'); }) }, 'حذف') : null));
}
// نموذج يُفتح عند الحاجة كي تبقى المعلومات هي الظاهرة
const fold = (title, id, ...kids) => h('details', { class: 'fold', id }, h('summary', {}, title), h('div', {}, kids));
const section = (title, ...kids) => h('section', { class: 'pf-sec' }, h('h3', {}, title), kids);

// إلغاء آخر نقل بين الوجبات. يعيد true إن تم
async function undoWajba(name, id, list) {
  const [last, prev] = [...list].reverse();
  if (!await confirmBox(`${name}: تُلغى الوجبة ${last.wajba}${last.from_date ? ` من ${fmtDate(last.from_date)}` : ''}${prev ? `، ويبقى في الوجبة ${prev.wajba} كأن النقل لم يحدث.` : '، ويصبح بلا وجبة.'}`, 'إلغاء النقل')) return false;
  await call('undoWajbaChange', id); toast('أُلغي النقل'); return true;
}

const PROFILE_VIEWS = {
  data({ id, e, changed }) {
    const dl = [['الرقم الوظيفي', e.employee_no || '—'], ['رقم الموظف', e.staff_no || '—'], ['الوحدة', (UNIT_NAMES[e.section_today] || '—') + (e.section_today !== e.section && e.section ? ` (ينتقل إلى ${UNIT_NAMES[e.section]})` : '')], ['المسؤولية', ROLE_NAMES[e.responsibility] || '—'], ['الشهادة', e.qualification || '—'], ['المسار / الاختصاص', [e.track_name, e.institute, e.specialty_name].filter(Boolean).join(' / ') || '—'], ['السلم / الفئة', HRLadder.ladderOne(e.ladder_name) || '—'],
      ['العنوان', e.title || '—'], ['العنوان المستورد', e.raw_title || '—'], ['الدرجة / المرتبة', `${e.grade ?? '—'} / ${e.rank ?? '—'}`], ['نوع التوظيف', L().employment[e.employment_type] || 'غير محدد'],
      ['تاريخ المباشرة في الشعبة', fmtDate(e.join_date)], ['تاريخ التعيين', fmtDate(e.hire_date)], ['تاريخ آخر ترقية', fmtDate(e.last_promotion_date)], ['تاريخ الترقية القادمة', fmtDate(e.next_promotion_date)], ['تاريخ آخر علاوة', fmtDate(e.last_increment_date)], ['العلاوة السنوية', e.increment_enabled ? 'مفعّلة' : 'غير مفعّلة'],
      ['أول يوم دوام X', fmtDate(e.first_x_date)], ['تعديل مدة الاستحقاق', e.manual_months_adjust != null ? `${e.manual_months_adjust} شهر، ${e.manual_adjust_reason}` : '—']];
    S.cat.customFields.filter(c => c.active || e.custom[c.id] != null).forEach(c => dl.push([c.label, e.custom[c.id] || '—']));
    const to = h('select', {}, Object.entries(L().group).filter(([v]) => v !== e.next_grp).map(([v, t]) => opt(v, t))), from = dateField('تاريخ السريان', ''), why = h('input', { type: 'text' });
    return [e.review_notes.length ? h('div', { class: 'warnbox small' }, e.review_notes.map(n => h('div', {}, n))) : null,
      h('dl', { class: 'kv' }, dl.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])),
      e.section_moves.length ? section('النقل بين الوحدتين', table2(['من', 'إلى', 'أول يوم في الوحدة الجديدة', ''], e.section_moves.map((x, i) => [UNIT_NAMES[x.from_section], UNIT_NAMES[x.to_section], fmtDate(x.day), i === e.section_moves.length - 1 && !isViewer()
        ? btn('إلغاء النقل', async () => { if (!await confirmBox('يعود الموظف إلى وحدته السابقة كأن النقل لم يحدث. الوجبة لا تتغير.', 'إلغاء النقل')) return; await call('cancelSectionMove', x.id); toast('أُلغي النقل'); await changed(); }, { class: 'btn sm sec', id: 'mvUndo' }) : '']))) : null,
      e.wajbas.length ? section('الوجبة', table2(['الوجبة', 'من', 'إلى'], e.wajbas.map(w => [`الوجبة ${w.wajba}`, w.from_date ? fmtDate(w.from_date) : 'منذ البداية', w.to_date ? fmtDate(w.to_date) : w.from_date > D.todayISO() ? 'لم تبدأ بعد' : 'حتى الآن'])),
        isViewer() ? null : btn(e.wajbas.length > 1 ? 'إلغاء آخر نقل' : 'إلغاء الوجبة', async () => { if (await undoWajba(e.full_name, id, e.wajbas)) await changed(); }, { class: 'btn sm sec', id: 'wajUndo' })) : null,
      section('المجموعة', table2(['المجموعة', 'من', 'إلى'], e.groups.map(g => [L().group[g.grp], g.from_date ? fmtDate(g.from_date) : 'منذ البداية', g.to_date ? fmtDate(g.to_date) : g.from_date > D.todayISO() ? 'لم يبدأ بعد' : 'حتى الآن'])),
        e.groups.length > 1 && !isViewer() ? btn('إلغاء آخر نقل', async () => { const [prev, last] = e.groups.slice(-2); if (!await confirmBox(`${e.full_name}: يُلغى النقل إلى «${L().group[last.grp]}» من ${fmtDate(last.from_date)}، ويبقى «${L().group[prev.grp]}» كأن النقل لم يحدث.`, 'إلغاء النقل')) return; await call('undoGroupChange', id); toast('أُلغي النقل'); await changed(); }, { class: 'btn sm sec', id: 'grpUndo' }) : null,
        fold('نقل إلى مجموعة أخرى', 'pfMove', h('div', { class: 'grid' }, field('نقل إلى', to), from, field('السبب', why)), btn('تنفيذ النقل', async () => { await call('changeGroup', id, to.value, from.get(), why.value || undefined); toast('تم النقل'); await changed(); })))];
  },

  async promo({ id, changed }) {
    const f = await call('getEmployeeFile', id), e = f.employee, r = f.result;
    const why = inp('سبب الاستثناء (إلزامي)'), undoWhy = inp('سبب الإلغاء (إلزامي)');
    const vac = pick('شاغر في الدرجة الأعلى', [['', 'غير معلوم'], ['yes', 'نعم'], ['no', 'لا']], e.vacancy || '');
    vac.addEventListener('change', safe(async () => { await call('setVacancy', id, vac.value); toast('تم الحفظ'); await refreshBehind(); }));
    const pd = dateField('تاريخ الترقية'), pg = h('input', { type: 'text', class: 'ltr', value: e.grade > 1 ? e.grade - 1 : '' }), pt = h('input', { type: 'text', value: f.suggestedTitle || '' }), pr = h('input', { type: 'text', class: 'ltr' }), pw = h('input', { type: 'text' });
    const tone = { eligible: 'b-ok', waiting: 'b-suggested', blocked: 'b-missing', incomplete: 'b-missing', 'no-duration': 'b-missing' }[r.state] || 'b-unconfirmed';
    return [h('div', { class: 'verdict' }, badge(STATE_AR[r.state], tone), h('strong', {}, r.due ? 'الاستحقاق: ' + fmtDate(r.due) : 'لا يمكن حساب الموعد'), r.reason && r.reason !== STATE_AR[r.state] ? h('span', {}, r.reason) : null),
      r.warnings.map(w => h('div', { class: 'warnbox small' }, w)),
      section('كيف حُسب', h('dl', { class: 'kv' }, [['آخر ترقية', fmtDate(r.last)], ['مدة الدرجة', r.duration == null ? 'غير محددة' : `${r.duration} شهراً`], ['أشهر كتب الشكر', r.lettersMonths], ['التعديل اليدوي', `${r.manual}${r.manualReason ? '، ' + r.manualReason : ''}`],
        ['دورات الاختصاص', `${r.courses.have.specialty} من 2`], ['الدورات التطويرية', `${r.courses.have.development} من 2`]].flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])),
        h('div', { class: 'bar pf-gap' }, field('شاغر في الدرجة الأعلى', vac)),
        r.waiver ? h('div', { class: 'bar' }, badge('استثناء من الدورات: ' + r.waiver.reason, 'b-confirm'), btn('إلغاء الاستثناء', async () => { await call('cancelWaiver', id); await changed(); }, { class: 'btn sec sm' }))
          : r.courses.missing.length ? fold('استثناء من شرط الدورات', 'pfWaive', h('div', { class: 'bar' }, why, btn('حفظ الاستثناء', async () => { await call('addWaiver', id, why.value); await changed(); }))) : null),
      section('العلاوات السنوية', h('p', { class: 'muted small' }, 'جدول العلاوات المتوقعة من تاريخ التعيين والترقية.'), h('button', { class: 'btn sec sm', id: 'pfInc', onclick: () => incrementDialog(id) }, 'عرض جدول العلاوات')),
      section('كتب الشكر', table2(['رقم الكتاب', 'التاريخ', 'الأشهر', 'النتيجة'], r.letters.map(l => [l.number, fmtDate(l.date), l.months, l.counted ? badge('محتسب', 'b-ok') : 'غير محتسب: ' + l.why]))),
      section('الترقيات السابقة', table2(['التاريخ', 'من', 'إلى', 'السبب'], f.promotions.map(p => [fmtDate(p.date), `${p.from_grade ?? '—'} ${p.from_title || ''}`, `${p.to_grade} ${p.to_title}`, p.cancelled ? 'مُلغى: ' + p.cancel_reason : p.reason || '—'])),
        fold('تسجيل ترقية', 'pfPromote', h('div', { class: 'grid' }, pd, field('الدرجة الجديدة', pg), field('العنوان الجديد', pt), field('المرتبة الجديدة', pr), field('السبب (إن لم يكن مستحقاً)', pw)), btn('تنفيذ الترقية', async () => {
          const jump = e.grade - Number(HRDigits.toLatin(pg.value));
          if (!await confirmBox(`ترقية ${e.full_name} من الدرجة ${e.grade ?? '—'} إلى ${pg.value || '—'} بتاريخ ${fmtDate(pd.get())}.${jump > 1 ? ` تنبيه: القفز ${jump} درجات دفعة واحدة.` : ''}${pr.value.trim() ? '' : ' المرتبة غير مكتوبة، فتبقى فارغة.'} متابعة؟`, 'تنفيذ')) return;
          await call('promote', { employee_id: id, date: pd.get(), grade: pg.value, title: pt.value, rank: pr.value, reason: pw.value }); toast('تمت الترقية'); await changed();
        })),
        f.promotions.some(p => !p.cancelled) ? fold('إلغاء آخر ترقية', 'pfUndo', h('div', { class: 'bar' }, undoWhy, btn('إلغاء آخر ترقية', async () => {
          if (!await confirmBox('إلغاء آخر ترقية وإرجاع بيانات ما قبلها؟')) return;
          await call('undoPromotion', id, undoWhy.value); toast('أُلغيت الترقية'); await changed();
        }, { class: 'btn danger' }))) : null)];
  },

  async courses({ id, e, changed }) {
    const f = await call('getEmployeeFile', id), txt = () => h('input', { type: 'text' });
    let editing = null;
    const name = txt(), type = pick('النوع', Object.entries(TYPE_AR)), date = dateField('التاريخ'), no = txt(), by = txt(), title = h('summary', {}, 'إضافة دورة منجزة');
    const form = h('details', { class: 'fold', id: 'pfCourse' }, title, h('div', {}, h('div', { class: 'grid' }, field('اسم الدورة', name), field('النوع', type), date, field('رقم الكتاب أو الشهادة', no), field('الجهة', by)),
      btn('حفظ الدورة', async () => {
        const early = e.hire_date && date.get() < e.hire_date && D.isValidISO(date.get());
        if (early && !await confirmBox(`تاريخ الدورة قبل تعيين الموظف (${fmtDate(e.hire_date)}). هل هو صحيح؟`, 'نعم، احفظ')) return;
        await call('saveCourse', { id: editing, employee_id: id, name: name.value, type: type.value, date: date.get(), number: no.value, issuer: by.value, allow_early: early }); toast('حُفظت الدورة'); await changed(); })));
    const edit = c => { editing = c.id; name.value = Digits.show(c.name); type.value = c.type; const d = date.querySelector('input'); d.value = Digits.show(c.date); d.dispatchEvent(new Event('input', { bubbles: true })); no.value = Digits.show(c.number); by.value = Digits.show(c.issuer); title.textContent = 'تعديل: ' + c.name; form.open = true; name.focus(); };
    const have = f.result.courses.have;
    return [h('p', { class: 'muted' }, `المحتسب للترقية القادمة: ${have.specialty} من 2 اختصاص، ${have.development} من 2 تطويرية`), form,
      table2(['الاسم', 'النوع', 'التاريخ', 'الرقم', 'الجهة', ''], f.courses.map(c => [c.name, TYPE_AR[c.type], fmtDate(c.date), c.number, c.issuer,
        h('span', { class: 'acts' }, btn('تعديل', () => edit(c)), btn('إلغاء', async () => { if (await confirmBox(`إلغاء دورة «${c.name}» بتاريخ ${fmtDate(c.date)}؟`, 'إلغاء الدورة')) { await call('cancelCourse', c.id); await changed(); } }))]))];
  },

  async evals({ id, changed }) {
    const [f, s] = await Promise.all([call('getEmployeeFile', id), call('getPromotionSettings')]), t = D.todayISO();
    const kind = pick('النوع', [['monthly', 'شهري'], ['annual', 'سنوي']]), period = h('input', { type: 'text', class: 'ltr', value: t.slice(0, 7), maxlength: 7 }), grade = pick('التقدير', [...s.evalGrades.map(x => [x, x]), ['', '— حذف التقييم —']]);
    kind.addEventListener('change', () => { period.value = Digits.show(kind.value === 'annual' ? t.slice(0, 4) : t.slice(0, 7)); });
    const years = [...new Set(f.evaluations.filter(x => x.grade).map(x => x.period.slice(0, 4)))].sort().reverse(), at = p => f.evaluations.find(x => x.period === p), cell = x => (x?.grade ? h('span', {}, x.grade) : h('span', { class: 'muted' }, '—'));
    return [fold('إضافة تقييم أو تعديله', 'pfEval', h('div', { class: 'grid' }, field('النوع', kind), field('الفترة (2026-12 أو 2026)', period), field('التقدير', grade)), btn('حفظ التقييم', async () => { if (!grade.value && !await confirmBox(`حذف تقييم ${period.value}؟`, 'حذف')) return; await call('saveEvaluation', { employee_id: id, kind: kind.value, period: period.value.trim(), grade: grade.value }); toast(grade.value ? 'حُفظ التقييم' : 'حُذف التقييم'); await changed(); })),
      years.length ? years.map(y => section(`سنة ${y}`, h('div', { class: 'evyear' }, EV_MONTHS.map((name, i) => h('div', {}, h('small', {}, name), cell(at(`${y}-${String(i + 1).padStart(2, '0')}`)))), h('div', { class: 'annual' }, h('small', {}, 'السنوي'), cell(at(y)))))) : h('p', { class: 'empty' }, 'لا توجد تقييمات بعد')];
  },

  async leaves({ id, e, changed }) {
    const data = await call('getRosterData'), all = data.leaves.filter(l => l.employee_id === id).sort((a, b) => b.from_date.localeCompare(a.from_date)), t = D.todayISO(), y = t.slice(0, 4);
    const type = h('select', {}, Object.entries(LEAVE_AR).map(([v, n]) => opt(v, n))), from = dateField('من'), to = dateField('إلى'), note = h('input', { type: 'text' });
    // أيام السنة الحالية فقط، والإجازة الممتدة بين سنتين تُقص
    const sum = {};
    for (const l of all) { const a = l.from_date > `${y}-01-01` ? l.from_date : `${y}-01-01`, b = l.to_date < `${y}-12-31` ? l.to_date : `${y}-12-31`; if (a <= b) sum[l.type] = (sum[l.type] || 0) + daysTo(a, b) + 1; }
    return [h('div', { class: 'bar' }, h('b', {}, `أيام سنة ${y}:`), Object.keys(sum).length ? Object.entries(sum).map(([k, n]) => h('span', {}, leaveChip(k), ' ', n)) : h('span', { class: 'muted' }, 'لا إجازات'), data.annualDays ? h('b', { id: 'annualLeft' }, `المتبقي من الاعتيادية: ${data.annualDays - (sum.annual || 0)} من ${data.annualDays}`) : null),
      fold('إضافة إجازة', 'pfLeave', h('div', { class: 'grid' }, field('النوع', type), from, to, field('ملاحظة', note)), btn('حفظ الإجازة', async () => {
        if (!await saveLeaveAsk({ employee_id: id, type: type.value, from_date: from.get(), to_date: to.get() || from.get(), note: note.value })) return;
        toast('حُفظت الإجازة'); await changed();
      })),
      table2(['النوع', 'من', 'إلى', 'الأيام', 'ملاحظة', ''], all.map(l => [leaveChip(l.type), fmtDate(l.from_date), fmtDate(l.to_date), daysTo(l.from_date, l.to_date) + 1, l.note || '—',
        leaveButtons(l, e.full_name, changed)]))];
  },

  activities: ({ id }) => activityPanel(id, { from: D.todayISO().slice(0, 4) + '-01-01', to: D.todayISO() }),
  files: ({ id }) => attachmentsBox(id),

  async log({ id, e }) {
    if (!S.feat.empLog) return table2(['الوقت', 'الإجراء', 'قبل', 'بعد', 'السبب'], e.audit.map(a => [h('span', { class: 'ltr' }, localTime(a.ts)), a.action, a.before ? h('pre', { class: 'json' }, a.before) : '—', a.after ? h('pre', { class: 'json' }, a.after.length > 600 ? a.after.slice(0, 600) + '…' : a.after) : '—', a.reason || '—']));
    const log = await call('auditView', { employee_id: id });
    return [log.total > log.rows.length ? h('p', { class: 'muted small' }, `آخر ${log.rows.length} حركة من ${log.total}. الباقي في «سجل الحركات».`) : null,
      h('div', { class: 'tablewrap' }, h('table', { class: 'auditlog', id: 'empLog' }, h('thead', {}, h('tr', {}, ['التاريخ', 'الوقت', 'القسم', 'الإجراء', 'التفاصيل'].map(t => h('th', {}, t)))),
        h('tbody', {}, log.rows.map(r => h('tr', {}, h('td', { class: 'ltr' }, r.date), h('td', { class: 'ltr' }, r.time), h('td', {}, r.section), h('td', {}, r.actionLabel), h('td', {}, detailsCell(r.details || '—')))))))];
  }
};
