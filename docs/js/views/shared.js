// حسابات بتستخدمها أكتر من شاشة
import { isoDate } from '../ui.js?v=5';
import { siteReasons, recordStatus } from '../domain/eligibility.js?v=5';

const T = (x) => new Date(x).getTime();

export function dayBounds(now) {
  const s = new Date(now); s.setHours(0, 0, 0, 0);
  return [s.getTime(), s.getTime() + 86400e3];
}

// شيفتات انهارده (أو الشغالة دلوقتي)
export function todaysAssignments(ctx) {
  const now = ctx.now();
  const [a, b] = dayBounds(now);
  return ctx.data.assignments.filter((x) => {
    const s = T(x.starts_at), e = T(x.ends_at);
    return (s < b && e > a) || (s <= now && e >= now);
  }).sort((x, y) => T(x.starts_at) - T(y.starts_at));
}

export const linkOf = (ctx, guardId, siteId) => ctx.data.guardSites.find((l) => l.guard_id === guardId && l.site_id === siteId);

// شروط الموقع بس (من غير المواعيد): ينفع يروح ولا لأ وليه
export function siteCheck(ctx, g, site) {
  return siteReasons(g, site, linkOf(ctx, g.id, site.id), ctx.now(), ctx.data.settings.record_valid_months || 3);
}

// الأفراد اللي مستوفيين شروط الموقع (للعرض)
export function qualifiedFor(ctx, site) {
  return ctx.data.guards.filter((g) => g.active && g.role === 'guard' && siteCheck(ctx, g, site).length === 0);
}

// الورق اللي هينتهي: تصاريح المواقع والفيش والتشبيه
export function paperwork(ctx, days = 30) {
  const now = ctx.now(), today = isoDate(now), limit = isoDate(now + days * 86400e3);
  const months = ctx.data.settings.record_valid_months || 3;
  const out = [];
  for (const l of ctx.data.guardSites) {
    if (!l.permit_until || l.permit_until > limit) continue;
    const g = ctx.idx.guard.get(l.guard_id), s = ctx.idx.site.get(l.site_id);
    if (g?.active && s) out.push({ kind: 'تصريح', guard: g, site: s, date: l.permit_until, expired: l.permit_until < today });
  }
  for (const g of ctx.data.guards) {
    if (!g.active || !g.record_date) continue;
    const r = recordStatus(g, now, months);
    if (r.expires && r.expires <= limit) out.push({ kind: 'الفيش والتشبيه', guard: g, site: null, date: r.expires, expired: r.expires < today });
  }
  return out.sort((x, y) => x.date.localeCompare(y.date));
}

export const replacementFor = (ctx, assignmentId) => ctx.data.replacements.find((r) => r.assignment_id === assignmentId);
export const pendingOfferFor = (ctx, reqId) => ctx.data.offers.find((o) => o.request_id === reqId && o.status === 'pending');

// مين فاضي دلوقتي (للسحب على الشيفتات): البدلاء الأول، وبعدين اللي مالوش شيفت شغال
export function bench(ctx) {
  const now = ctx.now();
  const busy = new Set(ctx.data.assignments.filter((a) => !['cancelled', 'replaced', 'absent'].includes(a.status)
    && T(a.starts_at) - 2 * 3600e3 < now && T(a.ends_at) > now).map((a) => a.guard_id));
  const offered = new Set(ctx.data.offers.filter((o) => o.status === 'pending').map((o) => o.guard_id));
  return ctx.data.guards.filter((g) => g.active && g.role === 'guard' && !busy.has(g.id))
    .map((g) => ({ g, offered: offered.has(g.id) }))
    .sort((x, y) => (y.g.is_floater - x.g.is_floater) || (x.g.priority - y.g.priority));
}

export function formList(fd, name) { return fd.getAll(name).map(String).filter(Boolean); }
export function csv(v) { return String(v || '').split(/[،,]/).map((s) => s.trim()).filter(Boolean); }

// ===== نظام الورديات في كل موقع =====
export const PATTERNS = {
  '24': { label: 'وردية واحدة 24 ساعة', n: 1, h: 24 },
  '12': { label: 'ورديتين 12 ساعة', n: 2, h: 12 },
  '8': { label: '3 ورديات 8 ساعات', n: 3, h: 8 },
  custom: { label: 'مواعيد خاصة', n: 0, h: 0 },
};
const hmToMin = (t) => { const [h, m] = String(t || '08:00').split(':').map(Number); return h * 60 + (m || 0); };
const pad = (n) => String(n).padStart(2, '0');
export const minToHm = (m) => `${pad(Math.floor(((m % 1440) + 1440) % 1440 / 60))}:${pad(((m % 60) + 60) % 60)}`;

