// حسابات بتستخدمها أكتر من شاشة
import { isoDate } from '../ui.js?v=2';
import { siteReasons, recordStatus } from '../domain/eligibility.js?v=2';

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
