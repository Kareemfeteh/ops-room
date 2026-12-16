// فهم رسايل الأفراد بالعامية المصري (من غير AI): بيطلّع نوع الرسالة والمبلغ والتواريخ.
// نفس الملف بيتنسخ في supabase/functions/_shared/parser.js عشان السيرفر واللوحة يفهموا بنفس الطريقة.
// الرسالة اللي مايفهمهاش بتروح لمدير المنطقة ("unknown").

const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';

export function normalize(text) {
  return String(text || '')
    .replace(/[ً-ْـ]/g, '')          // تشكيل وتطويل
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)))
    .replace(/[،,]/g, ' ')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

const has = (t, words) => words.some((w) => t.includes(w));
const word = (t, words) => words.some((w) => new RegExp(`(^|\\s)${w}($|\\s|[!.؟?])`).test(t));

const EMERGENCY = ['حرامي', 'حراميه', 'سرقه', 'بيسرق', 'اتسرق', 'حادثه', 'اسعاف', 'حريق', 'نار', 'مطافي', 'اقتحام',
  'ضرب نار', 'مصاب', 'اتصاب', 'اتعور', 'نجده', 'بوليس', 'شرطه', 'خناقه', 'هجوم', 'الحقوني', 'الحقني', 'طوارئ'];
const SICK = ['تعبان', 'عيان', 'مريض', 'مش جاي', 'مش هاجي', 'مش هقدر اجي', 'مش هعرف اجي', 'مش هينفع اجي',
  'مقدرش اجي', 'مش هقدر انزل', 'مش هعرف انزل', 'عندي ظرف', 'ظروف', 'حالة وفاه', 'متوفي', 'في المستشفي'];
const LATE = ['هتاخر', 'هتأخر', 'متاخر', 'اتاخرت', 'في الطريق', 'في السكه', 'علي وصول', 'قربت', 'جاي حالا'];
const CHECKIN = ['وصلت', 'وصلنا', 'استلمت', 'استلمنا', 'في الموقع', 'في البنك', 'في الشركه', 'انا هنا', 'متواجد', 'موجود'];
const CHECKIN_WORDS = ['تمام', 'تمم', 'حاضر', 'التمام'];
const ACCEPT = ['موافق', 'ماشي', 'اوك', 'ok', 'okay', 'اه', 'ايوه', 'ايوا', 'اكيد', 'جاي', 'هاجي', 'تحت امرك', 'ولا يهمك'];
const DECLINE = ['لا', 'لأ', 'لاء', 'مش فاضي', 'مش هقدر', 'معلش', 'مش هينفع', 'مقدرش', 'مش فاضي النهارده', 'مش قادر'];

const NUMBER_WORDS = {
  'مية': 100, 'ميه': 100, 'ميتين': 200, 'تلتميه': 300, 'تلاتميه': 300, 'ربعميه': 400, 'خمسميه': 500,
  'ستميه': 600, 'سبعميه': 700, 'تمنميه': 800, 'تسعميه': 900, 'الف': 1000, 'الفين': 2000,
};

export function parseAmount(t) {
  const thousand = t.match(/(\d+(?:\.\d+)?)\s*(الاف|الف|k)/);
  if (thousand) return Math.round(parseFloat(thousand[1]) * 1000);
  const plain = t.match(/(\d{2,6})/);
  if (plain) return parseInt(plain[1], 10);
  for (const [w, v] of Object.entries(NUMBER_WORDS)) {
    if (new RegExp(`(^|\\s)${w}($|\\s)`).test(t)) return v;
  }
  return null;
}

function iso(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function dayToDate(day, month, now) {
  const d = new Date(now.getFullYear(), month != null ? month - 1 : now.getMonth(), day);
  if (month == null && day < now.getDate()) d.setMonth(d.getMonth() + 1);   // يوم فات = الشهر الجاي
  if (month != null && d < new Date(now.getFullYear(), now.getMonth(), now.getDate())) d.setFullYear(d.getFullYear() + 1);
  return d;
}

export function parseDates(t, now = new Date()) {
  const full = [...t.matchAll(/(\d{1,2})\s*[\/.]\s*(\d{1,2})(?:\/\d{2,4})?/g)]
    .map((m) => dayToDate(+m[1], +m[2], now));
  if (full.length) return { from: iso(full[0]), to: iso(full[full.length - 1]) };

  const range = t.match(/من\s*(?:يوم\s*)?(\d{1,2})\s*(?:ل|لـ|الي|لحد|-)\s*(?:يوم\s*)?(\d{1,2})/);
  if (range) return { from: iso(dayToDate(+range[1], null, now)), to: iso(dayToDate(+range[2], null, now)) };

  const single = t.match(/يوم\s*(\d{1,2})/);
  if (single) { const d = iso(dayToDate(+single[1], null, now)); return { from: d, to: d }; }

  if (has(t, ['بكره', 'بكرا'])) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const days = t.match(/(\d{1,2})\s*(?:ايام|يوم)/);
    const n = days ? +days[1] : t.includes('يومين') ? 2 : t.includes('تلات ايام') ? 3 : 1;
    const end = new Date(d); end.setDate(end.getDate() + n - 1);
    return { from: iso(d), to: iso(end) };
  }
  if (has(t, ['النهارده', 'انهارده', 'النهاردة'])) { const d = iso(now); return { from: d, to: d }; }
  return null;
}

function parseMinutes(t) {
  if (t.includes('نص ساعه')) return 30;
  if (t.includes('ربع ساعه')) return 15;
  if (t.includes('ساعه الا ربع')) return 45;
  const m = t.match(/(\d{1,3})\s*(دقيقه|دقايق|د\b)/);
  if (m) return +m[1];
  if (t.includes('ساعه')) return 60;
  return null;
}

// النتيجة: { intent, amount?, from?, to?, minutes? }
// intent واحد من: emergency, sick, late, loan, leave, salary, checkin, accept, decline, unknown
export function parseMessage(text, now = new Date()) {
  const t = normalize(text);
  if (!t) return { intent: 'unknown' };

  if (has(t, EMERGENCY)) return { intent: 'emergency' };

  if (has(t, ['سلف'])) {
    const amount = parseAmount(t);
    return amount ? { intent: 'loan', amount } : { intent: 'loan' };
  }
  if (has(t, ['اجاز', 'اجازه', 'اذن'])) {
    const dates = parseDates(t, now);
    return dates ? { intent: 'leave', ...dates } : { intent: 'leave' };
  }
  if (has(t, ['مرتب', 'القبض', 'قبض', 'الماهيه', 'فلوس الشهر', 'الرواتب'])) return { intent: 'salary' };
  if (has(t, SICK)) return { intent: 'sick' };
  if (has(t, LATE)) { const minutes = parseMinutes(t); return minutes ? { intent: 'late', minutes } : { intent: 'late' }; }
  if (has(t, CHECKIN) || word(t, CHECKIN_WORDS)) return { intent: 'checkin' };
  if (word(t, DECLINE) || has(t, ['مش فاضي', 'مش هقدر', 'مش هينفع', 'مقدرش', 'مش قادر'])) return { intent: 'decline' };
  if (word(t, ACCEPT)) return { intent: 'accept' };

  // رد على سؤال (محتاج كام؟ / من إمتى لإمتى؟)
  const out = { intent: 'unknown' };
  const dates = parseDates(t, now);
  if (dates) Object.assign(out, dates);
  const amount = parseAmount(t);
  if (amount && !dates) out.amount = amount;
  return out;
}
