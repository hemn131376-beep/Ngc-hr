'use strict';
const crypto = require('node:crypto');
const PARAMS = { N: 16384, r: 8, p: 1, keylen: 32 };

function hashPin(pin) {
  const salt = crypto.randomBytes(16);
  const dk = crypto.scryptSync(String(pin), salt, PARAMS.keylen, { N: PARAMS.N, r: PARAMS.r, p: PARAMS.p });
  return `scrypt$${PARAMS.N}$${PARAMS.r}$${PARAMS.p}$${salt.toString('base64')}$${dk.toString('base64')}`;
}

function verifyPin(pin, stored) {
  try {
    const [alg, N, r, p, saltB64, hashB64] = String(stored).split('$');
    if (alg !== 'scrypt') return false;
    const expected = Buffer.from(hashB64, 'base64');
    const dk = crypto.scryptSync(String(pin), Buffer.from(saltB64, 'base64'), expected.length, { N: +N, r: +r, p: +p });
    return dk.length === expected.length && crypto.timingSafeEqual(dk, expected);
  } catch { return false; }
}

function validatePinFormat(pin) {
  const s = String(pin ?? '');
  if (s.length < 4 || s.length > 32) return 'يجب أن يتكون الرمز من 4 إلى 32 خانة';
  return null;
}

module.exports = { hashPin, verifyPin, validatePinFormat };
