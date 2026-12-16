// الوضع الحقيقي: نفس شكل mock.js، بس البيانات والقواعد في Supabase.
// الصلاحيات بتتطبق في الداتابيز (RLS)، فاللوحة مابتقررش حاجة لوحدها.
import { CONFIG } from '../config.js?v=2';

let sb = null;
let me = null;

const must = ({ data, error }) => { if (error) throw new Error(error.message); return data; };

export const api = {
  mode: 'live',

  async init() {
    const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
    sb = createClient(CONFIG.supabaseUrl, CONFIG.supabaseAnonKey);
    const { data } = await sb.auth.getSession();
    if (!data.session) return { user: null };
    return { user: await loadMe() };
  },

  async login(email, password) {
    must(await sb.auth.signInWithPassword({ email, password }));
    const u = await loadMe();
    if (!u) { await sb.auth.signOut(); throw new Error('الحساب ده مش متسجّل كإدارة. ضيفه في جدول staff_users.'); }
    return u;
  },
  async logout() { await sb.auth.signOut(); location.reload(); },

  now: () => Date.now(),

  subscribe(fn) {
    let t = null;
    const later = () => { clearTimeout(t); t = setTimeout(fn, 400); };
    const ch = sb.channel('ops-live');
    ['assignments', 'inbox', 'requests', 'replacement_requests', 'offers', 'messages']
      .forEach((table) => ch.on('postgres_changes', { event: '*', schema: 'public', table }, later));
    ch.subscribe();
    const poll = setInterval(fn, 60_000);   // احتياطي لو الاتصال اللحظي فصل
    return () => { sb.removeChannel(ch); clearInterval(poll); };
  },

  async snapshot() {
    const from = new Date(Date.now() - 2 * 86400e3).toISOString();
    const to = new Date(Date.now() + 14 * 86400e3).toISOString();
    const recent = new Date(Date.now() - 30 * 86400e3).toISOString();
    const [areas, sites, guards, prefs, guardSites, rota, unavail, assignments, messages, requests, inbox, replacements, offers, settings] =
      await Promise.all([
        sb.from('areas').select('*').order('name'),
        sb.from('sites').select('*').order('name'),
        sb.from('guards').select('*').order('name'),
        sb.from('guard_preferences').select('*'),
        sb.from('guard_sites').select('*'),
        sb.from('rota').select('*'),
        sb.from('guard_unavailability').select('*').gte('to_date', from.slice(0, 10)),
        sb.from('assignments').select('*').gte('ends_at', new Date(Date.now() - 31 * 86400e3).toISOString()).lte('starts_at', to),   // 31 يوم عشان مؤشر الالتزام
        sb.from('messages').select('*').neq('intent', 'heartbeat').order('created_at', { ascending: false }).limit(200),
        sb.from('requests').select('*').or(`status.in.(pending,awaiting_info),created_at.gte."${recent}"`).order('created_at'),
        sb.from('inbox').select('*').or(`status.eq.open,created_at.gte."${from}"`).order('created_at'),
        sb.from('replacement_requests').select('*').or(`status.in.(open,escalated),created_at.gte."${from}"`),
        sb.from('offers').select('*').gte('sent_at', from),
        sb.from('settings').select('*').eq('id', 1).single(),
      ].map((q) => q.then(must)));
    const prefMap = {};
    prefs.forEach((p) => { prefMap[p.guard_id] = p; });
    return { areas, sites, guards, prefs: prefMap, guardSites, rota: rota.map(fromDbRota), unavail, assignments, messages: messages.reverse(),
      requests, inbox, replacements, offers, settings, me };
  },

  candidates: async (reqId) => must(await sb.rpc('replacement_candidates', { p_request: reqId })),
  async eligibleForAssignment(aid) {
    const rows = must(await sb.rpc('assignment_eligibility', { p_assignment: aid }));
    return {
      eligible: rows.filter((r) => !r.reasons?.length).map((r) => ({ ...r, absences: null })),
      rejected: rows.filter((r) => r.reasons?.length),
    };
  },
  offerTo: async (aid, guardId) => must(await sb.rpc('offer_to_assignment', { p_assignment: aid, p_guard: guardId })),

  setAssignmentStatus: async (id, status, note = null) => must(await sb.rpc('set_assignment_status', { p_id: id, p_status: status, p_note: note })),
  startReplacement: async (id) => must(await sb.rpc('manager_start_replacement', { p_assignment: id })),
  managerOffer: async (reqId, guardId) => must(await sb.rpc('manager_offer', { p_request: reqId, p_guard: guardId })),
  decideRequest: async (id, approve, amount = null, note = null) =>
    must(await sb.rpc('decide_request', { p_id: id, p_approve: approve, p_amount: amount, p_note: note })),
  answerRequest: async (id, text, remember = false) => must(await sb.rpc('answer_request', { p_id: id, p_text: text, p_remember: remember })),
  resolveInbox: async (id) => must(await sb.rpc('resolve_inbox', { p_id: id })),
  sendText: async (guardId, body) => must(await sb.rpc('send_text', { p_guard: guardId, p_body: body })),

  async saveGuard(g, prefs) {
    const row = must(await sb.from('guards').upsert(g).select().single());
    if (prefs) must(await sb.from('guard_preferences').upsert({ ...prefs, guard_id: row.id }));
    return row.id;
  },
  saveGuardSite: async (l) => must(await sb.from('guard_sites').upsert(l, { onConflict: 'guard_id,site_id' })),
  async saveRota(r) {
    must(await sb.from('rota').upsert(toDbRota(r)));
    await sb.rpc('generate_rota').then(() => null, () => null);   // لو مش مسموح من اللوحة، الـ tick بيعملها
  },
  async deleteRota(id) {
    must(await sb.from('assignments').update({ status: 'cancelled' }).eq('rota_id', id).eq('status', 'scheduled').gt('starts_at', new Date().toISOString()));
    must(await sb.from('rota').delete().eq('id', id));
  },
  saveSite: async (s) => must(await sb.from('sites').upsert(s).select().single()).id,
  async saveAssignment(a) {
    const { error } = await sb.from('assignments').insert(a);
    if (error) throw new Error(error.message.includes('no_double_booking') ? 'الفرد ده عنده شيفت تاني في نفس الوقت' : error.message);
  },
  cancelAssignment: async (id) => must(await sb.rpc('set_assignment_status', { p_id: id, p_status: 'cancelled', p_note: null })),
  async importRows(kind, rows) {
    if (!rows.length) return 0;
    const table = { guards: 'guards', sites: 'sites', rota: 'rota' }[kind];
    const data = kind === 'rota' ? rows.map(toDbRota) : rows;
    // الصفوف اللي ليها id بتتحدّث، والباقي بيتضاف (الأعمدة الناقصة بتاخد القيمة الافتراضية)
    const withId = data.filter((r) => r.id), fresh = data.filter((r) => !r.id);
    if (withId.length) must(await sb.from(table).upsert(withId, { defaultToNull: false }));
    if (fresh.length) must(await sb.from(table).insert(fresh, { defaultToNull: false }));
    if (kind === 'rota') await sb.rpc('generate_rota').then(() => null, () => null);
    return rows.length;
  },
  async monthData(month) {   // month = 'YYYY-MM'
    const from = new Date(month + '-01T00:00:00');
    const to = new Date(from); to.setMonth(to.getMonth() + 1);
    const [assignments, requests] = await Promise.all([
      sb.from('assignments').select('*').gte('starts_at', from.toISOString()).lt('starts_at', to.toISOString()).order('starts_at'),
      sb.from('requests').select('*').gte('created_at', from.toISOString()).lt('created_at', to.toISOString()),
    ].map((q) => q.then(must)));
    return { assignments, requests };
  },
  sendSummary: async () => { throw new Error('الملخص بيتبعت لوحده من السيرفر في ميعاده'); },
  saveSettings: async (s) => must(await sb.from('settings').update(s).eq('id', 1)),
};

// الجدول الأسبوعي: اللوحة بتستخدم start/end، والداتابيز start_time/end_time
const fromDbRota = (r) => ({ ...r, start: String(r.start_time).slice(0, 5), end: String(r.end_time).slice(0, 5) });
const toDbRota = (r) => {
  const out = { site_id: r.site_id, guard_id: r.guard_id, weekdays: r.weekdays, start_time: r.start, end_time: r.end, active: r.active ?? true };
  if (r.id) out.id = r.id;
  return out;
};

async function loadMe() {
  const { data: u } = await sb.auth.getUser();
  if (!u?.user) return null;
  const { data } = await sb.from('staff_users').select('*').eq('user_id', u.user.id).maybeSingle();
  me = data ? { ...data, email: u.user.email } : null;
  return me;
}
