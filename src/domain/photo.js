'use strict';
// دوال نقية لصورة الموظف: نوع المحتوى، الأبعاد، اتجاه EXIF، ومعالجة البكسلات
const MAX_INPUT = 10 * 1024 * 1024, MAX_OUTPUT = 600 * 1024, MAX_PIXELS = 50e6, WIDTH = 900, HEIGHT = 1200; // نحو 850 نقطة/بوصة في PDF (27×36 مم)

const sniff = b => (b.length > 3 && b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF ? 'jpeg'
  : b.length > 24 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4E, 0x47, 13, 10, 26, 10])) ? 'png' : null);

// مقاطع JPEG قبل بيانات الصورة: [{marker, start, end}]
function segments(b) {
  const out = [];
  let i = 2;
  while (i + 4 <= b.length && b[i] === 0xFF) {
    const marker = b[i + 1];
    if (marker === 0xFF) { i++; continue; } // حشو
    if (marker === 0xDA || marker === 0xD9) break;
    const end = i + 2 + b.readUInt16BE(i + 2);
    if (end > b.length || end < i + 4) break;
    out.push({ marker, start: i, end });
    i = end;
  }
  return out;
}
const isExif = (b, s) => s.marker === 0xE1 && b.toString('latin1', s.start + 4, s.start + 10) === 'Exif\0\0';

// أبعاد الملف كما خُزِّنت (قبل تطبيق الاتجاه)، أو null
function dimensions(b) {
  const type = sniff(b);
  if (type === 'png') return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  if (type !== 'jpeg') return null;
  const s = segments(b).find(x => x.marker >= 0xC0 && x.marker <= 0xCF && ![0xC4, 0xC8, 0xCC].includes(x.marker));
  return s && s.end - s.start >= 9 ? { width: b.readUInt16BE(s.start + 7), height: b.readUInt16BE(s.start + 5) } : null;
}

// قيمة Orientation (1..8)؛ أي خلل = 1
function orientation(b) {
  if (sniff(b) !== 'jpeg') return 1;
  for (const s of segments(b)) {
    if (!isExif(b, s)) continue;
    const t = b.subarray(s.start + 10, s.end);
    if (t.length < 8) return 1;
    const le = t.toString('latin1', 0, 2) === 'II';
    const u16 = o => (le ? t.readUInt16LE(o) : t.readUInt16BE(o)), u32 = o => (le ? t.readUInt32LE(o) : t.readUInt32BE(o));
    const ifd = u32(4);
    if (ifd + 2 > t.length) return 1;
    for (let k = 0, n = u16(ifd); k < n; k++) {
      const o = ifd + 2 + k * 12;
      if (o + 12 > t.length) break;
      if (u16(o) === 0x0112) { const v = u16(o + 8); return v >= 1 && v <= 8 ? v : 1; }
    }
  }
  return 1;
}

// يحذف EXIF قبل فك الترميز كي لا يدوّر المفكك الصورة من نفسه فتُدوَّر مرتين
function stripExif(b) {
  if (sniff(b) !== 'jpeg') return b;
  const cut = segments(b).filter(s => isExif(b, s));
  if (!cut.length) return b;
  const parts = [];
  let at = 0;
  for (const s of cut) { parts.push(b.subarray(at, s.start)); at = s.end; }
  parts.push(b.subarray(at));
  return Buffer.concat(parts);
}

// قص مركزي بنسبة rw:rh
function centerCrop(width, height, rw, rh) {
  let w = width, h = Math.round(width * rh / rw);
  if (h > height) { h = height; w = Math.round(height * rw / rh); }
  w = Math.max(1, Math.min(w, width)); h = Math.max(1, Math.min(h, height));
  return { x: Math.floor((width - w) / 2), y: Math.floor((height - h) / 2), width: w, height: h };
}

// بكسلات BGRA (مضروبة مسبقاً بالشفافية): تطبيق الاتجاه ودمج الشفافية على خلفية بيضاء
function orientBitmap(src, width, height, o) {
  const swap = o >= 5, W = swap ? height : width, H = swap ? width : height;
  const out = Buffer.alloc(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const [sx, sy] = o === 2 ? [W - 1 - x, y] : o === 3 ? [W - 1 - x, H - 1 - y] : o === 4 ? [x, H - 1 - y]
      : o === 5 ? [y, x] : o === 6 ? [y, W - 1 - x] : o === 7 ? [H - 1 - y, W - 1 - x] : o === 8 ? [H - 1 - y, x] : [x, y];
    const i = (sy * width + sx) * 4, j = (y * W + x) * 4, white = 255 - src[i + 3];
    for (let c = 0; c < 3; c++) out[j + c] = Math.min(255, src[i + c] + white);
    out[j + 3] = 255;
  }
  return { data: out, width: W, height: H };
}

module.exports = { MAX_INPUT, MAX_OUTPUT, MAX_PIXELS, WIDTH, HEIGHT, sniff, dimensions, orientation, stripExif, centerCrop, orientBitmap };
