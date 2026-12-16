// اللوحة: مستوى كل موقع، الورديات المكشوفة، الخط الزمني، الأحداث اللحظية، والبدلاء الفاضيين للسحب
import { esc, hm, inMins, pill, channelLabel, dm, REPL_STATUS, badge, STATUS } from '../ui.js?v=3';
import { icon } from '../icons.js?v=3';
import { todaysAssignments, paperwork, replacementFor, pendingOfferFor, bench, dayBounds, siteGaps, upcomingGaps, PATTERNS } from './shared.js?v=3';

export const title = 'اللوحة';

const T = (x) => new Date(x).getTime();
const WORST = { bad: 4, mgr: 3, warn: 2, ok: 1, none: 0 };
const tone = (status) => ({ absent: 'bad', needs_manager: 'mgr', late: 'warn', checked_in: 'ok' }[status] || 'none');
const PAT_SHORT = { '24': '24س', '12': '2×12', '8': '3×8', custom: 'خاص' };
export const siteCode = (ctx, s) => 'S-' + String(ctx.data.sites.slice().sort((a, b) => String(a.id).localeCompare(String(b.id))).indexOf(s) + 1).padStart(2, '0');

export function summaryText(ctx) {
  const list = todaysAssignments(ctx).filter((a) => a.status !== 'cancelled');
  const grace = (ctx.data.settings.grace_minutes || 15) * 60000;
  const ids = new Set(list.map((a) => a.id));
  const reps = ctx.data.replacements.filter((r) => ids.has(r.assignment_id));
  const n = (f) => list.filter(f).length;
  return `ملخص ${dm(ctx.now())}: ${n((a) => !a.replaces_assignment_id)} شيفت. حضور ${n((a) => a.status === 'checked_in')}، `
    + `غياب ${n((a) => ['absent', 'replaced'].includes(a.status) && a.note !== 'إجازة')}، تأخير ${n((a) => a.checked_in_at && T(a.checked_in_at) > T(a.starts_at) + grace)}. `
    + `بدلاء اتغطّوا ${reps.filter((r) => r.status === 'filled').length}، ومحتاجين تدخل ${reps.filter((r) => r.status === 'escalated').length}. `
    + `ورديات مكشوفة ${upcomingGaps(ctx, 24).length}. طلبات مستنية قرار ${ctx.data.requests.filter((r) => r.status === 'pending').length}، `
    + `وطوارئ ${ctx.data.inbox.filter((i) => i.kind === 'emergency' && T(i.created_at) > ctx.now() - 86400e3).length}.`;
}

