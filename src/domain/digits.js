'use strict';
// الأرقام الهندية (٠–٩) للعرض والمخرجات فقط؛ التخزين يبقى بأرقام 0–9.
(() => {
const toHindi = s => String(s).replace(/[0-9]/g, d => String.fromCharCode(0x660 + +d));
const toLatin = s => String(s).replace(/[\u0660-\u0669\u06F0-\u06F9]/g, d => String(d.charCodeAt(0) & 0xf));
// للشاشة: المسار يبقى كاملاً، واسم الملف وحده يبقى لاتينياً داخل الجملة
const FILE = /([^\s«»()"'،]+\.(?:db|enc|json|docx|pdf)(?![A-Za-z]))/i;
const toHindiUi = s => (/[A-Za-z]:\\|[\\/]data[\\/]/i.test(s) ? String(s) : String(s).split(FILE).map((p, i) => (i % 2 ? p : toHindi(p))).join(''));
const api = { toHindi, toHindiUi, toLatin };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else globalThis.HRDigits = api;
})();
