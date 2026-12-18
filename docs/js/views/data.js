// إكسيل وتقارير: استيراد الأفراد والمواقع والجدول من ملف إكسيل، وتقرير الشهر
import { esc, isoDate, h12 } from '../ui.js?v=6';
import { icon } from '../icons.js?v=6';
import { EDUCATION, MILITARY, eduLabel, milLabel } from '../domain/eligibility.js?v=6';
import { normalizePhone } from './guards.js?v=6';

export const title = 'إكسيل وتقارير';

let XLSX = null;
async function xlsx() {
  if (XLSX) return XLSX;
  await new Promise((ok, bad) => {
    const s = document.createElement('script');
    s.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
    s.onload = ok; s.onerror = () => bad(new Error('مش قادر يحمّل مكتبة الإكسيل. اتأكد من النت.'));
    document.head.appendChild(s);
  });
  XLSX = window.XLSX;
  return XLSX;
}

const DAY_NAMES = ['الأحد', 'الاتنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة', 'السبت'];
const DAY_KEYS = [['ح', 'احد', 'الاحد'], ['ن', 'اثنين', 'اتنين', 'الاثنين', 'الاتنين'], ['ث', 'ثلاثاء', 'تلات', 'الثلاثاء', 'التلات'],
  ['ر', 'اربعاء', 'اربع', 'الاربعاء', 'الاربع'], ['خ', 'خميس', 'الخميس'], ['ج', 'جمعة', 'جمعه', 'الجمعة', 'الجمعه'], ['س', 'سبت', 'السبت']];

const SHEETS = {
  guards: { name: 'الأفراد', cols: ['الاسم', 'الموبايل', 'القناة', 'الدور', 'بديل راحات', 'المؤهل', 'التجنيد', 'سنة الميلاد', 'الفيش سليم', 'تاريخ الفيش', 'مؤهلات إضافية'],
    sample: ['محمد أحمد', '01012345678', 'واتساب', 'فرد', 'لا', 'دبلوم / متوسط', 'أدّى الخدمة', 1994, 'نعم', '2026-11-01', 'خبرة بنوك'] },
  sites: { name: 'المواقع', cols: ['الاسم', 'العميل', 'العنوان', 'تليفون أرضي', 'فيه مشرف', 'محتاج تصريح', 'أقل مؤهل', 'لازم مخلّص جيش', 'أقل سن', 'أكبر سن', 'لازم فيش', 'حساس', 'تعليمات الدخول'],
    sample: ['بنك المثال - فرع النرجس', 'بنك المثال', 'شارع النرجس', '0225000000', 'لا', 'نعم', 'دبلوم / متوسط', 'نعم', 23, 45, 'نعم', 'نعم', 'اطلب مسؤول الأمن'] },
  rota: { name: 'الجدول', cols: ['الموقع', 'الفرد (اسم أو موبايل)', 'من', 'لـ', 'الأيام'],
    sample: ['بنك المثال - فرع النرجس', '01012345678', '08:00', '16:00', 'ح ن ث ر خ'] },
};

const norm = (v) => String(v ?? '').trim().replace(/[\u064B-\u0652]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه');
const yes = (v) => /^(نعم|ايوه|اه|yes|y|true|1|✓|صح)$/i.test(norm(v));
const pickOpt = (list, v) => {
  const n = norm(v); if (!n) return null;
  return list.find((o) => norm(o.l) === n || o.v === n || norm(o.l).includes(n) || n.includes(norm(o.l).split(' ')[0]))?.v || null;
};
function toDate(v) {
  if (!v) return null;
  if (v instanceof Date) return isoDate(v);
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/); if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/); if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return null;
}
function toTime(v) {
  if (v instanceof Date) return `${String(v.getHours()).padStart(2, '0')}:${String(v.getMinutes()).padStart(2, '0')}`;
  if (typeof v === 'number' && v < 1) { const m = Math.round(v * 1440); return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; }
  const m = String(v ?? '').match(/(\d{1,2})(?::(\d{2}))?/);
  return m ? `${m[1].padStart(2, '0')}:${m[2] || '00'}` : null;
}
function toDays(v) {
  const s = norm(v);
  if (!s || /كل/.test(s)) return [0, 1, 2, 3, 4, 5, 6];
  const out = new Set();
  s.split(/[\s،,-]+/).filter(Boolean).forEach((w) => { const i = DAY_KEYS.findIndex((ks) => ks.map(norm).includes(w)); if (i >= 0) out.add(i); });
  return [...out].sort();
}

