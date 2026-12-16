// وضع التجربة: نفس قواعد الداتابيز (002_functions.sql) بس شغالة في المتصفح ببيانات وهمية.
// بيتحفظ في localStorage، وفيه ساعة وهمية تقدّمها عشان تشوف الغياب والبدلاء.
import { parseMessage } from '../domain/parser.js?v=2';
import { siteReasons, reliability } from '../domain/eligibility.js?v=2';

const KEY = 'ops-demo-v4';
const listeners = new Set();
let S = null;

const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Math.random().toString(36).slice(2) + Date.now().toString(36));
const T = (x) => (x == null ? null : typeof x === 'number' ? x : Date.parse(x));
const ISO = (ms) => new Date(ms).toISOString();
const MIN = 60000, HOUR = 60 * MIN;
const hm = (ms) => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const dayStr = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const shiftKind = (ms) => { const h = new Date(ms).getHours(); return h >= 6 && h <= 17 ? 'day' : 'night'; };

// ========= بيانات التجربة (التجمع الخامس) =========
function seed() {
  const base = new Date(); base.setHours(0, 0, 0, 0);
  const now = base.getTime() + 7 * HOUR + 45 * MIN;
  const ago = (days) => dayStr(base.getTime() - days * 24 * HOUR);
  const ahead = (days) => dayStr(base.getTime() + days * 24 * HOUR);
  const year = base.getFullYear();
  const site = (id, name, client, extra = {}) => ({
    id, area_id: AREA, name, client, address: '', supervised: false, sensitive: false, permit_required: false,
    notify_client_on_change: false, requirements: [], entry_instructions: '', landline: '', active: true,
    min_education: null, military_required: false, min_age: null, max_age: null, record_required: false, ...extra,
  });
  const guard = (n, name, extra = {}) => ({
    id: 'g' + n, area_id: AREA, name, phone: '2010000000' + String(n).padStart(2, '0'), channel: 'whatsapp',
    role: 'guard', is_floater: false, qualifications: [], priority: 100, active: true, notes: '',
    education: 'diploma', military: 'done', birth_year: year - 30, record_clean: true, record_date: ago(30), ...extra,
  });
  const guards = [
    guard(1, 'أحمد سعيد', { birth_year: year - 28 }),
    guard(2, 'محمود علي', { channel: 'ring', education: 'literate', birth_year: year - 41 }),
    guard(3, 'حسن إبراهيم', { role: 'supervisor', education: 'university', birth_year: year - 37 }),
    guard(4, 'مصطفى عادل', { birth_year: year - 26, record_date: ago(70) }),
    guard(5, 'عمرو فتحي', { birth_year: year - 33 }),
    guard(6, 'سيد عبد الله', { channel: 'ring', education: 'none', military: 'exempt', birth_year: year - 52 }),
    guard(11, 'رامي نبيل', { education: 'university', birth_year: year - 24 }),
    guard(12, 'وليد شريف', { channel: 'ring', education: 'literate', birth_year: year - 45 }),
    guard(13, 'هشام فؤاد', { role: 'supervisor', birth_year: year - 40 }),
    guard(14, 'إسلام جمال', { birth_year: year - 29, military: 'exempt' }),
    guard(7, 'كريم يوسف', { is_floater: true, priority: 10, birth_year: year - 31 }),
    guard(8, 'علي حسين', { is_floater: true, channel: 'ring', priority: 20, education: 'literate', birth_year: year - 35 }),
    guard(9, 'طارق محمد', { is_floater: true, priority: 30, military: 'postponed', birth_year: year - 23 }),
    guard(10, 'ياسر كمال', { is_floater: true, priority: 40, record_date: ago(120), birth_year: year - 27 }),
  ];
  const sites = [
    site('s1', 'بنك الدلتا - فرع التسعين', 'بنك الدلتا', { sensitive: true, permit_required: true, notify_client_on_change: true,
      min_education: 'diploma', military_required: true, min_age: 23, max_age: 45, record_required: true,
      address: 'شارع التسعين الشمالي', entry_instructions: 'ادخل من البوابة الخلفية واطلب مسؤول الأمن، ومعاك الكارنيه' }),
    site('s2', 'مصرف النيل - الجامعة الأمريكية', 'مصرف النيل', { sensitive: true, permit_required: true, military_required: true,
      record_required: true, min_age: 21, address: 'أمام الجامعة الأمريكية', entry_instructions: 'اطلب الأستاذ مدير الفرع' }),
    site('s3', 'شركة الأفق - مبنى الكورنر', 'الأفق للبرمجيات', { supervised: true, min_education: 'literate', min_age: 21, max_age: 50,
      address: 'محور محمد نجيب', entry_instructions: 'استلم من زميلك عند الاستقبال' }),
    site('s4', 'مول الياسمين', 'الياسمين', { supervised: true, record_required: true, address: 'شارع التسعين الجنوبي',
      entry_instructions: 'غرفة الأمن في الدور الأرضي' }),
    site('s5', 'كمبوند الورود - البوابة الرئيسية', 'الورود', { max_age: 55, landline: '20225000001', address: 'الحي الخامس' }),
    site('s6', 'مستشفى الشفاء الدولي', 'الشفاء', { supervised: true, military_required: true, record_required: true,
      address: 'شارع النرجس', entry_instructions: 'سجّل في دفتر الأمن عند الطوارئ' }),
  ];
  const link = (g, s, extra) => ({ id: uid(), guard_id: g, site_id: s, blocked: false, permit_until: null, ...extra });
  const rota = (site_id, guard_id, start, end, weekdays = [0, 1, 2, 3, 4, 5, 6]) => ({ id: uid(), site_id, guard_id, start, end, weekdays, active: true });
  const st = {
    clock: now, areas: [{ id: AREA, name: 'التجمع الخامس' }], sites, guards,
    prefs: {
      g7: { preferred_site_ids: ['s1'], shift_kinds: ['day', 'night'], available_days: [0, 1, 2, 3, 4, 5, 6], accepts_double: true },
      g8: { preferred_site_ids: ['s5'], shift_kinds: ['day'], available_days: [0, 1, 2, 3, 4, 5, 6], accepts_double: false },
      g9: { preferred_site_ids: ['s3'], shift_kinds: ['day', 'night'], available_days: [0, 1, 2, 3, 4, 5, 6], accepts_double: false },
      g10: { preferred_site_ids: [], shift_kinds: ['night'], available_days: [0, 1, 2, 3, 4, 5, 6], accepts_double: false },
    },
    guardSites: [
      link('g1', 's1', { permit_until: ahead(200) }), link('g7', 's1', { permit_until: ahead(20) }),
      link('g5', 's2', { permit_until: ahead(300) }), link('g9', 's2', { permit_until: ahead(90) }),
      link('g7', 's2', { permit_until: ahead(60) }), link('g8', 's4', { blocked: true }),
    ],
    unavail: [],
    rota: [
      rota('s1', 'g1', '08:00', '16:00', [0, 1, 2, 3, 4]), rota('s2', 'g5', '08:00', '16:00', [0, 1, 2, 3, 4]),
      rota('s3', 'g2', '08:00', '16:00'), rota('s3', 'g3', '08:00', '16:00', [0, 1, 2, 3, 4, 6]),
      rota('s4', 'g4', '08:00', '16:00'), rota('s4', 'g11', '16:00', '00:00'), rota('s4', 'g13', '10:00', '22:00', [3, 4, 5]),
      rota('s5', 'g6', '08:00', '16:00'), rota('s5', 'g12', '16:00', '00:00'),
      rota('s6', 'g14', '08:00', '20:00'), rota('s6', 'g8', '20:00', '08:00', [0, 2, 4]),
    ],
    assignments: [], messages: [], conversations: {}, requests: [], inbox: [], replacements: [], offers: [], daily: {},
    settings: {
      grace_minutes: 15, absent_after_minutes: 30, ring_cancel_minutes: 10, offer_timeout_minutes: 10,
      sensitive_offer_timeout_minutes: 5, max_offer_attempts: 3, replacement_deadline_minutes: 45, rest_hours: 8,
      checkin_window_before_minutes: 60, offer_lead_hours: 24, auto_replace: true, checkin_ack: 'تمام، ربنا معاك',
      salary_answer: null, salary_answer_month: null, daily_notice_hour: 6, record_valid_months: 3,
      owner_phone: '', summary_hour: 22, region_name: 'التجمع الخامس',
    },
  };
  // تاريخ بسيط للأيام اللي فاتت عشان مؤشر الالتزام يبان
  [['g4', 2, 'absent'], ['g4', 9, 'absent'], ['g12', 3, 'late'], ['g2', 5, 'late'], ['g6', 6, 'absent']].forEach(([g, d, kind]) => {
    const r = st.rota.find((x) => x.guard_id === g);
    const s = base.getTime() - d * 24 * HOUR + hmToMs(r.start);
    st.assignments.push({ id: uid(), site_id: r.site_id, guard_id: g, rota_id: null, starts_at: ISO(s), ends_at: ISO(s + 8 * HOUR),
      status: kind === 'absent' ? 'replaced' : 'checked_in', checked_in_at: kind === 'late' ? ISO(s + 40 * MIN) : null,
      checkin_channel: kind === 'late' ? 'whatsapp' : null, verified: false, replaces_assignment_id: null, note: '' });
  });
  st.requests.push({ id: uid(), guard_id: 'g12', kind: 'loan', status: 'pending', amount: 700, from_date: null, to_date: null,
    text: 'محتاج سلفة 700 ضروري', decision_note: null, created_at: ISO(now - 10 * HOUR), decided_at: null });
  return st;
}

