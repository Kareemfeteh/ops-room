// الإعدادات: الأوقات، الردود، المالك والملخص
import { esc, localPhone } from '../ui.js?v=2';
import { normalizePhone } from './guards.js?v=2';

export const title = 'الإعدادات';

const NUMS = [
  ['grace_minutes', 'فترة السماح قبل ما الشيفت يبقى أصفر (دقيقة)'],
  ['absent_after_minutes', 'بعد كام دقيقة من غير تمام يبقى غائب (أحمر)'],
  ['ring_cancel_minutes', 'رنّة تانية خلال كام دقيقة = إلغاء التمام'],
  ['offer_timeout_minutes', 'وقت انتظار رد البديل (دقيقة)'],
  ['sensitive_offer_timeout_minutes', 'وقت انتظار رد البديل في المواقع الحساسة'],
  ['max_offer_attempts', 'أقصى عدد بدلاء يتعرض عليهم قبل التصعيد'],
  ['replacement_deadline_minutes', 'أقصى وقت للبحث عن بديل قبل التصعيد (دقيقة)'],
  ['rest_hours', 'ساعات راحة إلزامية بين شيفتين'],
  ['checkin_window_before_minutes', 'يقدر يعمل تمام قبل الشيفت بكام دقيقة'],
  ['offer_lead_hours', 'نبدأ ندوّر على بديل لشيفت جاي قبله بكام ساعة'],
  ['daily_notice_hour', 'ساعة إرسال التكليف اليومي للبدلاء'],
  ['summary_hour', 'ساعة إرسال ملخص اليوم للمالك'],
  ['record_valid_months', 'الفيش والتشبيه صالح كام شهر'],
];

export function render(ctx) {
  const s = ctx.data.settings;
  return `
    <form data-form="save" class="card">
      <h3>الأوقات والقواعد</h3>
      <div class="form-grid">
        ${NUMS.map(([k, label]) => `<label class="f">${label}<input type="number" min="0" name="${k}" value="${esc(s[k])}"></label>`).join('')}
      </div>
      <div class="row" style="margin-top:10px">
        <label class="chk"><input type="checkbox" name="auto_replace" ${s.auto_replace ? 'checked' : ''}> لما حد يتعلّم غائب، النظام يدوّر على بديل لوحده</label>
      </div>
      <div class="form-grid" style="margin-top:10px">
        <label class="f">الرد على التمام<input type="text" name="checkin_ack" value="${esc(s.checkin_ack)}"></label>
        <label class="f">اسم المنطقة (بيظهر في اللوحة)<input type="text" name="region_name" value="${esc(s.region_name || '')}"></label>
        <label class="f">واتساب المالك (للملخص اليومي)<input type="text" name="owner_phone" class="ltr" inputmode="tel" placeholder="010xxxxxxxx" value="${esc(s.owner_phone ? localPhone(s.owner_phone) : '')}"></label>
      </div>
      <div class="row" style="margin-top:12px"><button class="btn primary" type="submit">حفظ</button></div>
    </form>
    <div class="card">
      <h3>الحساب</h3>
      ${ctx.live
        ? `<p>${esc(ctx.user?.name || '')} · ${esc(ctx.user?.email || '')}</p><button class="btn" data-act="logout">خروج</button>`
        : `<p class="muted">إنت في وضع التجربة: البيانات وهمية ومتخزنة في المتصفح ده بس. عشان تشغّل النظام الحقيقي، اتبع خطوات README.</p>
           <button class="btn bad" data-act="resetDemo">رجّع بيانات التجربة من الأول</button>`}
    </div>`;
}

export const forms = {
  save: async (ctx, fd) => {
    const owner = fd.get('owner_phone') ? normalizePhone(fd.get('owner_phone')) : '';
    if (owner && !/^20\d{10}$/.test(owner)) throw new Error('رقم المالك مش مظبوط');
    const out = { auto_replace: fd.get('auto_replace') === 'on', checkin_ack: String(fd.get('checkin_ack') || '').trim() || 'تمام',
      region_name: String(fd.get('region_name') || '').trim() || 'التجمع الخامس', owner_phone: owner };
    NUMS.forEach(([k]) => { out[k] = Number(fd.get(k)); });
    await ctx.api.saveSettings(out);
    return 'الإعدادات اتحفظت';
  },
};

export const actions = {
  logout: async (ctx) => { await ctx.api.logout(); location.reload(); },
  resetDemo: async (ctx) => { if (!confirm('تمسح كل اللي عملته في التجربة؟')) return null; await ctx.api.reset(); return 'رجعت من الأول'; },
};
