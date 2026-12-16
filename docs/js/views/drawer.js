// اللوحة الجانبية: تفاصيل موقع، ملف فرد، أو اختيار بديل لشيفت
import { esc, hm, dm, span, pill, tel, localPhone, channelLabel, badge, REPL_STATUS } from '../ui.js?v=3';
import { icon } from '../icons.js?v=3';
import { eduLabel, milLabel, ageOf, recordStatus, reliability } from '../domain/eligibility.js?v=3';
import { todaysAssignments, siteCheck, qualifiedFor, replacementFor, pendingOfferFor, PATTERNS, slotTimes, daysBadge, deviceState } from './shared.js?v=3';
import { NAV } from '../nav.js?v=3';

const T = (x) => new Date(x).getTime();

export function render(ctx) {
  const d = ctx.state.drawer;
  const close = `<button class="btn sm ghost" data-act="closeDrawer" aria-label="قفل">${icon('close')}</button>`;
  if (d.type === 'site') return siteView(ctx, ctx.idx.site.get(d.id), close);
  if (d.type === 'guard') return guardView(ctx, ctx.idx.guard.get(d.id), close);
  if (d.type === 'pick') return pickView(ctx, d, close);
  if (d.type === 'gap') return gapView(ctx, d, close);
  if (d.type === 'more') return moreView(close);
  if (d.type === 'device') return deviceView(ctx, close);
  return close;
}

function siteView(ctx, s, close) {
  if (!s) return close;
  const rows = todaysAssignments(ctx).filter((a) => a.site_id === s.id);
  const q = qualifiedFor(ctx, s);
  const reqs = [
    s.permit_required && 'تصريح مسبق', s.min_education && `مؤهل ${eduLabel(s.min_education)} أو أعلى`,
    s.military_required && 'مخلّص جيش أو معفي', (s.min_age || s.max_age) && `السن ${s.min_age || '—'} لـ ${s.max_age || '—'}`,
    s.record_required && 'فيش وتشبيه سليم وساري', ...(s.requirements || []),
  ].filter(Boolean);
  return `
    <div class="spread"><h2>${esc(s.name)}</h2>${close}</div>
    <div class="muted">${esc(s.client || '')}${s.address ? ' · ' + esc(s.address) : ''}</div>
    <div style="margin:8px 0">${s.supervised ? '<span class="tag">فيه مشرف</span>' : '<span class="tag warn">من غير مشرف</span>'}
      ${s.sensitive ? '<span class="tag gold">حساس</span>' : ''}${s.landline ? `<span class="tag">تليفون الموقع ${esc(localPhone(s.landline))}</span>` : ''}</div>
    <div class="section-title">شروط الموقع</div>
    <div>${reqs.length ? reqs.map((r) => `<span class="tag gold">${esc(r)}</span>`).join('') : '<span class="muted">مفيش شروط خاصة</span>'}</div>
    <div class="muted" style="margin-top:6px">مستوفيين الشروط: <b>${q.length}</b> فرد${q.length ? ` (${esc(q.slice(0, 6).map((g) => g.name).join('، '))}${q.length > 6 ? '…' : ''})` : ''}</div>
    ${s.entry_instructions ? `<div class="section-title">تعليمات الدخول</div><div>${esc(s.entry_instructions)}</div>` : ''}
    <div class="section-title">نظام الورديات: ${PATTERNS[s.pattern]?.label || '—'}${(s.posts || 1) > 1 ? ` · ${s.posts} أفراد في الوردية` : ''}</div>
    ${team(ctx, s)}
    <div class="section-title">شيفتات انهارده</div>
    ${rows.length ? rows.map((a) => shiftLine(ctx, a)).join('') : '<div class="muted">مفيش</div>'}
    <div class="row" style="margin-top:16px"><a class="btn" href="#/sites/${s.id}">${icon('gear')} تعديل الموقع</a>
      <a class="btn" href="#/schedule/${s.id}">${icon('users')} الفريق والجدول</a></div>`;
}

function team(ctx, s) {
  const rows = ctx.data.rota.filter((r) => r.site_id === s.id && r.active).sort((a, b) => (a.position || 0) - (b.position || 0));
  if (!rows.length) return '<div class="muted">مفيش فريق ثابت. ضيفه من «الجدول والفرق».</div>';
  return rows.map((r, i) => `<div class="member"><span class="pos">${i + 1}</span><span class="nm" data-act="openGuard" data-id="${r.guard_id}" style="cursor:pointer">${esc(ctx.idx.guard.get(r.guard_id)?.name || '؟')}</span>
    <span class="ltr muted small">${esc(r.start)}–${esc(r.end)}</span>${daysBadge(r)}</div>`).join('');
}

