// الطلبات: سلف، إجازات، أسئلة المرتب. المدير يقرر، والنظام يرد على الفرد ويعمل حسابه.
import { esc, ago, money, dm, badge, REQ_KIND, REQ_STATUS, tel, isoDate } from '../ui.js?v=5';

export const title = 'الطلبات';
const T = (x) => new Date(x).getTime();

export function render(ctx) {
  const d = ctx.data, now = ctx.now();
  const mine = d.requests.filter((r) => ctx.areaOk(ctx.idx.guard.get(r.guard_id)?.area_id));
  const pending = mine.filter((r) => r.status === 'pending');
  const waiting = mine.filter((r) => r.status === 'awaiting_info');
  const history = mine.filter((r) => !['pending', 'awaiting_info'].includes(r.status))
    .sort((a, b) => T(b.decided_at || b.created_at) - T(a.decided_at || a.created_at)).slice(0, 30);
  const group = (kind) => pending.filter((r) => r.kind === kind);
  const section = (kind, label) => {
    const list = group(kind);
    return list.length ? `<div class="section-title">${label} (${list.length})</div>${list.map((r) => card(ctx, r, now)).join('')}` : '';
  };
  const salaryNote = d.settings.salary_answer && d.settings.salary_answer_month === isoDate(now).slice(0, 7)
    ? `<div class="banner"><span>النظام بيرد لوحده على سؤال المرتب الشهر ده: «${esc(d.settings.salary_answer)}»</span>
       <button class="btn sm" data-act="forgetSalary">وقّف الرد الأوتوماتيك</button></div>` : '';

  return `
    ${salaryNote}
    ${pending.length ? '' : '<div class="empty">مفيش طلبات مستنية قرارك.</div>'}
    ${section('loan', 'سلف')}${section('leave', 'إجازات')}${section('salary', 'أسئلة المرتب')}${section('other', 'طلبات تانية')}
    ${waiting.length ? `<div class="section-title">مستنيين رد الفرد</div>
      <p class="muted">النظام سألهم سؤال (المبلغ أو التاريخ) ومستني إجابتهم.</p>
      ${waiting.map((r) => `<div class="card small">${badge(REQ_STATUS, r.status)} ${REQ_KIND[r.kind]} — ${esc(ctx.idx.guard.get(r.guard_id)?.name)} · «${esc(r.text)}» <span class="muted">${ago(r.created_at, now)}</span></div>`).join('')}` : ''}
    ${history.length ? `<div class="section-title">آخر القرارات</div>
      <div class="scroll-x"><table class="t"><tr><th>الفرد</th><th>النوع</th><th>التفاصيل</th><th>القرار</th><th>الرد</th></tr>
      ${history.map((r) => `<tr><td>${esc(ctx.idx.guard.get(r.guard_id)?.name)}</td><td>${REQ_KIND[r.kind]}</td>
        <td>${r.kind === 'loan' ? money(r.amount) : r.kind === 'leave' ? `${dm(r.from_date)} لـ ${dm(r.to_date)}` : esc(r.text)}</td>
        <td>${badge(REQ_STATUS, r.status)}</td><td class="muted">${esc(r.decision_note || '')}</td></tr>`).join('')}
      </table></div>` : ''}`;
}

function card(ctx, r, now) {
  const g = ctx.idx.guard.get(r.guard_id) || {};
  const head = `<div class="spread"><div><b>${esc(g.name)}</b> <span class="muted">${tel(g.phone)} · ${ago(r.created_at, now)}</span></div>${badge(REQ_STATUS, r.status)}</div>
    <div class="muted" style="margin:4px 0">«${esc(r.text)}»</div>`;

  if (r.kind === 'loan') {
    const month = isoDate(now).slice(0, 7);
    const prev = ctx.data.requests.filter((x) => x.guard_id === r.guard_id && x.kind === 'loan' && x.status === 'approved'
      && String(x.decided_at || '').slice(0, 7) === month);
    const sum = prev.reduce((s, x) => s + Number(x.amount || 0), 0);
    return `<div class="card">${head}
      <form data-form="decide" class="row">
        <input type="hidden" name="id" value="${r.id}">
        <label class="f">المبلغ<input type="number" name="amount" min="0" step="50" value="${esc(r.amount ?? '')}" style="width:120px"></label>
        <label class="f" style="flex:1">ملاحظة للفرد (اختياري)<input type="text" name="note"></label>
        <button class="btn ok" name="approve" value="1" type="submit">موافقة</button>
        <button class="btn bad" name="approve" value="0" type="submit">رفض</button>
      </form>
      <div class="muted" style="margin-top:4px">سلف اتوافق عليها الشهر ده: ${prev.length ? `${prev.length} بإجمالي ${money(sum)}` : 'مفيش'}</div>
    </div>`;
  }
  if (r.kind === 'leave') {
    const affected = ctx.data.assignments.filter((a) => a.guard_id === r.guard_id && a.status === 'scheduled'
      && isoDate(a.starts_at) >= r.from_date && isoDate(a.starts_at) <= r.to_date);
    return `<div class="card">${head}
      <div>من <b>${dm(r.from_date)}</b> لـ <b>${dm(r.to_date)}</b> · <span class="muted">${affected.length ? `عليه ${affected.length} شيفت في الأيام دي، والنظام هيدوّر على بدلاء لو وافقت` : 'مفيش شيفتات متسجلة عليه في الأيام دي'}</span></div>
      <form data-form="decide" class="row" style="margin-top:6px">
        <input type="hidden" name="id" value="${r.id}">
        <label class="f" style="flex:1">ملاحظة للفرد (اختياري)<input type="text" name="note"></label>
        <button class="btn ok" name="approve" value="1" type="submit">موافقة</button>
        <button class="btn bad" name="approve" value="0" type="submit">رفض</button>
      </form></div>`;
  }
  return `<div class="card">${head}
    <form data-form="answer">
      <input type="hidden" name="id" value="${r.id}">
      <textarea name="text" required placeholder="${r.kind === 'salary' ? 'مثلاً: المرتب هينزل يوم 5 إن شاء الله' : 'الرد'}"></textarea>
      <div class="row" style="margin-top:6px">
        ${r.kind === 'salary' ? '<label class="chk"><input type="checkbox" name="remember" checked> النظام يرد بنفس الإجابة على أي حد يسأل الشهر ده</label>' : ''}
        <button class="btn primary" type="submit">ابعت الرد</button>
      </div>
    </form></div>`;
}

export const forms = {
  decide: async (ctx, fd, form) => {
    const yes = String(fd.get('approve')) === '1';
    const amount = fd.get('amount') ? Number(fd.get('amount')) : null;
    await ctx.api.decideRequest(fd.get('id'), yes, amount, String(fd.get('note') || '').trim() || null);
    return yes ? 'اتوافق والفرد اتبلّغ' : 'اترفض والفرد اتبلّغ';
  },
  answer: async (ctx, fd) => {
    await ctx.api.answerRequest(fd.get('id'), String(fd.get('text')).trim(), fd.get('remember') === 'on');
    return 'الرد اتبعت';
  },
};

export const actions = {
  forgetSalary: async (ctx) => { await ctx.api.saveSettings({ salary_answer: null, salary_answer_month: null }); return 'الرد الأوتوماتيك اتوقف'; },
};