const AREA = 'area-main';
const hmToMs = (t) => { const [h, m] = String(t).split(':').map(Number); return (h * 60 + m) * MIN; };

// الجدول الأسبوعي الثابت: بيعمل شيفتات الأسبوع الجاي، وأي شيفت اتلغى مابيرجعش
function generateRota() {
  const base = new Date(now()); base.setHours(0, 0, 0, 0);
  for (let i = 0; i < 8; i++) {
    const day = new Date(base); day.setDate(day.getDate() + i);
    const dow = day.getDay(), ds = dayStr(day.getTime());
    for (const r of S.rota) {
      if (!r.active || !r.weekdays.includes(dow)) continue;
      if (S.assignments.some((a) => a.rota_id === r.id && dayStr(T(a.starts_at)) === ds)) continue;
      const start = day.getTime() + hmToMs(r.start);
      let end = day.getTime() + hmToMs(r.end);
      if (end <= start) end += 24 * HOUR;
      if (end < now() - 12 * HOUR) continue;
      const leave = S.unavail.some((u) => u.guard_id === r.guard_id && ds >= u.from_date && ds <= u.to_date);
      const a = { id: uid(), site_id: r.site_id, guard_id: r.guard_id, rota_id: r.id, starts_at: ISO(start), ends_at: ISO(end),
        status: leave ? 'absent' : 'scheduled', checked_in_at: null, checkin_channel: null, verified: false, replaces_assignment_id: null, note: leave ? 'إجازة' : '' };
      S.assignments.push(a);
      if (leave) startReplacement(a.id);
    }
  }
}

