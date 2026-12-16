// الرسايل: سجل كل اللي دخل وطلع. في وضع التجربة فيه محاكي تبعت منه كأنك فرد.
import { esc, hm, dm, opts, channelLabel, INTENT } from '../ui.js?v=5';
import { icon } from '../icons.js?v=5';

export const title = 'الرسايل';

const QUICK = ['وصلت', 'تمام يا باشا', 'هتأخر نص ساعة', 'تعبان ومش هقدر اجي النهارده', 'محتاج سلفة', '500',
  'المرتب هينزل امتى', 'محتاج اجازه', 'من 20 ل 22', 'موافق', 'لا مش فاضي', 'في حرامي في البنك', 'الباب مقفول ومحدش فاتح'];

export function render(ctx) {
  const d = ctx.data;
  const gid = ctx.state.simGuard || '';
  const g = gid && ctx.idx.guard.get(gid);
  const msgs = d.messages.filter((m) => !gid || m.guard_id === gid || (g && m.phone === g.phone)).slice(-80);
  const offer = g && d.offers.find((o) => o.guard_id === g.id && o.status === 'pending');
  const guards = d.guards.filter((x) => x.active).sort((a, b) => a.name.localeCompare(b.name, 'ar'));

  const sim = ctx.live ? '' : `
    <div class="card sim">
      <h3>المحاكي</h3>
      <p class="muted">ابعت رسالة أو رنّة كأنك فرد، وقدّم الساعة عشان تشوف الغياب والبدلاء بيشتغلوا لوحدهم.</p>
      <div class="row" style="margin-bottom:8px">
        <label class="f">الفرد<select data-change="simGuard">${opts(guards.map((x) => ({ id: x.id, name: `${x.name} (${channelLabel(x.channel)})` })), gid, 'name', 'id', '— كل الرسايل —')}</select></label>
        ${g ? `<button class="btn" data-act="ring">رنّة</button><button class="btn" data-act="location">ابعت لوكيشن</button>` : ''}
        ${landline(ctx, g) ? `<button class="btn" data-act="landRing" data-phone="${landline(ctx, g).landline}">رنّة من تليفون ${esc(landline(ctx, g).name)}</button>` : ''}
      </div>
      ${offer ? '<div class="banner"><span>عليه عرض شيفت مفتوح — رد بـ «موافق» أو «لا» (أو رنّة لو بيبلّغ بالرنّة).</span></div>' : ''}
      ${g ? `<form data-form="send" class="row">
          <input type="text" name="text" placeholder="اكتب رسالة زي ما الفرد بيكتبها" style="flex:1" required>
          <button class="btn primary" type="submit">ابعت</button></form>
        <div class="chips" style="margin-top:8px">${QUICK.map((q) => `<button class="chip" data-act="quick" data-text="${esc(q)}">${esc(q)}</button>`).join('')}</div>` : '<p class="muted">اختار فرد عشان تبعت باسمه.</p>'}
      <hr>
      <div class="row"><span class="muted">الساعة:</span>
        ${[5, 15, 30, 60].map((m) => `<button class="btn sm" data-act="advance" data-m="${m}">+${m} د</button>`).join('')}
        <button class="btn sm ${d.device?.online ? '' : 'ok'}" data-act="device">${icon('device')} ${d.device?.online ? 'افصل موبايل التمام' : 'رجّع موبايل التمام'}</button>
        <button class="btn sm bad" data-act="reset" style="margin-inline-start:auto">ابدأ التجربة من الأول</button>
      </div>
    </div>`;

  return `${sim}
    <div class="card">
      ${msgs.length ? msgs.map((m) => {
        const who = ctx.idx.guard.get(m.guard_id)?.name || m.phone;
        const label = m.direction === 'in' && m.intent ? (INTENT[m.intent] || m.intent) : '';
        return `<div class="msg ${m.direction}"><div class="b">${esc(m.body)}
          <div class="meta">${m.direction === 'in' ? esc(who) : 'النظام → ' + esc(who)} · ${m.channel === 'ring' ? 'رنّة' : m.channel === 'sms' ? 'SMS' : 'واتساب'} · ${dm(m.created_at)} ${hm(m.created_at)}
            ${label ? ` · <b>${esc(label)}</b>` : ''}${m.shadow ? ' · <span class="tag">ماتبعتتش (مراقبة)</span>' : ''}</div>
          ${m.direction === 'in' && m.channel !== 'ring' && m.intent && !['unknown_number'].includes(m.intent) ? review(ctx, m) : ''}</div></div>`;
      }).join('') : '<div class="muted">مفيش رسايل لسه.</div>'}
    </div>`;
}