// ===== قراءة الملف =====
function parseBook(ctx, wb, X) {
  const res = { guards: [], sites: [], rota: [], errors: [] };
  const sheet = (key) => {
    const ws = wb.Sheets[SHEETS[key].name] || null;
    return ws ? X.utils.sheet_to_json(ws, { defval: '', raw: true }) : [];
  };
  const byPhone = new Map(ctx.data.guards.map((g) => [g.phone, g]));
  const siteByName = new Map(ctx.data.sites.map((s) => [norm(s.name), s]));
  sheet('guards').forEach((r, i) => {
    const line = `الأفراد سطر ${i + 2}`;
    const name = String(r['الاسم'] || '').trim(); if (!name) return;
    const phone = normalizePhone(r['الموبايل']);
    if (!/^20\d{10}$/.test(phone)) { res.errors.push(`${line}: رقم «${r['الموبايل']}» مش مظبوط`); return; }
    const g = {
      name, phone, channel: /رن|sms|رسال/i.test(norm(r['القناة'])) ? 'ring' : 'whatsapp',
      role: /مشرف/.test(r['الدور']) ? 'supervisor' : 'guard', is_floater: yes(r['بديل راحات']),
      education: pickOpt(EDUCATION, r['المؤهل']) || 'diploma', military: pickOpt(MILITARY, r['التجنيد']) || 'done',
      birth_year: Number(r['سنة الميلاد']) || null, record_clean: r['الفيش سليم'] === '' ? true : yes(r['الفيش سليم']),
      record_date: toDate(r['تاريخ الفيش']),
      qualifications: String(r['مؤهلات إضافية'] || '').split(/[،,]/).map((x) => x.trim()).filter(Boolean),
    };
    const ex = byPhone.get(phone); if (ex) g.id = ex.id;
    res.guards.push(g);
  });
  sheet('sites').forEach((r, i) => {
    const name = String(r['الاسم'] || '').trim(); if (!name) return;
    const s = {
      name, client: String(r['العميل'] || ''), address: String(r['العنوان'] || ''),
      landline: r['تليفون أرضي'] ? normalizePhone(r['تليفون أرضي']) : null, supervised: yes(r['فيه مشرف']),
      permit_required: yes(r['محتاج تصريح']), min_education: pickOpt(EDUCATION, r['أقل مؤهل']),
      military_required: yes(r['لازم مخلّص جيش']), min_age: Number(r['أقل سن']) || null, max_age: Number(r['أكبر سن']) || null,
      record_required: yes(r['لازم فيش']), sensitive: yes(r['حساس']), entry_instructions: String(r['تعليمات الدخول'] || ''),
    };
    if (s.min_education === 'none') s.min_education = null;
    if (s.min_age && s.max_age && s.min_age > s.max_age) { res.errors.push(`المواقع سطر ${i + 2}: أقل سن أكبر من أكبر سن`); return; }
    const ex = siteByName.get(norm(name)); if (ex) s.id = ex.id;
    res.sites.push(s);
  });
  res.rotaRaw = sheet('rota').map((r, i) => ({ r, line: i + 2 })).filter((x) => String(x.r['الموقع'] || '').trim());
  return res;
}