export function render(ctx) {
  const d = ctx.data, now = ctx.now();
  const list = todaysAssignments(ctx);
  const live = d.assignments.filter((a) => T(a.starts_at) <= now && T(a.ends_at) > now && !['cancelled', 'replaced'].includes(a.status));
  const count = (s) => live.filter((a) => a.status === s).length;
  const openInbox = d.inbox.filter((i) => i.status === 'open');
  const n = (k) => openInbox.filter((i) => k.includes(i.kind)).length;
  const pendingReq = d.requests.filter((r) => r.status === 'pending').length;
  const papers = paperwork(ctx, 30);
  const expired = papers.filter((p) => p.expired).length;
  const gaps = upcomingGaps(ctx, 24);

  const alerts = [
    n(['emergency']) && `<a class="alert st-bad" href="#/inbox">${icon('alert')} طوارئ: ${n(['emergency'])}</a>`,
    n(['device']) && `<a class="alert st-bad" href="#/inbox">${icon('device')} موبايل التمام فاصل</a>`,
    gaps.length && `<a class="alert st-bad" href="#/board" data-act="view" data-k="timeline">${icon('timeline')} ورديات مكشوفة: ${gaps.length}</a>`,
    n(['no_candidate', 'escalation']) && `<a class="alert st-bad" href="#/replacements">${icon('swap')} محتاج بديل يدوي: ${n(['no_candidate', 'escalation'])}</a>`,
    n(['call_requested', 'surprise']) && `<a class="alert st-mgr" href="#/inbox">${icon('phone')} محتاج مكالمة: ${n(['call_requested', 'surprise'])}</a>`,
    pendingReq && `<a class="alert st-warn" href="#/requests">${icon('file')} طلبات مستنية قرارك: ${pendingReq}</a>`,
    papers.length && `<a class="alert ${expired ? 'st-bad' : 'st-info'}" href="#/board" data-act="togglePapers">${icon('calendar')} ورق هينتهي: ${papers.length}${expired ? ` (منتهي ${expired})` : ''}</a>`,
  ].filter(Boolean).join('');

  const mode = ctx.state.boardView || 'cards';
  const free = bench(ctx);
  return `
    ${alerts ? `<div class="alerts">${alerts}</div>` : ''}
    ${ctx.state.papers && papers.length ? papersCard(papers) : ''}
    <div class="hero" style="grid-template-columns:repeat(auto-fit,minmax(118px,1fr))">
      <div class="stat ok"><span class="muted">حاضر دلوقتي</span><b>${count('checked_in')}</b></div>
      <div class="stat"><span class="muted">مستنيين تمام</span><b>${count('scheduled')}</b></div>
      <div class="stat warn"><span class="muted">متأخر</span><b>${count('late')}</b></div>
      <div class="stat bad"><span class="muted">غائب</span><b>${count('absent')}</b></div>
      <div class="stat mgr"><span class="muted">محتاج مدير</span><b>${count('needs_manager')}</b></div>
      <div class="stat ${gaps.length ? 'bad' : ''}"><span class="muted">مكشوف (24 س)</span><b>${gaps.length}</b></div>
    </div>
    <div class="board-wrap">
      <div>
        <div class="bench">
          <div class="spread"><b>${icon('users')} فاضيين دلوقتي</b><span class="muted small">اسحب اسم على شيفت أو وردية مكشوفة</span></div>
          <div class="chips" style="margin-top:8px">${free.length ? free.slice(0, 18).map(({ g, offered }) =>
            `<span class="chip" draggable="true" data-drag-guard="${g.id}" data-act="openGuard" data-id="${g.id}" title="${g.is_floater ? 'بديل راحات' : 'فرد'} · ${channelLabel(g.channel)}">
              ${icon('drag')}${esc(g.name)}${g.is_floater ? ' <span class="tag gold">بديل</span>' : ''}${offered ? ' <span class="tag warn">معروض عليه</span>' : ''}</span>`).join('')
            : '<span class="muted">مفيش حد فاضي</span>'}</div>
        </div>
        <div class="spread" style="margin-bottom:10px">
          <div class="viewtoggle">
            <button class="${mode === 'cards' ? 'on' : ''}" data-act="view" data-k="cards">${icon('grid')} المواقع</button>
            <button class="${mode === 'timeline' ? 'on' : ''}" data-act="view" data-k="timeline">${icon('timeline')} الخط الزمني</button>
          </div>
          ${mode === 'cards' ? `<button class="btn sm ghost" data-act="expandAll">${ctx.state.expandAll ? 'اقفل المواقع المتغطية' : 'افتح كل المواقع'}</button>` : ''}
        </div>
        ${mode === 'timeline' ? timeline(ctx) : cards(ctx, list)}
        <div class="card tac">
          <div class="spread"><h3>${icon('report')} ملخص اليوم للمالك</h3>
            ${ctx.live ? '' : '<button class="btn sm" data-act="sendSummary">ابعته دلوقتي</button>'}</div>
          <p style="margin:6px 0">${esc(summaryText(ctx))}</p>
          <p class="muted small">${d.settings.owner_phone ? `بيتبعت لوحده على واتساب الساعة ${d.settings.summary_hour}:00.` : 'حط رقم المالك في الإعدادات عشان يتبعت لوحده كل يوم.'}</p>
        </div>
      </div>
      ${feed(ctx)}
    </div>`;
}

