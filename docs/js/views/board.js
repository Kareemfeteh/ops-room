// اللوحة: لمبات حالة لكل موقع، أرقام اليوم، البدلاء الفاضيين للسحب، تنبيهات الورق، وملخص اليوم
import { esc, hm, span, inMins, pill, channelLabel, dm, REPL_STATUS, badge } from '../ui.js?v=2';
import { icon } from '../icons.js?v=2';
import { todaysAssignments, paperwork, replacementFor, pendingOfferFor, bench } from './shared.js?v=2';

export const title = 'اللوحة';

const T = (x) => new Date(x).getTime();
const WORST = { bad: 4, mgr: 3, warn: 2, ok: 1, none: 0 };
const tone = (status) => ({ absent: 'bad', needs_manager: 'mgr', late: 'warn', checked_in: 'ok' }[status] || 'none');

export function summaryText(ctx) {
  const list = todaysAssignments(ctx).filter((a) => a.status !== 'cancelled');
  const grace = (ctx.data.settings.grace_minutes || 15) * 60000;
  const ids = new Set(list.map((a) => a.id));
  const reps = ctx.data.replacements.filter((r) => ids.has(r.assignment_id));
  const n = (f) => list.filter(f).length;
  return `ملخص ${dm(ctx.now())}: ${n((a) => !a.replaces_assignment_id)} شيفت. حضور ${n((a) => a.status === 'checked_in')}، `
    + `غياب ${n((a) => ['absent', 'replaced'].includes(a.status) && a.note !== 'إجازة')}، تأخير ${n((a) => a.checked_in_at && T(a.checked_in_at) > T(a.starts_at) + grace)}. `
    + `بدلاء اتغطّوا ${reps.filter((r) => r.status === 'filled').length}، ومحتاجين تدخل ${reps.filter((r) => r.status === 'escalated').length}. `
    + `طلبات مستنية قرار ${ctx.data.requests.filter((r) => r.status === 'pending').length}، وطوارئ ${ctx.data.inbox.filter((i) => i.kind === 'emergency' && T(i.created_at) > ctx.now() - 86400e3).length}.`;
}

