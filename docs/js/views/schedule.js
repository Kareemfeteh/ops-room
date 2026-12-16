// الجدول والفرق: فريق كل موقع بالترتيب على ورديات الموقع (24 / 12 / 8 ساعات)، أيام ثابتة أو دورة شغل وراحة، وعرض يوم بيوم
import { esc, span, pill, opts, isoDate, hm, t12, tspan } from '../ui.js?v=4';
import { icon } from '../icons.js?v=4';
import { siteCheck, PATTERNS, slotTimes, daysBadge, siteGaps } from './shared.js?v=4';

export const title = 'الجدول والفرق';
const T = (x) => new Date(x).getTime();
const DAYS_FULL = ['الأحد', 'الاتنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة', 'السبت'];

export function render(ctx, arg) {
  if (arg && ctx.idx.site.get(arg)) { ctx.state.teamSite = arg; ctx.state.stab = 'team'; }
  const tab = ctx.state.stab || 'team';
  const t = (k, l, ic) => `<button class="chip ${tab === k ? 'on' : ''}" data-act="stab" data-k="${k}">${icon(ic)} ${l}</button>`;
  return `<div class="chips" style="margin-bottom:12px">${t('team', 'فرق المواقع والورديات', 'users')}${t('day', 'يوم بيوم', 'calendar')}</div>
    ${tab === 'team' ? teams(ctx) : day(ctx)}`;
}

// ===== الفرق =====
function teams(ctx) {
  const sites = ctx.data.sites.filter((s) => s.active).sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  if (!sites.length) return '<div class="empty">ضيف موقع الأول من «المواقع».</div>';
  const sid = ctx.state.teamSite && ctx.idx.site.get(ctx.state.teamSite) ? ctx.state.teamSite : sites[0].id;
  const s = ctx.idx.site.get(sid);
  const rows = ctx.data.rota.filter((r) => r.site_id === s.id).sort((a, b) => (a.position || 0) - (b.position || 0));
  const slots = slotTimes(s);
  // كل سطر في أنهي وردية (بالمواعيد)، واللي مواعيده مختلفة يتجمع لوحده
  const groups = slots.map((sl) => ({ ...sl, rows: rows.filter((r) => r.start === sl.start && r.end === sl.end) }));
  const other = rows.filter((r) => !groups.some((g) => g.rows.includes(r)));
  const otherKeys = [...new Set(other.map((r) => `${r.start}-${r.end}`))];
  otherKeys.forEach((k) => { const [start, end] = k.split('-'); groups.push({ i: null, start, end, rows: other.filter((r) => r.start === start && r.end === end), custom: true }); });
  const [today] = [new Date(new Date(ctx.now()).setHours(0, 0, 0, 0)).getTime()];
  const gapsWeek = Array.from({ length: 7 }, (_, i) => siteGaps(ctx, s, today + i * 86400e3).length).reduce((a, b) => a + b, 0);
  return `
    <div class="chips" style="margin-bottom:12px">${sites.map((x) => `<button class="chip ${x.id === sid ? 'on' : ''}" data-act="teamSite" data-id="${x.id}">${esc(x.name)}</button>`).join('')}</div>
    <div class="card tac">
      <div class="spread">
        <div><h3 style="margin:0">${esc(s.name)}</h3>
          <div class="muted small">${PATTERNS[s.pattern]?.label || '—'}${(s.posts || 1) > 1 ? ` · ${s.posts} أفراد في كل وردية` : ''} · الفريق ${rows.length} سطر
          ${gapsWeek ? ` · <b style="color:var(--bad)">${gapsWeek} وردية مكشوفة الأسبوع ده</b>` : ' · <span style="color:var(--ok)">الأسبوع متغطي</span>'}</div></div>
        <div class="row"><a class="btn sm" href="#/sites/${s.id}">${icon('gear')} نظام الورديات</a><button class="btn sm" data-act="openSite" data-id="${s.id}">${icon('building')} الموقع</button></div>
      </div>
      <p class="muted small">الترتيب مهم: لما حد من الفريق يغيب، النظام بيعرض الوردية على فريق الموقع الأول (بيعرفوا المكان)، وبعدين الباقي. ${s.pattern === '24' ? 'في نظام الـ 24 ساعة، الدورة المعتادة «يوم شغل ويومين راحة» على 3 أفراد.' : ''}</p>
      <div class="slots">${groups.map((g) => slotCol(ctx, s, g)).join('') || '<div class="muted">مواعيد خاصة: ضيف أول سطر تحت.</div>'}</div>
    </div>
    ${addForm(ctx, s, slots, rows)}`;
}

