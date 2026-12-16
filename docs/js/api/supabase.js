// الوضع الحقيقي: نفس شكل mock.js، بس البيانات والقواعد في Supabase.
// الصلاحيات بتتطبق في الداتابيز (RLS)، فاللوحة مابتقررش حاجة لوحدها.
import { CONFIG } from '../config.js';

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
    const [areas, sites, guards, prefs, permits, unavail, assignments, messages, requests, inbox, replacements, offers, settings] =
      await Promise.all([
        sb.from('areas').select('*').order('name'),
        sb.from('sites').select('*').order('name'),
        sb.from('guards').select('*').order('name'),
        sb.from('guard_preferences').select('*'),
        sb.from('permits').select('*'),
        sb.from('guard_unavailability').select('*').gte('to_date', from.slice(0, 10)),
        sb.from('assignments').select('*').gte('ends_at', from).lte('starts_at', to),
        sb.from('messages').select('*').neq('intent', 'heartbeat').order('created_at', { ascending: false }).limit(200),
        sb.from('requests').select('*').or(`status.in.(pending,awaiting_info),created_at.gte."${recent}"`).order('created_at'),
        sb.from('inbox').select('*').or(`status.eq.open,created_at.gte."${from}"`).order('created_at'),
        sb.from('replacement_requests').select('*').or(`status.in.(open,escalated),created_at.gte."${from}"`),
        sb.from('offers').select('*').gte('sent_at', from),
        sb.from('settings').select('*').eq('id', 1).single(),
      ].map((q) => q.then(must)));
    const prefMap = {};
    prefs.forEach((p) => { prefMap[p.guard_id] = p; });
    return { areas, sites, guards, prefs: prefMap, permits, unavail, assignments, messages: messages.reverse(),
      requests, inbox, replacements, offers, settings, me };
  },

  candidates: async (reqId) => must(await sb.rpc('replacement_candidates', { p_request: reqId })),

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
  savePermit: async (p) => must(await sb.from('permits').upsert(p, { onConflict: 'guard_id,site_id' })),
  deletePermit: async (id) => must(await sb.from('permits').delete().eq('id', id)),
  saveSite: async (s) => must(await sb.from('sites').upsert(s).select().single()).id,
  async saveAssignment(a) {
    const { error } = await sb.from('assignments').insert(a);
    if (error) throw new Error(error.message.includes('no_double_booking') ? 'الفرد ده عنده شيفت تاني في نفس الوقت' : error.message);
  },
  cancelAssignment: async (id) => must(await sb.rpc('set_assignment_status', { p_id: id, p_status: 'cancelled', p_note: null })),
  saveSettings: async (s) => must(await sb.from('settings').update(s).eq('id', 1)),
  saveArea: async (a) => must(await sb.from('areas').insert({ name: a.name })),
};

async function loadMe() {
  const { data: u } = await sb.auth.getUser();
  if (!u?.user) return null;
  const { data } = await sb.from('staff_users').select('*').eq('user_id', u.user.id).maybeSingle();
  me = data ? { ...data, email: u.user.email } : null;
  return me;
}