export function render(ctx) {
  const d = ctx.data;
  const list = todaysAssignments(ctx);
  const active = list.filter((a) => !['cancelled', 'replaced'].includes(a.status));
  const count = (s) => active.filter((a) => a.status === s).length;
  const openInbox = d.inbox.filter((i) => i.status === 'open');
  const emerg = openInbox.filter((i) => i.kind === 'emergency').length;
  const calls = openInbox.filter((i) => i.kind === 'call_requested').length;
  const noCand = openInbox.filter((i) => ['no_candidate', 'escalation'].includes(i.kind)).length;
  const pendingReq = d.requests.filter((r) => r.status === 'pending').length;
  const papers = paperwork(ctx, 30);
  const expired = papers.filter((p) => p.expired).length;

  const alerts = [
    emerg && `<a class="alert st-bad" href="#/inbox">${icon('alert')} طوارئ: ${emerg}</a>`,
    noCand && `<a class="alert st-bad" href="#/replacements">${icon('swap')} محتاج بديل يدوي: ${noCand}</a>`,
    calls && `<a class="alert st-mgr" href="#/inbox">${icon('phone')} محتاج مكالمة: ${calls}</a>`,
    pendingReq && `<a class="alert st-warn" href="#/requests">${icon('file')} طلبات مستنية قرارك: ${pendingReq}</a>`,
    papers.length && `<a class="alert ${expired ? 'st-bad' : 'st-info'}" href="#/board" data-act="togglePapers">${icon('calendar')} ورق هينتهي: ${papers.length}${expired ? ` (منتهي ${expired})` : ''}</a>`,
  ].filter(Boolean).join('');

  const sites = d.sites.filter((s) => s.active);
  const bySite = sites.map((s) => {
    const rows = list.filter((a) => a.site_id === s.id);
    const worst = rows.filter((a) => !['cancelled', 'replaced'].includes(a.status))
      .reduce((w, a) => (WORST[tone(a.status)] > WORST[w] ? tone(a.status) : w), 'none');
    return { s, rows, worst };
  }).filter((x) => x.rows.length)
    .sort((x, y) => WORST[y.worst] - WORST[x.worst] || x.s.name.localeCompare(y.s.name, 'ar'));
  const idle = sites.filter((s) => !list.some((a) => a.site_id === s.id));
  const free = bench(ctx);

  return `
    ${alerts ? `<div class="alerts">${alerts}</div>` : ''}
    ${ctx.state.papers && papers.length ? `<div class="card"><div class="spread"><h3>ورق هينتهي خلال 30 يوم</h3><button class="btn sm ghost" data-act="togglePapers">${icon('close')}</button></div>
      <table class="t"><tr><th>الفرد</th><th>إيه</th><th>الموقع</th><th>لحد</th></tr>
      ${papers.map((p) => `<tr class="click" data-act="openGuard" data-id="${p.guard.id}"><td>${esc(p.guard.name)}</td><td>${p.kind}</td><td>${esc(p.site?.name || '—')}</td>
        <td>${dm(p.date)} ${p.expired ? '<span class="pill st-bad">منتهي</span>' : ''}</td></tr>`).join('')}</table></div>` : ''}
    <div class="hero">
      <div class="stat ok"><span class="muted">حاضر</span><b>${count('checked_in')}</b></div>
      <div class="stat"><span class="muted">مجدول</span><b>${count('scheduled')}</b></div>
      <div class="stat warn"><span class="muted">متأخر</span><b>${count('late')}</b></div>
      <div class="stat bad"><span class="muted">غائب</span><b>${count('absent')}</b></div>
      <div class="stat mgr"><span class="muted">محتاج مدير</span><b>${count('needs_manager')}</b></div>
    </div>
    <div class="bench">
      <div class="spread"><b>${icon('users')} فاضيين دلوقتي</b><span class="muted small">اسحب اسم على شيفت عشان تعرضه عليه، أو دوس «اختار بديل»</span></div>
      <div class="chips" style="margin-top:8px">${free.length ? free.slice(0, 18).map(({ g, offered }) =>
        `<span class="chip" draggable="true" data-drag-guard="${g.id}" data-act="openGuard" data-id="${g.id}" title="${g.is_floater ? 'بديل راحات' : 'فرد'} · ${channelLabel(g.channel)}">
          ${icon('drag')}${esc(g.name)}${g.is_floater ? ' <span class="tag gold">بديل</span>' : ''}${offered ? ' <span class="tag warn">معروض عليه</span>' : ''}</span>`).join('')
        : '<span class="muted">مفيش حد فاضي</span>'}</div>
    </div>
    ${bySite.length ? `<div class="grid">${bySite.map((x) => siteCard(ctx, x)).join('')}</div>`
      : '<div class="empty">مفيش شيفتات انهارده. ضيف من «الجدول».</div>'}
    ${idle.length ? `<p class="muted">مواقع من غير شيفتات انهارده: ${idle.map((s) => esc(s.name)).join('، ')}</p>` : ''}
    <div class="card">
      <div class="spread"><h3>${icon('report')} ملخص اليوم للمالك</h3>
        ${ctx.live ? '' : '<button class="btn sm" data-act="sendSummary">ابعته دلوقتي</button>'}</div>
      <p style="margin:6px 0">${esc(summaryText(ctx))}</p>
      <p class="muted small">${d.settings.owner_phone ? `بيتبعت لوحده على واتساب الساعة ${d.settings.summary_hour}:00.` : 'حط رقم المالك في الإعدادات عشان يتبعت لوحده كل يوم.'}</p>
    </div>`;
}