function papersCard(papers) {
  return `<div class="card"><div class="spread"><h3>ورق هينتهي خلال 30 يوم</h3><button class="btn sm ghost" data-act="togglePapers">${icon('close')}</button></div>
    <table class="t"><tr><th>الفرد</th><th>إيه</th><th>الموقع</th><th>لحد</th></tr>
    ${papers.map((p) => `<tr class="click" data-act="openGuard" data-id="${p.guard.id}"><td>${esc(p.guard.name)}</td><td>${p.kind}</td><td>${esc(p.site?.name || '—')}</td>
      <td>${dm(p.date)} ${p.expired ? '<span class="pill st-bad">منتهي</span>' : ''}</td></tr>`).join('')}</table></div>`;
}

// ===== كروت المواقع =====
function cards(ctx, list) {
  const now = ctx.now();
  const [today] = dayBounds(now);
  const sites = ctx.data.sites.filter((s) => s.active);
  const rows = sites.map((s) => {
    const shifts = list.filter((a) => a.site_id === s.id);
    const gaps = [today - 86400e3, today].flatMap((dd) => siteGaps(ctx, s, dd)).filter((g) => g.end > now && g.start < today + 86400e3);
    let worst = shifts.filter((a) => !['cancelled', 'replaced'].includes(a.status) && T(a.starts_at) <= now + 3600e3)
      .reduce((w, a) => (WORST[tone(a.status)] > WORST[w] ? tone(a.status) : w), 'none');
    if (gaps.some((g) => g.start <= now)) worst = 'bad';
    else if (gaps.length && WORST[worst] < 2) worst = 'warn';
    return { s, shifts, gaps, worst };
  }).sort((x, y) => WORST[y.worst] - WORST[x.worst] || x.s.name.localeCompare(y.s.name, 'ar'));
  return `<div class="grid">${rows.map((x) => siteCard(ctx, x)).join('')}</div>`;
}

function siteCard(ctx, { s, shifts, gaps, worst }) {
  const now = ctx.now();
  const calm = !ctx.state.expandAll && !ctx.state.expand?.[s.id] && WORST[worst] <= 1 && !gaps.length;
  const tags = [
    s.supervised ? '<span class="tag">فيه مشرف</span>' : '<span class="tag warn" title="الحضور مُبلَّغ بس، مفيش حد يأكّده">من غير مشرف</span>',
    s.permit_required ? '<span class="tag gold">تصريح مسبق</span>' : '',
    s.sensitive ? '<span class="tag gold">حساس</span>' : '',
  ].join('');
  const items = [
    ...shifts.map((a) => ({ t: T(a.starts_at), html: shiftRow(ctx, a) })),
    ...gaps.map((g) => ({ t: g.start, html: gapRow(ctx, g) })),
  ].sort((a, b) => a.t - b.t).map((x) => x.html).join('');
  const on = shifts.filter((a) => a.status === 'checked_in').length;
  const next = shifts.filter((a) => a.status === 'scheduled' && T(a.starts_at) > now).sort((a, b) => T(a.starts_at) - T(b.starts_at))[0];
  return `
  <div class="card site tac ${worst === 'none' ? '' : worst} ${calm ? 'calm' : ''}">
    <div class="head" data-act="openSite" data-id="${s.id}"><span class="light ${worst === 'none' ? '' : worst}"></span>
      <h3>${esc(s.name)}</h3><span class="code">${siteCode(ctx, s)}</span></div>
    <div class="tags"><span class="tag" title="${PATTERNS[s.pattern]?.label || ''}">${icon('timeline')} ${PAT_SHORT[s.pattern] || '—'}${(s.posts || 1) > 1 ? ` × ${s.posts} أفراد` : ''}</span>${tags}</div>
    ${calm ? `<div class="calm-line" data-act="expandSite" data-id="${s.id}">${icon('check')} كله تمام · ${on} حاضر${next ? ` · الجاي ${esc(ctx.idx.guard.get(next.guard_id)?.name)} <span class="mono">${hm(next.starts_at)}</span>` : ''}</div>` : ''}
    ${items || (calm ? '' : '<div class="muted" style="padding:8px 14px">مفيش شيفتات انهارده</div>')}
  </div>`;
}

