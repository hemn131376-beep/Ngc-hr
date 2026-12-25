'use strict';
// قارئ ZIP بسيط (stored/deflate) بلا اعتماديات، يكفي لقراءة ملف docx.
const zlib = require('node:zlib');
const MAX_ENTRY = 50 * 1024 * 1024, MAX_TOTAL = 150 * 1024 * 1024, MAX_ENTRIES = 5000;
const bad = () => new Error('ملف ZIP/DOCX تالف أو غير صالح');
let CRC_T = null;
function crc32(b) {
  if (!CRC_T) { CRC_T = new Int32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; CRC_T[n] = c; } }
  let c = -1; for (let i = 0; i < b.length; i++) c = CRC_T[(c ^ b[i]) & 255] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

function readZipEntries(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('الملف ليس بصيغة ZIP/DOCX صالحة');
  const count = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  if (count === 0xFFFF || off === 0xFFFFFFFF) throw new Error('ملفات ZIP64 غير مدعومة');
  if (count > MAX_ENTRIES || off >= buf.length) throw bad();
  const entries = new Map();
  let total = 0;
  for (let n = 0; n < count; n++) {
    if (off + 46 > buf.length || buf.readUInt32LE(off) !== 0x02014b50) throw new Error('دليل ZIP تالف');
    const method = buf.readUInt16LE(off + 10);
    const crc = buf.readUInt32LE(off + 16), csize = buf.readUInt32LE(off + 20), usize = buf.readUInt32LE(off + 24);
    const nlen = buf.readUInt16LE(off + 28), elen = buf.readUInt16LE(off + 30), clen = buf.readUInt16LE(off + 32);
    const lho = buf.readUInt32LE(off + 42);
    if (usize > MAX_ENTRY || (total += usize) > MAX_TOTAL) throw new Error('حجم محتوى الملف بعد فك الضغط يتجاوز الحد المسموح');
    if (lho + 30 > buf.length || off + 46 + nlen > buf.length) throw bad();
    const name = buf.toString('utf8', off + 46, off + 46 + nlen);
    entries.set(name, { method, csize, usize, crc, lho });
    off += 46 + nlen + elen + clen;
  }
  return {
    names: [...entries.keys()],
    read(name) {
      const e = entries.get(name);
      if (!e) return null;
      const nlen = buf.readUInt16LE(e.lho + 26), elen = buf.readUInt16LE(e.lho + 28);
      const start = e.lho + 30 + nlen + elen;
      if (buf.readUInt32LE(e.lho) !== 0x04034b50 || start + e.csize > buf.length) throw bad();
      const data = buf.subarray(start, start + e.csize);
      let out;
      if (e.method === 0) out = Buffer.from(data);
      else if (e.method === 8) {
        try { out = zlib.inflateRawSync(data, { maxOutputLength: Math.min(e.usize, MAX_ENTRY) + 1 }); }
        catch { throw bad(); }
      } else throw new Error('طريقة ضغط غير مدعومة: ' + e.method);
      if (out.length !== e.usize || crc32(out) !== e.crc) throw bad();
      return out;
    }
  };
}
module.exports = { readZipEntries };
