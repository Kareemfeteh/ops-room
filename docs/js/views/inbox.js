// محتاج تدخلك: طوارئ، رنّتين، رسايل مش مفهومة، مفيش بديل، بلّغ العميل
import { esc, span, ago, tel, badge, INBOX_KIND, hm, pill } from '../ui.js?v=4';
import { icon } from '../icons.js?v=4';

export const title = 'محتاج تدخلك';

export function render(ctx) {
  const now = ctx.now();
  const items = ctx.data.inbox.filter((i) => ctx.areaOk(i.area_id));
  const open = items.filter((i) => i.status === 'open')
    .sort((a, b) => a.priority - b.priority || new Date(b.created_at) - new Date(a.created_at));
  const done = items.filter((i) => i.status === 'resolved')
    .sort((a, b) => new Date(b.resolved_at || b.created_at) - new Date(a.resolved_at || a.created_at)).slice(0, 15);

  return `
    ${open.length ? open.map((i) => card(ctx, i, now)).join('') : '<div class="empty">مفيش حاجة مستنياك دلوقتي.</div>'}
    ${done.length ? `<div class="section-title">اتحلّت مؤخراً</div>
      <div class="scroll-x"><table class="t"><tr><th>النوع</th><th>الموضوع</th><th>الفرد</th><th>النتيجة</th><th>الوقت</th></tr>
      ${done.map((i) => `<tr><td>${badge(INBOX_KIND, i.kind)}</td><td>${esc(i.title)}</td>
        <td>${esc(ctx.idx.guard.get(i.guard_id)?.name || '')}</td><td>${esc(i.outcome || '—')}${i.outcome_note ? `<div class="muted">${esc(i.outcome_note)}</div>` : ''}</td><td class="muted">${ago(i.created_at, now)}</td></tr>`).join('')}
      </table></div>` : ''}`;
}

function card(ctx, i, now) {
  const g = ctx.idx.guard.get(i.guard_id);
  const s = ctx.idx.site.get(i.site_id);
  const a = i.assignment_id && ctx.idx.assignment.get(i.assignment_id);
  const replying = ctx.state.replyTo === i.id;
  const extra = [];
  const callKind = ['call_requested', 'surprise', 'emergency'].includes(i.kind);
  const logging = ctx.state.outcomeFor === i.id;
  if (callKind && g?.phone) extra.push(`<a class="btn sm ok" href="tel:+${esc(g.phone)}">${icon('phone')} كلّمه</a>`);
  if (callKind && !logging) extra.push(`<button class="btn sm primary" data-act="outcome" data-id="${i.id}">سجّل نتيجة المكالمة</button>`);
  if (['no_candidate', 'escalation'].includes(i.kind) && a) extra.push(`<button class="btn sm primary" data-act="openPick" data-id="${a.id}">اختار بديل بنفسك</button>`);
  return `
  <div class="card item ${i.priority === 0 ? 'prio0' : ''}">
    <div style="flex:1">
      <div class="row">${badge(INBOX_KIND, i.kind)} <b>${esc(i.title)}</b> <span class="muted">${ago(i.created_at, now)}</span></div>
      ${i.body ? `<div style="margin:4px 0">${esc(i.body)}</div>` : ''}
      <div class="muted">${g ? `${esc(g.name)} · ${tel(g.phone)}` : ''}${s ? ` · ${esc(s.name)}` : ''}${a ? ` · شيفت ${span(a.starts_at, a.ends_at)} ${pill(a.status)}` : ''}</div>
      ${logging ? outcomeForm(i, a) : ''}
      ${replying && g ? `
        <form data-form="reply" style="margin-top:8px">
          <input type="hidden" name="guard" value="${g.id}"><input type="hidden" name="inbox" value="${i.id}">
          <textarea name="body" required placeholder="الرد اللي هيوصل للفرد"></textarea>
          <div class="row" style="margin-top:6px"><button class="btn primary sm" type="submit">ابعت واقفل</button>
          <button class="btn sm" type="button" data-act="cancelReply">إلغاء</button></div>
        </form>` : ''}
    </div>
    <div class="acts" style="display:flex;flex-direction:column;gap:4px;align-items:flex-end">
      ${extra.join('')}
      ${g && !replying ? `<button class="btn sm" data-act="reply" data-id="${i.id}">رد</button>` : ''}
      ${callKind ? '' : `<button class="btn sm" data-act="resolve" data-id="${i.id}">اتحلّت</button>`}
    </div>
  </div>`;
}

