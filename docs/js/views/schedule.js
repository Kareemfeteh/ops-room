// الجدول: الشيفتات يوم بيوم، وإضافة شيفت جديد
import { esc, span, hm, pill, opts, isoDate } from '../ui.js';

export const title = 'الجدول';
const T = (x) => new Date(x).getTime();

export function render(ctx) {
  const d = ctx.data;
  const day = ctx.state.day || isoDate(ctx.now());
  const start = new Date(day + 'T00:00').getTime(), end = start + 86400e3;
  const sites = d.sites.filter((s) => s.active && ctx.areaOk(s.area_id));
  const list = d.assignments.filter((a) => {
    const s = ctx.idx.site.get(a.site_id);
    return s && ctx.areaOk(s.area_id) && T(a.starts_at) < end && T(a.ends_at) > start;
  }).sort((x, y) => T(x.starts_at) - T(y.starts_at));
  const guards = d.guards.filter((g) => g.active && (ctx.areaOk(g.area_id) || g.is_floater))
    .sort((a, b) => a.name.localeCompare(b.name, 'ar'));

  return `
    <div class="row" style="margin-bottom:12px">
      <button class="btn sm" data-act="shiftDay" data-n="-1">اليوم اللي فات</button>
      <input type="date" value="${day}" data-change="day">
      <button class="btn sm" data-act="shiftDay" data-n="1">اليوم الجاي</button>
      ${ctx.live ? '' : '<button class="btn sm" data-act="daily" title="في الوضع الحقيقي بيتبعت لوحده كل يوم الصبح">ابعت تكليف اليوم للبدلاء</button>'}
    </div>
    <div class="card">
      <h3>شيفت جديد</h3>
      <form data-form="add" class="form-grid">
        <label class="f">الموقع<select name="site_id" required>${opts(sites, '', 'name', 'id', '— اختار —')}</select></label>
        <label class="f">الفرد<select name="guard_id" required>${opts(guards, '', 'name', 'id', '— اختار —')}</select></label>
        <label class="f">اليوم<input type="date" name="day" value="${day}" required></label>
        <label class="f">من<input type="time" name="from" value="08:00" required></label>
        <label class="f">لـ<input type="time" name="to" value="16:00" required></label>
        <label class="f">تكرار<select name="repeat"><option value="1">اليوم ده بس</option><option value="7">أسبوع</option><option value="30">30 يوم</option></select></label>
        <div style="align-self:end"><button class="btn primary" type="submit">إضافة</button></div>
      </form>
      <p class="muted">لو «لـ» أصغر من «من» يبقى الشيفت بيخلص تاني يوم (شيفت ليل).</p>
    </div>
    ${sites.map((s) => {
      const rows = list.filter((a) => a.site_id === s.id);
      if (!rows.length) return '';
      return `<div class="card"><h3>${esc(s.name)}</h3>
        ${rows.map((a) => {
          const g = ctx.idx.guard.get(a.guard_id);
          return `<div class="shift"><div class="top"><div><span class="who">${esc(g?.name)}</span> <span class="muted">${span(a.starts_at, a.ends_at)}${a.note ? ' · ' + esc(a.note) : ''}</span></div>
            <div class="row">${pill(a.status)}${a.status === 'scheduled' ? `<button class="btn sm bad" data-act="cancel" data-id="${a.id}">إلغاء</button>` : ''}</div></div></div>`;
        }).join('')}</div>`;
    }).join('') || '<div class="empty">مفيش شيفتات في اليوم ده.</div>'}`;
}

export const changes = {
  day: (ctx, el) => { ctx.state.day = el.value; },
};

export const actions = {
  shiftDay: async (ctx, el) => {
    const cur = new Date((ctx.state.day || isoDate(ctx.now())) + 'T12:00');
    cur.setDate(cur.getDate() + Number(el.dataset.n));
    ctx.state.day = isoDate(cur);
  },
  cancel: async (ctx, el) => { await ctx.api.cancelAssignment(el.dataset.id); return 'الشيفت اتلغى'; },
  daily: async (ctx) => { const n = await ctx.api.sendDaily(); return n ? `اتبعت لـ ${n}` : 'مفيش حد محتاج تكليف (أو اتبعت قبل كده)'; },
};

export const forms = {
  add: async (ctx, fd) => {
    const days = Number(fd.get('repeat') || 1);
    let added = 0;
    for (let i = 0; i < days; i++) {
      const base = new Date(fd.get('day') + 'T00:00'); base.setDate(base.getDate() + i);
      const dstr = isoDate(base);
      const s = new Date(`${dstr}T${fd.get('from')}`);
      const e = new Date(`${dstr}T${fd.get('to')}`);
      if (e <= s) e.setDate(e.getDate() + 1);
      await ctx.api.saveAssignment({ site_id: fd.get('site_id'), guard_id: fd.get('guard_id'), starts_at: s.toISOString(), ends_at: e.toISOString() });
      added++;
    }
    ctx.state.day = fd.get('day');
    return added > 1 ? `اتضاف ${added} شيفت` : 'الشيفت اتضاف';
  },
};
