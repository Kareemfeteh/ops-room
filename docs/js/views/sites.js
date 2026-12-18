// المواقع وشروطها: تصريح، مؤهل، تجنيد، سن، فيش
import { esc, localPhone, t12 } from '../ui.js?v=6';
import { icon } from '../icons.js?v=6';
import { EDUCATION, eduLabel } from '../domain/eligibility.js?v=6';
import { qualifiedFor, csv, PATTERNS, slotTimes } from './shared.js?v=6';
import { normalizePhone } from './guards.js?v=6';

export const title = 'المواقع';

export function reqTags(s) {
  return [
    s.permit_required && 'تصريح مسبق', s.min_education && `${eduLabel(s.min_education)}+`,
    s.military_required && 'مخلّص جيش', (s.min_age || s.max_age) && `سن ${s.min_age || '—'}–${s.max_age || '—'}`,
    s.record_required && 'فيش سليم', ...(s.requirements || []),
  ].filter(Boolean);
}

export function render(ctx, arg) {
  if (arg) return editor(ctx, arg === 'new' ? null : ctx.idx.site.get(arg));
  const list = ctx.data.sites.slice().sort((a, b) => (b.active - a.active) || a.name.localeCompare(b.name, 'ar'));
  return `
    <div class="row" style="margin-bottom:12px"><a class="btn primary" href="#/sites/new">${icon('building')} موقع جديد</a></div>
    <div class="grid">${list.map((s) => {
      const q = qualifiedFor(ctx, s);
      return `<div class="card site" style="${s.active ? '' : 'opacity:.5'}">
        <div class="head" data-act="openSite" data-id="${s.id}"><span class="light ${q.length < 2 ? 'bad' : q.length < 4 ? 'warn' : 'ok'}" style="animation:none"></span><h3>${esc(s.name)}</h3>
          <a class="btn sm ghost" href="#/sites/${s.id}" title="تعديل">${icon('gear')}</a></div>
        <div style="padding:10px 14px">
          <div class="muted small">${esc(s.client || '')}${s.address ? ' · ' + esc(s.address) : ''}</div>
          <div style="margin-top:6px">
            <span class="tag gold">${icon('timeline')} ${PATTERNS[s.pattern]?.label || '—'}${(s.posts || 1) > 1 ? ` × ${s.posts}` : ''}</span>
          ${s.supervised ? '<span class="tag">فيه مشرف</span>' : '<span class="tag warn">من غير مشرف</span>'}
            ${s.sensitive ? '<span class="tag gold">حساس</span>' : ''}${s.notify_client_on_change ? '<span class="tag">يتبلّغ بالبديل</span>' : ''}${s.landline ? '<span class="tag">تليفون أرضي</span>' : ''}
            ${reqTags(s).map((r) => `<span class="tag gold">${esc(r)}</span>`).join('')}
          </div>
          <label class="f" style="margin-top:8px">الموقع شغال كام ساعة؟
            <select data-change="quickPattern" data-id="${s.id}">${Object.entries(PATTERNS).map(([k, p]) => `<option value="${k}" ${(s.pattern || '12') === k ? 'selected' : ''}>${p.label}${s.pattern === k && k !== 'custom' ? ` — من ${t12(s.shift_start || '08:00')}` : ''}</option>`).join('')}</select></label>
          <div class="small" style="margin-top:8px">مستوفيين الشروط: <b>${q.length}</b> ${q.length < 2 ? '<span class="pill st-bad">الموقع في خطر لو حد غاب</span>' : ''}</div>
        </div>
      </div>`;
    }).join('')}</div>`;
}

function preview(p) {
  const sl = slotTimes(p);
  return sl.length ? sl.map((x, i) => `<span class="tag gold">وردية ${i + 1}: من ${t12(x.start)} لـ ${t12(x.end)}</span>`).join('') : '<span class="muted">مواعيد خاصة</span>';
}

