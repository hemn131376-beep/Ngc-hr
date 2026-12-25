'use strict';
/* الدخول والمستخدمون (تستعمل أدوات app.js وقت التشغيل). DOM فقط بلا innerHTML. */
const APP_TITLE = 'إدارة الموظفين - شعبة المراقبة الإلكترونية';
const secret = (id, label, auto = 'off') => h('input', { type: 'password', id, autocomplete: auto, maxlength: '200', 'aria-label': label });
const textBox = (id, label, value = '') => h('input', { type: 'text', id, autocomplete: 'off', maxlength: '60', value, 'aria-label': label });
const onEnter = (el, fn) => el.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); fn(); } });
const loginCard = (title, note, ...kids) => h('div', { class: 'card lock login' }, h('h2', {}, title), note ? h('p', { class: 'muted' }, note) : null, ...kids);
const same = (a, b) => { if (a.value === b.value) return true; toast('كلمتا السر غير متطابقتين', true); return false; };
const DAMAGED = 'أُغلق البرنامج فجأة وتلف ملف العمل، ففُتح آخر ملف محفوظ. راجع آخر ما أدخلته.';
// زر يُعطَّل أثناء العمل كي لا يُرسل مرتين
function goButton(id, text, fn) {
  const b = h('button', { class: 'btn', id }, text);
  const run = safe(async () => { if (b.disabled) return; b.disabled = true; try { await fn(); } finally { b.disabled = false; } });
  b.addEventListener('click', run);
  return [b, run];
}

// الاسم محفوظ وتُطلب كلمة السر فقط؛ «تغيير المستخدم» يفتح خانة الاسم لغيره
function loginPanel(last, title, done) {
  const box = h('div', {});
  const draw = name => {
    const user = name ? null : textBox('loginName', 'اسم المستخدم'), pw = secret('loginPw', 'كلمة السر', 'current-password');
    const [ok, go] = goButton('loginGo', 'دخول', async () => {
      if (user && !user.value.trim()) return toast('اكتب اسم المستخدم', true);
      let r; try { r = await call('login', user ? user.value : name, pw.value); } catch (e) { pw.value = ''; pw.focus(); if ((await call('authStatus')).mode === 'damaged') damagedScreen(user ? user.value : name); throw e; }
      await done(r); if (r.damaged) toast(DAMAGED, true);
    });
    if (user) onEnter(user, () => pw.focus());
    onEnter(pw, go);
    clear(box).append(loginCard(title, null, name ? h('p', { class: 'login-user' }, 'المستخدم: ', h('b', { id: 'loginUser' }, name)) : field('اسم المستخدم', user), field('كلمة السر', pw), ok,
      h('div', { class: 'login-links' }, name ? h('button', { class: 'linkbtn', id: 'changeUser', onclick: () => draw(null) }, 'تغيير المستخدم') : last ? h('button', { class: 'linkbtn', id: 'backUser', onclick: () => draw(last) }, `الدخول باسم ${last}`) : null,
        h('button', { class: 'linkbtn', id: 'forgot', onclick: () => recoverPanel(box, name || user.value, () => draw(name), done) }, 'نسيت كلمة السر'))));
    (user || pw).focus();
  };
  draw(last);
  box.start = () => box.querySelector('input')?.focus();
  return box;
}
function recoverPanel(box, name, back, done) {
  const user = textBox('recName', 'اسم المستخدم', name || ''), code = textBox('recCode', 'رمز الاسترداد'), pw = secret('recPw', 'كلمة سر جديدة', 'new-password'), again = secret('recPw2', 'إعادة كلمة السر', 'new-password');
  code.classList.add('ltr');
  const [ok, go] = goButton('recGo', 'حفظ والدخول', async () => { if (!same(pw, again)) return; const r = await call('recoverLogin', code.value, user.value, pw.value).catch(async e => { if ((await call('authStatus')).mode === 'damaged') damagedScreen(user.value); throw e; }); await done(r); toast('حُفظت كلمة السر الجديدة'); if (r.damaged) toast(DAMAGED, true); });
  onEnter(again, go);
  clear(box).append(loginCard('استرداد الدخول', 'اكتب رمز الاسترداد المحفوظ على الورقة، أو اطلب من مستخدم آخر له صلاحية التعديل أن يغيّر كلمة سرك من الإعدادات.',
    field('اسم المستخدم', user), field('رمز الاسترداد', code), field('كلمة سر جديدة (8 أحرف فأكثر)', pw), field('أعد كتابتها', again), ok, h('div', { class: 'login-links' }, h('button', { class: 'linkbtn', onclick: back }, 'رجوع'))));
  code.focus();
}