function slotCol(ctx, s, g) {
  const full = (s.posts || 1);
  return `<div class="slot">
    <div class="sh"><span>${g.i != null ? `وردية ${g.i + 1}` : 'مواعيد خاصة'}</span><b>${tspan(g.start, g.end)}</b></div>
    ${g.rows.map((r, k) => {
      const gd = ctx.idx.guard.get(r.guard_id);
      const why = gd ? siteCheck(ctx, gd, s) : ['مش موجود'];
      return `<div class="member" style="${r.active ? '' : 'opacity:.5'}">
        <span class="pos">${k + 1}</span>
        <span class="nm" data-act="openGuard" data-id="${r.guard_id}" style="cursor:pointer" title="${esc(why.join(' · '))}">${esc(gd?.name || '؟')}${why.length ? ' <span style="color:var(--bad)">⚠</span>' : ''}</span>
        ${daysBadge(r)}
        <span class="mact"><button class="btn sm ghost" data-act="rotaMove" data-id="${r.id}" data-d="-1" title="لفوق" ${k === 0 ? 'disabled' : ''}>${icon('up')}</button>
        <button class="btn sm ghost" data-act="rotaMove" data-id="${r.id}" data-d="1" title="لتحت" ${k === g.rows.length - 1 ? 'disabled' : ''}>${icon('down')}</button>
        <button class="btn sm ghost" data-act="rotaEdit" data-id="${r.id}" title="تعديل">${icon('gear')}</button>
        <button class="btn sm ghost" data-act="rotaDel" data-id="${r.id}" title="شيل">${icon('close')}</button></span>
      </div>`;
    }).join('') || '<div class="muted small" style="padding:6px">مفيش حد</div>'}
    ${g.rows.some((r) => r.cycle_on != null) ? `<button class="btn sm ghost" data-act="spread" data-site="${s.id}" data-start="${g.start}" data-end="${g.end}">${icon('swap')} وزّع الدورة على الترتيب</button>` : ''}
    ${g.rows.length < full && g.rows.every((r) => r.cycle_on == null) ? `<div class="muted small" style="color:var(--warn)">ناقص ${full - g.rows.length} عشان الوردية تكمل كل يوم</div>` : ''}
  </div>`;
}

function addForm(ctx, s, slots, rows) {
  const edit = ctx.state.rotaEdit ? ctx.data.rota.find((r) => r.id === ctx.state.rotaEdit) : null;
  const guards = ctx.data.guards.filter((g) => g.active).sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  const slotIdx = edit ? slots.findIndex((x) => x.start === edit.start && x.end === edit.end) : 0;
  const mode = edit ? (edit.cycle_on != null ? 'cycle' : 'days') : (s.pattern === '24' ? 'cycle' : 'days');
  const today = isoDate(ctx.now());
  const sameSlot = rows.filter((r) => slots[0] && r.start === slots[Math.max(0, slotIdx)]?.start).length;
  const defStart = isoDate(ctx.now() + sameSlot * 86400e3);
  return `<div class="card" id="rotaForm">
    <h3>${edit ? `تعديل ${esc(ctx.idx.guard.get(edit.guard_id)?.name || '')}` : 'ضيف فرد للفريق'}</h3>
    <form data-form="rota">
      <input type="hidden" name="id" value="${esc(edit?.id || '')}"><input type="hidden" name="site_id" value="${s.id}">
      <div class="form-grid">
        <label class="f">الفرد<select name="guard_id" required>${opts(guards, edit?.guard_id, 'name', 'id', '— اختار —')}</select></label>
        <label class="f">الوردية<select name="slot" data-change="rslot">
          ${slots.map((x, i) => `<option value="${i}" ${i === slotIdx ? 'selected' : ''}>وردية ${i + 1}: من ${t12(x.start)} لـ ${t12(x.end)}</option>`).join('')}
          <option value="custom" ${slotIdx < 0 || !slots.length ? 'selected' : ''}>مواعيد تانية</option></select></label>
        <label class="f rc" ${slotIdx < 0 || !slots.length ? '' : 'hidden'}>من<input type="time" name="start" value="${esc(edit?.start || '08:00')}"></label>
        <label class="f rc" ${slotIdx < 0 || !slots.length ? '' : 'hidden'}>لـ<input type="time" name="end" value="${esc(edit?.end || '16:00')}"></label>
        <label class="f">بيشتغل إزاي<select name="mode" data-change="rmode">
          <option value="days" ${mode === 'days' ? 'selected' : ''}>أيام ثابتة في الأسبوع</option>
          <option value="cycle" ${mode === 'cycle' ? 'selected' : ''}>دورة شغل وراحة</option></select></label>
      </div>
      <div class="rm-days" ${mode === 'days' ? '' : 'hidden'} style="margin-top:10px"><div class="row">
        ${DAYS_FULL.map((n, i) => `<label class="chk"><input type="checkbox" name="weekdays" value="${i}" ${!edit || edit.weekdays.includes(i) ? 'checked' : ''}>${n}</label>`).join('')}</div></div>
      <div class="rm-cycle form-grid" ${mode === 'cycle' ? '' : 'hidden'} style="margin-top:10px">
        <label class="f">يشتغل كام يوم<input type="number" name="cycle_on" min="1" max="14" value="${esc(edit?.cycle_on ?? 1)}"></label>
        <label class="f">ويريّح كام يوم<input type="number" name="cycle_off" min="0" max="14" value="${esc(edit?.cycle_off ?? (s.pattern === '24' ? 2 : 1))}"></label>
        <label class="f">أول يوم شغل<input type="date" name="cycle_start" value="${esc(edit?.cycle_start || defStart)}"></label>
      </div>
      <div class="row" style="margin-top:12px"><button class="btn primary" type="submit">${edit ? 'حفظ التعديل' : 'ضيف للفريق'}</button>
        ${edit ? '<button class="btn" type="button" data-act="rotaCancel">إلغاء</button>' : ''}</div>
      <p class="muted small">لو «لـ» أصغر من «من» أو زيه، الوردية بتخلص تاني يوم. تعديل سطر بيعيد عمل شيفتاته الجاية اللي لسه مابدأتش.</p>
    </form></div>`;
}