function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (_) { /* التخزين مش متاح: نكمّل في الذاكرة */ } }
function load() {
  try { const raw = localStorage.getItem(KEY); if (raw) { S = JSON.parse(raw); return true; } } catch (_) { /* ignore */ }
  return false;
}
function emit() { save(); listeners.forEach((f) => f()); }

// ========= أدوات =========
const now = () => S.clock;
const set = () => S.settings;
const G = (id) => S.guards.find((g) => g.id === id);
const site = (id) => S.sites.find((s) => s.id === id);
const asg = (id) => S.assignments.find((a) => a.id === id);
const repl = (id) => S.replacements.find((r) => r.id === id);
const pendingOffer = (pred) => S.offers.find((o) => o.status === 'pending' && pred(o));

function log(direction, channel, phone, guard_id, body, intent) {
  const m = { id: uid(), direction, channel, phone, guard_id, body, intent, created_at: ISO(now()) };
  S.messages.push(m);
  if (S.messages.length > 400) S.messages.splice(0, S.messages.length - 400);
  return m;
}
function queueMessage(guardId, body, template = null) {
  const g = G(guardId); if (!g) return;
  log('out', g.channel === 'whatsapp' ? 'whatsapp' : 'sms', g.phone, g.id, body, template);
}
function addInbox(kind, priority, title, body, guard_id = null, site_id = null, assignment_id = null) {
  const area_id = site(site_id)?.area_id || G(guard_id)?.area_id || null;
  S.inbox.push({ id: uid(), area_id, kind, priority, guard_id, site_id, assignment_id, title, body: body || '',
    status: 'open', created_at: ISO(now()), resolved_at: null });
}

function currentAssignment(gid, at) {
  const before = set().checkin_window_before_minutes * MIN;
  return S.assignments
    .filter((a) => a.guard_id === gid && ['scheduled', 'late', 'absent', 'needs_manager'].includes(a.status)
      && at >= T(a.starts_at) - before && at <= T(a.ends_at))
    .sort((x, y) => Math.abs(T(x.starts_at) - at) - Math.abs(T(y.starts_at) - at))[0] || null;
}

// ========= الحضور =========
function recordCheckin(gid, at, channel, verified = false) {
  const a = currentAssignment(gid, at);
  if (!a) return null;
  if (a.status === 'absent') {
    const r = S.replacements.find((x) => x.assignment_id === a.id);
    if (r && r.status === 'filled') {
      addInbox('info', 3, 'وصل بعد ما البديل اتأكد', 'الفرد بلّغ بوصوله بعد ما اتبعت بديل للشيفت. محتاج قرار.', gid, a.site_id, a.id);
      return null;
    }
    if (r && (r.status === 'open' || r.status === 'escalated')) {
      r.status = 'cancelled';
      S.offers.filter((o) => o.request_id === r.id && o.status === 'pending').forEach((o) => {
        o.status = 'superseded'; o.responded_at = ISO(at);
        queueMessage(o.guard_id, 'شكراً، الشيفت اتغطّى خلاص.');
      });
    }
  }
  Object.assign(a, { status: 'checked_in', checked_in_at: ISO(at), checkin_channel: channel, verified: a.verified || verified });
  S.inbox.filter((i) => i.assignment_id === a.id && i.kind === 'call_requested' && i.status === 'open')
    .forEach((i) => { i.status = 'resolved'; i.resolved_at = ISO(at); });
  return a.id;
}

