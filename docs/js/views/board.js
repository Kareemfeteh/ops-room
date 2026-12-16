// اللوحة: كل المواقع انهارده بالألوان، وأزرار سريعة للمدير
import { esc, hm, span, inMins, pill, channelLabel, STATUS, REPL_STATUS, badge } from '../ui.js';
import { todaysAssignments, approvedReserves, expiringPermits, replacementFor, pendingOfferFor } from './shared.js';

export const title = 'اللوحة';

const T = (x) => new Date(x).getTime();
const WORST = { bad: 4, mgr: 3, warn: 2, ok: 1, none: 0 };
const tone = (status) => ({ absent: 'bad', needs_manager: 'mgr', late: 'warn', checked_in: 'ok' }[status] || 'none');

export function render(ctx) {
  const d = ctx.data;
  const list = todaysAssignments(ctx);
  const active = list.filter((a) => !['cancelled', 'replaced'].includes(a.status));
  const count = (s) => active.filter((a) => a.status === s).length;
  const openInbox = d.inbox.filter((i) => i.status === 'open' && ctx.areaOk(i.area_id));
  const emerg = openInbox.filter((i) => i.kind === 'emergency').length;
  const calls = openInbox.filter((i) => i.kind === 'call_requested').length;
  const noCand = openInbox.filter((i) => i.kind === 'no_candidate').length;
  const pendingReq = d.requests.filter((r) => r.status === 'pending' && ctx.areaOk(ctx.idx.guard.get(r.guard_id)?.area_id)).length;
  const expiring = expiringPermits(ctx, 30).length;

  const alerts = [
    emerg && `<a class="alert st-bad" href="#/inbox">طوارئ: ${emerg}</a>`,
    noCand && `<a class="alert st-bad" href="#/inbox">مفيش بديل: ${noCand}</a>`,
    calls && `<a class="alert st-mgr" href="#/inbox">محتاج مكالمة: ${calls}</a>`,
    pendingReq && `<a class="alert st-warn" href="#/requests">طلبات مستنية قرارك: ${pendingReq}</a>`,
    expiring && `<a class="alert st-info" href="#/sites">تصاريح هتنتهي قريب: ${expiring}</a>`,
  ].filter(Boolean).join('');

  const sites = d.sites.filter((s) => s.active && ctx.areaOk(s.area_id));
  const bySite = sites.map((s) => {
    const rows = list.filter((a) => a.site_id === s.id);
    const worst = rows.filter((a) => !['cancelled', 'replaced'].includes(a.status))
      .reduce((w, a) => (WORST[tone(a.status)] > WORST[w] ? tone(a.status) : w), 'none');
    return { s, rows, worst };
  }).filter((x) => x.rows.length)
    .sort((x, y) => WORST[y.worst] - WORST[x.worst] || x.s.name.localeCompare(y.s.name, 'ar'));
  const idle = sites.filter((s) => !list.some((a) => a.site_id === s.id));

  return `
    ${alerts ? `<div class="alerts">${alerts}</div>` : ''}
    <div class="summary">
      <div class="stat ok"><span class="muted">حاضر</span><b>${count('checked_in')}</b></div>
      <div class="stat"><span class="muted">مجدول</span><b>${count('scheduled')}</b></div>
      <div class="stat warn"><span class="muted">متأخر</span><b>${count('late')}</b></div>
      <div class="stat bad"><span class="muted">غائب</span><b>${count('absent')}</b></div>
      <div class="stat mgr"><span class="muted">محتاج مدير</span><b>${count('needs_manager')}</b></div>
    </div>
    ${bySite.length ? `<div class="grid">${bySite.map((x) => siteCard(ctx, x)).join('')}</div>`
      : '<div class="empty">مفيش شيفتات انهارده في المنطقة دي. ضيف من «الجدول».</div>'}
    ${idle.length ? `<p class="muted">مواقع من غير شيفتات انهارده: ${idle.map((s) => esc(s.name)).join('، ')}</p>` : ''}
  `;
}