function gapRow(ctx, g) {
  const ds = `data-site="${g.site.id}" data-start="${new Date(g.start).toISOString()}" data-end="${new Date(g.end).toISOString()}"`;
  return `<div class="gap" data-drop-gap="1" ${ds}>
    <span class="light bad" style="animation:none"></span>
    <div><b>وردية مكشوفة</b> <span class="ltr muted">${hm(g.start)}–${hm(g.end)}</span>${g.missing > 1 ? ` <span class="muted">ناقص ${g.missing}</span>` : ''}</div>
    <button class="btn sm bad" data-act="openGap" ${ds}>${icon('user')} كلّف حد</button>
  </div>`;
}

function shiftRow(ctx, a) {
  const g = ctx.idx.guard.get(a.guard_id) || { name: '؟' };
  const r = replacementFor(ctx, a.id);
  const now = ctx.now();
  const open = ctx.state.openRow === a.id;
  const sub = [channelLabel(g.channel)];
  if (a.checked_in_at) sub.push(`تمام <span class="mono">${hm(a.checked_in_at)}</span>${a.checkin_channel === 'landline' ? ' من تليفون الموقع' : ''} · ${a.verified ? 'متأكد' : 'مُبلَّغ'}`);
  else if (a.status === 'scheduled' && T(a.starts_at) > now) sub.push(`يبدأ بعد ${inMins(T(a.starts_at) - now)}`);
  if (a.note) sub.push(esc(a.note));
  if (r) {
    const off = pendingOfferFor(ctx, r.id);
    const filled = r.filled_assignment_id && ctx.idx.assignment.get(r.filled_assignment_id);
    sub.push(`${badge(REPL_STATUS, r.status)}${off ? ` ${esc(ctx.idx.guard.get(off.guard_id)?.name)} · <span data-until="${off.expires_at}"></span>` : ''}${filled ? ` البديل: ${esc(ctx.idx.guard.get(filled.guard_id)?.name)}` : ''}`);
  }
  const sc = ctx.data.surprises.find((x) => x.assignment_id === a.id && x.status === 'pending');
  if (sc) sub.push(`<span class="pill st-info">${icon('pin')} تمام مفاجئ · <span data-until="${sc.deadline}"></span></span>`);
  const can = !['cancelled', 'replaced'].includes(a.status);
  const droppable = can && a.status !== 'checked_in' && !(r && r.status === 'filled');
  const site = ctx.idx.site.get(a.site_id);
  const acts = [];
  if (can && a.status !== 'checked_in') acts.push(`<button class="btn sm ok" data-act="present" data-id="${a.id}">${icon('check')} حاضر</button>`);
  if (can && !['absent', 'checked_in'].includes(a.status)) acts.push(`<button class="btn sm bad" data-act="absent" data-id="${a.id}">غائب</button>`);
  if (droppable) acts.push(`<button class="btn sm" data-act="openPick" data-id="${a.id}">${icon('swap')} اختار بديل</button>`);
  if (a.status === 'checked_in' && !site?.supervised && !sc) acts.push(`<button class="btn sm" data-act="surprise" data-id="${a.id}">${icon('pin')} تمام مفاجئ</button>`);
  if (g.phone) acts.push(`<a class="btn sm ghost" href="tel:+${esc(g.phone)}">${icon('phone')} اتصال</a>`);
  acts.push(`<button class="btn sm ghost" data-act="openGuard" data-id="${g.id}">${icon('user')} الملف</button>`);
  return `
  <div class="srow ${open ? 'open' : ''}" data-act="toggleRow" data-id="${a.id}" ${droppable ? `data-drop-assignment="${a.id}"` : ''}>
    <span class="light ${tone(a.status) === 'none' ? '' : tone(a.status)}" style="${a.status === 'checked_in' ? 'animation:none' : ''}"></span>
    <span class="who">${esc(g.name)}${g.role === 'supervisor' ? ' <span class="tag">مشرف</span>' : ''}${a.replaces_assignment_id ? ' <span class="tag gold">بديل</span>' : ''}</span>
    <span class="tm">${hm(a.starts_at)}–${hm(a.ends_at)}</span>
    ${pill(a.status)}
    <span class="chev">${icon('chev')}</span>
    <div class="sub">${sub.join(' · ')}</div>
  </div>
  ${open ? `<div class="sacts">${acts.join('')}</div>` : ''}`;
}

