// أدوات العرض المشتركة بين الشاشات
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const STATUS = {
  scheduled:     { label: 'مجدول',       cls: 'st-muted', rank: 1 },
  checked_in:    { label: 'حاضر',        cls: 'st-ok',    rank: 0 },
  late:          { label: 'متأخر',       cls: 'st-warn',  rank: 2 },
  absent:        { label: 'غائب',        cls: 'st-bad',   rank: 4 },
  needs_manager: { label: 'محتاج مدير',  cls: 'st-mgr',   rank: 3 },
  replaced:      { label: 'اتبدّل',      cls: 'st-muted', rank: 0 },
  cancelled:     { label: 'ملغي',        cls: 'st-muted', rank: 0 },
};
export const pill = (status) => {
  const s = STATUS[status] || { label: status, cls: 'st-muted' };
  return `<span class="pill ${s.cls}">${esc(s.label)}</span>`;
};

export const INBOX_KIND = {
  emergency:      { label: 'طوارئ',            cls: 'st-bad' },
  call_requested: { label: 'محتاج مكالمة',     cls: 'st-mgr' },
  no_candidate:   { label: 'مفيش بديل',        cls: 'st-bad' },
  escalation:     { label: 'تصعيد',            cls: 'st-bad' },
  unclear:        { label: 'محتاجة رد',        cls: 'st-warn' },
  notify_client:  { label: 'بلّغ العميل',      cls: 'st-info' },
  info:           { label: 'معلومة',           cls: 'st-muted' },
  surprise:       { label: 'تمام مفاجئ',       cls: 'st-mgr' },
  device:         { label: 'موبايل التمام',    cls: 'st-bad' },
};

export const REQ_KIND = { loan: 'سلفة', leave: 'إجازة', salary: 'سؤال المرتب', other: 'طلب' };
export const REQ_STATUS = {
  awaiting_info: { label: 'مستني رد الفرد', cls: 'st-muted' },
  pending:       { label: 'مستني قرارك',   cls: 'st-warn' },
  approved:      { label: 'اتوافق',        cls: 'st-ok' },
  rejected:      { label: 'اترفض',         cls: 'st-bad' },
  answered:      { label: 'اترد',          cls: 'st-ok' },
};
export const OFFER_STATUS = {
  pending:    { label: 'مستني رده', cls: 'st-warn' },
  accepted:   { label: 'وافق',      cls: 'st-ok' },
  declined:   { label: 'رفض',       cls: 'st-bad' },
  timeout:    { label: 'مارد',      cls: 'st-muted' },
  superseded: { label: 'اتلغى',     cls: 'st-muted' },
};
export const REPL_STATUS = {
  open:      { label: 'بيدوّر على بديل', cls: 'st-warn' },
  filled:    { label: 'اتغطّى',          cls: 'st-ok' },
  escalated: { label: 'محتاج تدخلك',     cls: 'st-bad' },
  cancelled: { label: 'اتلغى',           cls: 'st-muted' },
};
export const badge = (map, key) => {
  const s = map[key] || { label: key, cls: 'st-muted' };
  return `<span class="pill ${s.cls}">${esc(s.label)}</span>`;
};

const pad = (n) => String(n).padStart(2, '0');
// الوقت بنظام 12 ساعة (ص / م)
export const h12 = (h, m = 0) => `${((h + 11) % 12) + 1}:${pad(m)} ${h < 12 ? 'ص' : 'م'}`;
export const hm = (t) => { if (!t) return ''; const d = new Date(t); return h12(d.getHours(), d.getMinutes()); };
// "HH:MM" (زي ما متخزنة في الجدول) → 12 ساعة
export const t12 = (s) => { if (!s) return ''; const [h, m] = String(s).split(':').map(Number); return h12(h % 24, m || 0); };
// كل وقت معزول لوحده عشان الاتجاه (يمين لشمال) مايلخبطش «ص» و«م»
export const span = (a, b) => `<span class="tr"><bdi>${hm(a)}</bdi> ← <bdi>${hm(b)}</bdi></span>`;
export const tspan = (a, b) => `<span class="tr"><bdi>${t12(a)}</bdi> ← <bdi>${t12(b)}</bdi></span>`;
export function inMins(ms) { const m = Math.round(ms / 60000); if (m < 60) return `${m} د`; const h = Math.floor(m / 60), r = m % 60; return r ? `${h} س ${r} د` : `${h} س`; }
export const dm = (t) => { if (!t) return ''; const d = new Date(t); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`; };
export const isoDate = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const sameDay = (a, b) => isoDate(a) === isoDate(b);
export function ago(t, now) {
  const m = Math.round((now - new Date(t).getTime()) / 60000);
  if (m < 1) return 'دلوقتي';
  if (m < 60) return `من ${m} د`;
  const h = Math.floor(m / 60);
  if (h < 24) return `من ${h} س`;
  return dm(t);
}
export function mins(ms) { const m = Math.round(ms / 60000); return m <= 0 ? 'خلص' : `${m} د`; }
export const money = (n) => (n == null ? '—' : Number(n).toLocaleString('en-US') + ' ج');
export const tel = (phone) => (phone ? `<a href="tel:+${esc(phone)}">${esc(localPhone(phone))}</a>` : '');
export const localPhone = (p) => (p && p.startsWith('20') ? '0' + p.slice(2) : p || '');
// القناة = النظام بيبعتله على إيه. التمام بيتقبل من الكل بأي طريقة (رسالة واتساب، SMS، رنّة).
export const channelLabel = (c) => (c === 'ring' ? 'موبايل عادي' : 'واتساب');

export function opts(list, selected, labelKey = 'name', valueKey = 'id', empty) {
  const head = empty != null ? `<option value="">${esc(empty)}</option>` : '';
  return head + list.map((x) => `<option value="${esc(x[valueKey])}" ${String(x[valueKey]) === String(selected ?? '') ? 'selected' : ''}>${esc(x[labelKey])}</option>`).join('');
}

export const INTENT = {
  checkin: 'تمام / وصلت', late: 'هيتأخر', sick: 'مش جاي', loan: 'سلفة', leave: 'إجازة', salary: 'المرتب', emergency: 'طوارئ',
  accept: 'موافق', decline: 'رافض', location: 'لوكيشن', unknown: 'مش مفهومة', cancel_checkin: 'لغى التمام', call_request: 'عايز مكالمة',
  unmatched: 'من غير شيفت', unknown_number: 'رقم مش متسجّل', surprise_ok: 'رد على تمام مفاجئ', loan_amount: 'مبلغ السلفة', leave_dates: 'تواريخ الإجازة',
};