async function loginScreen(last) { const p = loginPanel(last, APP_TITLE, start); clear(root).append(p); p.start(); }
function oldPasswordScreen() {
  const pw = secret('vaultPw', 'كلمة سر ملف البيانات');
  const [ok, go] = goButton('vaultGo', 'متابعة', async () => { const r = await call('openVault', pw.value); await boot(); if (r.damaged) toast(DAMAGED, true); });
  onEnter(pw, go);
  clear(root).append(loginCard(APP_TITLE, 'ملف البيانات محمي بكلمة سر. اكتبها مرة واحدة، ثم تُنشئ حسابك.', field('كلمة سر البيانات', pw), ok));
  pw.focus();
}
// ملف البيانات تالف: الاستعادة من هنا، لأن الإعدادات لا تُفتح بلا بيانات
function damagedScreen(last) {
  const user = textBox('dmName', 'اسم المستخدم', last || ''), pw = secret('dmPw', 'كلمة السر', 'current-password'), own = secret('dmFile', 'كلمة سر النسخ الخاصة');
  const [ok, go] = goButton('dmGo', 'استعادة آخر نسخة سليمة', async () => {
    const r = await call('restoreLatest', { name: user.value, password: pw.value, filePassword: own.value || undefined });
    await start(); await modalNote('تمت الاستعادة', `فُتحت نسخة ${localTime(r.time)}. ما أُدخل بعدها غير موجود، فراجعه. الملف التالف محفوظ في مجلد البيانات.`);
  });
  onEnter(pw, go); onEnter(own, go);
  clear(root).append(loginCard('ملف البيانات تالف', 'لا يمكن فتح ملف البيانات، ونسخك الاحتياطية محفوظة. اكتب اسمك وكلمة سرك لاستعادة أحدث نسخة سليمة.',
    field('اسم المستخدم', user), field('كلمة السر', pw), h('details', { class: 'dm-more' }, h('summary', {}, 'للنسخ كلمة سر خاصة؟'), field('كلمة سر النسخ', own)), ok));
  (last ? pw : user).focus();
}
function modalNote(title, text) { const m = modal(title, h('div', {}, h('p', {}, text), h('div', { class: 'actions' }, h('button', { class: 'btn', id: 'noteOk', onclick: () => m.close() }, 'فهمت'))), { narrow: true }); }
function setupScreen() {
  const user = textBox('setName', 'اسم المستخدم'), pw = secret('setPw', 'كلمة السر', 'new-password'), again = secret('setPw2', 'إعادة كلمة السر', 'new-password');
  const [ok, go] = goButton('setGo', 'إنشاء الحساب', async () => {
    if (!same(pw, again)) return;
    const r = await call('setupLogin', { name: user.value, password: pw.value });
    clear(root).append(recoveryCard(r.recovery, start));
  });
  onEnter(again, go);
  clear(root).append(loginCard('إنشاء حساب الدخول', 'يُطلب عند كل تشغيل، وبه تُشفَّر بيانات الموظفين والنسخ الاحتياطية.',
    field('اسم المستخدم', user), field('كلمة السر (8 أحرف فأكثر)', pw), field('أعد كتابة كلمة السر', again), ok));
  user.focus();
}
// يظهر مرة واحدة
function recoveryCard(code, next) {
  const chk = h('input', { type: 'checkbox', id: 'recSaved' }), ok = h('button', { class: 'btn', id: 'recDone', disabled: true, onclick: safe(async () => { await next(); }) }, 'متابعة');
  chk.addEventListener('change', () => { ok.disabled = !chk.checked; });
  return loginCard('رمز الاسترداد', 'اكتبه على ورقة واحفظها في مكان آمن. لن يظهر مرة ثانية. إن نسي الجميع كلمات السر فهو الطريق الوحيد إلى البيانات.',
    h('p', { class: 'recovery-code', id: 'recoveryCode', dir: 'ltr', 'data-latin': true }, code), h('label', { class: 'chk' }, chk, 'كتبت الرمز على ورقة'), ok);
}

