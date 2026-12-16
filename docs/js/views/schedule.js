// الجدول: الجدول الأسبوعي الثابت (بيولّد الشيفتات لوحده)، وعرض يوم بيوم، وشيفت إضافي لمرة واحدة
import { esc, span, pill, opts, isoDate } from '../ui.js?v=2';
import { icon } from '../icons.js?v=2';
import { siteCheck } from './shared.js?v=2';

export const title = 'الجدول';
const T = (x) => new Date(x).getTime();
const DAYS = ['ح', 'ن', 'ث', 'ر', 'خ', 'ج', 'س'];
const DAYS_FULL = ['الأحد', 'الاتنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة', 'السبت'];

export function render(ctx) {
  const tab = ctx.state.stab || 'week';
  const t = (k, l, ic) => `<button class="chip ${tab === k ? 'on' : ''}" data-act="stab" data-k="${k}">${icon(ic)} ${l}</button>`;
  return `<div class="chips" style="margin-bottom:12px">${t('week', 'الجدول الأسبوعي الثابت', 'calendar')}${t('day', 'يوم بيوم', 'board')}</div>
    ${tab === 'week' ? week(ctx) : day(ctx)}`;
}

function week(ctx) {
  const d = ctx.data;
  const sites = d.sites.filter((s) => s.active).sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  const guards = d.guards.filter((g) => g.active).sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  const edit = ctx.state.rotaEdit ? d.rota.find((r) => r.id === ctx.state.rotaEdit) : null;
  return `
    <div class="card">
      <h3>${edit ? 'تعديل سطر في الجدول' : 'إضافة سطر للجدول الأسبوعي'}</h3>
      <p class="muted small">كل سطر = فرد ثابت في موقع في أيام معيّنة. النظام بيعمل شيفتات الأسبوع الجاي لوحده، وأي إجازة متوافق عليها بتتحسب.</p>
      <form data-form="rota" class="form-grid">
        <input type="hidden" name="id" value="${esc(edit?.id || '')}">
        <label class="f">الموقع<select name="site_id" required>${opts(sites, edit?.site_id, 'name', 'id', '— اختار —')}</select></label>
        <label class="f">الفرد<select name="guard_id" required>${opts(guards, edit?.guard_id, 'name', 'id', '— اختار —')}</select></label>
        <label class="f">من<input type="time" name="start" value="${esc(edit?.start || '08:00')}" required></label>
        <label class="f">لـ<input type="time" name="end" value="${esc(edit?.end || '16:00')}" required></label>
        <div class="f" style="grid-column:1/-1"><span class="muted">الأيام</span><div class="row">
          ${DAYS_FULL.map((n, i) => `<label class="chk"><input type="checkbox" name="weekdays" value="${i}" ${!edit || edit.weekdays.includes(i) ? 'checked' : ''}>${n}</label>`).join('')}</div></div>
        <div class="row" style="grid-column:1/-1"><button class="btn primary" type="submit">${edit ? 'حفظ التعديل' : 'إضافة'}</button>
          ${edit ? '<button class="btn" type="button" data-act="rotaCancel">إلغاء</button>' : ''}</div>
      </form>
      <p class="muted small">لو «لـ» أصغر من «من» يبقى الشيفت بيخلص تاني يوم (شيفت ليل).</p>
    </div>
    ${sites.map((s) => {
      const rows = d.rota.filter((r) => r.site_id === s.id).sort((a, b) => a.start.localeCompare(b.start));
      return `<div class="card"><div class="spread"><h3>${esc(s.name)}</h3><span class="muted small">${rows.length} سطر</span></div>
        ${rows.length ? `<div class="scroll-x"><table class="t"><tr><th>الفرد</th><th>الوقت</th>${DAYS.map((x) => `<th style="text-align:center">${x}</th>`).join('')}<th></th></tr>
        ${rows.map((r) => {
          const g = ctx.idx.guard.get(r.guard_id);
          const why = g ? siteCheck(ctx, g, s) : ['مش موجود'];
          return `<tr><td><b class="click" data-act="openGuard" data-id="${r.guard_id}" style="cursor:pointer">${esc(g?.name || '؟')}</b>
              ${why.length ? `<div class="why small">${esc(why.join(' · '))}</div>` : ''}</td>
            <td><span class="ltr">${esc(r.start)}–${esc(r.end)}</span></td>
            ${DAYS.map((_, i) => `<td style="text-align:center">${r.weekdays.includes(i) ? '<span class="light ok" style="animation:none"></span>' : '<span class="muted">·</span>'}</td>`).join('')}
            <td class="row"><button class="btn sm" data-act="rotaEdit" data-id="${r.id}">تعديل</button>
              <button class="btn sm bad" data-act="rotaDel" data-id="${r.id}">حذف</button></td></tr>`;
        }).join('')}</table></div>` : '<div class="muted">مفيش حد ثابت في الموقع ده.</div>'}</div>`;
    }).join('')}`;
}

