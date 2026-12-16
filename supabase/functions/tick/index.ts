// بيشتغل كل دقيقة (pg_cron): يقيّم الشيفتات والعروض، يبعت التكليف اليومي، ويبعت الرسايل من الـ outbox.
import { db, json, sendSms, sendWhatsApp } from '../_shared/common.ts';

Deno.serve(async (req) => {
  if (req.headers.get('x-cron-secret') !== Deno.env.get('CRON_SECRET')) {
    return new Response('forbidden', { status: 403 });
  }
  const report: Record<string, unknown> = {};

  // 0) الجدول الأسبوعي: شيفتات الأيام الجاية
  const gen = await db.rpc('generate_rota', { p_days: 8 });
  if (gen.error) report.rota = gen.error.message;

  // 1) القواعد: أصفر، أحمر، بدلاء، عروض انتهى وقتها
  const ev = await db.rpc('evaluate', { p_at: new Date().toISOString() });
  if (ev.error) report.evaluate = ev.error.message;

  // 2) التكليف اليومي للبدلاء (بعد الساعة المحددة، ومرة واحدة في اليوم)
  const { data: settings } = await db.from('settings').select('daily_notice_hour, shadow_mode').eq('id', 1).single();
  const cairoHour = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: 'Africa/Cairo' }).format(new Date()));
  if (settings && cairoHour >= settings.daily_notice_hour) {
    const d = await db.rpc('send_daily_assignments');
    report.daily = d.error ? d.error.message : d.data;
  }

  // 2.5) الملخص اليومي للمالك (مرة واحدة بعد الساعة المحددة)
  const sum = await db.rpc('send_daily_summary');
  if (sum.error) report.summary = sum.error.message;

  // 3) الإرسال (Outbox). فشل الإرسال مابيوقفش أي حاجة تانية، والرسالة بتتعاد بعدين.
  const { data: rows, error } = await db.rpc('claim_outbox', { p_limit: 50 });
  if (error) return json({ ok: false, error: error.message }, 500);
  let sent = 0, failed = 0;
  // وضع المراقبة: النظام بيقرا ويسجّل ويقرر، بس مابيبعتش أي رسالة للأفراد.
  // بيتشغّل ويتقفل من اللوحة (الإعدادات)، أو SHADOW_MODE=true يجبره يفضل شغال.
  const shadow = Deno.env.get('SHADOW_MODE') === 'true' || settings?.shadow_mode !== false;
  for (const row of rows ?? []) {
    if (shadow) { await db.rpc('mark_outbox', { p_id: row.id, p_ok: true, p_error: 'shadow' }); continue; }
    try {
      if (row.channel === 'whatsapp') await sendWhatsApp(row);
      else await sendSms(row);
      await db.rpc('mark_outbox', { p_id: row.id, p_ok: true });
      sent++;
    } catch (e) {
      await db.rpc('mark_outbox', { p_id: row.id, p_ok: false, p_error: String((e as Error).message).slice(0, 300) });
      failed++;
    }
  }
  report.sent = sent;
  report.failed = failed;
  return json({ ok: true, ...report });
});