function handleRing(phone) {
  const at = now(), s = set();
  const g = S.guards.find((x) => x.phone === phone && x.active);
  if (!g) {
    const st = S.sites.find((x) => x.landline && x.landline === phone);
    if (st) {
      const a = S.assignments.filter((x) => x.site_id === st.id && ['scheduled', 'late', 'absent'].includes(x.status)
        && at >= T(x.starts_at) - s.checkin_window_before_minutes * MIN && at <= T(x.ends_at))
        .sort((x, y) => T(x.starts_at) - T(y.starts_at))[0];
      if (a) { recordCheckin(a.guard_id, at, 'landline', true); log('in', 'ring', phone, a.guard_id, 'رنّة من تليفون الموقع', 'checkin'); return 'checkin_landline'; }
    }
    log('in', 'ring', phone, null, 'رنّة', 'unknown_number');
    addInbox('unclear', 4, 'رنّة من رقم مش متسجّل', phone);
    return 'unknown_number';
  }
  const msg = log('in', 'ring', phone, g.id, 'رنّة', null);

  if (pendingOffer((o) => o.guard_id === g.id)) { respondOffer(g.id, true); msg.intent = 'accept'; return 'offer_accepted'; }

  const prev = S.messages.find((m) => m !== msg && m.phone === phone && m.channel === 'ring' && m.intent === 'checkin'
    && T(m.created_at) > at - s.ring_cancel_minutes * MIN);
  if (prev) {
    const a = S.assignments.filter((x) => x.guard_id === g.id && x.status === 'checked_in' && x.checkin_channel === 'ring')
      .sort((x, y) => T(y.checked_in_at) - T(x.checked_in_at))[0];
    if (a) { a.status = 'needs_manager'; a.checked_in_at = null; }
    msg.intent = 'cancel_checkin';
    addInbox('call_requested', 1, 'رنّتين: محتاج المدير يكلّمه',
      'الفرد لغى التمام بالرنّة التانية. كلّمه وشوف المشكلة، وبعدين حدد هو حاضر ولا محتاج بديل.', g.id, a?.site_id, a?.id);
    return 'cancel_checkin';
  }
  const onShift = S.assignments.find((x) => x.guard_id === g.id && x.status === 'checked_in' && at >= T(x.starts_at) && at <= T(x.ends_at));
  if (onShift) {
    msg.intent = 'call_request';
    addInbox('call_requested', 1, 'رن وهو في الشيفت: محتاج المدير يكلّمه', 'الفرد مسجّل حضور ورن تاني. كلّمه وشوف محتاج إيه.', g.id, onShift.site_id, onShift.id);
    return 'call_request';
  }
  const aid = recordCheckin(g.id, at, 'ring', false);
  if (!aid) { msg.intent = 'unmatched'; addInbox('info', 4, 'رنّة من غير شيفت', 'الفرد رن ومفيش عليه شيفت دلوقتي.', g.id); return 'unmatched'; }
  msg.intent = 'checkin';
  return 'checkin';
}

function handleText(phone, body, p, channel = 'whatsapp') {
  const at = now(), s = set(), intent = p.intent;
  const g = S.guards.find((x) => x.phone === phone && x.active);
  log('in', channel, phone, g?.id || null, body, intent);
  if (!g) { addInbox('unclear', 4, 'رسالة من رقم مش متسجّل', `${phone}: ${body}`); return 'unknown_number'; }

  if (intent === 'emergency') {
    const a = currentAssignment(g.id, at);
    addInbox('emergency', 0, 'طوارئ', body, g.id, a?.site_id, a?.id);
    return 'emergency';
  }

  const c = S.conversations[g.id];
  if (c && c.awaiting) {
    const q = S.requests.find((r) => r.id === c.request_id);
    if (c.awaiting === 'loan_amount' && p.amount != null && q) {
      q.amount = p.amount; q.status = 'pending'; delete S.conversations[g.id];
      queueMessage(g.id, 'تمام، طلبك وصل وهيترد عليك.'); return 'loan_amount';
    }
    if (c.awaiting === 'leave_dates' && p.from && q) {
      q.from_date = p.from; q.to_date = p.to || p.from; q.status = 'pending'; delete S.conversations[g.id];
      queueMessage(g.id, 'تمام، طلب الإجازة وصل وهيترد عليك.'); return 'leave_dates';
    }
    delete S.conversations[g.id];
  }

  if (pendingOffer((o) => o.guard_id === g.id)) {
    if (intent === 'accept' || intent === 'checkin') { respondOffer(g.id, true); return 'offer_accepted'; }
    if (intent === 'decline') { respondOffer(g.id, false); return 'offer_declined'; }
  }

  const newReq = (kind, extra) => {
    const q = { id: uid(), guard_id: g.id, kind, status: 'pending', amount: null, from_date: null, to_date: null, text: body,
      decision_note: null, created_at: ISO(at), decided_at: null, ...extra };
    S.requests.push(q); return q;
  };

  switch (intent) {
    case 'checkin': {
      const aid = recordCheckin(g.id, at, channel, !!p.location);
      if (!aid) { addInbox('info', 4, 'تمام من غير شيفت', body, g.id); return 'unmatched'; }
      queueMessage(g.id, s.checkin_ack); return 'checkin';
    }
    case 'late': {
      const a = currentAssignment(g.id, at);
      if (a) a.note = 'هيتأخر' + (p.minutes ? ` ${p.minutes} دقيقة` : '');
      addInbox('info', 3, 'هيتأخر', body, g.id, a?.site_id, a?.id);
      queueMessage(g.id, 'تمام.'); return 'late';
    }
    case 'sick': {
      let a = currentAssignment(g.id, at);
      if (!a) a = S.assignments.filter((x) => x.guard_id === g.id && x.status === 'scheduled' && T(x.starts_at) > at)
        .sort((x, y) => T(x.starts_at) - T(y.starts_at))[0];
      if (a) { a.status = 'absent'; a.note = 'بلّغ إنه مش جاي'; startReplacement(a.id); }
      addInbox('info', 2, 'بلّغ إنه مش جاي', body, g.id, a?.site_id, a?.id);
      queueMessage(g.id, 'ألف سلامة عليك.'); return 'sick';
    }
    case 'loan': {
      if (p.amount != null) { newReq('loan', { amount: p.amount }); queueMessage(g.id, 'تمام، طلبك وصل وهيترد عليك.'); }
      else { const q = newReq('loan', { status: 'awaiting_info' }); S.conversations[g.id] = { awaiting: 'loan_amount', request_id: q.id }; queueMessage(g.id, 'محتاج كام؟'); }
      return 'loan';
    }
    case 'salary': {
      const month = dayStr(at).slice(0, 7);
      if (s.salary_answer && s.salary_answer_month === month) {
        newReq('salary', { status: 'answered', decision_note: s.salary_answer, decided_at: ISO(at) });
        queueMessage(g.id, s.salary_answer);
      } else newReq('salary');
      return 'salary';
    }
    case 'leave': {
      if (p.from) { newReq('leave', { from_date: p.from, to_date: p.to || p.from }); queueMessage(g.id, 'تمام، طلب الإجازة وصل وهيترد عليك.'); }
      else { const q = newReq('leave', { status: 'awaiting_info' }); S.conversations[g.id] = { awaiting: 'leave_dates', request_id: q.id }; queueMessage(g.id, 'من إمتى لإمتى؟'); }
      return 'leave';
    }
    case 'location': {
      const a = S.assignments.filter((x) => x.guard_id === g.id && x.status === 'checked_in' && at <= T(x.ends_at))
        .sort((x, y) => T(y.checked_in_at) - T(x.checked_in_at))[0];
      if (a) { a.verified = true; return 'location'; }
      if (recordCheckin(g.id, at, channel, true)) { queueMessage(g.id, s.checkin_ack); return 'checkin'; }
      return 'location';
    }
    default:
      addInbox('unclear', 3, 'رسالة محتاجة رد', body, g.id);
      return 'unclear';
  }
}

