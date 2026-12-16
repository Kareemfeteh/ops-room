// المواقع وشروطها، والتصاريح اللي هتنتهي
import { esc, opts, dm, localPhone } from '../ui.js';
import { approvedReserves, expiringPermits, csv } from './shared.js';
import { normalizePhone } from './guards.js';

export const title = 'المواقع';

export function render(ctx, arg) {
  if (arg) return editor(ctx, arg === 'new' ? null : ctx.idx.site.get(arg));
  const list = ctx.data.sites.filter((s) => ctx.areaOk(s.area_id)).sort((a, b) => (b.active - a.active) || a.name.localeCompare(b.name, 'ar'));
  const exp = expiringPermits(ctx, 30);
  return `
    ${exp.length ? `<div class="card"><h3>تصاريح هتنتهي خلال 30 يوم</h3>
      <table class="t"><tr><th>الفرد</th><th>الموقع</th><th>لحد</th></tr>
      ${exp.map((p) => `<tr><td><a href="#/guards/${p.guard.id}">${esc(p.guard.name)}</a></td><td>${esc(p.site.name)}</td>
        <td>${dm(p.valid_until)} ${p.expired ? '<span class="pill st-bad">منتهي</span>' : ''}</td></tr>`).join('')}</table></div>` : ''}
    <div class="row" style="margin-bottom:12px"><a class="btn primary" href="#/sites/new">موقع جديد</a></div>
    <div class="grid">${list.map((s) => {
      const res = s.permit_required ? approvedReserves(ctx, s) : null;
      return `<div class="card" style="${s.active ? '' : 'opacity:.5'}">
        <div class="spread"><h3>${esc(s.name)}</h3><a class="btn sm" href="#/sites/${s.id}">تعديل</a></div>
        <div class="muted">${esc(s.client || '')} · ${esc(ctx.idx.area.get(s.area_id)?.name || '')}${s.address ? ' · ' + esc(s.address) : ''}</div>
        <div style="margin-top:6px">
          ${s.supervised ? '<span class="tag">فيه مشرف</span>' : '<span class="tag warn">من غير مشرف</span>'}
          ${s.permit_required ? '<span class="tag">تصريح مسبق</span>' : ''}${s.sensitive ? '<span class="tag">حساس</span>' : ''}
          ${s.notify_client_on_change ? '<span class="tag">يتبلّغ بالبديل</span>' : ''}${s.landline ? '<span class="tag">تليفون أرضي</span>' : ''}
          ${(s.requirements || []).map((r) => `<span class="tag">${esc(r)}</span>`).join('')}
        </div>
        ${res ? `<div class="small" style="margin-top:6px">معتمدين للموقع: ${res.length ? esc(res.map((g) => g.name).join('، ')) : '<span class="pill st-bad">مفيش — الموقع في خطر لو حد غاب</span>'}</div>` : ''}
      </div>`;
    }).join('')}</div>`;
}

function editor(ctx, s) {
  return `
    <a href="#/sites" class="small">← رجوع للمواقع</a>
    <form data-form="save" class="card" style="margin-top:8px">
      <input type="hidden" name="id" value="${esc(s?.id || '')}">
      <h3>${s ? esc(s.name) : 'موقع جديد'}</h3>
      <div class="form-grid">
        <label class="f">الاسم<input type="text" name="name" required value="${esc(s?.name || '')}"></label>
        <label class="f">العميل<input type="text" name="client" value="${esc(s?.client || '')}"></label>
        <label class="f">المنطقة<select name="area_id" required>${opts(ctx.data.areas, s?.area_id, 'name', 'id', '— اختار —')}</select></label>
        <label class="f">العنوان<input type="text" name="address" value="${esc(s?.address || '')}"></label>
        <label class="f">تليفون أرضي في الموقع (رنّة منه = تمام متأكد)<input type="text" name="landline" value="${esc(s?.landline ? localPhone(s.landline) : '')}" inputmode="tel"></label>
        <label class="f">شروط إلزامية (مفصولة بفاصلة)<input type="text" name="requirements" value="${esc((s?.requirements || []).join('، '))}" placeholder="خبرة بنوك"></label>
      </div>
      <label class="f" style="margin-top:10px">تعليمات الدخول (بتتبعت للبديل)<textarea name="entry_instructions">${esc(s?.entry_instructions || '')}</textarea></label>
      <div class="row" style="margin-top:10px">
        <label class="chk"><input type="checkbox" name="supervised" ${s?.supervised ? 'checked' : ''}> فيه مشرف</label>
        <label class="chk"><input type="checkbox" name="permit_required" ${s?.permit_required ? 'checked' : ''}> لازم تصريح دخول مسبق</label>
        <label class="chk"><input type="checkbox" name="sensitive" ${s?.sensitive ? 'checked' : ''}> حساس (وقت انتظار أقصر للبدلاء)</label>
        <label class="chk"><input type="checkbox" name="notify_client_on_change" ${s?.notify_client_on_change ? 'checked' : ''}> العميل لازم يتبلّغ بأي بديل</label>
        <label class="chk"><input type="checkbox" name="active" ${!s || s.active ? 'checked' : ''}> شغال</label>
      </div>
      <div class="row" style="margin-top:14px"><button class="btn primary" type="submit">حفظ</button><a class="btn" href="#/sites">إلغاء</a></div>
    </form>`;
}

export const forms = {
  save: async (ctx, fd) => {
    const s = {
      name: String(fd.get('name')).trim(), client: String(fd.get('client') || ''), area_id: fd.get('area_id'),
      address: String(fd.get('address') || ''), landline: fd.get('landline') ? normalizePhone(fd.get('landline')) : null,
      requirements: csv(fd.get('requirements')), entry_instructions: String(fd.get('entry_instructions') || ''),
      supervised: fd.get('supervised') === 'on', permit_required: fd.get('permit_required') === 'on',
      sensitive: fd.get('sensitive') === 'on', notify_client_on_change: fd.get('notify_client_on_change') === 'on',
      active: fd.get('active') === 'on',
    };
    if (fd.get('id')) s.id = fd.get('id');
    await ctx.api.saveSite(s);
    ctx.go('#/sites');
    return 'اتحفظ';
  },
};
