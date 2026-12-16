// الأفراد: البيانات الأساسية، المؤهل والتجنيد والسن والفيش، التفضيلات، وقايمة الأماكن اللي ينفع يروحها
import { esc, tel, channelLabel, dm, isoDate } from '../ui.js?v=5';
import { icon } from '../icons.js?v=5';
import { EDUCATION, MILITARY, eduLabel, milLabel, ageOf, recordStatus, reliability } from '../domain/eligibility.js?v=5';
import { csv, formList, siteCheck, linkOf } from './shared.js?v=5';

export const title = 'الأفراد';
const DAYS = ['الأحد', 'الاتنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة', 'السبت'];

export function normalizePhone(raw) {
  let p = String(raw || '').replace(/[٠-٩]/g, (c) => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)).replace(/[^\d]/g, '');
  if (p.startsWith('00')) p = p.slice(2);
  if (p.startsWith('0') && p.length === 11) p = '2' + p;
  if (p.length === 10 && p.startsWith('1')) p = '20' + p;
  if (p.startsWith('0') && p.length === 10) p = '2' + p;   // أرضي القاهرة 02xxxxxxxx
  return p;
}

const relPct = (r) => (r.shifts ? Math.round(100 * (r.shifts - r.absences) / r.shifts) : 100);
const relColor = (p) => (p >= 90 ? 'var(--ok)' : p >= 75 ? 'var(--warn)' : 'var(--bad)');

export function render(ctx, arg) {
  if (arg) return editor(ctx, arg === 'new' ? null : ctx.idx.guard.get(arg));
  const f = ctx.state.gf || 'all';
  const now = ctx.now(), months = ctx.data.settings.record_valid_months || 3;
  const list = ctx.data.guards
    .filter((g) => f === 'all' || (f === 'floater' && g.is_floater) || (f === 'ring' && g.channel === 'ring')
      || (f === 'record' && !recordStatus(g, now, months).ok) || (f === 'off' && !g.active))
    .sort((a, b) => (b.active - a.active) || (b.is_floater - a.is_floater) || a.name.localeCompare(b.name, 'ar'));
  const sites = ctx.data.sites.filter((s) => s.active);
  const chip = (k, l) => `<button class="chip ${f === k ? 'on' : ''}" data-act="gf" data-k="${k}">${l}</button>`;
  return `
    <div class="spread" style="margin-bottom:12px">
      <div class="chips">${chip('all', 'الكل')}${chip('floater', 'بدلاء الراحات')}${chip('ring', 'من غير واتساب')}${chip('record', 'فيش محتاج تجديد')}${chip('off', 'موقوفين')}</div>
      <a class="btn primary" href="#/guards/new">${icon('user')} فرد جديد</a>
    </div>
    <div class="scroll-x"><table class="t">
      <tr><th>الاسم</th><th>الرقم</th><th>الرسايل بتوصله</th><th>المؤهل</th><th>التجنيد</th><th>السن</th><th>الفيش</th><th>الالتزام</th><th>ينفع يروح</th></tr>
      ${list.map((g) => {
        const rec = recordStatus(g, now, months);
        const rel = reliability(g.id, ctx.data.assignments, now, ctx.data.settings.grace_minutes);
        const ok = sites.filter((s) => siteCheck(ctx, g, s).length === 0).length;
        const p = relPct(rel);
        return `<tr class="click" style="${g.active ? '' : 'opacity:.5'}" data-act="openGuard" data-id="${g.id}">
          <td><b>${esc(g.name)}</b>${g.role === 'supervisor' ? ' <span class="tag">مشرف</span>' : ''}${g.is_floater ? ' <span class="tag gold">بديل</span>' : ''}</td>
          <td class="ltr">${tel(g.phone)}</td><td>${channelLabel(g.channel)}</td>
          <td>${eduLabel(g.education)}</td><td>${milLabel(g.military)}</td><td>${ageOf(g, now) ?? '—'}</td>
          <td><span class="pill ${rec.ok ? 'st-ok' : 'st-bad'}">${rec.label}</span></td>
          <td><b style="color:${relColor(p)}">${p}%</b>${rel.absences ? ` <span class="muted small">غاب ${rel.absences}</span>` : ''}</td>
          <td>${ok}/${sites.length}</td></tr>`;
      }).join('')}
    </table></div>
    <p class="muted small">دوس على أي فرد عشان تشوف ملفه. «ينفع يروح» بتتحسب لوحدها من شروط كل موقع.</p>`;
}