const OUTCOMES = {
  call_requested: [['present', 'حاضر في الموقع وكله تمام'], ['absent', 'مش هيكمل / مش جاي — محتاج بديل'], ['site', 'مشكلة في الموقع واتحلّت'],
    ['personal', 'طلب شخصي (سلفة، إجازة، مرتب)'], ['noanswer', 'مابيردش'], ['other', 'حاجة تانية']],
  surprise: [['present', 'في الموقع (اتأكدت بالمكالمة)'], ['absent', 'مش في الموقع — محتاج بديل'], ['noanswer', 'مابيردش'], ['other', 'حاجة تانية']],
  emergency: [['handled', 'اتعامل معاه'], ['police', 'اتبلّغ البوليس / الإسعاف'], ['false', 'بلاغ غلط'], ['other', 'حاجة تانية']],
};
function outcomeForm(i, a) {
  const list = OUTCOMES[i.kind] || OUTCOMES.call_requested;
  return `<form data-form="outcome" style="margin-top:8px">
    <input type="hidden" name="inbox" value="${i.id}"><input type="hidden" name="assignment" value="${a?.id || ''}">
    <div class="row">${list.map(([k, l], n) => `<label class="chk"><input type="radio" name="o" value="${k}" ${n === 0 ? 'checked' : ''}> ${l}</label>`).join('')}</div>
    <textarea name="note" placeholder="ملاحظة (اختياري): قال إيه؟" style="margin-top:6px"></textarea>
    <div class="row" style="margin-top:6px"><button class="btn primary sm" type="submit">سجّل واقفل</button>
    <button class="btn sm" type="button" data-act="cancelOutcome">إلغاء</button></div>
    ${a ? '<p class="muted small">«حاضر» بيسجّله حاضر، و«محتاج بديل» بيسجّله غائب والنظام بيدوّر على بديل.</p>' : ''}
  </form>`;
}

export const actions = {
  outcome: async (ctx, el) => { ctx.state.outcomeFor = el.dataset.id; },
  cancelOutcome: async (ctx) => { ctx.state.outcomeFor = null; },
  resolve: async (ctx, el) => { await ctx.api.resolveInbox(el.dataset.id); return 'اتقفلت'; },
  reply: async (ctx, el) => { ctx.state.replyTo = el.dataset.id; },
  cancelReply: async (ctx) => { ctx.state.replyTo = null; },
  present: async (ctx, el) => { await ctx.api.setAssignmentStatus(el.dataset.id, 'checked_in'); await ctx.api.resolveInbox(el.dataset.inbox); return 'اتسجّل حاضر'; },
  absent: async (ctx, el) => { await ctx.api.setAssignmentStatus(el.dataset.id, 'absent'); await ctx.api.resolveInbox(el.dataset.inbox); return 'النظام بيدوّر على بديل'; },
};

export const forms = {
  outcome: async (ctx, fd) => {
    const i = ctx.data.inbox.find((x) => x.id === fd.get('inbox'));
    const o = fd.get('o'), aid = fd.get('assignment'), note = String(fd.get('note') || '').trim() || null;
    const label = (OUTCOMES[i.kind] || OUTCOMES.call_requested).find(([k]) => k === o)?.[1] || o;
    const a = aid && ctx.idx.assignment.get(aid);
    if (a && o === 'present' && a.status !== 'checked_in') await ctx.api.setAssignmentStatus(aid, 'checked_in', note);
    if (a && o === 'absent' && !['absent', 'replaced'].includes(a.status)) await ctx.api.setAssignmentStatus(aid, 'absent', note);
    await ctx.api.resolveInbox(i.id, label, note);
    ctx.state.outcomeFor = null;
    return o === 'absent' ? 'اتسجّل، والنظام بيدوّر على بديل' : 'النتيجة اتسجّلت';
  },
  reply: async (ctx, fd) => {
    await ctx.api.sendText(fd.get('guard'), String(fd.get('body')).trim());
    await ctx.api.resolveInbox(fd.get('inbox'));
    ctx.state.replyTo = null;
    return 'الرد اتبعت';
  },
};
