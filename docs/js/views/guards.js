// الأفراد: البيانات، والتفضيلات في التعويض، والتصاريح
import { esc, opts, tel, channelLabel, dm, isoDate } from '../ui.js';
import { csv, formList } from './shared.js';

export const title = 'الأفراد';
const DAYS = ['الأحد', 'الاتنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة', 'السبت'];

export function normalizePhone(raw) {
  let p = String(raw || '').replace(/[^\d]/g, '');
  if (p.startsWith('00')) p = p.slice(2);
  if (p.startsWith('0') && p.length === 11) p = '2' + p;
  if (p.length === 10 && p.startsWith('1')) p = '20' + p;
  return p;
}

export function render(ctx, arg) {
  if (arg) return editor(ctx, arg === 'new' ? null : ctx.idx.guard.get(arg));
  const q = (ctx.state.q || '').trim();
  const list = ctx.data.guards.filter((g) => ctx.areaOk(g.area_id) || (g.is_floater && !ctx.area))
    .filter((g) => !q || g.name.includes(q) || g.phone.includes(q.replace(/^0/, '')))
    .sort((a, b) => (b.active - a.active) || (b.is_floater - a.is_floater) || a.name.localeCompare(b.name, 'ar'));
  const today = isoDate(ctx.now());
  return `
    <div class="row" style="margin-bottom:12px">
      <input type="text" placeholder="بحث بالاسم أو الرقم" value="${esc(q)}" data-change="q">
      <a class="btn primary" href="#/guards/new">فرد جديد</a>
    </div>
    <div class="scroll-x"><table class="t">
      <tr><th>الاسم</th><th>الرقم</th><th>المنطقة</th><th>القناة</th><th>النوع</th><th>المؤهلات</th><th>تصاريح سارية</th><th></th></tr>
      ${list.map((g) => {
        const permits = ctx.data.permits.filter((p) => p.guard_id === g.id && p.valid_until >= today).length;
        return `<tr style="${g.active ? '' : 'opacity:.5'}">
          <td><b>${esc(g.name)}</b>${g.role === 'supervisor' ? ' <span class="tag">مشرف</span>' : ''}</td>
          <td>${tel(g.phone)}</td><td>${esc(ctx.idx.area.get(g.area_id)?.name || '')}</td>
          <td>${channelLabel(g.channel)}</td>
          <td>${g.is_floater ? '<span class="pill st-info">بديل راحات</span>' : 'ثابت'}</td>
          <td class="muted">${esc((g.qualifications || []).join('، '))}</td>
          <td>${permits || '<span class="muted">—</span>'}</td>
          <td><a class="btn sm" href="#/guards/${g.id}">تعديل</a></td></tr>`;
      }).join('')}
    </table></div>`;
}