// بعد ما الأفراد والمواقع يتحفظوا: نربط الجدول بيهم
function resolveRota(ctx, raw, errors) {
  const siteByName = new Map(ctx.data.sites.map((s) => [norm(s.name), s]));
  const out = [];
  for (const { r, line } of raw) {
    const s = siteByName.get(norm(r['الموقع']));
    const who = String(r['الفرد (اسم أو موبايل)'] || '').trim();
    const phone = normalizePhone(who);
    const g = ctx.data.guards.find((x) => x.phone === phone) || ctx.data.guards.filter((x) => norm(x.name) === norm(who)).at(0);
    const start = toTime(r['من']), end = toTime(r['لـ']), weekdays = toDays(r['الأيام']);
    if (!s) { errors.push(`الجدول سطر ${line}: الموقع «${r['الموقع']}» مش موجود`); continue; }
    if (!g) { errors.push(`الجدول سطر ${line}: الفرد «${who}» مش موجود`); continue; }
    if (!start || !end || !weekdays.length) { errors.push(`الجدول سطر ${line}: الوقت أو الأيام مش مفهومة`); continue; }
    const ex = ctx.data.rota.find((x) => x.site_id === s.id && x.guard_id === g.id && x.start === start && x.end === end);
    out.push({ ...(ex ? { id: ex.id } : {}), site_id: s.id, guard_id: g.id, start, end, weekdays, active: true });
  }
  return out;
}

// ===== التقرير الشهري =====
async function monthlyReport(ctx, month) {
  const X = await xlsx();
  const { assignments, requests, adjustments = [] } = await ctx.api.monthData(month);
  const st = ctx.data.settings;
  const grace = (ctx.data.settings.grace_minutes || 15) * 60000;
  const T = (x) => new Date(x).getTime();
  const rows = ctx.data.guards.map((g) => {
    const mine = assignments.filter((a) => a.guard_id === g.id && a.status !== 'cancelled');
    const worked = mine.filter((a) => a.status === 'checked_in');
    const hours = worked.reduce((h, a) => h + (T(a.ends_at) - T(a.starts_at)) / 3600e3, 0);
    const leaveDays = new Set(mine.filter((a) => a.note === 'إجازة').map((a) => isoDate(a.starts_at))).size;
    const absentRows = mine.filter((a) => ['absent', 'replaced'].includes(a.status) && a.note !== 'إجازة');
    const absences = absentRows.length;
    const notified = absentRows.filter((a) => a.note === 'بلّغ إنه مش جاي').length;
    const lates = worked.filter((a) => a.checked_in_at && T(a.checked_in_at) > T(a.starts_at) + grace).length;
    const loans = requests.filter((r) => r.guard_id === g.id && r.kind === 'loan' && r.status === 'approved').reduce((s, r) => s + Number(r.amount || 0), 0);
    return {
      'الاسم': g.name, 'الموبايل': '0' + g.phone.slice(2), 'النوع': g.is_floater ? 'بديل راحات' : g.role === 'supervisor' ? 'مشرف' : 'فرد',
      'شيفتات': mine.filter((a) => a.note !== 'إجازة').length, 'حضر': worked.length, 'ساعات': Math.round(hours * 10) / 10,
      'بدل حد': worked.filter((a) => a.replaces_assignment_id).length, 'غياب': absences, 'تأخير': lates,
      'أيام إجازة': leaveDays, 'سلف متوافق عليها (ج)': loans,
      'خصم تلقائي (ج)': -((absences - notified) * (st.deduct_absent || 0) + notified * (st.deduct_absent_notified || 0) + lates * (st.deduct_late || 0)),
      'خصومات ومكافآت يدوية (ج)': adjustments.filter((x) => x.guard_id === g.id).reduce((t, x) => t + Number(x.amount || 0), 0),
    };
  }).map((r) => ({ ...r, 'صافي الخصم والمكافأة (ج)': r['خصم تلقائي (ج)'] + r['خصومات ومكافآت يدوية (ج)'] }))
    .filter((r) => r['شيفتات'] || r['أيام إجازة'] || r['سلف متوافق عليها (ج)'] || r['خصومات ومكافآت يدوية (ج)']);
  const adjRows = adjustments.map((x) => ({ 'اليوم': x.day, 'الفرد': ctx.idx.guard.get(x.guard_id)?.name || '', 'المبلغ': Number(x.amount), 'السبب': x.reason || '' }));
  const STATUS_AR = { scheduled: 'مجدول', checked_in: 'حاضر', late: 'متأخر', absent: 'غائب', needs_manager: 'محتاج مدير', replaced: 'اتبدّل', cancelled: 'ملغي' };
  const hm = (t) => (t ? h12(new Date(t).getHours(), new Date(t).getMinutes()) : '');
  const shifts = assignments.map((a) => ({
    'اليوم': isoDate(a.starts_at), 'الموقع': ctx.idx.site.get(a.site_id)?.name || '', 'الفرد': ctx.idx.guard.get(a.guard_id)?.name || '',
    'من': hm(a.starts_at), 'لـ': hm(a.ends_at), 'الحالة': STATUS_AR[a.status] || a.status, 'وقت التمام': hm(a.checked_in_at),
    'بديل؟': a.replaces_assignment_id ? 'نعم' : '', 'ملاحظة': a.note || '',
  }));
  const KIND = { loan: 'سلفة', leave: 'إجازة', salary: 'سؤال مرتب', other: 'طلب' };
  const ST = { pending: 'مستني', approved: 'اتوافق', rejected: 'اترفض', answered: 'اترد', awaiting_info: 'مستني الفرد' };
  const reqs = requests.map((r) => ({
    'التاريخ': isoDate(r.created_at), 'الفرد': ctx.idx.guard.get(r.guard_id)?.name || '', 'النوع': KIND[r.kind] || r.kind,
    'المبلغ': r.amount ?? '', 'من': r.from_date || '', 'لـ': r.to_date || '', 'الحالة': ST[r.status] || r.status, 'رسالته': r.text || '', 'الرد': r.decision_note || '',
  }));
  const wb = X.utils.book_new();
  const add = (data, name, cols) => {
    const ws = X.utils.json_to_sheet(data.length ? data : [{}], cols ? { header: cols } : undefined);
    ws['!cols'] = Object.keys(data[0] || {}).map((k) => ({ wch: Math.max(10, k.length + 4, ...data.slice(0, 50).map((r) => String(r[k] ?? '').length + 2)) }));
    ws['!views'] = [{ rightToLeft: true }];
    X.utils.book_append_sheet(wb, ws, name);
  };
  add(rows, 'ملخص الأفراد'); add(shifts, 'الشيفتات'); add(reqs, 'الطلبات'); add(adjRows, 'خصومات ومكافآت');
  wb.Workbook = { Views: [{ RTL: true }] };
  X.writeFile(wb, `تقرير-${month}.xlsx`);
  return rows.length;
}