function day(ctx) {
  const d = ctx.data;
  const dayStr = ctx.state.day || isoDate(ctx.now());
  const start = new Date(dayStr + 'T00:00').getTime(), end = start + 86400e3;
  const sites = d.sites.filter((s) => s.active);
  const list = d.assignments.filter((a) => T(a.starts_at) < end && T(a.ends_at) > start).sort((x, y) => T(x.starts_at) - T(y.starts_at));
  const guards = d.guards.filter((g) => g.active).sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  return `
    <div class="row" style="margin-bottom:12px">
      <button class="btn sm" data-act="shiftDay" data-n="-1">اليوم اللي فات</button>
      <input type="date" value="${dayStr}" data-change="day">
      <button class="btn sm" data-act="shiftDay" data-n="1">اليوم الجاي</button>
      ${ctx.live ? '' : '<button class="btn sm" data-act="daily" title="في الوضع الحقيقي بيتبعت لوحده كل يوم الصبح">ابعت تكليف اليوم للبدلاء</button>'}
    </div>
    <details class="card"><summary style="cursor:pointer"><b>شيفت إضافي لمرة واحدة</b></summary>
      <form data-form="add" class="form-grid" style="margin-top:10px">
        <label class="f">الموقع<select name="site_id" required>${opts(sites, '', 'name', 'id', '— اختار —')}</select></label>
        <label class="f">الفرد<select name="guard_id" required>${opts(guards, '', 'name', 'id', '— اختار —')}</select></label>
        <label class="f">اليوم<input type="date" name="day" value="${dayStr}" required></label>
        <label class="f">من<input type="time" name="from" value="08:00" required></label>
        <label class="f">لـ<input type="time" name="to" value="16:00" required></label>
        <div style="align-self:end"><button class="btn primary" type="submit">إضافة</button></div>
      </form></details>
    ${sites.map((s) => {
      const rows = list.filter((a) => a.site_id === s.id);
      if (!rows.length) return '';
      return `<div class="card"><h3>${esc(s.name)}</h3>
        ${rows.map((a) => {
          const g = ctx.idx.guard.get(a.guard_id);
          return `<div class="shift"><div class="top"><div><span class="who" data-act="openGuard" data-id="${a.guard_id}">${esc(g?.name)}</span> <span class="muted">${span(a.starts_at, a.ends_at)}${a.rota_id ? '' : ' · إضافي'}${a.note ? ' · ' + esc(a.note) : ''}</span></div>
            <div class="row">${pill(a.status)}${a.status === 'scheduled' ? `<button class="btn sm bad" data-act="cancel" data-id="${a.id}">إلغاء</button>` : ''}</div></div></div>`;
        }).join('')}</div>`;
    }).join('') || '<div class="empty">مفيش شيفتات في اليوم ده.</div>'}`;
}

export const changes = { day: (ctx, el) => { ctx.state.day = el.value; } };

export const actions = {
  stab: async (ctx, el) => { ctx.state.stab = el.dataset.k; },
  rotaEdit: async (ctx, el) => { ctx.state.rotaEdit = el.dataset.id; window.scrollTo(0, 0); },
  rotaCancel: async (ctx) => { ctx.state.rotaEdit = null; },
  rotaDel: async (ctx, el) => {
    if (!confirm('تحذف السطر ده؟ الشيفتات الجاية اللي لسه مابدأتش منه هتتلغي.')) return null;
    await ctx.api.deleteRota(el.dataset.id); return 'اتحذف من الجدول';
  },
  shiftDay: async (ctx, el) => {
    const cur = new Date((ctx.state.day || isoDate(ctx.now())) + 'T12:00');
    cur.setDate(cur.getDate() + Number(el.dataset.n));
    ctx.state.day = isoDate(cur);
  },
  cancel: async (ctx, el) => { await ctx.api.cancelAssignment(el.dataset.id); return 'الشيفت اتلغى'; },
  daily: async (ctx) => { const n = await ctx.api.sendDaily(); return n ? `اتبعت لـ ${n}` : 'مفيش حد محتاج تكليف (أو اتبعت قبل كده)'; },
};

export const forms = {
  rota: async (ctx, fd) => {
    const weekdays = fd.getAll('weekdays').map(Number);
    if (!weekdays.length) throw new Error('اختار يوم واحد على الأقل');
    const g = ctx.idx.guard.get(fd.get('guard_id')), s = ctx.idx.site.get(fd.get('site_id'));
    const why = siteCheck(ctx, g, s);
    const r = { site_id: s.id, guard_id: g.id, start: fd.get('start'), end: fd.get('end'), weekdays, active: true };
    if (fd.get('id')) r.id = fd.get('id');
    await ctx.api.saveRota(r);
    ctx.state.rotaEdit = null;
    return why.length ? `اتحفظ، بس خلي بالك: ${why.join('، ')}` : 'اتحفظ، والشيفتات اتعملت';
  },
  add: async (ctx, fd) => {
    const s = new Date(`${fd.get('day')}T${fd.get('from')}`);
    const e = new Date(`${fd.get('day')}T${fd.get('to')}`);
    if (e <= s) e.setDate(e.getDate() + 1);
    await ctx.api.saveAssignment({ site_id: fd.get('site_id'), guard_id: fd.get('guard_id'), starts_at: s.toISOString(), ends_at: e.toISOString() });
    ctx.state.day = fd.get('day');
    return 'الشيفت اتضاف';
  },
};
