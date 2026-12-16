// أدوات مشتركة للـ Edge Functions: الاتصال بالداتابيز، والفهم، والإرسال.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { parseMessage } from './parser.js';

export const db = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  { auth: { persistSession: false } },
);

// كل الأرقام بتتخزن بصيغة 2010xxxxxxxx
export function normalizePhone(raw: string): string {
  let p = String(raw || '').replace(/[^\d]/g, '');
  if (p.startsWith('00')) p = p.slice(2);
  if (p.startsWith('0') && p.length === 11) p = '2' + p;       // 010xxxxxxxx
  if (p.length === 10 && p.startsWith('1')) p = '20' + p;       // 10xxxxxxxx
  return p;
}

export function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
}

// الفهم: القواعد الأول. لو مفهمتش ومفتاح Claude موجود، نسأل الموديل (اختياري).
export async function understand(text: string): Promise<Record<string, unknown>> {
  const parsed = parseMessage(text, new Date());
  if (parsed.intent !== 'unknown' || Object.keys(parsed).length > 1) return parsed;
  const key = Deno.env.get('ANTHROPIC_API_KEY');
  if (!key) return parsed;
  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({
        model: Deno.env.get('ANTHROPIC_MODEL') ?? 'claude-haiku-5-5',
        max_tokens: 100,
        system:
          'صنّف رسالة فرد أمن مصري لمكتب العمليات. رد بـ JSON بس: {"intent": واحدة من ' +
          '[emergency, sick, late, loan, leave, salary, checkin, accept, decline, unknown], ' +
          '"amount": رقم لو فيه مبلغ, "from"/"to": YYYY-MM-DD لو فيه تواريخ}. لو مش متأكد: unknown.',
        messages: [{ role: 'user', content: text }],
      }),
    });
    const out = await res.json();
    const raw = out?.content?.[0]?.text ?? '';
    const found = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1));
    return typeof found?.intent === 'string' ? found : parsed;
  } catch (_) {
    return parsed;   // أي مشكلة في الموديل = الرسالة تروح للمدير
  }
}

// ===== الإرسال =====

// واتساب بصيغة Cloud API (Meta). أغلب الـ BSPs زي 360dialog بيستخدموا نفس الصيغة بـ URL و header مختلفين.
//   WA_API_URL      مثال Meta:      https://graph.facebook.com/v21.0/<PHONE_NUMBER_ID>
//                   مثال 360dialog: https://waba-v2.360dialog.io
//   WA_AUTH_HEADER  Authorization (Meta) أو D360-API-KEY (360dialog)
//   WA_TOKEN        Bearer xxxxx (Meta) أو المفتاح نفسه (360dialog)
//   WA_TEMPLATE_LANG  ar
export async function sendWhatsApp(row: Record<string, any>): Promise<void> {
  const base = Deno.env.get('WA_API_URL');
  if (!base) throw new Error('WA_API_URL not set');
  const payload: Record<string, unknown> = { messaging_product: 'whatsapp', to: row.phone };
  if (row.kind === 'template' && row.template) {
    payload.type = 'template';
    payload.template = {
      name: row.template,
      language: { code: Deno.env.get('WA_TEMPLATE_LANG') ?? 'ar' },
      components: [{ type: 'body', parameters: (row.params ?? []).map((p: string) => ({ type: 'text', text: String(p) })) }],
    };
  } else {
    payload.type = 'text';
    payload.text = { body: row.body };
  }
  const res = await fetch(`${base.replace(/\/$/, '')}/messages`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      [Deno.env.get('WA_AUTH_HEADER') ?? 'Authorization']: Deno.env.get('WA_TOKEN') ?? '',
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`whatsapp ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

// SMS من موبايل الـ Android (تطبيق SMS gateway). عدّل الشكل ده حسب التطبيق اللي هتستخدمه.
//   SMS_GATEWAY_URL   مثال: https://api.sms-gate.app/3rdparty/v1/message
//   SMS_GATEWAY_AUTH  user:password
export async function sendSms(row: Record<string, any>): Promise<void> {
  const url = Deno.env.get('SMS_GATEWAY_URL');
  if (!url) throw new Error('SMS_GATEWAY_URL not set');
  const auth = Deno.env.get('SMS_GATEWAY_AUTH');
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(auth ? { Authorization: 'Basic ' + btoa(auth) } : {}),
    },
    body: JSON.stringify({ textMessage: { text: row.body }, phoneNumbers: ['+' + row.phone] }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`sms ${res.status}: ${(await res.text()).slice(0, 200)}`);
}