// ---------- الإعدادات: المستخدمون وحسابي ----------
async function usersCard() {
  const list = await call('listUsers'), boss = list.some(u => u.me && u.admin), ROLE = { editor: 'تعديل', viewer: 'مشاهدة وطباعة فقط' };
  const name = textBox('uName', 'اسم المستخدم الجديد'), pw = secret('uPw', 'كلمة سره', 'new-password'), again = secret('uPw2', 'إعادة كلمة سره', 'new-password');
  const role = h('select', { id: 'uRole', 'aria-label': 'الصلاحية' }, Object.entries(ROLE).map(([k, t]) => opt(k, t)));
  return h('div', { class: 'card', id: 'usersCard' }, h('h2', {}, 'المستخدمون'), h('p', { class: 'muted small' }, 'لكل شخص اسم وكلمة سر، ويُسجَّل اسمه في سجل الحركات. يدخل من شاشة البداية بزر «تغيير المستخدم».'),
    h('table', {}, h('thead', {}, h('tr', {}, ['الاسم', 'الصلاحية', ''].map(t => h('th', {}, t)))), h('tbody', {}, list.map(u => h('tr', {}, h('td', {}, u.name, u.admin ? ' (الأدمن)' : '', u.me ? ' (أنت)' : ''), h('td', {}, ROLE[u.role]),
      h('td', {}, !boss || u.me ? null : h('span', { class: 'acts' }, btn('كلمة سر أو صلاحية', () => passwordDialog(u.name, u.role), { class: 'btn sec sm' }), btn('حذف المستخدم', async () => { if (await confirmBox(`حذف المستخدم ${u.name}؟ لن يستطيع الدخول، وتبقى حركاته في السجل.`, 'حذف')) { await call('removeUser', u.name); toast('حُذف المستخدم'); await render(); } }, { class: 'btn sec sm' }))))))),
    !boss ? h('p', { class: 'muted small' }, `إضافة المستخدمين وتعديلهم للأدمن فقط (${list.find(u => u.admin)?.name || ''}).`) : [h('h3', {}, 'إضافة مستخدم'), h('div', { class: 'grid' }, field('الاسم', name), field('الصلاحية', role), field('كلمة السر (8 أحرف فأكثر)', pw), field('أعد كتابتها', again)),
    h('button', { class: 'btn', id: 'uAdd', onclick: safe(async () => { if (!same(pw, again)) return; await call('addUser', { name: name.value, password: pw.value, role: role.value }); toast('أُضيف المستخدم'); await render(); }) }, 'إضافة المستخدم')]);
}
function passwordDialog(name, current) {
  const role = h('select', { id: 'npRole' }, Object.entries({ editor: 'تعديل', viewer: 'مشاهدة وطباعة فقط' }).map(([k, t]) => opt(k, t, k === current)));
  const pw = secret('npPw', 'كلمة سر جديدة', 'new-password'), again = secret('npPw2', 'إعادة كلمة السر', 'new-password');
  const m = modal(`حساب ${name}`, h('div', {}, h('p', { class: 'muted small' }, 'تغيير الصلاحية يحتاج كلمة سر جديدة للمستخدم أيضاً.'), field('الصلاحية', role), field('كلمة السر (8 أحرف فأكثر)', pw), field('أعد كتابتها', again), h('div', { class: 'actions' },
    h('button', { class: 'btn', id: 'npOk', onclick: safe(async () => { if (!same(pw, again)) return; await call('resetUserPassword', name, pw.value, role.value); m.close(); toast('حُفظ الحساب'); await render(); }) }, 'حفظ'), h('button', { class: 'btn sec', onclick: () => m.close() }, 'إلغاء'))), { narrow: true });
  pw.focus();
}
function myAccountCard() {
  const name = textBox('meName', 'اسم المستخدم', S.info.userName), cur = secret('meCur', 'كلمة السر الحالية', 'current-password'), pw = secret('mePw', 'كلمة سر جديدة', 'new-password'), again = secret('mePw2', 'إعادة كلمة السر', 'new-password');
  return h('div', { class: 'card', id: 'meCard' }, h('h2', {}, 'حسابي'), h('p', { class: 'muted small' }, 'اكتب كلمة السر الحالية لأي تغيير. اترك الجديدة فارغة لتغيير الاسم فقط.'),
    h('div', { class: 'grid' }, field('اسم المستخدم', name), field('كلمة السر الحالية', cur), field('كلمة سر جديدة (اختياري)', pw), field('أعد كتابتها', again)),
    h('div', { class: 'bar' }, h('button', { class: 'btn', id: 'meSave', onclick: safe(async () => { if (!same(pw, again)) return; await call('updateMe', { name: name.value, password: pw.value, current: cur.value }); S.info = await call('appInfo'); toast('حُفظ حسابك'); shell(); await render(); }) }, 'حفظ حسابي'),
      h('button', { class: 'btn sec', id: 'meRecovery', onclick: safe(async () => { const code = await call('newRecovery', cur.value); const m = modal('رمز استرداد جديد', recoveryCard(code, async () => m.close()), { narrow: true }); }) }, 'رمز استرداد جديد')),
    h('p', { class: 'muted small' }, 'الرمز الجديد يلغي القديم.'));
}

