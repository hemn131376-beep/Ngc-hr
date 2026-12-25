'use strict';
const { normalizeArabic } = require('./arabic');

// "ر." = رئيس ، "م." = معاون  (تُكرَّر لأن "م.ر.مبرمجين" = معاون رئيس مبرمجين)
function expandTitle(raw, abbreviations = { 'ر': 'رئيس', 'م': 'معاون' }) {
  let s = normalizeArabic(raw);
  const keys = Object.keys(abbreviations).join('');
  const re = new RegExp(`(^|\\s)([${keys}])\\.\\s*`);
  for (let i = 0; i < 10; i++) {
    const next = s.replace(re, (_, pre, c) => `${pre}${abbreviations[c]} `);
    if (next === s) break;
    s = next;
  }
  return s.replace(/\s+/g, ' ').trim();
}

// مفرد/جمع الاختصاص داخل نمط العنوان
function resolvePattern(pattern, specialty) {
  const p = String(pattern ?? '');
  const needsX = p.includes('{X}'), needsP = p.includes('{P}');
  if (needsX && !(specialty && specialty.singular)) return null;
  if (needsP && !(specialty && specialty.plural)) return null;
  return p.replace(/\{X\}/g, specialty?.singular ?? '').replace(/\{P\}/g, specialty?.plural ?? '').replace(/\s+/g, ' ').trim();
}

const hasPlaceholder = p => /\{[XP]\}/.test(String(p ?? ''));

// يبني فهرس العناوين الممكنة: كل عنصر = مرشح لتصنيف موظف.
// ladders: [{id, track_id, active, rows:[{grade,title,status,active}]}]
// specialties: [{id, track_id, ladder_id, singular, plural, active}]
function buildTitleIndex(ladders, specialties) {
  const entries = [];
  for (const l of ladders) {
    if (!l.active) continue;
    for (const r of l.rows) {
      if (!r.active || !String(r.title ?? '').trim()) continue;
      const base = { ladder_id: l.id, track_id: l.track_id, grade: r.grade, rowStatus: r.status };
      if (!hasPlaceholder(r.title)) {
        // إن كان السلم مخصصاً لاختصاص واحد فقط فالاختصاص معروف، وإلا يبقى فارغاً ويختاره المستخدم
        const users = specialties.filter(sp => sp.active && sp.ladder_id === l.id);
        entries.push({ ...base, specialty_id: users.length === 1 ? users[0].id : null, title: r.title, key: normalizeArabic(r.title) });
      } else {
        for (const sp of specialties) {
          if (!sp.active || sp.ladder_id !== l.id) continue;
          const t = resolvePattern(r.title, sp);
          if (t) entries.push({ ...base, specialty_id: sp.id, title: t, key: normalizeArabic(t) });
        }
      }
    }
  }
  return entries;
}

function dedupeEntries(list) {
  const seen = new Set();
  return list.filter(e => { const k = `${e.ladder_id}|${e.specialty_id}|${e.grade}`; if (seen.has(k)) return false; seen.add(k); return true; });
}

function exactMatches(index, key) { return dedupeEntries(index.filter(e => e.key === key)); }
function prefixMatches(index, key) {
  return dedupeEntries(index.filter(e => e.key !== key && (e.key.startsWith(key + ' '))));
}

// يصنّف عنواناً مستورداً:
//  matched   : تطابق وحيد وغير مدرج بقائمة الغامض
//  ambiguous : عدة مرشحين أو عنوان مُدرج غامضاً أو هو بداية عناوين أطول
//  unmatched : لا شيء
function matchTitle(index, rawTitle, rules = {}) {
  const abbreviations = rules.abbreviations;
  const ambiguousSet = new Set((rules.ambiguous_titles || []).map(normalizeArabic));
  const suffixes = rules.employment_suffixes || {};
  const expanded = expandTitle(rawTitle, abbreviations);
  if (!expanded) return { kind: 'unmatched', expanded, candidates: [], employmentHint: null };

  const attempt = (key) => {
    const ex = exactMatches(index, key);
    if (ex.length === 1 && !ambiguousSet.has(key)) return { kind: 'matched', candidates: ex };
    if (ex.length > 0) return { kind: 'ambiguous', candidates: dedupeEntries([...ex, ...prefixMatches(index, key)]) };
    const pre = prefixMatches(index, key);
    if (pre.length) return { kind: 'ambiguous', candidates: pre };
    return null;
  };

  let res = attempt(expanded);
  let employmentHint = null;
  if (!res) {
    const tokens = expanded.split(' ');
    const last = tokens[tokens.length - 1];
    const hint = suffixes[last] || suffixes[normalizeArabic(last)];
    if (hint && tokens.length > 1) {
      const stripped = tokens.slice(0, -1).join(' ');
      res = attempt(stripped);
      if (res) employmentHint = hint;
    }
  }
  if (!res) return { kind: 'unmatched', expanded, candidates: [], employmentHint: null };
  return { ...res, expanded, employmentHint };
}

module.exports = { expandTitle, resolvePattern, hasPlaceholder, buildTitleIndex, matchTitle };