function select(name, list, val) {
  return `<select name="${name}">${list.map((x) => `<option value="${x.v}" ${x.v === val ? 'selected' : ''}>${x.l}</option>`).join('')}</select>`;
}

function editor(ctx, g) {
  const d = ctx.data;
  const now = ctx.now(), months = d.settings.record_valid_months || 3;
  const p = (g && d.prefs[g.id]) || { preferred_site_ids: [], shift_kinds: ['day', 'night', 'full'], available_days: [0, 1, 2, 3, 4, 5, 6], accepts_double: false };
  const sites = d.sites.filter((s) => s.active).sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  const year = new Date(now).getFullYear();
  const rec = g ? recordStatus(g, now, months) : null;
  return `
    <a href="#/guards" class="small">← رجوع للأفراد</a>
    <form data-form="save" class="card" style="margin-top:8px">
      <input type="hidden" name="id" value="${esc(g?.id || '')}">
      <h3>${g ? esc(g.name) : 'فرد جديد'}</h3>
      <fieldset><legend>البيانات الأساسية</legend><div class="form-grid">
        <label class="f">الاسم<input type="text" name="name" required value="${esc(g?.name || '')}"></label>
        <label class="f">الموبايل<input type="text" name="phone" required value="${esc(g ? '0' + g.phone.slice(2) : '')}" placeholder="010xxxxxxxx" inputmode="tel" class="ltr"></label>
        <label class="f">الرسايل من النظام بتوصله على<select name="channel">
          <option value="whatsapp" ${g?.channel !== 'ring' ? 'selected' : ''}>واتساب</option>
          <option value="ring" ${g?.channel === 'ring' ? 'selected' : ''}>SMS (موبايل عادي من غير واتساب)</option></select></label>
        <label class="f">الدور<select name="role">
          <option value="guard" ${g?.role !== 'supervisor' ? 'selected' : ''}>فرد</option>
          <option value="supervisor" ${g?.role === 'supervisor' ? 'selected' : ''}>مشرف</option></select></label>
        <label class="f">الأولوية في التعويض (الأقل أول)<input type="number" name="priority" value="${esc(g?.priority ?? 100)}"></label>
        <label class="f">مؤهلات إضافية (مفصولة بفاصلة)<input type="text" name="qualifications" value="${esc((g?.qualifications || []).join('، '))}" placeholder="خبرة بنوك، رخصة سلاح"></label>
      </div>
      <div class="row" style="margin-top:10px">
        <label class="chk"><input type="checkbox" name="is_floater" ${g?.is_floater ? 'checked' : ''}> بديل راحات / بيطبّق في أكتر من مكان (بيوصله تكليف يومي)</label>
        <label class="chk"><input type="checkbox" name="active" ${!g || g.active ? 'checked' : ''}> شغال</label>
      </div>
      <p class="muted small" style="margin:8px 0 0">${icon('check')} أي فرد يقدر يعمل التمام بأي طريقة في نفس الوقت: رسالة واتساب، أو SMS، أو رنّة على رقم التمام. الاختيار ده بيحدد بس رسايل النظام (عرض شيفت، تكليف) بتوصله على إيه.</p>
      </fieldset>

      <fieldset><legend>المؤهل والتجنيد والسن والفيش</legend><div class="form-grid">
        <label class="f">المؤهل${select('education', EDUCATION, g?.education || 'diploma')}</label>
        <label class="f">التجنيد${select('military', MILITARY, g?.military || 'done')}</label>
        <label class="f">سنة الميلاد<input type="number" name="birth_year" min="1940" max="${year - 16}" value="${esc(g?.birth_year || '')}"></label>
        <label class="f">الفيش والتشبيه<select name="record_clean">
          <option value="1" ${g?.record_clean !== false ? 'selected' : ''}>سليم</option>
          <option value="0" ${g?.record_clean === false ? 'selected' : ''}>مش سليم</option></select></label>
        <label class="f">تاريخ طلوع الفيش<input type="date" name="record_date" value="${esc(g?.record_date || '')}"></label>
      </div>
      ${rec ? `<p class="small" style="margin-top:6px">الفيش: <span class="pill ${rec.ok ? 'st-ok' : 'st-bad'}">${rec.label}</span>${rec.expires ? ` صالح لحد ${dm(rec.expires)} (${months} شهور)` : ''}</p>` : ''}
      </fieldset>

      <fieldset><legend>تفضيلاته في التعويض</legend>
      <p class="muted small">دي بتحدد ترتيب العرض. شروط المواقع إلزامية فوق كده.</p>
      <div class="f" style="margin-bottom:8px"><span class="muted">مواقع بيفضّلها (يتعرض عليه الأول)</span><div class="row">${sites.map((s) =>
        `<label class="chk"><input type="checkbox" name="preferred_site_ids" value="${s.id}" ${(p.preferred_site_ids || []).includes(s.id) ? 'checked' : ''}>${esc(s.name)}</label>`).join(' ')}</div></div>
      <div class="row" style="margin-bottom:8px"><span class="muted">الشيفتات:</span>
        <label class="chk"><input type="checkbox" name="shift_kinds" value="day" ${(p.shift_kinds || []).includes('day') ? 'checked' : ''}> صبح</label>
        <label class="chk"><input type="checkbox" name="shift_kinds" value="night" ${(p.shift_kinds || []).includes('night') ? 'checked' : ''}> ليل</label>
        <label class="chk"><input type="checkbox" name="shift_kinds" value="full" ${(p.shift_kinds || []).includes('full') ? 'checked' : ''}> 24 ساعة</label>
        <label class="chk"><input type="checkbox" name="accepts_double" ${p.accepts_double ? 'checked' : ''}> يقبل شيفت ورا شيفت</label></div>
      <div class="row"><span class="muted">الأيام المتاح فيها:</span>
        ${DAYS.map((n, i) => `<label class="chk"><input type="checkbox" name="available_days" value="${i}" ${(p.available_days || []).includes(i) ? 'checked' : ''}>${n}</label>`).join('')}</div>
      </fieldset>
      <label class="f" style="margin-top:10px">ملاحظات<textarea name="notes">${esc(g?.notes || '')}</textarea></label>
      <div class="row" style="margin-top:14px"><button class="btn primary" type="submit">حفظ</button><a class="btn" href="#/guards">إلغاء</a></div>
    </form>
    ${g ? checklist(ctx, g, sites) + adjustments(ctx, g) : '<p class="muted">احفظ الفرد الأول، وبعدين هتظهر قايمة الأماكن اللي ينفع يروحها.</p>'}`;
}

