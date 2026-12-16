// حسابات بتستخدمها أكتر من شاشة
import { isoDate } from '../ui.js';

const T = (x) => new Date(x).getTime();

export function dayBounds(now) {
  const s = new Date(now); s.setHours(0, 0, 0, 0);
  return [s.getTime(), s.getTime() + 86400e3];
}

// شيفتات انهارده (أو الشغالة دلوقتي) في المنطقة المختارة
export function todaysAssignments(ctx) {
  const now = ctx.now();
  const [a, b] = dayBounds(now);
  return ctx.data.assignments.filter((x) => {
    const st = ctx.idx.site.get(x.site_id);
    if (!st || !ctx.areaOk(st.area_id)) return false;
    const s = T(x.starts_at), e = T(x.ends_at);
    return (s < b && e > a) || (s <= now && e >= now);
  }).sort((x, y) => T(x.starts_at) - T(y.starts_at));
}

// عدد البدلاء المعتمدين (عندهم تصريح ساري) لموقع
export function approvedReserves(ctx, site) {
  const today = isoDate(ctx.now());
  return ctx.data.permits.filter((p) => p.site_id === site.id && p.valid_until >= today)
    .map((p) => ctx.idx.guard.get(p.guard_id)).filter((g) => g && g.active && g.role === 'guard');
}

export function expiringPermits(ctx, days = 30) {
  const today = isoDate(ctx.now());
  const limit = isoDate(ctx.now() + days * 86400e3);
  return ctx.data.permits.filter((p) => p.valid_until <= limit)
    .map((p) => ({ ...p, guard: ctx.idx.guard.get(p.guard_id), site: ctx.idx.site.get(p.site_id), expired: p.valid_until < today }))
    .filter((p) => p.guard && p.site && ctx.areaOk(p.site.area_id))
    .sort((x, y) => x.valid_until.localeCompare(y.valid_until));
}

export const replacementFor = (ctx, assignmentId) => ctx.data.replacements.find((r) => r.assignment_id === assignmentId);
export const pendingOfferFor = (ctx, reqId) => ctx.data.offers.find((o) => o.request_id === reqId && o.status === 'pending');

export function formList(fd, name) { return fd.getAll(name).map(String).filter(Boolean); }
export function csv(v) { return String(v || '').split(/[،,]/).map((s) => s.trim()).filter(Boolean); }
