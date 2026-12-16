// الرسايل: سجل كل اللي دخل وطلع. في وضع التجربة فيه محاكي تبعت منه كأنك فرد.
import { esc, hm, dm, opts, channelLabel } from '../ui.js?v=2';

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
      </div>
      ${offer ? '<div class="banner"><span>عليه عرض شيفت مفتوح — رد بـ «موافق» أو «لا» (أو رنّة لو بيبلّغ بالرنّة).</span></div>' : ''}
      ${g ? `<form data-form="send" class="row">
          <input type="text" name="text" placeholder="اكتب رسالة زي ما الفرد بيكتبها" style="flex:1" required>
          <button class="btn primary" type="submit">ابعت</button></form>
        <div class="chips" style="margin-top:8px">${QUICK.map((q) => `<button class="chip" data-act="quick" data-text="${esc(q)}">${esc(q)}</button>`).join('')}</div>` : '<p class="muted">اختار فرد عشان تبعت باسمه.</p>'}
      <hr>
      <div class="row"><span class="muted">الساعة:</span>
        ${[5, 15, 30, 60].map((m) => `<button class="btn sm" data-act="advance" data-m="${m}">+${m} د</button>`).join('')}
        <button class="btn sm bad" data-act="reset" style="margin-inline-start:auto">ابدأ التجربة من الأول</button>
      </div>
    </div>`;

  return `${sim}
    <div class="card">
      ${msgs.length ? msgs.map((m) => {
        const who = ctx.idx.guard.get(m.guard_id)?.name || m.phone;
        return `<div class="msg ${m.direction}"><div class="b">${esc(m.body)}
          <div class="meta">${m.direction === 'in' ? esc(who) : 'النظام → ' + esc(who)} · ${m.channel === 'ring' ? 'رنّة' : m.channel === 'sms' ? 'SMS' : 'واتساب'} · ${dm(m.created_at)} ${hm(m.created_at)}${m.intent ? ` · ${esc(m.intent)}` : ''}</div></div></div>`;
      }).join('') : '<div class="muted">مفيش رسايل لسه.</div>'}
    </div>`;
}

export const changes = { simGuard: (ctx, el) => { ctx.state.simGuard = el.value; } };

const phoneOf = (ctx) => ctx.idx.guard.get(ctx.state.simGuard)?.phone;

export const actions = {
  ring: async (ctx) => `النتيجة: ${await ctx.api.simulateRing(phoneOf(ctx))}`,
  location: async (ctx) => `النتيجة: ${await ctx.api.simulateLocation(phoneOf(ctx))}`,
  quick: async (ctx, el) => `النتيجة: ${await ctx.api.simulateText(phoneOf(ctx), el.dataset.text)}`,
  advance: async (ctx, el) => { await ctx.api.advance(Number(el.dataset.m)); return `الساعة اتقدمت ${el.dataset.m} دقيقة`; },
  reset: async (ctx) => { await ctx.api.reset(); ctx.state = {}; return 'التجربة بدأت من الأول'; },
};

export const forms = {
  send: async (ctx, fd, form) => {
    const r = await ctx.api.simulateText(phoneOf(ctx), String(fd.get('text')));
    form.reset();
    return `النتيجة: ${r}`;
  },
};
