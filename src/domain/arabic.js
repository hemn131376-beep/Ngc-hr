'use strict';
(() => {
// تطبيع الحروف العربية للبحث ومنع التكرار: أإآ→ا ، ى→ي ، إزالة التشكيل والتطويل.
const DIACRITICS = /[\u064B-\u065F\u0670\u06D6-\u06ED]/g;
const INVISIBLE = /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;

function cleanSpaces(s) {
  if (s == null) return '';
  return String(s).normalize('NFKC').replace(INVISIBLE, '').replace(/\s+/g, ' ').trim();
}

function normalizeArabic(s) {
  return cleanSpaces(s)
    .replace(DIACRITICS, '')
    .replace(/\u0640/g, '')
    .replace(/[\u0623\u0625\u0622]/g, '\u0627')
    .replace(/\u0649/g, '\u064A')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

// مفتاح الأسماء للبحث وكشف التكرار: كالتطبيع، مع ة = ه. لا يُستعمل للعناوين لأن ناتجها يُعرض
// والحروف الكردية والفارسية المقابلة لحرف عربي (ک ی ێ ۆ ە ھ ڕ ڵ) تُطابقه: لوحات المفاتيح تكتب الاسم نفسه بهذه أو تلك
const LETTERS = { '\u0629': '\u0647', '\u06D5': '\u0647', '\u06BE': '\u0647', '\u06C1': '\u0647', '\u06A9': '\u0643', '\u06CC': '\u064A', '\u06CE': '\u064A', '\u06C6': '\u0648', '\u0695': '\u0631', '\u06B5': '\u0644' };
// والهمزة على الواو والياء كالواو والياء، و«عبد الله» كـ«عبدالله»
const nameKey = s => normalizeArabic(s).replace(/[\u0629\u06D5\u06BE\u06C1\u06A9\u06CC\u06CE\u06C6\u0695\u06B5]/g, c => LETTERS[c])
  .replace(/\u0624/g, '\u0648').replace(/\u0626/g, '\u064A').replace(/\u0621/g, '').replace(/(^| )\u0639\u0628\u062F (?=\S)/g, '$1\u0639\u0628\u062F');

const collator = new Intl.Collator('ar', { numeric: true, sensitivity: 'base' });
function compareArabic(a, b) { return collator.compare(String(a ?? ''), String(b ?? '')); }

const api = { normalizeArabic, nameKey, cleanSpaces, compareArabic };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else globalThis.HRArabic = api;
})();