function landline(ctx, g) {
  if (!g) return null;
  const now = ctx.now();
  const a = ctx.data.assignments.find((x) => x.guard_id === g.id && !['cancelled', 'replaced'].includes(x.status)
    && new Date(x.starts_at).getTime() - 3600e3 <= now && new Date(x.ends_at).getTime() > now);
  const s = a && ctx.idx.site.get(a.site_id);
  return s?.landline ? s : null;
}

// مراجعة فهم الرسالة (لتقييم وضع المراقبة)
function review(ctx, m) {
  const r = ctx.data.reviews?.[m.id];
  if (r) return `<div class="meta">${r.ok ? '<span style="color:var(--ok)">✓ اتفهمت صح</span>' : `<span style="color:var(--bad)">✗ الصح: ${esc(INTENT[r.correct_intent] || r.correct_intent || '—')}</span>`}
    <button class="btn sm ghost" data-act="unreview" data-id="${m.id}" style="padding:0 6px">تعديل</button></div>`;
  if (ctx.state.fixing === String(m.id)) {
    return `<div class="meta">الصح كان: <select data-change="reviewFix" data-id="${m.id}"><option value="">— اختار —</option>
      ${Object.entries(INTENT).filter(([k]) => !['unmatched', 'unknown_number', 'cancel_checkin', 'call_request', 'surprise_ok'].includes(k)).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></div>`;
  }
  return `<div class="meta">النظام فهمها صح؟ <button class="btn sm ok" data-act="reviewOk" data-id="${m.id}" style="padding:0 8px">✓</button>
    <button class="btn sm bad" data-act="reviewBad" data-id="${m.id}" style="padding:0 8px">✗</button></div>`;
}

export const changes = {
  simGuard: (ctx, el) => { ctx.state.simGuard = el.value; },
  reviewFix: async (ctx, el) => {
    if (!el.value) return;
    await ctx.api.reviewMessage(isNaN(el.dataset.id) ? el.dataset.id : Number(el.dataset.id), false, el.value);
    ctx.state.fixing = null; await ctx.refresh({ force: true });
    return 'اتسجّل';
  },
};
const mid = (v) => (isNaN(v) ? v : Number(v));

const phoneOf = (ctx) => ctx.idx.guard.get(ctx.state.simGuard)?.phone;

export const actions = {
  ring: async (ctx) => `النتيجة: ${await ctx.api.simulateRing(phoneOf(ctx))}`,
  location: async (ctx) => `النتيجة: ${await ctx.api.simulateLocation(phoneOf(ctx))}`,
  quick: async (ctx, el) => `النتيجة: ${await ctx.api.simulateText(phoneOf(ctx), el.dataset.text)}`,
  advance: async (ctx, el) => { await ctx.api.advance(Number(el.dataset.m)); return `الساعة اتقدمت ${el.dataset.m} دقيقة`; },
  landRing: async (ctx, el) => `النتيجة: ${await ctx.api.simulateRing(el.dataset.phone)}`,
  device: async (ctx) => { const on = !ctx.data.device?.online; await ctx.api.setDevice(on); return on ? 'الموبايل رجع' : 'الموبايل اتفصل. قدّم الساعة 15 دقيقة وشوف التنبيه'; },
  reviewOk: async (ctx, el) => { await ctx.api.reviewMessage(mid(el.dataset.id), true, null); return 'اتسجّل'; },
  reviewBad: async (ctx, el) => { ctx.state.fixing = el.dataset.id; },
  unreview: async (ctx, el) => { ctx.state.fixing = el.dataset.id; },
  reset: async (ctx) => { await ctx.api.reset(); ctx.state = {}; return 'التجربة بدأت من الأول'; },
};

export const forms = {
  send: async (ctx, fd, form) => {
    const r = await ctx.api.simulateText(phoneOf(ctx), String(fd.get('text')));
    form.reset();
    return `النتيجة: ${r}`;
  },
};
