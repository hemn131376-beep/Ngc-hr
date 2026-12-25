'use strict';
/* تحويل أرقام الشاشة دفعة واحدة: يراقب DOM فيشمل كل الأقسام والنوافذ والتنبيهات دون تعديل كل شاشة. */
const Digits = (() => {
  const { toHindi, toHindiUi } = globalThis.HRDigits;
  let hindi = false;
  const show = s => (hindi ? toHindi(s) : String(s));
  const skip = el => el && el.closest('pre, code, style, script, [data-latin]');
  const typed = el => el.matches && el.matches('input[type=text]:not([data-latin]), textarea');
  function paint(n) {
    if (!hindi) return;
    if (n.nodeType === 3) { if (!skip(n.parentElement)) { const v = toHindiUi(n.data); if (v !== n.data) n.data = v; } return; }
    if (n.nodeType !== 1) return;
    for (const a of ['title', 'placeholder', 'aria-label']) { const s = n.getAttribute(a); if (s && !skip(n)) { const v = toHindiUi(s); if (v !== s) n.setAttribute(a, v); } }
    if (typed(n) && n.value) n.value = toHindi(n.value);
    n.childNodes.forEach(paint);
  }
  new MutationObserver(list => list.forEach(m => {
    if (m.type === 'childList') m.addedNodes.forEach(paint); else paint(m.target);
  })).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['title', 'placeholder', 'aria-label'] });
  // ما يكتبه المستخدم يظهر بالأرقام المختارة (نفس الطول فيبقى المؤشر مكانه)
  document.addEventListener('input', e => {
    const el = e.target;
    if (!hindi || !typed(el)) return;
    const v = toHindi(el.value);
    if (v !== el.value) { const a = el.selectionStart, b = el.selectionEnd; el.value = v; el.setSelectionRange(a, b); }
  }, true);
  return { show, set: mode => { hindi = mode === 'hindi'; }, get mode() { return hindi ? 'hindi' : 'latin'; } };
})();