function shiftLine(ctx, a) {
  const g = ctx.idx.guard.get(a.guard_id) || {};
  const can = !['cancelled', 'replaced', 'checked_in'].includes(a.status);
  return `<div class="check"><div style="flex:1">
      <div><b data-act="openGuard" data-id="${g.id}" style="cursor:pointer">${esc(g.name)}</b> <span class="muted">${span(a.starts_at, a.ends_at)}</span></div>
      ${a.note ? `<div class="muted">${esc(a.note)}</div>` : ''}</div>
    <div class="row">${pill(a.status)}${can ? `<button class="btn sm ok" data-act="dPresent" data-id="${a.id}">حاضر</button><button class="btn sm" data-act="openPick" data-id="${a.id}">اختار بديل</button>` : ''}
    ${a.status === 'checked_in' && !ctx.idx.site.get(a.site_id)?.supervised && !ctx.data.surprises.some((x) => x.assignment_id === a.id && x.status === 'pending') ? `<button class="btn sm" data-act="dSurprise" data-id="${a.id}">${icon('pin')} تمام مفاجئ</button>` : ''}</div></div>`;
}

function guardView(ctx, g, close) {
  if (!g) return close;
  const now = ctx.now(), months = ctx.data.settings.record_valid_months || 3;
  const rec = recordStatus(g, now, months);
  const rel = reliability(g.id, ctx.data.assignments, now, ctx.data.settings.grace_minutes);
  const age = ageOf(g, now);
  const upcoming = ctx.data.assignments.filter((a) => a.guard_id === g.id && T(a.ends_at) > now && !['cancelled', 'replaced'].includes(a.status))
    .sort((x, y) => T(x.starts_at) - T(y.starts_at)).slice(0, 5);
  const sitesOk = ctx.data.sites.filter((s) => s.active && siteCheck(ctx, g, s).length === 0);
  const msgs = ctx.data.messages.filter((m) => m.guard_id === g.id).slice(-6);
  const pct = rel.shifts ? Math.round(100 * (rel.shifts - rel.absences) / rel.shifts) : 100;
  return `
    <div class="spread"><h2>${esc(g.name)}</h2>${close}</div>
    <div class="row" style="margin:6px 0">
      ${g.role === 'supervisor' ? '<span class="tag gold">مشرف</span>' : '<span class="tag">فرد</span>'}
      ${g.is_floater ? '<span class="tag gold">بديل راحات</span>' : ''}
      <span class="tag">${channelLabel(g.channel)}</span>${g.active ? '' : '<span class="tag bad">موقوف</span>'}
    </div>
    <div class="row"><a class="btn sm" href="tel:+${esc(g.phone)}">${icon('phone')} ${esc(localPhone(g.phone))}</a></div>
    <dl class="kv">
      <dt>المؤهل</dt><dd>${eduLabel(g.education)}</dd>
      <dt>التجنيد</dt><dd>${milLabel(g.military)}</dd>
      <dt>السن</dt><dd>${age ?? '—'}</dd>
      <dt>الفيش والتشبيه</dt><dd><span class="pill ${rec.ok ? 'st-ok' : 'st-bad'}">${rec.label}</span>${rec.expires ? ` <span class="muted">${rec.ok ? 'لحد' : 'من'} ${dm(rec.expires)}</span>` : ''}</dd>
      <dt>الالتزام (30 يوم)</dt><dd>${rel.shifts} شيفت · غياب ${rel.absences} · تأخير ${rel.lates} · <b style="color:${pct >= 90 ? 'var(--ok)' : pct >= 75 ? 'var(--warn)' : 'var(--bad)'}">${pct}%</b></dd>
      <dt>ينفع يروح</dt><dd>${sitesOk.length ? esc(sitesOk.map((s) => s.name).join('، ')) : '<span class="muted">ولا موقع لحد دلوقتي</span>'}</dd>
      <dt>فريق ثابت في</dt><dd>${ctx.data.rota.filter((r) => r.guard_id === g.id && r.active).map((r) => `${esc(ctx.idx.site.get(r.site_id)?.name)} <span class="ltr muted">${esc(r.start)}–${esc(r.end)}</span> ${daysBadge(r)}`).join('<br>') || '<span class="muted">مش في فريق ثابت</span>'}</dd>
    </dl>
    <div class="section-title">شيفتاته الجاية</div>
    ${upcoming.length ? upcoming.map((a) => `<div class="muted">${dm(a.starts_at)} ${span(a.starts_at, a.ends_at)} · ${esc(ctx.idx.site.get(a.site_id)?.name)} ${pill(a.status)}</div>`).join('') : '<div class="muted">مفيش</div>'}
    <div class="section-title">آخر الرسايل</div>
    ${msgs.length ? msgs.map((m) => `<div class="msg ${m.direction}"><div class="b">${esc(m.body)}<div class="meta">${hm(m.created_at)}</div></div></div>`).join('') : '<div class="muted">مفيش</div>'}
    <form data-form="dSend" class="row" style="margin-top:8px">
      <input type="hidden" name="guard" value="${g.id}">
      <input type="text" name="body" placeholder="ابعتله رسالة" required style="flex:1">
      <button class="btn" type="submit">ابعت</button>
    </form>
    <div class="row" style="margin-top:16px"><a class="btn primary" href="#/guards/${g.id}">${icon('user')} الملف الكامل والأماكن</a></div>`;
}