function siteCard(ctx, { s, rows, worst }) {
  const reserves = s.permit_required ? approvedReserves(ctx, s) : null;
  const tags = [
    s.supervised ? '<span class="tag">فيه مشرف</span>' : '<span class="tag warn" title="الحضور مُبلَّغ بس، مفيش حد يأكّده">من غير مشرف</span>',
    s.permit_required ? '<span class="tag">تصريح مسبق</span>' : '',
    s.sensitive ? '<span class="tag">حساس</span>' : '',
    reserves ? `<span class="tag ${reserves.length < 2 ? 'bad' : ''}" title="أفراد عندهم تصريح ساري للموقع">معتمدين: ${reserves.length}</span>` : '',
  ].join('');
  return `
  <div class="card site ${worst === 'none' ? '' : worst}">
    <div class="spread"><h3>${esc(s.name)}</h3><span class="muted">${esc(ctx.idx.area.get(s.area_id)?.name || '')}</span></div>
    <div style="margin-bottom:6px">${tags}</div>
    ${rows.map((a) => shiftRow(ctx, a)).join('')}
  </div>`;
}

function shiftRow(ctx, a) {
  const g = ctx.idx.guard.get(a.guard_id) || { name: '؟' };
  const r = replacementFor(ctx, a.id);
  const now = ctx.now();
  const bits = [`${span(a.starts_at, a.ends_at)}`, channelLabel(g.channel)];
  if (a.checked_in_at) bits.push(`تمام <span class="ltr">${hm(a.checked_in_at)}</span> ${a.checkin_channel === 'landline' ? 'من تليفون الموقع' : ''} · ${a.verified ? 'متأكد' : 'مُبلَّغ'}`);
  else if (a.status === 'scheduled' && T(a.starts_at) > now) bits.push(`يبدأ بعد ${inMins(T(a.starts_at) - now)}`);
  if (a.note) bits.push(esc(a.note));
  let replLine = '';
  if (r) {
    const off = pendingOfferFor(ctx, r.id);
    const filled = r.filled_assignment_id && ctx.idx.assignment.get(r.filled_assignment_id);
    replLine = `<div class="small">${badge(REPL_STATUS, r.status)}
      ${off ? ` معروض على ${esc(ctx.idx.guard.get(off.guard_id)?.name)}` : ''}
      ${filled ? ` البديل: ${esc(ctx.idx.guard.get(filled.guard_id)?.name)}` : ''}
      <a href="#/replacements" class="small">التفاصيل</a></div>`;
  }
  const can = !['cancelled', 'replaced'].includes(a.status);
  const acts = [];
  if (can && a.status !== 'checked_in') acts.push(`<button class="btn sm ok" data-act="present" data-id="${a.id}">حاضر</button>`);
  if (can && a.status !== 'absent') acts.push(`<button class="btn sm bad" data-act="absent" data-id="${a.id}">غائب</button>`);
  if (a.status === 'absent' && (!r || r.status === 'cancelled')) acts.push(`<button class="btn sm" data-act="replace" data-id="${a.id}">دوّر على بديل</button>`);
  if (g.phone && can) acts.push(`<a class="btn sm" href="tel:+${esc(g.phone)}">اتصال</a>`);
  return `
  <div class="shift">
    <div class="top">
      <div><span class="who">${esc(g.name)}</span> ${g.role === 'supervisor' ? '<span class="tag">مشرف</span>' : ''}${a.replaces_assignment_id ? '<span class="tag">بديل</span>' : ''}</div>
      ${pill(a.status)}
    </div>
    <div class="muted">${bits.join(' · ')}</div>
    ${replLine}
    ${acts.length ? `<div class="acts">${acts.join('')}</div>` : ''}
  </div>`;
}

export const actions = {
  present: async (ctx, el) => { await ctx.api.setAssignmentStatus(el.dataset.id, 'checked_in'); return 'اتسجّل حاضر'; },
  absent: async (ctx, el) => {
    await ctx.api.setAssignmentStatus(el.dataset.id, 'absent');
    return ctx.data.settings.auto_replace ? 'اتسجّل غائب، والنظام بيدوّر على بديل' : 'اتسجّل غائب';
  },
  replace: async (ctx, el) => { await ctx.api.startReplacement(el.dataset.id); return 'النظام بيدوّر على بديل'; },
};
export { STATUS };