// ========= البدلاء =========
// المرشحين لشيفت: الشروط الإلزامية فلتر (شروط الموقع، التصريح، القايمة، الراحة، الإجازة)، والتفضيلات والالتزام ترتيب
function eligibleFor(a, opts = {}) {
  const st = site(a.site_id), s = set();
  const start = T(a.starts_at), end = T(a.ends_at), day = dayStr(start), dow = new Date(start).getDay(), kind = shiftKind(start);
  const out = [], rejected = [];
  for (const g of S.guards) {
    if (!g.active || g.role !== 'guard' || g.id === a.guard_id) continue;
    const why = [];
    if (opts.reqId && S.offers.some((o) => o.request_id === opts.reqId && o.guard_id === g.id)) why.push('اتعرض عليه قبل كده');
    if (S.offers.some((o) => o.guard_id === g.id && o.status === 'pending')) why.push('عليه عرض تاني مفتوح');
    const p = S.prefs[g.id];
    const rest = p?.accepts_double ? 0 : s.rest_hours * HOUR;
    if (S.assignments.some((x) => x.guard_id === g.id && x.status !== 'cancelled' && x.note !== 'إجازة'
      && T(x.starts_at) - rest < end && T(x.ends_at) + rest > start)) why.push('عنده شيفت قريب');
    if (S.unavail.some((u) => u.guard_id === g.id && day >= u.from_date && day <= u.to_date)) why.push('في إجازة');
    const link = S.guardSites.find((l) => l.guard_id === g.id && l.site_id === st.id);
    why.push(...siteReasons(g, st, link, start, s.record_valid_months));
    if (p) {
      if (p.shift_kinds && !p.shift_kinds.includes(kind)) why.push(kind === 'day' ? 'مابيقبلش صبح' : 'مابيقبلش ليل');
      if (p.available_days && !p.available_days.includes(dow)) why.push('مش متاح اليوم ده');
    }
    const rel = reliability(g.id, S.assignments, now(), s.grace_minutes);
    const row = { guard_id: g.id, name: g.name, phone: g.phone, channel: g.channel, is_floater: g.is_floater,
      preferred: !!p?.preferred_site_ids?.includes(st.id), priority: g.priority, absences: rel.absences, lates: rel.lates, score: rel.score };
    if (why.length) rejected.push({ ...row, reasons: why }); else out.push(row);
  }
  out.sort((x, y) => (y.preferred - x.preferred) || (y.is_floater - x.is_floater) || (x.score - y.score)
    || (x.priority - y.priority) || x.name.localeCompare(y.name, 'ar'));
  return opts.withRejected ? { eligible: out, rejected } : out;
}
function candidates(reqId) {
  const r = repl(reqId); if (!r) return [];
  return eligibleFor(asg(r.assignment_id), { reqId });
}

function escalate(r, reason) {
  if (r.status === 'open') r.status = 'escalated';
  const a = asg(r.assignment_id), st = site(a.site_id);
  addInbox('no_candidate', 1, 'مفيش بديل لـ ' + st.name,
    `${reason} — شيفت ${hm(T(a.starts_at))} لـ ${hm(T(a.ends_at))}${st.permit_required ? '. الموقع محتاج تصريح مسبق.' : ''}`,
    a.guard_id, st.id, a.id);
}

function sendOffer(r, guardId, mins) {
  const a = asg(r.assignment_id), st = site(a.site_id), g = G(guardId), at = now();
  S.offers.push({ id: uid(), request_id: r.id, guard_id: guardId, status: 'pending', sent_at: ISO(at), expires_at: ISO(at + mins * MIN), responded_at: null });
  r.attempts += 1;
  queueMessage(guardId, `فاضي تمسك شيفت في ${st.name} من ${hm(T(a.starts_at))} لـ ${hm(T(a.ends_at))}؟`
    + (g.channel === 'ring' ? ' لو موافق رن على رقم العمليات.' : ' رد بـ «موافق» أو «لا».'), 'shift_offer');
}

