'use strict';
// معالجة الصورة المختارة بـ nativeImage (يُمرَّر من main.js): قص 3:4، تصغير، تصحيح الاتجاه، JPEG بأعلى جودة ضمن P.MAX_OUTPUT
const P = require('../domain/photo');

class PhotoError extends Error { constructor(m) { super(m); this.name = 'UserError'; } }

function processPhoto(buffer, nativeImage) {
  if (buffer.length > P.MAX_INPUT) throw new PhotoError('حجم الصورة أكبر من 10MB');
  const size = P.sniff(buffer) && P.dimensions(buffer);
  if (!size) throw new PhotoError('الملف ليس صورة JPG أو PNG سليمة');
  if (!size.width || !size.height || size.width * size.height > P.MAX_PIXELS) throw new PhotoError('أبعاد الصورة غير مقبولة (الحد 50 ميغابكسل)');
  const turn = P.orientation(buffer);
  let img = nativeImage.createFromBuffer(P.stripExif(buffer));
  if (img.isEmpty()) throw new PhotoError('تعذّرت قراءة الصورة: الملف تالف');
  const swap = turn >= 5;
  const { width, height } = img.getSize();
  img = img.crop(P.centerCrop(width, height, swap ? 4 : 3, swap ? 3 : 4));
  const cropped = img.getSize();
  // الأبعاد النهائية قبل التدوير، دون تكبير الصور الصغيرة
  const scale = Math.min(1, P.HEIGHT / (swap ? cropped.width : cropped.height));
  for (let k = 1; k >= 0.4; k -= 0.2) {
    const w = Math.max(1, Math.round(cropped.width * scale * k)), h = Math.max(1, Math.round(cropped.height * scale * k));
    const small = img.resize({ width: w, height: h, quality: 'best' });
    const s = small.getSize();
    const turned = P.orientBitmap(small.toBitmap(), s.width, s.height, turn);
    const final = nativeImage.createFromBitmap(turned.data, { width: turned.width, height: turned.height });
    for (const q of [95, 90, 85, 75, 65]) {
      const out = final.toJPEG(q);
      if (out.length <= P.MAX_OUTPUT) return out;
    }
  }
  throw new PhotoError('تعذّر تصغير الصورة إلى الحجم المسموح');
}
module.exports = { processPhoto, PhotoError };
