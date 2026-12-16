-- تشغيل دالة tick كل دقيقة (تقييم الشيفتات + العروض + إرسال الرسايل)
-- قبل ما تشغّل الملف ده: فعّل pg_cron و pg_net من Database > Extensions في Supabase،
-- وغيّر YOUR-PROJECT-REF و YOUR-CRON-SECRET.

create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule(
  'ops-tick-every-minute',
  '* * * * *',
  $$
  select net.http_post(
    url     := 'https://YOUR-PROJECT-REF.supabase.co/functions/v1/tick',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', 'YOUR-CRON-SECRET'),
    body    := '{}'::jsonb
  );
  $$
);
