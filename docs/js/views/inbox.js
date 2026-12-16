// محتاج تدخلك: طوارئ، رنّتين، رسايل مش مفهومة، مفيش بديل، بلّغ العميل
import { esc, span, ago, tel, badge, INBOX_KIND, hm, pill } from '../ui.js?v=2';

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
      <div class="scroll-x"><table class="t"><tr><th>النوع</th><th>الموضوع</th><th>الفرد</th><th>الوقت</th></tr>
      ${done.map((i) => `<tr><td>${badge(INBOX_KIND, i.kind)}</td><td>${esc(i.title)}</td>
        <td>${esc(ctx.idx.guard.get(i.guard_id)?.name || '')}</td><td class="muted">${ago(i.created_at, now)}</td></tr>`).join('')}
      </table></div>` : ''}`;
}

function card(ctx, i, now) {
  const g = ctx.idx.guard.get(i.guard_id);
  const s = ctx.idx.site.get(i.site_id);
  const a = i.assignment_id && ctx.idx.assignment.get(i.assignment_id);
  const replying = ctx.state.replyTo === i.id;
  const extra = [];
  if (i.kind === 'call_requested' && a && a.status === 'needs_manager') {
    extra.push(`<button class="btn sm ok" data-act="present" data-id="${a.id}" data-inbox="${i.id}">طلع حاضر</button>`);
    extra.push(`<button class="btn sm bad" data-act="absent" data-id="${a.id}" data-inbox="${i.id}">محتاج بديل</button>`);
  }
  if (['no_candidate', 'escalation'].includes(i.kind) && a) extra.push(`<button class="btn sm primary" data-act="openPick" data-id="${a.id}">اختار بديل بنفسك</button>`);
  return `
  <div class="card item ${i.priority === 0 ? 'prio0' : ''}">
    <div style="flex:1">
      <div class="row">${badge(INBOX_KIND, i.kind)} <b>${esc(i.title)}</b> <span class="muted">${ago(i.created_at, now)}</span></div>
      ${i.body ? `<div style="margin:4px 0">${esc(i.body)}</div>` : ''}
      <div class="muted">${g ? `${esc(g.name)} · ${tel(g.phone)}` : ''}${s ? ` · ${esc(s.name)}` : ''}${a ? ` · شيفت ${span(a.starts_at, a.ends_at)} ${pill(a.status)}` : ''}</div>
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
      <button class="btn sm" data-act="resolve" data-id="${i.id}">اتحلّت</button>
    </div>
  </div>`;
}

export const actions = {
  resolve: async (ctx, el) => { await ctx.api.resolveInbox(el.dataset.id); return 'اتقفلت'; },
  reply: async (ctx, el) => { ctx.state.replyTo = el.dataset.id; },
  cancelReply: async (ctx) => { ctx.state.replyTo = null; },
  present: async (ctx, el) => { await ctx.api.setAssignmentStatus(el.dataset.id, 'checked_in'); await ctx.api.resolveInbox(el.dataset.inbox); return 'اتسجّل حاضر'; },
  absent: async (ctx, el) => { await ctx.api.setAssignmentStatus(el.dataset.id, 'absent'); await ctx.api.resolveInbox(el.dataset.inbox); return 'النظام بيدوّر على بديل'; },
};

export const forms = {
  reply: async (ctx, fd) => {
    await ctx.api.sendText(fd.get('guard'), String(fd.get('body')).trim());
    await ctx.api.resolveInbox(fd.get('inbox'));
    ctx.state.replyTo = null;
    return 'الرد اتبعت';
  },
};
