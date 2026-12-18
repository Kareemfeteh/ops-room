// تقييم النظام: هل النظام فهم الرسايل صح؟ غطّى الغياب لوحده؟ جاهز نقفل وضع المراقبة؟
import { esc, hm, dm, INTENT } from '../ui.js?v=6';
import { icon } from '../icons.js?v=6';
import { deviceState } from './shared.js?v=6';

export const title = 'تقييم النظام';
const T = (x) => new Date(x).getTime();
const pct = (a, b) => (b ? Math.round((100 * a) / b) : null);

async function load(ctx, days) {
  ctx.state.evalLoading = true;
  try {
    const data = await ctx.api.evalData(days);
    ctx.state.evalCache = { days, data, at: ctx.now() };
  } catch (e) { ctx.toast(e.message, 5000); }
  ctx.state.evalLoading = false;
  ctx.render();
}

export function render(ctx) {
  const days = ctx.state.evalDays || 7;
  const c = ctx.state.evalCache;
  if ((!c || c.days !== days) && !ctx.state.evalLoading) { load(ctx, days); }
  const chip = (n, l) => `<button class="chip ${days === n ? 'on' : ''}" data-act="evalDays" data-n="${n}">${l}</button>`;
  const head = `<div class="spread" style="margin-bottom:12px"><div class="chips">${chip(1, 'آخر يوم')}${chip(7, 'آخر أسبوع')}${chip(30, 'آخر 30 يوم')}</div>
    <button class="btn sm" data-act="evalReload">${icon('radar')} حدّث</button></div>`;
  if (!c || c.days !== days) return head + '<div class="kpis">' + '<div class="skel" style="height:96px"></div>'.repeat(4) + '</div>';
  const { messages, reviews, offers, replacements, outbox, surprises } = c.data;
  const from = ctx.now() - days * 86400e3;

  // 1) فهم الرسايل
  const texts = messages.filter((m) => m.channel !== 'ring' && m.intent && m.intent !== 'heartbeat');
  const revMap = new Map(reviews.map((r) => [String(r.message_id), r]));
  const reviewed = texts.filter((m) => revMap.has(String(m.id)));
  const right = reviewed.filter((m) => revMap.get(String(m.id)).ok).length;
  const acc = pct(right, reviewed.length);
  const unknown = texts.filter((m) => m.intent === 'unknown').length;
  const wrong = reviewed.filter((m) => !revMap.get(String(m.id)).ok);

  // 2) التمام
  const shifts = ctx.data.assignments.filter((a) => T(a.starts_at) >= from && T(a.starts_at) <= ctx.now() && a.status === 'checked_in');
  const auto = shifts.filter((a) => a.checkin_channel).length;
  const verified = shifts.filter((a) => a.verified).length;

  // 3) البدلاء
  const filled = replacements.filter((r) => r.status === 'filled');
  const acceptedBy = (r) => offers.find((o) => o.request_id === r.id && o.status === 'accepted');
  const bySystem = filled.filter((r) => acceptedBy(r)?.source !== 'manager').length;
  const times = filled.map((r) => { const o = acceptedBy(r); return o ? (T(o.responded_at) - T(r.created_at)) / 60000 : null; }).filter((x) => x != null).sort((a, b) => a - b);
  const median = times.length ? Math.round(times[Math.floor(times.length / 2)]) : null;
  const escalated = replacements.filter((r) => r.status === 'escalated').length;

  // 4) التمام المفاجئ
  const sDone = surprises.filter((x) => x.status !== 'pending');
  const sPass = sDone.filter((x) => x.status === 'passed').length;

  const dev = deviceState(ctx);
  const checks = [
    [reviewed.length >= 50, `راجعت ${reviewed.length} رسالة على الأقل 50`, 'راجع الرسايل من صفحة «الرسايل» (✓ أو ✗ تحت كل رسالة)'],
    [acc != null && acc >= 95 && reviewed.length >= 20, `النظام فهم ${acc == null ? '—' : acc + '٪'} صح (المطلوب 95٪)`, 'ابعتلي الرسايل اللي اتفهمت غلط عشان أحسّن الفهم'],
    [filled.length >= 3 && pct(bySystem, filled.length) >= 70, `النظام غطّى ${pct(bySystem, filled.length) == null ? '—' : pct(bySystem, filled.length) + '٪'} من الغياب لوحده (المطلوب 70٪)`, 'سيب النظام يعرض على البدلاء بنفسه، وشوف ترتيبه منطقي ولا لأ'],
    [dev.ok, `موبايل التمام: ${dev.label}`, 'اتأكد إن الموبايل على الشاحن والنت وMacroDroid شغال'],
  ];
  const ready = checks.every(([ok]) => ok);
  const kpi = (label, val, sub, bar) => `<div class="kpi"><span class="muted">${label}</span><b>${val}</b><span class="muted small">${sub}</span>
    ${bar != null ? `<div class="bar2"><i style="width:${Math.min(100, bar)}%;background:${bar >= 90 ? 'var(--ok)' : bar >= 70 ? 'var(--warn)' : 'var(--bad)'}"></i></div>` : ''}</div>`;

  return head + `
    <div class="card tac verdict" style="border-color:${ready ? 'rgba(47,191,113,.55)' : 'rgba(242,176,30,.45)'}">
      <span class="big">${ready ? '✅' : '🟡'}</span>
      <div style="flex:1"><h3 style="margin:0">${ready ? 'النظام جاهز تقفل وضع المراقبة' : 'لسه مش جاهز يشتغل لوحده'}</h3>
        <div class="muted small">${ctx.data.settings.shadow_mode ? 'وضع المراقبة شغال: النظام بيقرر ومابيبعتش.' : 'وضع المراقبة مقفول: النظام بيبعت رسايل.'}</div>
        <ul style="margin:8px 0 0;padding-inline-start:18px">${checks.map(([ok, t, fix]) => `<li style="color:${ok ? 'var(--ok)' : 'var(--ink)'}">${ok ? '✓' : '✗'} ${esc(t)}${ok ? '' : `<div class="muted small">${esc(fix)}</div>`}</li>`).join('')}</ul></div>
    </div>
    <div class="section-title">${icon('chat')} فهم الرسايل</div>
    <div class="kpis">
      ${kpi('رسايل مكتوبة وصلت', texts.length, `${unknown} مش مفهومة (${pct(unknown, texts.length) ?? 0}%)`)}
      ${kpi('اتراجعت', reviewed.length, `من ${texts.length}`, pct(reviewed.length, texts.length))}
      ${kpi('دقة الفهم', acc == null ? '—' : acc + '%', `${right} صح من ${reviewed.length}`, acc)}
    </div>
    <div class="section-title">${icon('check')} التمام</div>
    <div class="kpis">
      ${kpi('حضور اتسجّل', shifts.length, `في الفترة دي`)}
      ${kpi('اتسجّل لوحده', pct(auto, shifts.length) == null ? '—' : pct(auto, shifts.length) + '%', `${auto} من رسالة أو رنّة، والباقي المدير سجّله`, pct(auto, shifts.length))}
      ${kpi('متأكد من المكان', pct(verified, shifts.length) == null ? '—' : pct(verified, shifts.length) + '%', 'مشرف، تليفون الموقع، لوكيشن', pct(verified, shifts.length))}
      ${kpi('تمام مفاجئ', sDone.length, `${sPass} رد في الوقت${sDone.length ? ` (${pct(sPass, sDone.length)}%)` : ''}`, pct(sPass, sDone.length))}
    </div>
    <div class="section-title">${icon('swap')} البدلاء</div>
    <div class="kpis">
      ${kpi('غياب اتدوّر له على بديل', replacements.length, `${filled.length} اتغطّى · ${escalated} اتصعّد للمدير`, pct(filled.length, replacements.length))}
      ${kpi('النظام غطّاه لوحده', pct(bySystem, filled.length) == null ? '—' : pct(bySystem, filled.length) + '%', `${bySystem} من ${filled.length} (الباقي المدير اختار)`, pct(bySystem, filled.length))}
      ${kpi('متوسط وقت التغطية', median == null ? '—' : median + ' د', 'من الغياب لحد ما البديل وافق')}
      ${kpi('الرسايل الطالعة', outbox.sent + outbox.skipped, ctx.data.settings.shadow_mode || outbox.skipped ? `${outbox.skipped} ماتبعتتش (مراقبة) · ${outbox.sent} اتبعتت` : `${outbox.failed} فشلت`)}
    </div>
    ${wrong.length ? `<div class="card"><h3>رسايل اتفهمت غلط</h3><p class="muted small">دي اللي محتاجين نحسّن فهمها. ابعتهالي.</p>
      <table class="t"><tr><th>الوقت</th><th>الرسالة</th><th>النظام فهم</th><th>الصح</th></tr>
      ${wrong.map((m) => { const r = revMap.get(String(m.id)); return `<tr><td style="white-space:nowrap">${dm(m.created_at)} ${hm(m.created_at)}</td><td>${esc(m.body)}</td>
        <td>${esc(INTENT[m.intent] || m.intent)}</td><td><b>${esc(INTENT[r.correct_intent] || r.correct_intent || '—')}</b></td></tr>`; }).join('')}</table></div>` : ''}`;
}

export const actions = {
  evalDays: async (ctx, el) => { ctx.state.evalDays = Number(el.dataset.n); },
  evalReload: async (ctx) => { ctx.state.evalCache = null; },
};