function pickView(ctx, d, close) {
  const a = ctx.idx.assignment.get(d.id);
  if (!a) return close;
  const s = ctx.idx.site.get(a.site_id), orig = ctx.idx.guard.get(a.guard_id);
  const r = replacementFor(ctx, a.id);
  const off = r && pendingOfferFor(ctx, r.id);
  const head = `
    <div class="spread"><h2>اختار بديل</h2>${close}</div>
    <div><b>${esc(s?.name)}</b> <span class="muted">${dm(a.starts_at)} ${span(a.starts_at, a.ends_at)} · بدل ${esc(orig?.name)}</span></div>
    ${r ? `<div style="margin-top:6px">${badge(REPL_STATUS, r.status)} ${off ? `معروض على ${esc(ctx.idx.guard.get(off.guard_id)?.name)} · <span data-until="${off.expires_at}"></span>` : ''}</div>` : ''}
    <p class="muted">الترتيب: فريق الموقع (بيعرفوا المكان)، بعدين اللي بيفضّل الموقع، بعدين بدلاء الراحات، بعدين الأكثر التزاماً. اللي مش مستوفي الشروط تحت ومعاه السبب.</p>`;
  if (d.loading || !d.result) return head + '<div class="muted">بيحسب…</div>';
  const { eligible, rejected } = d.result;
  const line = (c, ok) => {
    const g = ctx.idx.guard.get(c.guard_id) || {};
    return `<div class="check"><div style="flex:1"><b>${esc(c.name)}</b> <span class="muted">${channelLabel(g.channel)}${c.team ? ' · <b style="color:var(--gold)">من فريق الموقع</b>' : ''}${g.is_floater ? ' · بديل راحات' : ''}${c.preferred ? ' · بيفضّل الموقع' : ''}</span>
      ${ok ? `<div class="okw">مستوفي كل الشروط${c.absences ? ` · غاب ${c.absences} مرة الشهر ده` : ''}</div>` : `<div class="why">${esc(c.reasons.join(' · '))}</div>`}</div>
      ${ok ? `<button class="btn sm primary" data-act="pickOffer" data-a="${a.id}" data-g="${c.guard_id}">اعرض عليه</button>` : ''}</div>`;
  };
  return head + `
    <div class="section-title">ينفعوا (${eligible.length})</div>
    ${eligible.length ? eligible.map((c) => line(c, true)).join('') : '<div class="banner warn"><span>مفيش حد مستوفي الشروط ومتاح. ممكن تكلّم العميل يطلّع تصريح طارئ، أو تسحب حد من موقع أقل أهمية.</span></div>'}
    <details style="margin-top:12px"><summary class="muted" style="cursor:pointer">مش مستوفيين (${rejected.length}) — اعرف السبب</summary>
      ${rejected.map((c) => line(c, false)).join('')}</details>`;
}

export const actions = {
  gapAssign: async (ctx, el) => {
    const name = ctx.idx.guard.get(el.dataset.g)?.name;
    await ctx.api.assignGap(el.dataset.site, el.dataset.start, el.dataset.end, el.dataset.g);
    ctx.state.drawer = null;
    return `${name} اتكلّف بالوردية ووصلته رسالة`;
  },
  dSurprise: async (ctx, el) => { await ctx.api.surprise(el.dataset.id); return 'اتبعت طلب التمام المفاجئ'; },
  dDevice: async (ctx, el) => { await ctx.api.setDevice(el.dataset.on === '1'); return el.dataset.on === '1' ? 'الموبايل رجع' : 'الموبايل اتفصل (تجربة)'; },
  pickOffer: async (ctx, el) => {
    await ctx.api.offerTo(el.dataset.a, el.dataset.g);
    ctx.state.drawer = null;
    return `اتبعت العرض لـ ${ctx.idx.guard.get(el.dataset.g)?.name}`;
  },
  dPresent: async (ctx, el) => { await ctx.api.setAssignmentStatus(el.dataset.id, 'checked_in'); return 'اتسجّل حاضر'; },
};