// ===== الشاشة =====
export function render(ctx) {
  const imp = ctx.state.imp;
  const month = ctx.state.month || isoDate(ctx.now()).slice(0, 7);
  return `
    <div class="grid">
      <div class="card">
        <h3>${icon('sheet')} استيراد من إكسيل</h3>
        <p class="muted small">نزّل القالب، املاه (3 شيتات: الأفراد، المواقع، الجدول)، وارفعه. الفرد اللي رقمه موجود بيتحدّث، والموقع اللي اسمه موجود بيتحدّث، والباقي بيتضاف.</p>
        <div class="row">
          <button class="btn" data-act="template">${icon('sheet')} نزّل القالب</button>
          <label class="btn primary">ارفع ملف<input type="file" accept=".xlsx,.xls,.csv" data-change="file" hidden></label>
        </div>
        ${imp ? `<div style="margin-top:12px">
          <div><b>${esc(imp.fileName)}</b></div>
          <div class="row" style="margin:6px 0"><span class="tag">أفراد: ${imp.guards.length} (جديد ${imp.guards.filter((g) => !g.id).length})</span>
            <span class="tag">مواقع: ${imp.sites.length} (جديد ${imp.sites.filter((s) => !s.id).length})</span>
            <span class="tag">سطور جدول: ${imp.rotaRaw.length}</span></div>
          ${imp.errors.length ? `<div class="banner warn"><span>${imp.errors.slice(0, 8).map(esc).join('<br>')}${imp.errors.length > 8 ? `<br>و${imp.errors.length - 8} غلطات تانية` : ''}</span></div>` : ''}
          ${imp.done ? `<div class="pill st-ok">${esc(imp.done)}</div>` : `<div class="row" style="margin-top:8px">
            <button class="btn ok" data-act="applyImport">${icon('check')} استورد</button><button class="btn ghost" data-act="clearImport">إلغاء</button></div>`}
        </div>` : ''}
      </div>
      <div class="card">
        <h3>${icon('report')} تقرير الشهر</h3>
        <p class="muted small">ملف إكسيل فيه لكل فرد: الشيفتات والساعات والغياب والتأخير وأيام الإجازة والسلف، والخصومات التلقائية واليدوية والصافي. جاهز للمرتبات.</p>
        <div class="row"><input type="month" value="${month}" data-change="month">
          <button class="btn primary" data-act="report">${icon('sheet')} نزّل التقرير</button></div>
      </div>
    </div>
    <div class="card"><h3>القيم المقبولة في القالب</h3>
      <dl class="kv">
        <dt>القناة</dt><dd>واتساب، أو رنّة (لأي حد من غير سمارت فون)</dd>
        <dt>المؤهل</dt><dd>${EDUCATION.map((e) => e.l).join('، ')}</dd>
        <dt>التجنيد</dt><dd>${MILITARY.map((e) => e.l).join('، ')} (المعفي زي اللي أدّى الخدمة)</dd>
        <dt>نعم / لا</dt><dd>نعم، أيوه، 1 = نعم. أي حاجة تانية = لا</dd>
        <dt>الأيام</dt><dd>«كل يوم» أو حروف/أسماء الأيام: ح ن ث ر خ ج س</dd>
        <dt>التواريخ</dt><dd>2026-11-01 أو 01/11/2026</dd>
      </dl></div>`;
}