function editor(ctx, s) {
  const yes = (v) => (v ? 'checked' : '');
  return `
    <a href="#/sites" class="small">← رجوع للمواقع</a>
    <form data-form="save" class="card" style="margin-top:8px">
      <input type="hidden" name="id" value="${esc(s?.id || '')}">
      <h3>${s ? esc(s.name) : 'موقع جديد'}</h3>
      <fieldset><legend>الموقع شغال كام ساعة؟ (نظام الورديات)</legend>
      <div class="form-grid">
        <label class="f">الموقع شغال إزاي؟<select name="pattern" data-change="pattern">
          ${Object.entries(PATTERNS).map(([k, p]) => `<option value="${k}" ${(s?.pattern || '12') === k ? 'selected' : ''}>${p.label}</option>`).join('')}</select></label>
        <label class="f">أول وردية بتبدأ<input type="time" name="shift_start" value="${esc(s?.shift_start || '08:00')}" data-change="pattern"></label>
        <label class="f">كام فرد في الوردية<input type="number" name="posts" min="1" max="20" value="${esc(s?.posts || 1)}"></label>
      </div>
      <div id="slotsPreview" class="row" style="margin-top:10px">${preview(ctx.state.patDraft || { pattern: s?.pattern || '12', shift_start: s?.shift_start || '08:00' })}</div>
      <p class="muted small">النظام بيستخدم ده عشان يعرف لو فيه وردية مكشوفة (مفيش حد متسجّل فيها)، وفي محرّر الفريق. «مواعيد خاصة» = مفيش ورديات متوقعة، بتحدد المواعيد بإيدك.</p>
      </fieldset>

      <fieldset><legend>بيانات الموقع</legend><div class="form-grid">
        <label class="f">الاسم<input type="text" name="name" required value="${esc(s?.name || '')}"></label>
        <label class="f">العميل<input type="text" name="client" value="${esc(s?.client || '')}"></label>
        <label class="f">العنوان<input type="text" name="address" value="${esc(s?.address || '')}"></label>
        <label class="f">تليفون أرضي في الموقع (رنّة منه = تمام متأكد)<input type="text" name="landline" class="ltr" value="${esc(s?.landline ? localPhone(s.landline) : '')}" inputmode="tel"></label>
      </div>
      <label class="f" style="margin-top:10px">تعليمات الدخول (بتتبعت للبديل)<textarea name="entry_instructions">${esc(s?.entry_instructions || '')}</textarea></label>
      <div class="row" style="margin-top:10px">
        <label class="chk"><input type="checkbox" name="supervised" ${yes(s?.supervised)}> فيه مشرف</label>
        <label class="chk"><input type="checkbox" name="sensitive" ${yes(s?.sensitive)}> حساس (وقت انتظار أقصر للبدلاء)</label>
        <label class="chk"><input type="checkbox" name="notify_client_on_change" ${yes(s?.notify_client_on_change)}> العميل لازم يتبلّغ بأي بديل</label>
        <label class="chk"><input type="checkbox" name="active" ${!s || s.active ? 'checked' : ''}> شغال</label>
      </div></fieldset>

      <fieldset><legend>شروط الفرد اللي يقف في الموقع</legend>
      <div class="f" style="margin-bottom:10px"><b>الموقع ده محتاج تصريح مسبق للفرد؟</b>
        <div class="row">
          <label class="chk"><input type="radio" name="permit_required" value="1" ${s?.permit_required ? 'checked' : ''}> أيوه، لازم تصريح باسمه</label>
          <label class="chk"><input type="radio" name="permit_required" value="0" ${s?.permit_required ? '' : 'checked'}> لأ</label>
        </div></div>
      <div class="form-grid">
        <label class="f">أقل مؤهل<select name="min_education"><option value="">مش مهم</option>
          ${EDUCATION.filter((e) => e.v !== 'none').map((e) => `<option value="${e.v}" ${s?.min_education === e.v ? 'selected' : ''}>${e.l} أو أعلى</option>`).join('')}</select></label>
        <label class="f">أقل سن<input type="number" name="min_age" min="18" max="70" value="${esc(s?.min_age || '')}"></label>
        <label class="f">أكبر سن<input type="number" name="max_age" min="18" max="70" value="${esc(s?.max_age || '')}"></label>
        <label class="f">شروط تانية (مفصولة بفاصلة)<input type="text" name="requirements" value="${esc((s?.requirements || []).join('، '))}" placeholder="خبرة بنوك، رخصة سلاح"></label>
      </div>
      <div class="row" style="margin-top:10px">
        <label class="chk"><input type="checkbox" name="military_required" ${yes(s?.military_required)}> لازم يكون مخلّص جيش (المعفي زيه)</label>
        <label class="chk"><input type="checkbox" name="record_required" ${yes(s?.record_required)}> لازم فيش وتشبيه سليم وساري</label>
      </div></fieldset>
      <div class="row" style="margin-top:14px"><button class="btn primary" type="submit">حفظ</button><a class="btn" href="#/sites">إلغاء</a></div>
    </form>`;
}

export function siteFromForm(fd) {
  const num = (k) => (fd.get(k) ? Number(fd.get(k)) : null);
  return {
    name: String(fd.get('name')).trim(), client: String(fd.get('client') || ''),
    address: String(fd.get('address') || ''), landline: fd.get('landline') ? normalizePhone(fd.get('landline')) : null,
    requirements: csv(fd.get('requirements')), entry_instructions: String(fd.get('entry_instructions') || ''),
    supervised: fd.get('supervised') === 'on', permit_required: fd.get('permit_required') === '1',
    sensitive: fd.get('sensitive') === 'on', notify_client_on_change: fd.get('notify_client_on_change') === 'on',
    active: fd.get('active') === 'on', min_education: fd.get('min_education') || null,
    military_required: fd.get('military_required') === 'on', record_required: fd.get('record_required') === 'on',
    min_age: num('min_age'), max_age: num('max_age'),
    pattern: fd.get('pattern') || '12', shift_start: fd.get('shift_start') || '08:00', posts: Math.max(1, Number(fd.get('posts') || 1)),
  };
}

export const changes = {
  quickPattern: async (ctx, el) => {
    const site = ctx.idx.site.get(el.dataset.id);
    await ctx.api.saveSite({ ...site, pattern: el.value });
    await ctx.refresh({ force: true });
    return `${site.name}: ${PATTERNS[el.value].label}. المواعيد والعدد من «تعديل».`;
  },
  pattern: (ctx, el) => {
    const f = el.form;
    ctx.state.patDraft = { pattern: f.pattern.value, shift_start: f.shift_start.value };
    document.getElementById('slotsPreview').innerHTML = preview(ctx.state.patDraft);
    return false;
  },
};

export const forms = {
  save: async (ctx, fd) => {
    const s = siteFromForm(fd);
    if (s.min_age && s.max_age && s.min_age > s.max_age) throw new Error('أقل سن أكبر من أكبر سن');
    if (fd.get('id')) s.id = fd.get('id');
    ctx.state.patDraft = null;
    await ctx.api.saveSite(s);
    ctx.go('#/sites');
    return 'اتحفظ';
  },
};
