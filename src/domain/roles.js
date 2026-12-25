'use strict';
// الوحدات والمسؤوليات وترتيب القائمة الرسمية: مصدر واحد للواجهة والبيانات والمطبوعات
(() => {
  const SECTIONS = { cameras: 'وحدة الكاميرات', gate: 'وحدة البوابات الإلكترونية' };
  const ORDINAL = ['', 'الأولى', 'الثانية', 'الثالثة', 'الرابعة'];
  // ترتيب المفاتيح = ترتيب الظهور
  const ROLES = {
    head: 'مسؤول شعبة المراقبة الإلكترونية', camera_maint: 'مسؤول وحدة صيانة كاميرات المراقبة',
    gate_lead: 'مسؤول وحدة البوابات الإلكترونية', cameras_lead: 'مسؤول وحدة كاميرات المراقبة'
  };
  for (const [key, name] of [['gate', 'البوابات الإلكترونية'], ['cameras', 'كاميرات المراقبة']]) for (const w of [1, 2, 3, 4]) ROLES[`${key}_w${w}`] = `مسؤول الوجبة ${ORDINAL[w]} (${name})`;
  const KEYS = Object.keys(ROLES);
  // مسؤول وجبة ← { section, wajba }، وغيره null
  const wajbaRole = role => { const m = /^(gate|cameras)_w([1-4])$/.exec(role || ''); return m ? { section: m[1], wajba: Number(m[2]) } : null; };

  // الصباحيون (المسؤولون أولاً)، ثم البوابات وجبة 1–4، ثم الكاميرات وجبة 1–4، ثم من لا وحدة له. مسؤول الوجبة يسبق جماعته
  // r: { grp, section, wajba, responsibility, list_order, name }
  const place = r => {
    if (r.grp === 'morning') return [0, 0, r.responsibility ? KEYS.indexOf(r.responsibility) : 99];
    const lead = wajbaRole(r.responsibility);
    return [{ gate: 1, cameras: 2 }[r.section] || 3, r.wajba || 9, lead && lead.section === r.section && lead.wajba === r.wajba ? 0 : 1];
  };
  const compareStaff = byName => (a, b) => {
    const x = place(a), y = place(b);
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i];
    return (a.list_order ?? 1e9) - (b.list_order ?? 1e9) || byName(a.name, b.name);
  };
  // حسب الوجبات: مسؤول الشعبة أولاً أياً كانت مجموعته، ثم الصباحيون (المسؤولون أولاً)، ثم المناوبون وجبة 1–4 (البوابات قبل الكاميرات، والمسؤول قبل جماعته)
  const compareWajbas = byName => (a, b) => {
    const key = r => { const [part, w, lead] = place(r); return r.responsibility === 'head' ? [0, 0, 0] : r.grp === 'morning' ? [1, 0, lead] : [r.grp === 'shift' ? 2 : 3, w, part, lead]; };
    const x = key(a), y = key(b);
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - (y[i] ?? 0);
    return (a.list_order ?? 1e9) - (b.list_order ?? 1e9) || byName(a.name, b.name);
  };
  // للاستمارة حيث العمود ضيق
  const shortRole = role => { const l = wajbaRole(role); return l ? `مسؤول الوجبة ${ORDINAL[l.wajba]} (${l.section === 'gate' ? 'البوابات' : 'الكاميرات'})` : ROLES[role] || ''; };

  // فئات العناوين بترتيب الظهور، وداخل الفئة الأعلى عنواناً أولاً. تُعرف الفئة من نص العنوان لأن بعض الموظفين بلا سلم أو درجة
  const TITLE_GROUPS = [['engineer', 'المهندسون', /مهندس/], ['programmer', 'المبرمجون', /مبرمج/], ['technician', 'الفنيون', /فن[يى]|تقن[يى]|ملاحظ|مدير/], ['craft', 'الحرفيون', /حرف/], ['guard', 'الحراس', /حا?را?س/], ['other', 'عناوين أخرى', /^/]];
  const TITLE_NAMES = Object.fromEntries(TITLE_GROUPS.map(([k, name]) => [k, name]));
  const titleGroup = title => TITLE_GROUPS.find(g => g[2].test(title || ''))[0];
  function titleLevel(title) {
    const t = String(title || '').replace(/[أإآ]/g, 'ا').replace(/^\s*م\s*\.\s*/, 'معاون ').replace(/^(معاون )?\s*ر\s*\.\s*/, '$1رئيس '), aide = /^\s*معاون/.test(t);
    const base = /مدير/.test(t) ? (aide ? 5 : 6) : /رئيس/.test(t) ? (aide ? 3 : 4) : aide ? 0 : 1;
    return base + (/اقدم/.test(t) ? 0.5 : 0) + (/اول/.test(t) ? 0.25 : 0);
  }
  const GROUP_KEYS = TITLE_GROUPS.map(g => g[0]);
  // الفرز ثابت: المتساوون يبقون على ترتيب القائمة الرسمية
  const compareTitles = (a, b) => GROUP_KEYS.indexOf(titleGroup(a)) - GROUP_KEYS.indexOf(titleGroup(b)) || titleLevel(b) - titleLevel(a);

  const api = { TITLE_NAMES, titleGroup, titleLevel, compareTitles, shortRole, SECTIONS, ORDINAL, ROLES, wajbaRole, compareStaff, compareWajbas };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else globalThis.HRRoles = api;
})();