function offerNext(reqId) {
  const r = repl(reqId), s = set(), at = now();
  if (!r || r.status !== 'open') return;
  if (pendingOffer((o) => o.request_id === r.id)) return;
  if (r.attempts >= s.max_offer_attempts) return escalate(r, `اتعرض على ${r.attempts} ومحدش وافق`);
  if (r.deadline && at > T(r.deadline)) return escalate(r, 'عدّى الوقت المحدد للبحث عن بديل');
  const c = candidates(r.id)[0];
  if (!c) return escalate(r, 'مفيش حد مستوفي الشروط ومتاح');
  const st = site(asg(r.assignment_id).site_id);
  sendOffer(r, c.guard_id, st.sensitive ? s.sensitive_offer_timeout_minutes : s.offer_timeout_minutes);
}

function startReplacement(aid) {
  const a = asg(aid), s = set(), at = now();
  const deadline = ISO(Math.max(at, T(a.starts_at)) + s.replacement_deadline_minutes * MIN);
  let r = S.replacements.find((x) => x.assignment_id === aid);
  if (!r) { r = { id: uid(), assignment_id: aid, status: 'open', attempts: 0, deadline, filled_assignment_id: null, created_at: ISO(at) }; S.replacements.push(r); }
  else if (r.status === 'cancelled' || r.status === 'escalated') Object.assign(r, { status: 'open', attempts: 0, deadline });
  if (T(a.starts_at) - s.offer_lead_hours * HOUR <= at) offerNext(r.id);
  return r.id;
}

function respondOffer(gid, accept) {
  const at = now();
  const o = pendingOffer((x) => x.guard_id === gid);
  if (!o) return 'no_offer';
  const r = repl(o.request_id);
  if (!accept) { o.status = 'declined'; o.responded_at = ISO(at); offerNext(r.id); return 'declined'; }
  if (r.status !== 'open') { o.status = 'superseded'; o.responded_at = ISO(at); queueMessage(gid, 'شكراً، الشيفت اتغطّى خلاص.'); return 'already_filled'; }
  const a = asg(r.assignment_id), st = site(a.site_id);
  const start = Math.max(T(a.starts_at), at), end = T(a.ends_at);
  const clash = S.assignments.some((x) => x.guard_id === gid && !['cancelled', 'replaced', 'absent'].includes(x.status)
    && T(x.starts_at) < end && T(x.ends_at) > start);
  if (clash) { o.status = 'declined'; o.responded_at = ISO(at); offerNext(r.id); return 'conflict'; }
  const na = { id: uid(), site_id: a.site_id, guard_id: gid, starts_at: ISO(start), ends_at: a.ends_at, status: 'scheduled',
    checked_in_at: null, checkin_channel: null, verified: false, replaces_assignment_id: a.id, note: 'بديل' };
  S.assignments.push(na);
  o.status = 'accepted'; o.responded_at = ISO(at);
  r.status = 'filled'; r.filled_assignment_id = na.id;
  if (['absent', 'needs_manager', 'late'].includes(a.status)) a.status = 'replaced';
  queueMessage(gid, `تمام، الشيفت ليك. ${st.name}${st.address ? ' — ' + st.address : ''}${st.entry_instructions ? '. ' + st.entry_instructions : ''}. ابعت «وصلت» أول ما توصل.`);
  if (st.notify_client_on_change) addInbox('notify_client', 2, 'بلّغ العميل بالبديل', `${st.client} — ${st.name}`, gid, st.id, na.id);
  return 'accepted';
}

function evaluate() {
  const at = now(), s = set();
  S.assignments.forEach((a) => {
    if (a.status === 'scheduled' && at > T(a.starts_at) + s.grace_minutes * MIN && at < T(a.ends_at)) a.status = 'late';
  });
  S.assignments.forEach((a) => {
    if (a.status === 'late' && at > T(a.starts_at) + s.absent_after_minutes * MIN) {
      a.status = 'absent';
      if (s.auto_replace) startReplacement(a.id);
    }
  });
  S.offers.forEach((o) => { if (o.status === 'pending' && T(o.expires_at) < at) { o.status = 'timeout'; o.responded_at = ISO(at); } });
  S.replacements.forEach((r) => {
    const a = asg(r.assignment_id);
    if (r.status === 'open' && !pendingOffer((o) => o.request_id === r.id) && T(a.starts_at) - s.offer_lead_hours * HOUR <= at) offerNext(r.id);
  });
}

function sendDaily() {
  const today = dayStr(now()); let n = 0;
  S.guards.filter((g) => g.active && g.is_floater && !S.daily[today + g.id]).forEach((g) => {
    const list = S.assignments.filter((a) => a.guard_id === g.id && a.status === 'scheduled' && dayStr(T(a.starts_at)) === today)
      .sort((x, y) => T(x.starts_at) - T(y.starts_at))
      .map((a) => `${site(a.site_id).name} من ${hm(T(a.starts_at))} لـ ${hm(T(a.ends_at))}`);
    if (list.length) { queueMessage(g.id, 'انهارده: ' + list.join(' — '), 'daily_assignment'); S.daily[today + g.id] = true; n++; }
  });
  return n;
}

// ========= الـ API (نفس شكل supabase.js) =========
const run = (fn) => async (...args) => { const out = fn(...args); emit(); return out; };