// ===== الخط الزمني =====
function timeline(ctx) {
  const now = ctx.now();
  const [day] = dayBounds(now);
  const from = day, to = day + 86400e3, span24 = to - from;
  const pct = (t) => ((Math.min(Math.max(t, from), to) - from) / span24) * 100;
  const hours = Array.from({ length: 13 }, (_, i) => `<span style="inset-inline-start:${(i * 2 / 24) * 100}%">${String(i * 2).padStart(2, '0')}</span>`).join('');
  const sites = ctx.data.sites.filter((s) => s.active).sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  const rows = sites.map((s) => {
    const as = ctx.data.assignments.filter((a) => a.site_id === s.id && a.status !== 'cancelled' && T(a.ends_at) > from && T(a.starts_at) < to)
      .sort((a, b) => T(a.starts_at) - T(b.starts_at));
    const lanes = [];
    const placed = as.map((a) => {
      let lane = lanes.findIndex((end) => end <= T(a.starts_at));
      if (lane < 0) { lane = lanes.length; lanes.push(0); }
      lanes[lane] = T(a.ends_at);
      return { a, lane };
    });
    const two = lanes.length > 1;
    const blocks = placed.map(({ a, lane }) => {
      const g = ctx.idx.guard.get(a.guard_id);
      const st = STATUS[a.status] || { cls: 'st-muted', label: a.status };
      return `<div class="blk ${st.cls} ${two ? `lane${Math.min(lane, 1)} two` : ''}" style="inset-inline-start:${pct(T(a.starts_at))}%;width:${pct(T(a.ends_at)) - pct(T(a.starts_at))}%"
        data-act="openGuard" data-id="${a.guard_id}" title="${esc(g?.name)} ${hm(a.starts_at)}–${hm(a.ends_at)} · ${st.label}">${esc(g?.name || '')}</div>`;
    }).join('');
    const gaps = [day - 86400e3, day].flatMap((dd) => siteGaps(ctx, s, dd)).filter((g) => g.end > from && g.start < to);
    const holes = gaps.map((g) => `<div class="blk hole" style="inset-inline-start:${pct(g.start)}%;width:${pct(g.end) - pct(g.start)}%"
      data-act="openGap" data-site="${s.id}" data-start="${new Date(g.start).toISOString()}" data-end="${new Date(g.end).toISOString()}" title="وردية مكشوفة — دوس عشان تكلّف حد">مكشوف</div>`).join('');
    return `<div class="r"><div class="lab" data-act="openSite" data-id="${s.id}">${esc(s.name)}</div>
      <div class="track" style="position:relative">${blocks}${holes}<div class="now" style="inset-inline-start:${pct(now)}%"></div></div></div>`;
  }).join('');
  return `<div class="card tac tl"><div class="hours">${hours}</div>${rows}
    <p class="muted small" style="margin:6px 0 0">انهارده من 00:00 لـ 24:00. الخط الدهبي = دلوقتي. المخطط بالأحمر = وردية مكشوفة حسب نظام الموقع.</p></div>`;
}

