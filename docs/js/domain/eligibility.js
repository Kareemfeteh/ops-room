// شروط المواقع وبيانات الأفراد: مين ينفع يروح فين، وليه لأ.
// نفس القواعد مكتوبة في SQL (site_reasons في 002_functions.sql) عشان السيرفر واللوحة يقرروا بنفس الطريقة.

export const EDUCATION = [
  { v: 'none', l: 'بدون' },
  { v: 'literate', l: 'يقرا ويكتب' },
  { v: 'diploma', l: 'دبلوم / متوسط' },
  { v: 'university', l: 'عالي' },
];
export const MILITARY = [
  { v: 'done', l: 'أدّى الخدمة' },
  { v: 'exempt', l: 'معفي' },
  { v: 'postponed', l: 'مؤجل' },
  { v: 'not_yet', l: 'لسه' },
];
export const eduLevel = (v) => Math.max(0, EDUCATION.findIndex((e) => e.v === v));
export const eduLabel = (v) => EDUCATION.find((e) => e.v === v)?.l || '—';
export const milLabel = (v) => MILITARY.find((e) => e.v === v)?.l || '—';
export const militaryOk = (v) => v === 'done' || v === 'exempt';   // المعفي زي اللي أدّى الخدمة

const pad = (n) => String(n).padStart(2, '0');
export const dayStr = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

export function ageOf(g, now) {
  if (!g?.birth_year) return null;
  return new Date(now).getFullYear() - Number(g.birth_year);
}

// الفيش: سليم + متطلع من أقل من N شهور
export function recordStatus(g, now, months = 3) {
  if (!g?.record_date) return { ok: false, label: 'مش متسجّل', expires: null };
  if (!g.record_clean) return { ok: false, label: 'مش سليم', expires: null };
  const exp = new Date(g.record_date + 'T00:00'); exp.setMonth(exp.getMonth() + months);
  const expires = dayStr(exp);
  return expires >= dayStr(now) ? { ok: true, label: 'سليم', expires } : { ok: false, label: 'منتهي', expires };
}

// أسباب إن الفرد مايروحش الموقع. فاضية = ينفع.
export function siteReasons(g, site, link, now, months = 3) {
  const r = [];
  if (site.min_education && eduLevel(g.education) < eduLevel(site.min_education)) r.push(`المؤهل أقل من ${eduLabel(site.min_education)}`);
  if (site.military_required && !militaryOk(g.military)) r.push('مش مخلّص جيش');
  const age = ageOf(g, now);
  if ((site.min_age || site.max_age) && age == null) r.push('السن مش متسجّل');
  else {
    if (site.min_age && age < site.min_age) r.push(`سنه ${age} (أقل من ${site.min_age})`);
    if (site.max_age && age > site.max_age) r.push(`سنه ${age} (أكبر من ${site.max_age})`);
  }
  if (site.record_required) {
    const rec = recordStatus(g, now, months);
    if (!rec.ok) r.push(`الفيش ${rec.label}`);
  }
  const missing = (site.requirements || []).filter((q) => !(g.qualifications || []).includes(q));
  if (missing.length) r.push('ناقصه: ' + missing.join('، '));
  if (site.permit_required) {
    if (!link?.permit_until) r.push('مفيش تصريح');
    else if (link.permit_until < dayStr(now)) r.push('التصريح انتهى');
  }
  if (link?.blocked) r.push('اتشال من القايمة');
  return r;
}

// التزام الفرد آخر 30 يوم
export function reliability(guardId, assignments, now, graceMin = 15) {
  const from = now - 30 * 86400e3;
  let absences = 0, lates = 0, shifts = 0;
  for (const a of assignments) {
    if (a.guard_id !== guardId) continue;
    const s = new Date(a.starts_at).getTime();
    if (s < from || s > now) continue;
    if (a.note === 'إجازة' || a.status === 'cancelled') continue;
    shifts++;
    if (a.status === 'absent' || a.status === 'replaced') absences++;
    else if (a.checked_in_at && new Date(a.checked_in_at).getTime() > s + graceMin * 60000) lates++;
  }
  return { shifts, absences, lates, score: absences * 3 + lates };
}
