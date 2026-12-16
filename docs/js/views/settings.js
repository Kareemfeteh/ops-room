// الإعدادات: وضع المراقبة، الأوقات والقواعد، الخصومات، التمام المفاجئ، موبايل التمام، والمالك
import { esc, localPhone } from '../ui.js?v=5';
import { icon } from '../icons.js?v=5';
import { normalizePhone } from './guards.js?v=5';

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
const MONEY = [
  ['deduct_absent', 'غياب من غير ما يبلّغ'],
  ['deduct_absent_notified', 'غياب بعد ما بلّغ إنه مش جاي'],
  ['deduct_late', 'تأخير (بعد فترة السماح)'],
];

export function render(ctx) {
  const s = ctx.data.settings;
  return `
    <div class="card tac" style="border-color:${s.shadow_mode ? 'rgba(94,167,245,.5)' : 'rgba(47,191,113,.5)'}">
      <div class="spread">
        <div><h3 style="margin:0">${icon('eye')} وضع المراقبة: ${s.shadow_mode ? '<span style="color:var(--info)">شغال</span>' : '<span style="color:var(--ok)">مقفول — النظام بيبعت رسايل</span>'}</h3>
          <p class="muted small" style="margin:4px 0 0">${s.shadow_mode
            ? 'النظام بيقرا الرسايل والرنّات ويقرر ويسجّل، بس مابيبعتش أي رسالة لأي حد. مدير المنطقة بيرد زي ما هو. راجع «تقييم النظام» قبل ما تقفله.'
            : 'النظام بيرد على الأفراد، وبيعرض الشيفتات على البدلاء، وبيبعت التكليف اليومي والملخص لوحده.'}</p></div>
        <button class="btn ${s.shadow_mode ? 'primary' : ''}" data-act="shadow" data-on="${s.shadow_mode ? '0' : '1'}">${s.shadow_mode ? 'اقفل وضع المراقبة' : 'رجّع وضع المراقبة'}</button>
      </div>
    </div>
    <form data-form="save">
      <div class="card">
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
      </div>
      <div class="card">
        <h3>${icon('money')} الخصومات التلقائية (جنيه)</h3>
        <p class="muted small">بتتحسب لوحدها في تقرير الشهر لكل غياب أو تأخير. الإجازة المتوافق عليها مالهاش خصم. اكتب 0 لو مش عايز خصم.</p>
        <div class="form-grid">${MONEY.map(([k, label]) => `<label class="f">${label}<input type="number" min="0" name="${k}" value="${esc(s[k] ?? 0)}"></label>`).join('')}</div>
      </div>
      <div class="card">
        <h3>${icon('pin')} التمام المفاجئ</h3>
        <p class="muted small">للمواقع اللي من غير مشرف بس: مرة واحدة في وقت عشوائي في كل وردية، النظام يطلب من الفرد يبعت اللوكيشن (واتساب)
          أو يرن من تليفون الموقع (اللي معهوش سمارت فون). لو مارد في الوقت، بيوصلك تنبيه تكلّمه. ده الاستثناء الوحيد لقاعدة «مفيش رسايل للأفراد».</p>
        <div class="row"><label class="chk"><input type="checkbox" name="surprise_enabled" ${s.surprise_enabled ? 'checked' : ''}> شغّل التمام المفاجئ</label></div>
        <div class="form-grid" style="margin-top:8px"><label class="f">مهلة الرد (دقيقة)<input type="number" min="5" name="surprise_timeout_minutes" value="${esc(s.surprise_timeout_minutes ?? 15)}"></label></div>
      </div>
      <div class="card">
        <h3>${icon('device')} موبايل التمام</h3>
        <div class="form-grid"><label class="f">يعتبر فاصل بعد كام دقيقة من غير إشارة<input type="number" min="5" name="device_alert_minutes" value="${esc(s.device_alert_minutes ?? 10)}"></label></div>
      </div>
      <div class="row" style="margin-bottom:12px"><button class="btn primary" type="submit">حفظ الإعدادات</button></div>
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
      region_name: String(fd.get('region_name') || '').trim() || 'التجمع الخامس', owner_phone: owner,
      surprise_enabled: fd.get('surprise_enabled') === 'on' };
    [...NUMS, ...MONEY, ['surprise_timeout_minutes'], ['device_alert_minutes']].forEach(([k]) => { out[k] = Number(fd.get(k) || 0); });
    await ctx.api.saveSettings(out);
    return 'الإعدادات اتحفظت';
  },
};

export const actions = {
  shadow: async (ctx, el) => {
    const on = el.dataset.on === '1';
    if (!on) {
      const ok = await ctx.confirm({ title: 'تقفل وضع المراقبة؟', body: 'من اللحظة دي النظام هيرد على الأفراد ويبعت عروض الشيفتات والتكليفات والملخص بنفسه. اتأكد من «تقييم النظام» الأول.', ok: 'أيوه، شغّله', danger: true });
      if (!ok) return null;
    }
    await ctx.api.saveSettings({ shadow_mode: on });
    return on ? 'وضع المراقبة رجع: مفيش رسايل بتطلع' : 'النظام شغال وبيبعت رسايل';
  },
  logout: async (ctx) => { await ctx.api.logout(); location.reload(); },
  resetDemo: async (ctx) => {
    const ok = await ctx.confirm({ title: 'تمسح كل اللي عملته في التجربة؟', ok: 'امسح وابدأ من الأول', danger: true });
    if (!ok) return null;
    await ctx.api.reset(); ctx.state = {}; return 'رجعت من الأول';
  },
};