// ---------- المستخدم أسفل القائمة: تغيير كلمة السر وتسجيل الخروج ----------
async function logout() {
  if (EV.dirty && !window.confirm('توجد تغييرات غير محفوظة. الخروج دون حفظ؟')) return;
  await call('lock'); EV.dirty = false; closeAll(); S.view = 'home'; await loginScreen(S.info.userName);
}
function userBox() {
  const name = S.info.userName || 'المستخدم', role = isViewer() ? 'مشاهدة فقط' : S.info.admin === S.info.userName ? 'أدمن' : 'تعديل';
  const items = [h('button', { type: 'button', role: 'menuitem', tabindex: -1, id: 'mePass', onclick: () => { toggle(false); myPasswordDialog(); } }, icon('key'), 'تغيير كلمة السر'),
    h('button', { type: 'button', role: 'menuitem', tabindex: -1, id: 'meOut', onclick: safe(logout) }, icon('logout'), 'تسجيل الخروج')];
  const list = h('div', { class: 'memenu', role: 'menu', 'aria-label': 'حسابي', hidden: true }, items);
  const open = h('button', { type: 'button', class: 'mebtn', id: 'meBtn', title: name, 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: () => toggle(list.hidden) },
    h('span', { class: 'meface', 'aria-hidden': 'true' }, [...name][0]), h('span', { class: 'mewho' }, h('b', { class: 'lock-name' }, name), h('small', {}, role)), h('span', { class: 'mecaret', 'aria-hidden': 'true' }));
  const outside = e => { if (!box.contains(e.target)) toggle(false); };
  function toggle(on) {
    list.hidden = !on; open.setAttribute('aria-expanded', String(on));
    document[on ? 'addEventListener' : 'removeEventListener']('mousedown', outside);
    if (on) items[0].focus();
  }
  const box = h('div', { class: 'mebox' }, list, open);
  box.addEventListener('keydown', e => {
    if (list.hidden) { if (e.key === 'ArrowUp') { e.preventDefault(); toggle(true); } return; }
    if (e.key === 'Tab') return toggle(false);
    if (e.key === 'Escape') { toggle(false); open.focus(); } else if (/^Arrow(Up|Down)$/.test(e.key)) items[1 - items.indexOf(document.activeElement)]?.focus(); else return;
    e.preventDefault(); e.stopPropagation();
  });
  return box;
}
function myPasswordDialog() {
  const cur = secret('cpCur', 'كلمة السر الحالية', 'current-password'), pw = secret('cpNew', 'كلمة السر الجديدة', 'new-password'), again = secret('cpNew2', 'إعادة كلمة السر الجديدة', 'new-password');
  const [ok, go] = goButton('cpSave', 'حفظ', async () => {
    if (!cur.value) { cur.focus(); return toast('اكتب كلمة السر الحالية', true); }
    if (!pw.value) { pw.focus(); return toast('اكتب كلمة السر الجديدة', true); }
    if (!same(pw, again)) return;
    await call('updateMe', { name: S.info.userName, password: pw.value, current: cur.value }); m.close(); toast('تغيّرت كلمة السر');
  });
  for (const el of [cur, pw, again]) onEnter(el, go);
  const m = modal('تغيير كلمة السر', h('div', { class: 'pwform' }, field('كلمة السر الحالية', cur), field('كلمة السر الجديدة (8 أحرف فأكثر)', pw), field('أعد كتابتها', again), h('div', { class: 'actions' }, ok, h('button', { type: 'button', class: 'btn sec', onclick: () => m.close() }, 'إلغاء'))), { narrow: true });
  cur.focus();
}