export const changes = {
  month: (ctx, el) => { ctx.state.month = el.value; },
  file: async (ctx, el) => {
    const f = el.files?.[0]; if (!f) return;
    const X = await xlsx();
    const wb = X.read(await f.arrayBuffer(), { cellDates: true });
    const res = parseBook(ctx, wb, X);
    if (!res.guards.length && !res.sites.length && !res.rotaRaw.length) res.errors.unshift('مالقيتش شيتات بالأسماء: الأفراد، المواقع، الجدول. استخدم القالب.');
    ctx.state.imp = { ...res, fileName: f.name };
  },
};

export const actions = {
  template: async () => {
    const X = await xlsx();
    const wb = X.utils.book_new();
    Object.values(SHEETS).forEach((sh) => {
      const ws = X.utils.aoa_to_sheet([sh.cols, sh.sample]);
      ws['!cols'] = sh.cols.map((c) => ({ wch: Math.max(14, c.length + 6) }));
      ws['!views'] = [{ rightToLeft: true }];
      X.utils.book_append_sheet(wb, ws, sh.name);
    });
    wb.Workbook = { Views: [{ RTL: true }] };
    X.writeFile(wb, 'قالب-الاستيراد.xlsx');
    return 'القالب نزل. امسح سطر المثال قبل ما تملاه.';
  },
  clearImport: async (ctx) => { ctx.state.imp = null; },
  applyImport: async (ctx) => {
    const imp = ctx.state.imp;
    await ctx.api.importRows('guards', imp.guards);
    await ctx.api.importRows('sites', imp.sites);
    await ctx.refresh({ force: true });
    const rota = resolveRota(ctx, imp.rotaRaw, imp.errors);
    await ctx.api.importRows('rota', rota);
    imp.done = `اتستورد: ${imp.guards.length} فرد، ${imp.sites.length} موقع، ${rota.length} سطر جدول`;
    return imp.done;
  },
  report: async (ctx) => {
    const n = await monthlyReport(ctx, ctx.state.month || isoDate(ctx.now()).slice(0, 7));
    return n ? `التقرير نزل (${n} فرد)` : 'التقرير نزل، بس مفيش شيفتات في الشهر ده';
  },
};

export { eduLabel, milLabel, DAY_NAMES };