// ===== يوم بيوم =====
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
      const gaps = siteGaps(ctx, s, start);
      if (!rows.length && !gaps.length) return '';
      return `<div class="card"><div class="spread"><h3>${esc(s.name)}</h3><span class="muted small">${PATTERNS[s.pattern]?.label || ''}</span></div>
        ${rows.map((a) => {
          const g = ctx.idx.guard.get(a.guard_id);
          return `<div class="shift"><div class="top"><div><span class="who" data-act="openGuard" data-id="${a.guard_id}">${esc(g?.name)}</span> <span class="muted">${span(a.starts_at, a.ends_at)}${a.rota_id ? '' : ' · إضافي'}${a.note ? ' · ' + esc(a.note) : ''}</span></div>
            <div class="row">${pill(a.status)}${a.status === 'scheduled' ? `<button class="btn sm bad" data-act="cancel" data-id="${a.id}">إلغاء</button>` : ''}</div></div></div>`;
        }).join('')}
        ${gaps.map((g) => `<div class="gap" data-drop-gap="1" data-site="${s.id}" data-start="${new Date(g.start).toISOString()}" data-end="${new Date(g.end).toISOString()}">
          <span class="light bad" style="animation:none"></span><div><b>وردية مكشوفة</b> <span class="muted">${span(g.start, g.end)}</span></div>
          <button class="btn sm bad" data-act="openGap" data-site="${s.id}" data-start="${new Date(g.start).toISOString()}" data-end="${new Date(g.end).toISOString()}">كلّف حد</button></div>`).join('')}
      </div>`;
    }).join('') || '<div class="empty">مفيش شيفتات في اليوم ده.</div>'}`;
}

export const changes = {
  day: (ctx, el) => { ctx.state.day = el.value; },
  rmode: (ctx, el) => {
    const f = el.form;
    f.querySelector('.rm-days').hidden = el.value !== 'days';
    f.querySelector('.rm-cycle').hidden = el.value !== 'cycle';
    return false;
  },
  rslot: (ctx, el) => { el.form.querySelectorAll('.rc').forEach((x) => { x.hidden = el.value !== 'custom'; }); return false; },
};

export const actions = {
  stab: async (ctx, el) => { ctx.state.stab = el.dataset.k; },
  teamSite: async (ctx, el) => { ctx.state.teamSite = el.dataset.id; ctx.state.rotaEdit = null; if (location.hash !== '#/schedule') history.replaceState(null, '', '#/schedule'); },
  rotaEdit: async (ctx, el) => { ctx.state.rotaEdit = el.dataset.id; setTimeout(() => document.getElementById('rotaForm')?.scrollIntoView({ behavior: 'smooth' }), 50); },
  rotaCancel: async (ctx) => { ctx.state.rotaEdit = null; },
  rotaDel: async (ctx, el) => {
    const r = ctx.data.rota.find((x) => x.id === el.dataset.id);
    const ok = await ctx.confirm({ title: `تشيل ${ctx.idx.guard.get(r.guard_id)?.name} من الفريق؟`, body: 'الشيفتات الجاية اللي لسه مابدأتش منه هتتلغي، والوردية ممكن تبقى مكشوفة.', ok: 'شيله', danger: true });
    if (!ok) return null;
    await ctx.api.deleteRota(el.dataset.id); return 'اتشال من الفريق';
  },
  rotaMove: async (ctx, el) => {
    const r = ctx.data.rota.find((x) => x.id === el.dataset.id);
    const same = ctx.data.rota.filter((x) => x.site_id === r.site_id).sort((a, b) => (a.position || 0) - (b.position || 0));
    const group = same.filter((x) => x.start === r.start && x.end === r.end);
    const i = group.indexOf(r), j = i + Number(el.dataset.d);
    if (j < 0 || j >= group.length) return null;
    const order = same.slice();
    const a = order.indexOf(group[i]), b = order.indexOf(group[j]);
    [order[a], order[b]] = [order[b], order[a]];
    await ctx.api.setRotaOrder(r.site_id, order.map((x) => x.id));
    return 'الترتيب اتغيّر';
  },
  spread: async (ctx, el) => {
    // يوزّع بداية الدورة على أفراد الوردية بالترتيب: الأول انهارده، والتاني بعده... (24 شغل / 48 راحة مثلاً)
    const rows = ctx.data.rota.filter((x) => x.site_id === el.dataset.site && x.start === el.dataset.start && x.end === el.dataset.end && x.cycle_on != null)
      .sort((a, b) => (a.position || 0) - (b.position || 0));
    const base = new Date(ctx.now()); base.setHours(12, 0, 0, 0);
    for (let k = 0; k < rows.length; k++) {
      const start = isoDate(base.getTime() + k * rows[k].cycle_on * 86400e3);
      if (rows[k].cycle_start !== start) await ctx.api.saveRota({ ...rows[k], cycle_start: start });
    }
    return 'الدورة اتوزّعت على الفريق بالترتيب';
  },
  shiftDay: async (ctx, el) => {
    const cur = new Date((ctx.state.day || isoDate(ctx.now())) + 'T12:00');
    cur.setDate(cur.getDate() + Number(el.dataset.n));
    ctx.state.day = isoDate(cur);
  },
  cancel: async (ctx, el) => {
    const id = el.dataset.id, a = ctx.idx.assignment.get(id);
    ctx.undoable(`هيتلغي شيفت ${ctx.idx.guard.get(a.guard_id)?.name}`, async () => { await ctx.api.cancelAssignment(id); return 'الشيفت اتلغى'; });
    return null;
  },
  daily: async (ctx) => { const n = await ctx.api.sendDaily(); return n ? `اتبعت لـ ${n}` : 'مفيش حد محتاج تكليف (أو اتبعت قبل كده)'; },
};

export const forms = {
  rota: async (ctx, fd) => {
    const s = ctx.idx.site.get(fd.get('site_id'));
    const g = ctx.idx.guard.get(fd.get('guard_id'));
    const slots = slotTimes(s);
    const slot = fd.get('slot');
    const times = slot !== 'custom' && slots[Number(slot)] ? slots[Number(slot)] : { start: fd.get('start'), end: fd.get('end') };
    if (!times.start || !times.end) throw new Error('حدد المواعيد');
    const mode = fd.get('mode');
    const r = { site_id: s.id, guard_id: g.id, start: times.start, end: times.end, active: true,
      weekdays: mode === 'days' ? fd.getAll('weekdays').map(Number) : [0, 1, 2, 3, 4, 5, 6],
      cycle_on: mode === 'cycle' ? Number(fd.get('cycle_on')) : null, cycle_off: mode === 'cycle' ? Number(fd.get('cycle_off')) : null,
      cycle_start: mode === 'cycle' ? fd.get('cycle_start') : null };
    if (mode === 'days' && !r.weekdays.length) throw new Error('اختار يوم واحد على الأقل');
    if (mode === 'cycle' && (!r.cycle_on || !r.cycle_start)) throw new Error('حدد الدورة وأول يوم شغل');
    if (fd.get('id')) { r.id = fd.get('id'); r.position = ctx.data.rota.find((x) => x.id === r.id)?.position ?? 0; }
    else r.position = ctx.data.rota.filter((x) => x.site_id === s.id).length;
    const why = siteCheck(ctx, g, s);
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
