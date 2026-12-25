'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { normalizeArabic } = require('../domain/arabic');
const { logAudit } = require('./audit');

const readJson = f => JSON.parse(fs.readFileSync(f, 'utf8'));

function loadImportRules(seedDir) { return readJson(path.join(seedDir, 'import_rules.json')); }

// يملأ المسارات والسلالم والاختصاصات مرة واحدة فقط (إذا كانت tracks فارغة). بعدها هي بيانات المستخدم.
function seedIfEmpty(db, seedDir) {
  if (db.get('SELECT COUNT(*) n FROM tracks').n > 0) return { seeded: false };
  const L = readJson(path.join(seedDir, 'ladders.json'));
  const S = readJson(path.join(seedDir, 'specialties.json'));
  db.tx(() => {
    const trackId = {}, ladderId = {};
    for (const t of L.tracks) {
      trackId[t.key] = db.run('INSERT INTO tracks(name,name_norm,entry_grade,sort) VALUES (?,?,NULL,?)', t.name, normalizeArabic(t.name), t.sort || 0).lastId;
    }
    for (const l of L.ladders) {
      ladderId[l.key] = db.run('INSERT INTO ladders(track_id,name,name_norm) VALUES (?,?,?)', trackId[l.track], l.name, normalizeArabic(l.name)).lastId;
      for (const r of l.rows) db.run('INSERT INTO ladder_rows(ladder_id,grade,title,status) VALUES (?,?,?,?)', ladderId[l.key], r.grade, r.title, r.status);
    }
    for (const s of S.specialties) {
      db.run('INSERT INTO specialties(track_id,institute,name,name_norm,singular,plural,ladder_id) VALUES (?,?,?,?,?,?,?)',
        trackId[s.track], s.institute ?? null, s.name, normalizeArabic(s.name), s.singular ?? null, s.plural ?? null, s.ladder ? ladderId[s.ladder] : null);
    }
    db.run('INSERT OR REPLACE INTO settings(key,value) VALUES (?,?)', 'seed_version', '1');
    logAudit(db, { entity: 'seed', entity_id: 'v1', action: 'seed', after: { tracks: L.tracks.length, ladders: L.ladders.length, specialties: S.specialties.length } });
  });
  return { seeded: true };
}

module.exports = { seedIfEmpty, loadImportRules };
