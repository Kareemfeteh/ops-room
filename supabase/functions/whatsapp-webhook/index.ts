// بيستقبل رسايل الواتساب من الـ BSP (صيغة Meta Cloud API webhook).
// GET  = تأكيد الـ webhook (hub.challenge)
// POST = رسايل جديدة
import { db, json, normalizePhone, understand } from '../_shared/common.ts';

async function validSignature(req: Request, body: string): Promise<boolean> {
  const secret = Deno.env.get('WA_APP_SECRET');
  if (!secret) return true;   // بعض الـ BSPs مابيوقّعوش. لو بيوقّعوا، حط الـ secret.
  const header = req.headers.get('x-hub-signature-256') ?? '';
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body));
  const hex = [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return header === `sha256=${hex}`;
}

Deno.serve(async (req) => {
  const url = new URL(req.url);

  if (req.method === 'GET') {
    const ok = url.searchParams.get('hub.mode') === 'subscribe'
      && url.searchParams.get('hub.verify_token') === Deno.env.get('WA_VERIFY_TOKEN');
    return ok ? new Response(url.searchParams.get('hub.challenge') ?? '') : new Response('forbidden', { status: 403 });
  }

  const raw = await req.text();
  if (!(await validSignature(req, raw))) return new Response('bad signature', { status: 401 });

  let payload: any;
  try { payload = JSON.parse(raw); } catch { return new Response('bad json', { status: 400 }); }

  const incoming: any[] = [];
  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      for (const m of change.value?.messages ?? []) incoming.push(m);
    }
  }

  for (const m of incoming) {
    const phone = normalizePhone(m.from);
    const at = m.timestamp ? new Date(Number(m.timestamp) * 1000).toISOString() : new Date().toISOString();
    let body = '';
    let parsed: Record<string, unknown>;

    if (m.type === 'text') {
      body = m.text?.body ?? '';
      parsed = await understand(body);
    } else if (m.type === 'button') {
      body = m.button?.text ?? '';
      parsed = await understand(body);
    } else if (m.type === 'interactive') {
      body = m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? '';
      parsed = await understand(body);
    } else if (m.type === 'location') {
      body = `📍 ${m.location?.latitude},${m.location?.longitude}`;
      parsed = { intent: 'location' };
    } else if (m.type === 'audio') {
      body = '[رسالة صوتية — اسمعها من تطبيق الواتساب]';
      parsed = { intent: 'unknown' };
    } else {
      body = `[${m.type}]`;
      parsed = { intent: 'unknown' };
    }

    const { error } = await db.rpc('handle_text', {
      p_phone: phone, p_body: body, p_parsed: parsed, p_at: at, p_channel: 'whatsapp',
    });
    if (error) console.error('handle_text', error.message);
  }

  return json({ ok: true, received: incoming.length });   // لازم نرد 200 بسرعة وإلا الـ BSP هيعيد الإرسال
});
