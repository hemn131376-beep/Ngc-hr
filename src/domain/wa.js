'use strict';
// واتساب نصف آلي: رقم دولي لرابط wa.me + نصوص القوالب. البرنامج لا يرسل بنفسه؛ يفتح المحادثة والمستخدم يضغط «إرسال».
const IRAQ = '964';
const SIGN = 'شعبة المراقبة الالكترونية';
const LEAVE_AR = { annual: 'اعتيادية', sick: 'مرضية', dispatch: 'إفادة', course: 'دورة خارج الشركة' };

function waNumber(phone) {
  if (!phone) return null;
  let d = String(phone).replace(/[^\d+]/g, '');
  if (d.startsWith('+')) d = d.slice(1);
  else if (d.startsWith('00')) d = d.slice(2);
  else if (d.startsWith('0')) d = IRAQ + d.slice(1);
  else if (d.length === 10 && d.startsWith('7')) d = IRAQ + d;
  if (d.startsWith(IRAQ) && d.length !== 13) return null; // جوال عراقي ناقص أو زائد: لا يُفتح على رقم خطأ
  return /^\d{8,15}$/.test(d) ? d : null;
}
// الاسم الثلاثي مع إبقاء الأسماء المركبة كاملة: عبد الرحمن، أبو بكر، نور الدين
const HEADS = new Set(['عبد', 'ابو', 'أبو', 'ام', 'أم', 'بن', 'ابن', 'آل']), TAILS = new Set(['الدين', 'الله', 'الاسلام', 'الإسلام']);
function name3(full) {
  const parts = [];
  let joined = false;
  for (const w of String(full || '').trim().split(/\s+/).filter(Boolean)) {
    if (parts.length && (joined || TAILS.has(w))) parts[parts.length - 1] += ' ' + w; else parts.push(w);
    joined = HEADS.has(w);
  }
  return parts.slice(0, 3).join(' ');
}
const dmy = iso => `${iso.slice(8)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const when = (a, b) => (!b || a === b ? `في تاريخ ${dmy(a)}` : `في الفترة من ${dmy(a)} إلى ${dmy(b)}`);

// needs: ما يلزم وجوده في السياق ليكون القالب متاحاً؛ text يبني الرسالة
const TEMPLATES = [
  { id: 'course', title: 'تنبيه دورة', needs: c => c.course, miss: 'لا توجد دورة قادمة لهذا الموظف في البرنامج',
    text: c => (c.course.inHouse
      ? `مرحباً ${c.name}، عندك دورة حضورية (${c.course.name}) ${when(c.course.from_date, c.course.to_date)}${c.course.place ? ` في ${c.course.place}` : ''}.\n${SIGN}`
      : `مرحباً ${c.name}،\nعندك دورة ${when(c.course.from_date, c.course.to_date)}.\n${SIGN}`) },
  { id: 'promotion', title: 'تنبيه ترقية', needs: c => c.promotion && c.promotion.due, miss: 'لا يوجد موعد ترقية محسوب لهذا الموظف (بيانات ناقصة أو مستثنى)',
    text: c => `مرحباً ${c.name}،\nموعد استحقاق ترقيتك ${when(c.promotion.due)}.\n${SIGN}` },
  { id: 'leave', title: 'تأكيد إجازة', needs: c => c.leave, miss: 'لا توجد إجازة حالية أو قادمة لهذا الموظف',
    text: c => `مرحباً ${c.name}،\nتم تسجيل إجازتك (${LEAVE_AR[c.leave.type] || ''}) ${when(c.leave.from_date, c.leave.to_date)}.\n${SIGN}` },
  { id: 'free', title: 'رسالة حرة', needs: () => true, miss: '', text: c => `مرحباً ${c.name}،\n` }
];
const byId = id => TEMPLATES.find(t => t.id === id);
module.exports = { waNumber, name3, TEMPLATES, byId };