// الورديات المتوقعة في يوم (بداية اليوم بالمللي ثانية) حسب نظام الموقع
export function siteSlots(site, dayStart) {
  const p = PATTERNS[site.pattern] || PATTERNS.custom;
  const first = hmToMin(site.shift_start);
  return Array.from({ length: p.n }, (_, i) => {
    const s = dayStart + (first + i * p.h * 60) * 60000;
    return { i, start: s, end: s + p.h * 3600e3, from: minToHm(first + i * p.h * 60), to: minToHm(first + (i + 1) * p.h * 60) };
  });
}
// أوقات الورديات كنص (للمحرّر)
export function slotTimes(site) {
  const p = PATTERNS[site.pattern] || PATTERNS.custom;
  const first = hmToMin(site.shift_start);
  return Array.from({ length: p.n }, (_, i) => ({ i, start: minToHm(first + i * p.h * 60), end: minToHm(first + (i + 1) * p.h * 60) }));
}

// الورديات اللي ناقصها أفراد (مفيش حد متسجّل فيها خالص)
export function siteGaps(ctx, site, dayStart) {
  const posts = site.posts || 1;
  const T2 = (x) => new Date(x).getTime();
  return siteSlots(site, dayStart).map((sl) => {
    const len = sl.end - sl.start;
    const covering = ctx.data.assignments.filter((a) => a.site_id === site.id && !['cancelled', 'replaced'].includes(a.status)
      && Math.min(T2(a.ends_at), sl.end) - Math.max(T2(a.starts_at), sl.start) >= len / 2);
    return { ...sl, site, missing: Math.max(0, posts - covering.length), covering };
  }).filter((g) => g.missing > 0);
}
export function upcomingGaps(ctx, hours = 24) {
  const now = ctx.now();
  const [today] = dayBounds(now);
  const out = [];
  for (const site of ctx.data.sites.filter((s) => s.active)) {
    for (const d of [today - 86400e3, today, today + 86400e3]) {
      siteGaps(ctx, site, d).forEach((g) => { if (g.end > now && g.start < now + hours * 3600e3) out.push(g); });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

// مستوى التأهب
export function alertLevel(ctx) {
  const now = ctx.now(), d = ctx.data;
  const T2 = (x) => new Date(x).getTime();
  const crit = d.inbox.filter((i) => i.status === 'open' && i.priority === 0).length;
  const esc = d.replacements.filter((r) => r.status === 'escalated').length;
  const gaps = upcomingGaps(ctx, 24);
  const gapNow = gaps.filter((g) => g.start <= now).length;
  if (crit || esc || gapNow) {
    return { level: 2, label: 'حرج', why: [crit && `${crit} تنبيه عاجل`, esc && `${esc} شيفت مفيش له بديل`, gapNow && `${gapNow} وردية مكشوفة دلوقتي`].filter(Boolean).join(' · ') };
  }
  const live = d.assignments.filter((a) => T2(a.starts_at) <= now && T2(a.ends_at) > now);
  const issues = live.filter((a) => ['late', 'absent', 'needs_manager'].includes(a.status)).length;
  const open = d.replacements.filter((r) => r.status === 'open').length;
  const soon = gaps.filter((g) => g.start - now < 12 * 3600e3).length;
  if (issues || open || soon) {
    return { level: 1, label: 'مرتفع', why: [issues && `${issues} شيفت فيه مشكلة`, open && `${open} بيدوّر على بديل`, soon && `${soon} وردية مكشوفة خلال 12 ساعة`].filter(Boolean).join(' · ') };
  }
  return { level: 0, label: 'طبيعي', why: 'كل المواقع متغطية' };
}

// حالة موبايل التمام
export function deviceState(ctx) {
  const d = ctx.data.device || {};
  if (!d.last_heartbeat) return { cls: '', label: 'لسه ماتوصلش', ok: false };
  const mins = Math.round((ctx.now() - new Date(d.last_heartbeat).getTime()) / 60000);
  const limit = ctx.data.settings.device_alert_minutes || 10;
  if (mins > limit) return { cls: 'bad', label: `فاصل من ${mins} د`, ok: false, mins };
  return { cls: 'ok', label: `شغال${d.battery != null ? ` · بطارية ${d.battery}٪` : ''}`, ok: true, mins };
}

export const DAY_SHORT = ['ح', 'ن', 'ث', 'ر', 'خ', 'ج', 'س'];
export function daysBadge(r) {
  if (r.cycle_on != null) return `<span class="tag gold" title="دورة شغل وراحة">${r.cycle_on} شغل / ${r.cycle_off} راحة</span>`;
  return `<span class="days">${DAY_SHORT.map((x, i) => `<i class="${r.weekdays.includes(i) ? 'on' : ''}">${x}</i>`).join('')}</span>`;
}