// ===== الأحداث اللحظية =====
function feed(ctx) {
  const d = ctx.data;
  const items = [
    ...d.messages.slice(-60).map((m) => {
      const g = ctx.idx.guard.get(m.guard_id);
      const who = g?.name || m.phone;
      return m.direction === 'in'
        ? { id: 'm' + m.id, t: m.created_at, cls: 'in', ic: m.channel === 'ring' ? 'phone' : 'in', html: `<b>${esc(who)}</b>: ${esc(m.body)}` }
        : { id: 'm' + m.id, t: m.created_at, cls: 'out', ic: 'out', html: `للـ <b>${esc(who)}</b>: <span class="muted">${esc(m.body.slice(0, 70))}${m.body.length > 70 ? '…' : ''}</span>${m.shadow ? ' <span class="tag">ماتبعتتش</span>' : ''}` };
    }),
    ...d.audit.slice(-30).map((x) => ({ id: 'a' + x.id, t: x.at, cls: 'act', ic: 'check', html: `<span class="muted">${esc(x.actor_name || 'الإدارة')}:</span> ${esc(x.details)}` })),
    ...d.inbox.slice(-30).map((i) => ({ id: 'i' + i.id, t: i.created_at, cls: 'alert', ic: 'alert', html: `<b>${esc(i.title)}</b>${i.guard_id ? ` · ${esc(ctx.idx.guard.get(i.guard_id)?.name || '')}` : ''}` })),
  ].sort((a, b) => T(b.t) - T(a.t)).slice(0, 45);
  const seen = ctx.state.feedSeen;
  const html = items.map((x) => `<div class="fi ${x.cls} ${seen && !seen.has(x.id) ? 'new' : ''}"><span class="t">${hm(x.t)}</span>${icon(x.ic)}<span class="x">${x.html}</span></div>`).join('');
  ctx.state.feedSeen = new Set(items.map((x) => x.id));
  return `<aside class="card feed tac"><div class="fh"><b>${icon('radar')} الأحداث أول بأول</b><span class="light ok" style="width:8px;height:8px"></span></div>
    <div class="fl">${html || '<div class="muted" style="padding:12px">لسه مفيش أحداث</div>'}</div></aside>`;
}

export const actions = {
  toggleRow: async (ctx, el) => { ctx.state.openRow = ctx.state.openRow === el.dataset.id ? null : el.dataset.id; },
  expandSite: async (ctx, el) => { ctx.state.expand = { ...(ctx.state.expand || {}), [el.dataset.id]: true }; },
  expandAll: async (ctx) => { ctx.state.expandAll = !ctx.state.expandAll; ctx.state.expand = {}; },
  view: async (ctx, el) => { ctx.state.boardView = el.dataset.k; },
  present: async (ctx, el) => { await ctx.api.setAssignmentStatus(el.dataset.id, 'checked_in'); ctx.state.openRow = null; return 'اتسجّل حاضر'; },
  absent: async (ctx, el) => {
    const id = el.dataset.id, a = ctx.idx.assignment.get(id);
    ctx.state.openRow = null;
    ctx.undoable(`هيتسجّل ${ctx.idx.guard.get(a.guard_id)?.name} غائب${ctx.data.settings.auto_replace ? '، والنظام هيدوّر على بديل' : ''}`, async () => {
      await ctx.api.setAssignmentStatus(id, 'absent'); return 'اتسجّل غائب';
    });
    ctx.render();
    return null;
  },
  surprise: async (ctx, el) => {
    const a = ctx.idx.assignment.get(el.dataset.id), g = ctx.idx.guard.get(a.guard_id);
    const ok = await ctx.confirm({ title: `تمام مفاجئ لـ ${g.name}؟`, body: g.channel === 'whatsapp' ? 'هيوصله طلب يبعت اللوكيشن دلوقتي.' : 'هيوصله SMS يرن من تليفون الموقع.', ok: 'ابعت' });
    if (!ok) return null;
    await ctx.api.surprise(a.id); return 'اتبعت طلب التمام المفاجئ';
  },
  togglePapers: async (ctx) => { ctx.state.papers = !ctx.state.papers; },
  sendSummary: async (ctx) => {
    if (!ctx.data.settings.owner_phone) throw new Error('حط رقم المالك في الإعدادات الأول');
    await ctx.api.sendSummary(summaryText(ctx));
    return 'الملخص اتبعت للمالك';
  },
};
