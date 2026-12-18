// سجل القرارات: كل حاجة الإدارة عملتها في اللوحة، مين وإمتى
import { esc, hm, dm, isoDate } from '../ui.js?v=6';
import { icon } from '../icons.js?v=6';

export const title = 'سجل القرارات';

export function render(ctx) {
  const q = (ctx.state.logQ || '').trim();
  const list = ctx.data.audit.slice().reverse().filter((x) => !q || (x.details || '').includes(q) || (x.actor_name || '').includes(q));
  const days = [];
  list.forEach((x) => { const d = isoDate(x.at); if (!days.length || days[days.length - 1].d !== d) days.push({ d, items: [] }); days[days.length - 1].items.push(x); });
  return `
    <div class="row" style="margin-bottom:12px">
      <input type="search" placeholder="دوّر في السجل (اسم فرد، موقع، قرار)" value="${esc(q)}" data-change="logQ" style="flex:1;max-width:420px">
      <span class="muted small">${list.length} قرار</span>
    </div>
    <p class="muted small">كل قرار بيتسجّل باسم اللي عمله، ومحدش يقدر يعدّله أو يمسحه. مفيد عشان تراجع شغل مدير المنطقة.</p>
    ${days.length ? days.map((g) => `<div class="card tac"><h3 class="mono">${dm(g.d + 'T12:00')}</h3>
      <table class="t"><tr><th style="width:70px">الوقت</th><th style="width:170px">مين</th><th>عمل إيه</th></tr>
      ${g.items.map((x) => `<tr><td style="white-space:nowrap">${hm(x.at)}</td><td>${icon('user')} ${esc(x.actor_name || '—')}</td><td>${esc(x.details)}</td></tr>`).join('')}
      </table></div>`).join('') : '<div class="empty">لسه مفيش قرارات متسجّلة.</div>'}`;
}

export const changes = { logQ: (ctx, el) => { ctx.state.logQ = el.value; } };