function checklist(ctx, g, sites) {
  const today = isoDate(ctx.now());
  return `<div class="card"><h3>${icon('building')} الأماكن اللي ينفع يروحها</h3>
    <p class="muted small">بتتحسب لوحدها من بياناته وشروط كل موقع. تقدر تشيله من موقع بإيدك، وتسجّل تاريخ انتهاء التصريح للمواقع اللي محتاجة تصريح.</p>
    ${sites.map((s) => {
      const link = linkOf(ctx, g.id, s.id);
      const why = siteCheck(ctx, g, s);
      return `<div class="check">
        <span class="light ${why.length ? 'bad' : 'ok'}" style="animation:none"></span>
        <div style="flex:1"><b>${esc(s.name)}</b>${s.permit_required ? ' <span class="tag gold">تصريح</span>' : ''}
          ${why.length ? `<div class="why">${esc(why.join(' · '))}</div>` : '<div class="okw">ينفع</div>'}</div>
        ${s.permit_required ? `<label class="f small">التصريح لحد<input type="date" value="${esc(link?.permit_until || '')}" data-change="permit" data-g="${g.id}" data-s="${s.id}"
          style="${link?.permit_until && link.permit_until < today ? 'border-color:var(--bad)' : ''}"></label>` : ''}
        <label class="chk small"><input type="checkbox" ${link?.blocked ? '' : 'checked'} data-change="block" data-g="${g.id}" data-s="${s.id}"> مسموح</label>
      </div>`;
    }).join('')}</div>`;
}