export const forms = {
  dSend: async (ctx, fd, form) => {
    await ctx.api.sendText(fd.get('guard'), String(fd.get('body')).trim());
    form.reset();
    return 'الرسالة اتبعتت';
  },
};

function candLines(ctx, eligible, rejected, act, data) {
  const line = (c, ok) => {
    const g = ctx.idx.guard.get(c.guard_id) || {};
    return `<div class="check"><div style="flex:1"><b>${esc(c.name)}</b> <span class="muted">${channelLabel(g.channel)}${c.team ? ' · <b style="color:var(--gold)">من فريق الموقع</b>' : ''}${g.is_floater ? ' · بديل راحات' : ''}${c.preferred ? ' · بيفضّل الموقع' : ''}</span>
      ${ok ? '<div class="okw">مستوفي كل الشروط</div>' : `<div class="why">${esc(c.reasons.join(' · '))}</div>`}</div>
      ${ok ? `<button class="btn sm primary" data-act="${act}" ${data} data-g="${c.guard_id}">كلّفه</button>` : ''}</div>`;
  };
  return `<div class="section-title">ينفعوا (${eligible.length})</div>
    ${eligible.length ? eligible.map((c) => line(c, true)).join('') : '<div class="banner warn"><span>مفيش حد مستوفي الشروط ومتاح.</span></div>'}
    <details style="margin-top:12px"><summary class="muted" style="cursor:pointer">مش مستوفيين (${rejected.length}) — اعرف السبب</summary>
      ${rejected.map((c) => line(c, false)).join('')}</details>`;
}

function gapView(ctx, d, close) {
  const s = ctx.idx.site.get(d.site);
  const data = `data-site="${d.site}" data-start="${d.start}" data-end="${d.end}"`;
  const head = `<div class="spread"><h2>وردية مكشوفة</h2>${close}</div>
    <div><b>${esc(s?.name)}</b> <span class="muted">${dm(d.start)} <span class="ltr">${hm(d.start)}–${hm(d.end)}</span></span></div>
    <p class="muted">مفيش حد متسجّل في الوردية دي. اختار حد يتكلّف بيها، وهتوصله رسالة بالمكان والميعاد.</p>`;
  if (d.loading || !d.result) return head + '<div class="skel" style="height:120px"></div>';
  return head + candLines(ctx, d.result.eligible, d.result.rejected, 'gapAssign', data);
}

function moreView(close) {
  const items = NAV.flatMap(([, list]) => list);
  return `<div class="spread"><h2>كل الصفحات</h2>${close}</div>
    <div class="more-grid" style="margin-top:12px">${items.map(([k, label, ic]) => `<a href="#/${k}">${icon(ic)}${label}</a>`).join('')}</div>`;
}

function deviceView(ctx, close) {
  const d = ctx.data.device || {}, st = deviceState(ctx);
  return `<div class="spread"><h2>${icon('device')} موبايل التمام</h2>${close}</div>
    <dl class="kv">
      <dt>الحالة</dt><dd><span class="light ${st.cls}" style="animation:none"></span> <b>${st.label}</b></dd>
      <dt>آخر إشارة</dt><dd class="mono">${d.last_heartbeat ? `${dm(d.last_heartbeat)} ${hm(d.last_heartbeat)}` : '—'}</dd>
      <dt>البطارية</dt><dd class="mono">${d.battery != null ? d.battery + '%' : '—'}</dd>
    </dl>
    <p class="muted small">الموبايل بيبعت إشارة كل 5 دقايق (MacroDroid). لو الإشارة وقفت أكتر من ${ctx.data.settings.device_alert_minutes} دقايق، بيوصلك تنبيه عاجل،
      لأن الرنّات والـ SMS مش هتوصل والنظام ممكن يسجّل ناس غياب غلط.</p>
    ${ctx.live ? '' : `<div class="row"><button class="btn ${d.online ? 'bad' : 'ok'}" data-act="dDevice" data-on="${d.online ? '0' : '1'}">${d.online ? 'جرّب: افصل الموبايل' : 'رجّع الموبايل'}</button></div>
      <p class="muted small">في التجربة: افصله، وبعدين قدّم الساعة 15 دقيقة من صفحة الرسايل وشوف التنبيه.</p>`}`;
}