export const api = {
  mode: 'demo',
  async init() { if (!load()) { S = seed(); } generateRota(); evaluate(); save(); return { user: { name: 'مدير المنطقة (تجربة)', role: 'owner' } }; },
  now: () => S.clock,
  subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  async snapshot() {
    return {
      areas: S.areas, sites: S.sites, guards: S.guards, prefs: S.prefs, guardSites: S.guardSites, rota: S.rota, unavail: S.unavail,
      assignments: S.assignments, messages: S.messages.slice(-200), requests: S.requests, inbox: S.inbox,
      replacements: S.replacements, offers: S.offers, settings: S.settings,
    };
  },
  candidates: async (reqId) => candidates(reqId),
  eligibleForAssignment: async (aid) => eligibleFor(asg(aid), { withRejected: true }),

  setAssignmentStatus: run((id, status, note) => {
    const a = asg(id); if (!a) return;
    if (status === 'checked_in') {
      Object.assign(a, { status: 'checked_in', checked_in_at: a.checked_in_at || ISO(now()), verified: true, note: note ?? a.note });
      const r = S.replacements.find((x) => x.assignment_id === id && (x.status === 'open' || x.status === 'escalated'));
      if (r) { r.status = 'cancelled'; S.offers.filter((o) => o.request_id === r.id && o.status === 'pending').forEach((o) => { o.status = 'superseded'; }); }
    } else if (status === 'absent') {
      a.status = 'absent'; if (note) a.note = note;
      if (set().auto_replace) startReplacement(id);
    } else if (status === 'cancelled') { a.status = 'cancelled'; if (note) a.note = note; }
    S.inbox.filter((i) => i.assignment_id === id && i.kind === 'call_requested' && i.status === 'open').forEach((i) => { i.status = 'resolved'; });
  }),
  startReplacement: run((id) => {
    const a = asg(id); if (['scheduled', 'late', 'needs_manager'].includes(a.status)) a.status = 'absent';
    return startReplacement(id);
  }),
  managerOffer: run((reqId, guardId) => {
    const r = repl(reqId), s = set();
    S.offers.filter((o) => o.request_id === r.id && o.status === 'pending').forEach((o) => { o.status = 'superseded'; o.responded_at = ISO(now()); });
    if (r.status === 'escalated') r.status = 'open';
    r.deadline = ISO(Math.max(T(r.deadline) || 0, now() + s.offer_timeout_minutes * MIN));
    sendOffer(r, guardId, s.offer_timeout_minutes);
  }),
  decideRequest: run((id, approve, amount, note) => {
    const q = S.requests.find((r) => r.id === id); if (!q) return;
    Object.assign(q, { status: approve ? 'approved' : 'rejected', amount: amount ?? q.amount, decision_note: note || null, decided_at: ISO(now()) });
    let msg;
    if (q.kind === 'loan') msg = approve ? `السلفة اتوافق عليها: ${q.amount} جنيه.` : 'معلش، السلفة مش متاحة دلوقتي.';
    else if (q.kind === 'leave') {
      if (approve) {
        S.unavail.push({ id: uid(), guard_id: q.guard_id, from_date: q.from_date, to_date: q.to_date, reason: 'إجازة' });
        S.assignments.filter((a) => a.guard_id === q.guard_id && a.status === 'scheduled'
          && dayStr(T(a.starts_at)) >= q.from_date && dayStr(T(a.starts_at)) <= q.to_date)
          .forEach((a) => { a.status = 'absent'; a.note = 'إجازة'; startReplacement(a.id); });
        msg = `الإجازة اتوافق عليها من ${q.from_date.slice(8, 10)}/${q.from_date.slice(5, 7)} لـ ${q.to_date.slice(8, 10)}/${q.to_date.slice(5, 7)}.`;
      } else msg = 'معلش، الإجازة مش هينفع في الأيام دي.';
    } else msg = note || (approve ? 'تمام.' : 'معلش.');
    if (note && (q.kind === 'loan' || q.kind === 'leave')) msg += ' ' + note;
    queueMessage(q.guard_id, msg, 'request_update');
  }),
  answerRequest: run((id, text, remember) => {
    const q = S.requests.find((r) => r.id === id); if (!q) return;
    Object.assign(q, { status: 'answered', decision_note: text, decided_at: ISO(now()) });
    queueMessage(q.guard_id, text, 'request_update');
    if (remember && q.kind === 'salary') {
      Object.assign(S.settings, { salary_answer: text, salary_answer_month: dayStr(now()).slice(0, 7) });
      S.requests.filter((r) => r.kind === 'salary' && r.status === 'pending').forEach((r) => {
        Object.assign(r, { status: 'answered', decision_note: text, decided_at: ISO(now()) });
        queueMessage(r.guard_id, text, 'request_update');
      });
    }
  }),
  resolveInbox: run((id) => { const i = S.inbox.find((x) => x.id === id); if (i) { i.status = 'resolved'; i.resolved_at = ISO(now()); } }),
  sendText: run((guardId, body) => queueMessage(guardId, body, 'request_update')),

  saveGuard: run((g, prefs) => {
    const row = { qualifications: [], priority: 100, active: true, notes: '', area_id: AREA, ...g };
    if (!row.id) { row.id = uid(); S.guards.push(row); } else Object.assign(G(row.id), row);
    if (prefs) S.prefs[row.id] = prefs;
    return row.id;
  }),
  saveGuardSite: run((l) => {
    const ex = S.guardSites.find((x) => x.guard_id === l.guard_id && x.site_id === l.site_id);
    if (ex) Object.assign(ex, l); else S.guardSites.push({ id: uid(), blocked: false, permit_until: null, ...l });
  }),
  saveSite: run((s) => {
    if (!s.id) { s.id = uid(); S.sites.push({ active: true, area_id: AREA, ...s }); } else Object.assign(site(s.id), s);
    return s.id;
  }),
  saveRota: run((r) => {
    if (!r.id) S.rota.push({ id: uid(), active: true, ...r }); else Object.assign(S.rota.find((x) => x.id === r.id), r);
    generateRota();
  }),
  deleteRota: run((id) => {
    S.rota = S.rota.filter((r) => r.id !== id);
    // الشيفتات الجاية اللي لسه مابدأتش من الجدول ده تتلغي
    S.assignments.filter((a) => a.rota_id === id && a.status === 'scheduled' && T(a.starts_at) > now()).forEach((a) => { a.status = 'cancelled'; });
  }),
  offerTo: run((assignmentId, guardId) => {
    const a = asg(assignmentId); if (!a) throw new Error('الشيفت مش موجود');
    const res = eligibleFor(a, { withRejected: true });
    const bad = res.rejected.find((x) => x.guard_id === guardId);
    if (bad) throw new Error(`${bad.name} مينفعش: ${bad.reasons.join('، ')}`);
    if (['scheduled', 'late', 'needs_manager'].includes(a.status)) a.status = 'absent';
    let r = S.replacements.find((x) => x.assignment_id === a.id);
    const s = set(), at = now();
    if (!r) { r = { id: uid(), assignment_id: a.id, status: 'open', attempts: 0, deadline: ISO(Math.max(at, T(a.starts_at)) + s.replacement_deadline_minutes * MIN), filled_assignment_id: null, created_at: ISO(at) }; S.replacements.push(r); }
    if (r.status === 'filled') throw new Error('الشيفت ده اتغطّى خلاص');
    S.offers.filter((o) => o.request_id === r.id && o.status === 'pending').forEach((o) => { o.status = 'superseded'; o.responded_at = ISO(at); });
    r.status = 'open';
    r.deadline = ISO(Math.max(T(r.deadline) || 0, at + s.offer_timeout_minutes * MIN));
    sendOffer(r, guardId, s.offer_timeout_minutes);
  }),
  saveAssignment: run((a) => {
    const start = T(a.starts_at), end = T(a.ends_at);
    const clash = S.assignments.some((x) => x.guard_id === a.guard_id && !['cancelled', 'replaced', 'absent'].includes(x.status)
      && T(x.starts_at) < end && T(x.ends_at) > start);
    if (clash) throw new Error('الفرد ده عنده شيفت تاني في نفس الوقت');
    S.assignments.push({ id: uid(), status: 'scheduled', checked_in_at: null, checkin_channel: null, verified: false,
      replaces_assignment_id: null, note: '', ...a });
  }),
  cancelAssignment: run((id) => { const a = asg(id); if (a) a.status = 'cancelled'; }),
  saveSettings: run((s) => { Object.assign(S.settings, s); }),

  // ===== محاكي (وضع التجربة بس) =====
  simulateText: run((phone, text) => handleText(phone, text, parseMessage(text, new Date(now())))),
  simulateLocation: run((phone) => handleText(phone, '📍 لوكيشن', { intent: 'location' })),
  simulateRing: run((phone) => handleRing(phone)),
  advance: run((minutes) => {
    const step = 5 * MIN; let left = minutes * MIN;
    while (left > 0) { S.clock += Math.min(step, left); left -= step; generateRota(); evaluate(); }
  }),
  sendDaily: run(() => sendDaily()),
  importRows: run((kind, rows) => {
    for (const r of rows) {
      if (kind === 'guards') {
        const row = { qualifications: [], priority: 100, active: true, notes: '', area_id: AREA, role: 'guard', is_floater: false, channel: 'whatsapp', ...r };
        if (row.id && G(row.id)) Object.assign(G(row.id), r); else { row.id = uid(); S.guards.push(row); }
      } else if (kind === 'sites') {
        if (r.id && site(r.id)) Object.assign(site(r.id), r);
        else S.sites.push({ id: uid(), area_id: AREA, active: true, supervised: false, sensitive: false, permit_required: false,
          notify_client_on_change: false, requirements: [], entry_instructions: '', landline: '', min_education: null,
          military_required: false, min_age: null, max_age: null, record_required: false, ...r });
      } else if (kind === 'rota') {
        if (r.id) Object.assign(S.rota.find((x) => x.id === r.id), r); else S.rota.push({ id: uid(), active: true, ...r });
      }
    }
    if (kind === 'rota') generateRota();
    return rows.length;
  }),
  async monthData(month) {
    return { assignments: S.assignments.filter((a) => a.starts_at.slice(0, 7) === month || dayStr(T(a.starts_at)).slice(0, 7) === month),
      requests: S.requests.filter((r) => dayStr(T(r.created_at)).slice(0, 7) === month) };
  },
  sendSummary: run((text) => {
    if (!set().owner_phone) throw new Error('مفيش رقم للمالك');
    log('out', 'whatsapp', set().owner_phone, null, text, 'daily_summary');
    S.summarySent = S.summarySent || {}; S.summarySent[dayStr(now())] = true;
  }),
  reset: run(() => { S = seed(); }),
};
