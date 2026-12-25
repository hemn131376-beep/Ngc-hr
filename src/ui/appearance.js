'use strict';
/* المظهر: نمط ماك أو ويندوز، واللون، والإضاءة. تفضيل محلي لهذا الجهاز (localStorage).
   نمط ويندوز = الشكل الأصلي بمظاهره الثلاثة (hr-theme) دون تغيير. */
const Look = (() => {
  const THEMES = [['a', 'لهب الشمال'], ['b', 'رسمي كلاسيكي'], ['c', 'داكن احترافي']];
  const ACCENTS = [['blue', 'أزرق'], ['teal', 'أخضر الشركة'], ['royal', 'بنفسجي'], ['green', 'أخضر زمردي']];
  const MODES = [['light', 'فاتح'], ['dark', 'ليلي'], ['auto', 'تلقائي حسب Windows']];
  const has = (list, v) => list.some(x => x[0] === v);
  const read = k => { try { return localStorage.getItem(k); } catch { return null; } };
  const write = (k, v) => { try { localStorage.setItem(k, v); return true; } catch { return false; } };
  const night = window.matchMedia('(prefers-color-scheme: dark)');
  let saved = null;
  try { saved = JSON.parse(read('hr-ui')); } catch { /* قيمة تالفة = لم يُختر بعد */ }
  const old = read('hr-theme');
  const now = { style: saved?.style === 'mac' ? 'mac' : 'win', accent: has(ACCENTS, saved?.accent) ? saved.accent : 'blue', mode: has(MODES, saved?.mode) ? saved.mode : 'light', theme: has(THEMES, old) ? old : 'a' };
  // لم يختر المستخدم بعد. إن تعذّر الحفظ على الجهاز لا تُعرض شاشة الترحيب كل مرة
  const fresh = () => !(saved && ['mac', 'win'].includes(saved.style)) && write('hr-ui-test', '1');

  function apply() {
    const el = document.documentElement, mac = now.style === 'mac';
    el.setAttribute('data-ui', now.style);
    if (mac) {
      el.removeAttribute('data-theme');
      el.setAttribute('data-accent', now.accent);
      el.setAttribute('data-mode', now.mode === 'auto' ? (night.matches ? 'dark' : 'light') : now.mode);
    } else {
      el.setAttribute('data-theme', now.theme);
      el.removeAttribute('data-accent'); el.removeAttribute('data-mode');
    }
  }
  function save() { saved = { style: now.style, accent: now.accent, mode: now.mode }; write('hr-ui', JSON.stringify(saved)); write('hr-theme', now.theme); }
  function set(change) { Object.assign(now, change); apply(); }
  night.addEventListener('change', apply);
  apply();
  return { THEMES, ACCENTS, MODES, now, fresh, set, save };
})();

// أداة الاختيار نفسها في شاشة الترحيب والإعدادات. onchange بعد كل اختيار
function lookPicker(onchange = () => {}) {
  const box = h('div', { class: 'look' });
  const choose = (change, focus) => { Look.set(change); onchange(); draw(); box.querySelector(focus)?.focus(); };
  const radios = (name, attr, items, current, pick, cls, inner) => h('div', { class: cls, role: 'radiogroup', 'aria-label': name }, items.map(([k, t]) =>
    h('button', { type: 'button', role: 'radio', 'aria-checked': String(k === current), [`data-${attr}`]: k, onclick: () => pick(k) }, inner(k, t))));
  const mini = k => h('span', { class: `mini mini-${k}`, 'aria-hidden': 'true' }, h('i', { class: 'm-nav' }, [1, 2, 3, 4].map(() => h('b'))), h('i', { class: 'm-main' }, h('b'), h('b'), h('b')));
  function draw() {
    const v = Look.now, mac = v.style === 'mac';
    clear(box).append(
      h('h3', {}, 'نمط العرض'),
      radios('نمط العرض', 'style', [['mac', 'ماك'], ['win', 'ويندوز']], v.style, k => choose({ style: k }, `[data-style=${k}]`), 'look-styles', (k, t) => [mini(k), h('strong', {}, t), h('small', {}, k === 'mac' ? 'أيقونات ملوّنة وزوايا ناعمة' : 'الشكل الأصلي للبرنامج')]),
      h('h3', {}, 'اللون'),
      mac ? radios('اللون', 'accent', Look.ACCENTS, v.accent, k => choose({ accent: k }, `[data-accent=${k}]`), 'look-colors', (k, t) => [h('span', { class: `dot dot-${k}`, 'aria-hidden': 'true' }), t])
        : radios('اللون', 'theme', Look.THEMES, v.theme, k => choose({ theme: k }, `[data-theme=${k}]`), 'look-colors', (k, t) => [h('span', { class: `dot dot-${k}`, 'aria-hidden': 'true' }), t]),
      ...(mac ? [h('h3', {}, 'الإضاءة'), radios('الإضاءة', 'mode', Look.MODES, v.mode, k => choose({ mode: k }, `[data-mode=${k}]`), 'look-colors', (k, t) => t)] : []));
  }
  draw();
  return box;
}
// أول تشغيل: يختار المستخدم ويرى النتيجة فوراً. يعود عند الضغط على «متابعة»
function welcomeScreen() {
  return new Promise(done => {
    Look.set({ style: 'mac' });
    const ok = h('button', { class: 'btn', id: 'lookOk', onclick: () => { Look.save(); done(); } }, 'متابعة');
    clear(root).append(h('div', { class: 'welcome' }, h('div', { class: 'card' }, h('div', { class: 'welcome-head' }, h('span', { class: 'brand-logo' }), h('div', {}, h('h1', {}, 'اختر شكل البرنامج'), h('p', { class: 'muted' }, 'يتغيّر أمامك فوراً، ويمكنك تعديله لاحقاً من الإعدادات.'))),
      lookPicker(), h('div', { class: 'actions' }, ok))));
    ok.focus();
  });
}
// حجم الواجهة 50% إلى 500%. كل ما في الشاشة خطوط ورسم متجه فلا يتغبّش
function zoomer() {
  if (!window.hr.zoom) return null;
  const out = h('output', { id: 'zoomNow', 'aria-live': 'polite' }, '100%'), draw = v => { if (v) out.textContent = `${v}%`; };
  const set = async step => draw(await window.hr.zoom(step)), one = (id, text, label, step) => h('button', { class: 'btn sec', id, 'aria-label': label, onclick: () => set(step) }, text);
  set('get'); window.hr.onZoom?.(draw);
  return h('div', {}, h('h3', {}, 'حجم الواجهة'), h('div', { class: 'zoomer' }, one('zoomOut', '−', 'تصغير', 'out'), out, one('zoomIn', '+', 'تكبير', 'in'), one('zoomReset', 'الأصلي', 'الحجم الأصلي', 'reset')),
    h('p', { class: 'muted small' }, 'أو من لوحة المفاتيح: Ctrl مع + أو − أو 0، أو Ctrl مع عجلة الفأرة. حتى 500%.'));
}
const appearanceCard = () => h('div', { class: 'card', id: 'lookCard' }, h('h2', {}, 'المظهر'), zoomer(), h('p', { class: 'muted small' }, 'يُحفظ على هذا الجهاز فقط ويتغيّر فوراً. لا يؤثر في المطبوعات.'), lookPicker(() => Look.save()));
