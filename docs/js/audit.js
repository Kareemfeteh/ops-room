// سجل قرارات الإدارة: كل عملية في اللوحة بتتكتب بجملة مفهومة (مين اتعمل له إيه)
import { STATUS, REQ_KIND, hm, dm } from './ui.js?v=4';

const G = (ctx, id) => ctx.idx.guard.get(id)?.name || 'فرد';
const S = (ctx, id) => ctx.idx.site.get(id)?.name || 'موقع';
const A = (ctx, id) => {
  const a = ctx.idx.assignment.get(id);
  return a ? `${G(ctx, a.guard_id)} في ${S(ctx, a.site_id)} (${dm(a.starts_at)} ${hm(a.starts_at)})` : 'شيفت';
};
const R = (ctx, id) => ctx.data.requests.find((r) => r.id === id);

export const describe = {
  setAssignmentStatus: (ctx, id, status, note) => `سجّل ${STATUS[status]?.label || status}: ${A(ctx, id)}${note ? ` — ${note}` : ''}`,
  startReplacement: (ctx, id) => `بدأ يدوّر على بديل: ${A(ctx, id)}`,
  managerOffer: (ctx, reqId, gid) => {
    const r = ctx.idx.replacement.get(reqId);
    return `عرض شيفت على ${G(ctx, gid)}${r ? ` بدل ${A(ctx, r.assignment_id)}` : ''}`;
  },
  offerTo: (ctx, aid, gid) => `اختار ${G(ctx, gid)} بديل: ${A(ctx, aid)}`,
  decideRequest: (ctx, id, approve, amount, note) => {
    const q = R(ctx, id);
    return `${approve ? 'وافق على' : 'رفض'} ${REQ_KIND[q?.kind] || 'طلب'} ${G(ctx, q?.guard_id)}${amount ? ` (${amount} ج)` : ''}${note ? ` — ${note}` : ''}`;
  },
  answerRequest: (ctx, id, text) => `رد على ${G(ctx, R(ctx, id)?.guard_id)}: ${text}`,
  resolveInbox: (ctx, id, outcome, note) => {
    const i = ctx.data.inbox.find((x) => x.id === id);
    return `قفل «${i?.title || 'تنبيه'}»${i?.guard_id ? ` (${G(ctx, i.guard_id)})` : ''}${outcome ? ` — النتيجة: ${outcome}` : ''}${note ? ` — ${note}` : ''}`;
  },
  sendText: (ctx, gid, body) => `بعت رسالة لـ ${G(ctx, gid)}: ${body}`,
  saveGuard: (ctx, g) => `${g.id ? 'عدّل بيانات' : 'ضاف فرد جديد:'} ${g.name}`,
  saveGuardSite: (ctx, l) => `عدّل أماكن ${G(ctx, l.guard_id)} — ${S(ctx, l.site_id)}${'blocked' in l ? (l.blocked ? ': شاله منه' : ': رجّعه') : ''}${'permit_until' in l ? `: تصريح لحد ${l.permit_until || '—'}` : ''}`,
  saveSite: (ctx, s) => `${s.id ? 'عدّل موقع' : 'ضاف موقع جديد:'} ${s.name}`,
  saveRota: (ctx, r) => `${r.id ? 'عدّل' : 'ضاف'} ${G(ctx, r.guard_id)} في فريق ${S(ctx, r.site_id)} (${r.start}–${r.end})`,
  setRotaOrder: (ctx, siteId) => `غيّر ترتيب فريق ${S(ctx, siteId)}`,
  deleteRota: (ctx, id) => { const r = ctx.data.rota.find((x) => x.id === id); return `شال ${G(ctx, r?.guard_id)} من فريق ${S(ctx, r?.site_id)}`; },
  saveAssignment: (ctx, a) => `ضاف شيفت لـ ${G(ctx, a.guard_id)} في ${S(ctx, a.site_id)} (${dm(a.starts_at)} ${hm(a.starts_at)})`,
  cancelAssignment: (ctx, id) => `لغى شيفت: ${A(ctx, id)}`,
  saveSettings: (ctx, s) => `عدّل الإعدادات${'shadow_mode' in s ? (s.shadow_mode ? ' (شغّل وضع المراقبة)' : ' (قفل وضع المراقبة: النظام بيبعت رسايل)') : ''}`,
  importRows: (ctx, kind, rows) => (rows.length ? `استورد ${rows.length} ${{ guards: 'فرد', sites: 'موقع', rota: 'سطر جدول' }[kind]} من إكسيل` : ''),
  assignGap: (ctx, siteId, s, e, gid) => `كلّف ${G(ctx, gid)} بوردية مكشوفة في ${S(ctx, siteId)} (${dm(s)} ${hm(s)}–${hm(e)})`,
  surprise: (ctx, aid) => `طلب تمام مفاجئ: ${A(ctx, aid)}`,
  saveAdjustment: (ctx, x) => `${x.amount < 0 ? 'خصم' : 'مكافأة'} ${Math.abs(x.amount)} ج لـ ${G(ctx, x.guard_id)}${x.reason ? ` — ${x.reason}` : ''}`,
  deleteAdjustment: (ctx, id) => { const x = ctx.data.adjustments.find((y) => y.id === id); return `مسح ${x?.amount < 0 ? 'خصم' : 'مكافأة'} ${G(ctx, x?.guard_id)}`; },
  sendSummary: () => 'بعت ملخص اليوم للمالك',
  sendDaily: () => 'بعت التكليف اليومي للبدلاء',
};