function siteCard(ctx, { s, rows, worst }) {
  const tags = [
    s.supervised ? '<span class="tag">فيه مشرف</span>' : '<span class="tag warn" title="الحضور مُبلَّغ بس، مفيش حد يأكّده">من غير مشرف</span>',
    s.permit_required ? '<span class="tag gold">تصريح مسبق</span>' : '',
    s.sensitive ? '<span class="tag gold">حساس</span>' : '',
  ].join('');
  return `
  <div class="card site ${worst === 'none' ? '' : worst}">
    <div class="head" data-act="openSite" data-id="${s.id}"><span class="light ${worst === 'none' ? '' : worst}"></span><h3>${esc(s.name)}</h3>${icon('building')}</div>
    <div class="tags">${tags}</div>
    ${rows.map((a) => shiftRow(ctx, a)).join('')}
  </div>`;
}

function shiftRow(ctx, a) {
  const g = ctx.idx.guard.get(a.guard_id) || { name: '؟' };
  const r = replacementFor(ctx, a.id);
  const now = ctx.now();
  const bits = [span(a.starts_at, a.ends_at), channelLabel(g.channel)];
  if (a.checked_in_at) bits.push(`تمام <span class="ltr">${hm(a.checked_in_at)}</span> ${a.checkin_channel === 'landline' ? 'من تليفون الموقع' : ''} · ${a.verified ? 'متأكد' : 'مُبلَّغ'}`);
  else if (a.status === 'scheduled' && T(a.starts_at) > now) bits.push(`يبدأ بعد ${inMins(T(a.starts_at) - now)}`);
  if (a.note) bits.push(esc(a.note));
  let replLine = '';
  if (r) {
    const off = pendingOfferFor(ctx, r.id);
    const filled = r.filled_assignment_id && ctx.idx.assignment.get(r.filled_assignment_id);
    replLine = `<div class="small">${badge(REPL_STATUS, r.status)}
      ${off ? ` معروض على ${esc(ctx.idx.guard.get(off.guard_id)?.name)} · <span data-until="${off.expires_at}"></span>` : ''}
      ${filled ? ` البديل: ${esc(ctx.idx.guard.get(filled.guard_id)?.name)}` : ''}</div>`;
  }
  const can = !['cancelled', 'replaced'].includes(a.status);
  const acts = [];
  if (can && a.status !== 'checked_in') acts.push(`<button class="btn sm ok" data-act="present" data-id="${a.id}">${icon('check')} حاضر</button>`);
  if (can && !['absent', 'checked_in'].includes(a.status)) acts.push(`<button class="btn sm bad" data-act="absent" data-id="${a.id}">غائب</button>`);
  if (can && a.status !== 'checked_in' && !(r && r.status === 'filled')) acts.push(`<button class="btn sm" data-act="openPick" data-id="${a.id}">${icon('swap')} اختار بديل</button>`);
  if (g.phone && can) acts.push(`<a class="btn sm ghost" href="tel:+${esc(g.phone)}" title="اتصال">${icon('phone')}</a>`);
  const droppable = can && a.status !== 'checked_in' && !(r && r.status === 'filled');
  return `
  <div class="shift" ${droppable ? `data-drop-assignment="${a.id}"` : ''}>
    <div class="top">
      <div><span class="who" data-act="openGuard" data-id="${g.id}">${esc(g.name)}</span> ${g.role === 'supervisor' ? '<span class="tag">مشرف</span>' : ''}${a.replaces_assignment_id ? '<span class="tag gold">بديل</span>' : ''}</div>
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
  togglePapers: async (ctx) => { ctx.state.papers = !ctx.state.papers; },
  sendSummary: async (ctx) => {
    if (!ctx.data.settings.owner_phone) throw new Error('حط رقم المالك في الإعدادات الأول');
    await ctx.api.sendSummary(summaryText(ctx));
    return 'الملخص اتبعت للمالك';
  },
};
