// البدلاء: مين اتعرض عليه، رد بإيه، وتقدر تختار بنفسك
import { esc, span, hm, dm, mins, badge, REPL_STATUS, OFFER_STATUS, channelLabel, tel } from '../ui.js?v=6';
import { icon } from '../icons.js?v=6';
import { reqTags } from './sites.js?v=6';

export const title = 'البدلاء';
const T = (x) => new Date(x).getTime();

export function render(ctx) {
  const d = ctx.data, now = ctx.now();
  const rows = d.replacements.map((r) => {
    const a = ctx.idx.assignment.get(r.assignment_id);
    const s = a && ctx.idx.site.get(a.site_id);
    return { r, a, s };
  }).filter((x) => x.a && x.s && true);
  const order = { escalated: 0, open: 1, filled: 2, cancelled: 3 };
  rows.sort((x, y) => order[x.r.status] - order[y.r.status] || T(y.r.created_at) - T(x.r.created_at));
  const active = rows.filter((x) => ['open', 'escalated'].includes(x.r.status));
  const past = rows.filter((x) => !['open', 'escalated'].includes(x.r.status)).slice(0, 20);
  return `
    <p class="muted">النظام بيعرض الشيفت على فرد واحد في المرة، حسب شروط الموقع (تصريح، مؤهل، تجنيد، سن، فيش) والتفضيلات والالتزام، ويستنى رده. لو محدش وافق، بيوصلك هنا.</p>
    ${active.length ? active.map((x) => card(ctx, x, now)).join('') : '<div class="empty">مفيش بحث عن بديل شغال دلوقتي.</div>'}
    ${past.length ? `<div class="section-title">اللي خلص</div>${past.map((x) => card(ctx, x, now, true)).join('')}` : ''}`;
}

function card(ctx, { r, a, s }, now, compact = false) {
  const orig = ctx.idx.guard.get(a.guard_id);
  const offers = ctx.data.offers.filter((o) => o.request_id === r.id).sort((x, y) => T(x.sent_at) - T(y.sent_at));
  const filled = r.filled_assignment_id && ctx.idx.assignment.get(r.filled_assignment_id);
  const max = ctx.data.settings.max_offer_attempts;
  const cands = ctx.state.cands?.[r.id];
  const timeline = offers.length ? `<ul class="timeline">${offers.map((o) => {
    const g = ctx.idx.guard.get(o.guard_id);
    return `<li>${badge(OFFER_STATUS, o.status)} ${esc(g?.name)} <span class="muted">· ${channelLabel(g?.channel)} · اتبعت ${hm(o.sent_at)}${o.status === 'pending' ? ` · <span data-until="${o.expires_at}">فاضل ${mins(T(o.expires_at) - now)}</span>` : ''}</span></li>`;
  }).join('')}</ul>` : '<div class="muted">لسه ماتعرضش على حد.</div>';

  return `
  <div class="card">
    <div class="spread">
      <div><b>${esc(s.name)}</b> <span class="muted">· ${dm(a.starts_at)} ${span(a.starts_at, a.ends_at)} · بدل ${esc(orig?.name)}${a.note ? ` (${esc(a.note)})` : ''}</span></div>
      ${badge(REPL_STATUS, r.status)}
    </div>
    ${compact ? (filled ? `<div class="muted">البديل: ${esc(ctx.idx.guard.get(filled.guard_id)?.name)}</div>` : '') : `
      <div class="muted small">محاولات: ${r.attempts} من ${max}${r.deadline ? ` · آخر وقت: ${hm(r.deadline)}` : ''}${reqTags(s).length ? ` · شروط: ${esc(reqTags(s).join('، '))}` : ''}</div>
      ${timeline}
      <div class="row" style="margin-top:8px">
        <button class="btn sm primary" data-act="openPick" data-id="${a.id}">${icon('swap')} اختار بنفسك (مع أسباب الرفض)</button>
        <button class="btn sm" data-act="openSite" data-id="${s.id}">${icon('building')} الموقع</button>
      </div>
      ${cands ? candList(ctx, r, cands) : ''}`}
  </div>`;
}

function candList(ctx, r, cands) {
  if (!cands.length) {
    return `<div class="banner" style="margin-top:8px"><span>مفيش حد مستوفي الشروط ومتاح. ممكن تكلّم العميل يطلّع تصريح طارئ، أو تسحب حد من موقع أقل حساسية.</span></div>`;
  }
  return `<div class="scroll-x" style="margin-top:8px"><table class="t">
    <tr><th>الفرد</th><th>ليه مناسب</th><th></th></tr>
    ${cands.slice(0, 8).map((c) => `<tr>
      <td>${esc(c.name)} <span class="muted">${tel(c.phone)} · ${channelLabel(c.channel)}</span></td>
      <td class="muted">${[c.preferred && 'بيفضّل الموقع', c.is_floater && 'بديل راحات'].filter(Boolean).join(' · ') || '—'}</td>
      <td><button class="btn sm primary" data-act="offer" data-req="${r.id}" data-guard="${c.guard_id}">اعرض عليه</button></td></tr>`).join('')}
  </table></div>`;
}

export const actions = {
  loadCands: async (ctx, el) => {
    ctx.state.cands = ctx.state.cands || {};
    ctx.state.cands[el.dataset.id] = await ctx.api.candidates(el.dataset.id);
  },
  offer: async (ctx, el) => {
    await ctx.api.managerOffer(el.dataset.req, el.dataset.guard);
    delete ctx.state.cands?.[el.dataset.req];
    return 'العرض اتبعت';
  },
};
