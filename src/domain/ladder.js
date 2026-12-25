'use strict';
// اسم الفئة لموظف واحد بصيغة المفرد. الأسماء المخزنة تبقى بالجمع كما هي.
(() => {
  const ONE = { 'فنيون': 'فني', 'إداريون': 'إداري', 'حرفيون': 'حرفي', 'حراس': 'حارس', 'مهندسون': 'مهندس' };
  const ladderOne = name => ONE[name] || name;
  if (typeof module !== 'undefined') module.exports = { ladderOne };
  else globalThis.HRLadder = { ladderOne };
})();
