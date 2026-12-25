'use strict';
// درجات حجم الواجهة بالمئة. step: in | out | reset، وغيرها يبقي الحالي
const LEVELS = [50, 67, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300, 400, 500];
const valid = v => (LEVELS.includes(Number(v)) ? Number(v) : 100);
function next(now, step) {
  const i = LEVELS.indexOf(valid(now));
  if (step === 'in') return LEVELS[Math.min(i + 1, LEVELS.length - 1)];
  if (step === 'out') return LEVELS[Math.max(i - 1, 0)];
  return step === 'reset' ? 100 : LEVELS[i];
}
// input من before-input-event: أي لوحة مفاتيح، ومعها الأرقام الجانبية
function stepOf(input) {
  if (input.type !== 'keyDown' || !(input.control || input.meta) || input.alt) return null;
  if (['+', '='].includes(input.key) || ['NumpadAdd', 'Equal'].includes(input.code)) return 'in';
  if (['-', '_'].includes(input.key) || ['NumpadSubtract', 'Minus'].includes(input.code)) return 'out';
  return input.key === '0' || ['Digit0', 'Numpad0'].includes(input.code) ? 'reset' : null;
}
module.exports = { LEVELS, valid, next, stepOf };