function adjustments(ctx, g) {
  const list = ctx.data.adjustments.filter((x) => x.guard_id === g.id).sort((a, b) => b.day.localeCompare(a.day));
  const s = ctx.data.settings;
  return `<div class="card"><h3>${icon('money')} الخصومات والمكافآت</h3>
    <p class="muted small">الخصم التلقائي من الإعدادات: غياب من غير ما يبلّغ ${s.deduct_absent || 0} ج، غياب بعد ما بلّغ ${s.deduct_absent_notified || 0} ج، تأخير ${s.deduct_late || 0} ج.
      بيتحسب لوحده في تقرير الشهر. هنا بتضيف خصم أو مكافأة بإيدك (أو تلغي خصم تلقائي بمكافأة بنفس المبلغ).</p>
    ${list.length ? `<table class="t"><tr><th>اليوم</th><th>المبلغ</th><th>السبب</th><th></th></tr>
      ${list.map((x) => `<tr><td class="mono">${dm(x.day)}</td><td><b style="color:${x.amount < 0 ? 'var(--bad)' : 'var(--ok)'}" class="mono">${x.amount > 0 ? '+' : ''}${x.amount}</b></td>
        <td>${esc(x.reason || '')}</td><td><button class="btn sm ghost" data-act="delAdj" data-id="${x.id}">${icon('close')}</button></td></tr>`).join('')}</table>` : ''}
    <form data-form="adj" class="form-grid" style="margin-top:10px">
      <input type="hidden" name="guard_id" value="${g.id}">
      <label class="f">النوع<select name="kind"><option value="-1">خصم</option><option value="1">مكافأة</option></select></label>
      <label class="f">المبلغ (جنيه)<input type="number" name="amount" min="1" required></label>
      <label class="f">اليوم<input type="date" name="day" value="${isoDate(ctx.now())}" required></label>
      <label class="f">السبب<input type="text" name="reason" placeholder="مثلاً: نام في الوردية"></label>
      <div style="align-self:end"><button class="btn" type="submit">إضافة</button></div>
    </form></div>`;
}

export const changes = {
  permit: async (ctx, el) => {
    await ctx.api.saveGuardSite({ guard_id: el.dataset.g, site_id: el.dataset.s, permit_until: el.value || null });
    await ctx.refresh({ force: true });
    return el.value ? 'التصريح اتسجّل' : 'التصريح اتشال';
  },
  block: async (ctx, el) => {
    await ctx.api.saveGuardSite({ guard_id: el.dataset.g, site_id: el.dataset.s, blocked: !el.checked });
    await ctx.refresh({ force: true });
    return el.checked ? 'رجع مسموح' : 'اتشال من الموقع ده';
  },
};

export const actions = {
  delAdj: async (ctx, el) => {
    const ok = await ctx.confirm({ title: 'تمسح ده؟', ok: 'امسح', danger: true });
    if (!ok) return null;
    await ctx.api.deleteAdjustment(el.dataset.id); return 'اتمسح';
  },
  gf: async (ctx, el) => { ctx.state.gf = el.dataset.k; },
};

export function guardFromForm(fd) {
  const phone = normalizePhone(fd.get('phone'));
  return {
    name: String(fd.get('name')).trim(), phone, channel: fd.get('channel'),
    role: fd.get('role'), is_floater: fd.get('is_floater') === 'on', active: fd.get('active') === 'on',
    qualifications: csv(fd.get('qualifications')), priority: Number(fd.get('priority') || 100), notes: String(fd.get('notes') || ''),
    education: fd.get('education'), military: fd.get('military'),
    birth_year: fd.get('birth_year') ? Number(fd.get('birth_year')) : null,
    record_clean: fd.get('record_clean') === '1', record_date: fd.get('record_date') || null,
  };
}

export const forms = {
  adj: async (ctx, fd, form) => {
    const amount = Number(fd.get('amount')) * Number(fd.get('kind'));
    if (!amount) throw new Error('اكتب المبلغ');
    await ctx.api.saveAdjustment({ guard_id: fd.get('guard_id'), day: fd.get('day'), amount, reason: String(fd.get('reason') || '').trim() });
    form.reset();
    return amount < 0 ? 'الخصم اتسجّل' : 'المكافأة اتسجّلت';
  },
  save: async (ctx, fd) => {
    const g = guardFromForm(fd);
    if (!/^20\d{10}$/.test(g.phone)) throw new Error('رقم الموبايل مش مظبوط');
    const dup = ctx.data.guards.find((x) => x.phone === g.phone && x.id !== fd.get('id'));
    if (dup) throw new Error(`الرقم ده متسجّل لـ ${dup.name}`);
    if (fd.get('id')) g.id = fd.get('id');
    const prefs = {
      preferred_site_ids: formList(fd, 'preferred_site_ids'), shift_kinds: formList(fd, 'shift_kinds'),
      available_days: formList(fd, 'available_days').map(Number), accepts_double: fd.get('accepts_double') === 'on',
    };
    const id = await ctx.api.saveGuard(g, prefs);
    ctx.go('#/guards/' + id);
    return 'اتحفظ';
  },
};