function editor(ctx, g) {
  const d = ctx.data;
  const p = (g && d.prefs[g.id]) || { allowed_area_ids: [], preferred_site_ids: [], blocked_site_ids: [], shift_kinds: ['day', 'night'], available_days: [0, 1, 2, 3, 4, 5, 6], accepts_double: false };
  const sites = d.sites.filter((s) => s.active).sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  const checks = (name, list, selected, label = 'name') => list.map((x) =>
    `<label class="chk"><input type="checkbox" name="${name}" value="${esc(x.id)}" ${selected.includes(x.id) ? 'checked' : ''}>${esc(x[label])}</label>`).join(' ');
  const permits = g ? d.permits.filter((x) => x.guard_id === g.id) : [];
  const today = isoDate(ctx.now());
  return `
    <a href="#/guards" class="small">← رجوع للأفراد</a>
    <form data-form="save" class="card" style="margin-top:8px">
      <input type="hidden" name="id" value="${esc(g?.id || '')}">
      <h3>${g ? esc(g.name) : 'فرد جديد'}</h3>
      <div class="form-grid">
        <label class="f">الاسم<input type="text" name="name" required value="${esc(g?.name || '')}"></label>
        <label class="f">الموبايل<input type="text" name="phone" required value="${esc(g ? '0' + g.phone.slice(2) : '')}" placeholder="010xxxxxxxx" inputmode="tel"></label>
        <label class="f">المنطقة<select name="area_id">${opts(d.areas, g?.area_id, 'name', 'id', '—')}</select></label>
        <label class="f">بيبلّغ التمام بـ<select name="channel">
          <option value="whatsapp" ${g?.channel !== 'ring' ? 'selected' : ''}>واتساب</option>
          <option value="ring" ${g?.channel === 'ring' ? 'selected' : ''}>رنّة (من غير سمارت فون)</option></select></label>
        <label class="f">الدور<select name="role">
          <option value="guard" ${g?.role !== 'supervisor' ? 'selected' : ''}>فرد</option>
          <option value="supervisor" ${g?.role === 'supervisor' ? 'selected' : ''}>مشرف</option></select></label>
        <label class="f">المؤهلات (مفصولة بفاصلة)<input type="text" name="qualifications" value="${esc((g?.qualifications || []).join('، '))}" placeholder="خبرة بنوك، رخصة سلاح"></label>
        <label class="f">الأولوية في التعويض (الأقل أول)<input type="number" name="priority" value="${esc(g?.priority ?? 100)}"></label>
      </div>
      <div class="row" style="margin-top:10px">
        <label class="chk"><input type="checkbox" name="is_floater" ${g?.is_floater ? 'checked' : ''}> بديل راحات / بيطبّق في أكتر من مكان (بيوصله تكليف يومي)</label>
        <label class="chk"><input type="checkbox" name="active" ${!g || g.active ? 'checked' : ''}> شغال</label>
      </div>
      <label class="f" style="margin-top:10px">ملاحظات<textarea name="notes">${esc(g?.notes || '')}</textarea></label>

      <hr><h3>تفضيلاته في التعويض</h3>
      <p class="muted">دي بتحدد مين يتعرض عليه الشيفت الأول. التصاريح والمؤهلات شروط إلزامية فوق كده.</p>
      <div class="f" style="margin-bottom:8px"><span class="muted">المناطق اللي يقبل يروحها (لو مختارتش حاجة = كلها)</span><div class="row">${checks('allowed_area_ids', d.areas, p.allowed_area_ids || [])}</div></div>
      <div class="f" style="margin-bottom:8px"><span class="muted">مواقع بيفضّلها (يتعرض عليه الأول)</span><div class="row">${checks('preferred_site_ids', sites, p.preferred_site_ids || [])}</div></div>
      <div class="f" style="margin-bottom:8px"><span class="muted">مواقع مايروحهاش</span><div class="row">${checks('blocked_site_ids', sites, p.blocked_site_ids || [])}</div></div>
      <div class="row" style="margin-bottom:8px"><span class="muted">الشيفتات:</span>
        <label class="chk"><input type="checkbox" name="shift_kinds" value="day" ${(p.shift_kinds || []).includes('day') ? 'checked' : ''}> صبح</label>
        <label class="chk"><input type="checkbox" name="shift_kinds" value="night" ${(p.shift_kinds || []).includes('night') ? 'checked' : ''}> ليل</label>
        <label class="chk"><input type="checkbox" name="accepts_double" ${p.accepts_double ? 'checked' : ''}> يقبل شيفت ورا شيفت</label></div>
      <div class="row"><span class="muted">الأيام المتاح فيها:</span>
        ${DAYS.map((n, i) => `<label class="chk"><input type="checkbox" name="available_days" value="${i}" ${(p.available_days || []).includes(i) ? 'checked' : ''}>${n}</label>`).join('')}</div>
      <div class="row" style="margin-top:14px"><button class="btn primary" type="submit">حفظ</button><a class="btn" href="#/guards">إلغاء</a></div>
    </form>
    ${g ? `<div class="card"><h3>تصاريح الدخول</h3>
      ${permits.length ? `<table class="t"><tr><th>الموقع</th><th>ساري لحد</th><th></th></tr>
        ${permits.map((x) => `<tr><td>${esc(ctx.idx.site.get(x.site_id)?.name)}</td>
          <td>${dm(x.valid_until)} ${x.valid_until < today ? '<span class="pill st-bad">منتهي</span>' : ''}</td>
          <td><button class="btn sm bad" data-act="delPermit" data-id="${x.id}">حذف</button></td></tr>`).join('')}</table>` : '<p class="muted">مفيش تصاريح.</p>'}
      <form data-form="permit" class="row" style="margin-top:10px">
        <input type="hidden" name="guard_id" value="${g.id}">
        <label class="f">الموقع<select name="site_id" required>${opts(sites.filter((s) => s.permit_required), '', 'name', 'id', '— اختار —')}</select></label>
        <label class="f">ساري لحد<input type="date" name="valid_until" required></label>
        <button class="btn" type="submit" style="align-self:end">إضافة تصريح</button>
      </form></div>` : '<p class="muted">احفظ الفرد الأول، وبعدين تقدر تضيف تصاريحه.</p>'}`;
}

export const changes = { q: (ctx, el) => { ctx.state.q = el.value; } };

export const forms = {
  save: async (ctx, fd) => {
    const phone = normalizePhone(fd.get('phone'));
    if (!/^20\d{10}$/.test(phone)) throw new Error('رقم الموبايل مش مظبوط');
    const dup = ctx.data.guards.find((x) => x.phone === phone && x.id !== fd.get('id'));
    if (dup) throw new Error(`الرقم ده متسجّل لـ ${dup.name}`);
    const g = {
      name: String(fd.get('name')).trim(), phone, area_id: fd.get('area_id') || null, channel: fd.get('channel'),
      role: fd.get('role'), is_floater: fd.get('is_floater') === 'on', active: fd.get('active') === 'on',
      qualifications: csv(fd.get('qualifications')), priority: Number(fd.get('priority') || 100), notes: String(fd.get('notes') || ''),
    };
    if (fd.get('id')) g.id = fd.get('id');
    const prefs = {
      allowed_area_ids: formList(fd, 'allowed_area_ids'), preferred_site_ids: formList(fd, 'preferred_site_ids'),
      blocked_site_ids: formList(fd, 'blocked_site_ids'), shift_kinds: formList(fd, 'shift_kinds'),
      available_days: formList(fd, 'available_days').map(Number), accepts_double: fd.get('accepts_double') === 'on',
    };
    const id = await ctx.api.saveGuard(g, prefs);
    ctx.go('#/guards/' + id);
    return 'اتحفظ';
  },
  permit: async (ctx, fd) => {
    await ctx.api.savePermit({ guard_id: fd.get('guard_id'), site_id: fd.get('site_id'), valid_until: fd.get('valid_until') });
    return 'التصريح اتضاف';
  },
};

export const actions = {
  delPermit: async (ctx, el) => { await ctx.api.deletePermit(el.dataset.id); return 'التصريح اتحذف'; },
};
