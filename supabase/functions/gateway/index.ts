// بيستقبل الرنّات والـ SMS من موبايل الـ Android بتاع التمام (مثلاً عن طريق MacroDroid).
// POST  header: x-gateway-secret
//   {"event": "call", "from": "01000000001"}
//   {"event": "sms",  "from": "01000000001", "body": "وصلت"}
//   {"event": "heartbeat", "battery": 87}
import { db, json, normalizePhone, understand } from '../_shared/common.ts';

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('method not allowed', { status: 405 });
  if (req.headers.get('x-gateway-secret') !== Deno.env.get('GATEWAY_SECRET')) {
    return new Response('forbidden', { status: 403 });
  }

  let data: any;
  try { data = await req.json(); } catch { return new Response('bad json', { status: 400 }); }
  const at = data.at ? new Date(data.at).toISOString() : new Date().toISOString();

  if (data.event === 'heartbeat') {
    const battery = Number.parseInt(String(data.battery ?? ''), 10);
    const { error } = await db.rpc('device_heartbeat', { p_battery: Number.isFinite(battery) ? battery : null });
    if (error) return json({ ok: false, error: error.message }, 500);
    return json({ ok: true });
  }

  const phone = normalizePhone(data.from);
  if (!phone) return new Response('missing from', { status: 400 });

  if (data.event === 'call') {
    const { data: result, error } = await db.rpc('handle_ring', { p_phone: phone, p_at: at });
    if (error) return json({ ok: false, error: error.message }, 500);
    return json({ ok: true, result });
  }

  if (data.event === 'sms') {
    const body = String(data.body ?? '');
    const parsed = await understand(body);
    const { data: result, error } = await db.rpc('handle_text', {
      p_phone: phone, p_body: body, p_parsed: parsed, p_at: at, p_channel: 'sms',
    });
    if (error) return json({ ok: false, error: error.message }, 500);
    return json({ ok: true, result });
  }

  return new Response('unknown event', { status: 400 });
});
