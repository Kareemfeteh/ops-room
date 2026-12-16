-- غرفة العمليات: جداول قاعدة البيانات
-- PostgreSQL (Supabase). كل الحالة في مكان واحد، والقواعد المهمة محمية جوه الداتابيز نفسها.

create extension if not exists pgcrypto;
create extension if not exists btree_gist;

-- المناطق: الإصدار الأول منطقة واحدة (التجمع الخامس) ومش ظاهرة في اللوحة. موجودة عشان التوسع بعدين.
create table areas (
  id   uuid primary key default gen_random_uuid(),
  name text not null unique
);

-- مستخدمين لوحة التحكم (المالك ومديرين المناطق). مربوطين بحسابات Supabase Auth.
create table staff_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  name    text not null,
  role    text not null check (role in ('owner', 'area_manager')),
  area_id uuid references areas(id)
);

-- المواقع (بنوك، شركات...) وشروطها
create table sites (
  id                       uuid primary key default gen_random_uuid(),
  area_id                  uuid references areas(id),
  name                     text not null,
  client                   text,
  address                  text,
  supervised               boolean not null default false,  -- فيه مشرف يأكّد الحضور؟
  sensitive                boolean not null default false,  -- وقت انتظار أقصر للبدلاء
  permit_required          boolean not null default false,  -- لازم تصريح دخول مسبق
  notify_client_on_change  boolean not null default false,  -- العميل لازم يتبلّغ بأي بديل
  requirements             text[] not null default '{}',    -- شروط إضافية (مثلاً: رخصة سلاح)
  min_education            text check (min_education in ('none', 'literate', 'diploma', 'university')),
  military_required        boolean not null default false,  -- مخلّص جيش (المعفي زيه)
  min_age                  int,
  max_age                  int,
  record_required          boolean not null default false,  -- فيش وتشبيه سليم وساري
  entry_instructions       text,                            -- بتتبعت للبديل مع العرض
  landline                 text,                            -- رنّة من الرقم ده = الفرد في الموقع فعلاً
  pattern                  text not null default '12' check (pattern in ('24', '12', '8', 'custom')),  -- نظام الورديات
  shift_start              time not null default '08:00',   -- أول وردية بتبدأ إمتى
  posts                    int not null default 1 check (posts between 1 and 20),  -- كام فرد في الوردية
  active                   boolean not null default true
);

-- الأفراد والمشرفين
create table guards (
  id             uuid primary key default gen_random_uuid(),
  area_id        uuid references areas(id),
  name           text not null,
  phone          text not null unique,          -- بصيغة 2010xxxxxxxx (من غير +)
  channel        text not null default 'whatsapp' check (channel in ('whatsapp', 'ring')),
  role           text not null default 'guard' check (role in ('guard', 'supervisor')),
  is_floater     boolean not null default false, -- بديل راحات / بيطبّق في أكتر من مكان
  qualifications text[] not null default '{}',
  priority       int not null default 100,       -- الأقل = يتعرض عليه الأول
  active         boolean not null default true,
  notes          text,
  education      text check (education in ('none', 'literate', 'diploma', 'university')),
  military       text check (military in ('done', 'exempt', 'postponed', 'not_yet')),
  birth_year     int,
  record_clean   boolean not null default false,   -- الفيش والتشبيه سليم
  record_date    date                               -- تاريخ استخراجه (صالح 3 شهور)
);

-- تفضيلات الفرد في التعويض
create table guard_preferences (
  guard_id           uuid primary key references guards(id) on delete cascade,
  preferred_site_ids uuid[] not null default '{}',
  shift_kinds        text[] not null default '{day,night,full}',  -- full = وردية 24 ساعة
  available_days     int[]  not null default '{0,1,2,3,4,5,6}', -- 0 = الأحد
  accepts_double     boolean not null default false              -- يقبل شيفت ورا شيفت من غير راحة
);

-- قايمة الأماكن لكل فرد: التصريح (للمواقع اللي محتاجاه) ولو المدير شاله من الموقع ده
create table guard_sites (
  id           uuid primary key default gen_random_uuid(),
  guard_id     uuid not null references guards(id) on delete cascade,
  site_id      uuid not null references sites(id) on delete cascade,
  blocked      boolean not null default false,
  permit_until date,
  unique (guard_id, site_id)
);

-- الجدول الأسبوعي الثابت: بيعمل الشيفتات لوحده كل يوم
create table rota (
  id         uuid primary key default gen_random_uuid(),
  site_id    uuid not null references sites(id) on delete cascade,
  guard_id   uuid not null references guards(id) on delete cascade,
  weekdays   int[] not null default '{0,1,2,3,4,5,6}',   -- 0 = الأحد (لو مفيش دورة)
  start_time time not null,
  end_time   time not null,
  position   int not null default 0,                     -- ترتيب الفرد في فريق الموقع
  cycle_on   int,                                        -- دورة: يشتغل كام يوم
  cycle_off  int,                                        -- ويريّح كام يوم (مثلاً 24 ساعة شغل و48 راحة = 1 و 2)
  cycle_start date,                                      -- أول يوم شغل في الدورة
  active     boolean not null default true,
  check ((cycle_on is null) = (cycle_off is null) and (cycle_on is null) = (cycle_start is null)),
  check (cycle_on is null or (cycle_on > 0 and cycle_off >= 0))
);

-- أيام مش متاح فيها (إجازة متوافق عليها مثلاً)
create table guard_unavailability (
  id        uuid primary key default gen_random_uuid(),
  guard_id  uuid not null references guards(id) on delete cascade,
  from_date date not null,
  to_date   date not null,
  reason    text
);

-- الشيفتات (مين في أنهي موقع إمتى)
create table assignments (
  id                     uuid primary key default gen_random_uuid(),
  site_id                uuid not null references sites(id),
  guard_id               uuid not null references guards(id),
  starts_at              timestamptz not null,
  ends_at                timestamptz not null check (ends_at > starts_at),
  status                 text not null default 'scheduled' check (status in
                           ('scheduled', 'checked_in', 'late', 'absent', 'needs_manager', 'replaced', 'cancelled')),
  checked_in_at          timestamptz,
  checkin_channel        text,
  verified               boolean not null default false,  -- اتأكد من المكان (مشرف، تليفون الموقع، لوكيشن)
  replaces_assignment_id uuid references assignments(id),
  rota_id                uuid references rota(id) on delete set null,
  rota_day               date,
  note                   text,
  created_at             timestamptz not null default now(),
  -- الداتابيز نفسها تمنع إن فرد يبقى في مكانين في نفس الوقت
  constraint no_double_booking exclude using gist (
    guard_id with =, tstzrange(starts_at, ends_at) with &&
  ) where (status not in ('cancelled', 'replaced', 'absent'))
);
create index assignments_time on assignments (starts_at);
-- شيفت واحد بس لكل سطر في الجدول الأسبوعي في اليوم (ولو اتلغى مايرجعش)
create unique index one_shift_per_rota_day on assignments (rota_id, rota_day) where rota_id is not null;

-- كل رسالة داخلة أو طالعة (سجل)
create table messages (
  id         bigserial primary key,
  direction  text not null check (direction in ('in', 'out')),
  channel    text not null check (channel in ('whatsapp', 'sms', 'ring')),
  phone      text not null,
  guard_id   uuid references guards(id) on delete set null,
  body       text,
  intent     text,
  created_at timestamptz not null default now()
);
create index messages_phone_time on messages (phone, created_at desc);

-- لو النظام سأل الفرد سؤال ومستني إجابته (مثلاً: محتاج كام؟)
create table conversations (
  guard_id   uuid primary key references guards(id) on delete cascade,
  awaiting   text check (awaiting in ('loan_amount', 'leave_dates')),
  request_id uuid,
  updated_at timestamptz not null default now()
);

-- طلبات الأفراد: سلفة، إجازة، سؤال المرتب، غيره
create table requests (
  id            uuid primary key default gen_random_uuid(),
  guard_id      uuid not null references guards(id) on delete cascade,
  kind          text not null check (kind in ('loan', 'leave', 'salary', 'other')),
  status        text not null default 'pending' check (status in
                  ('awaiting_info', 'pending', 'approved', 'rejected', 'answered')),
  amount        numeric,
  from_date     date,
  to_date       date,
  text          text,
  decision_note text,
  decided_by    uuid,
  created_at    timestamptz not null default now(),
  decided_at    timestamptz
);

-- صندوق مدير المنطقة: طوارئ، طلب مكالمة (رنّتين)، رسايل مش مفهومة، تصعيد
create table inbox (
  id            uuid primary key default gen_random_uuid(),
  area_id       uuid references areas(id),
  kind          text not null check (kind in
                  ('emergency', 'call_requested', 'unclear', 'escalation', 'no_candidate', 'info', 'notify_client', 'surprise', 'device')),
  priority      int not null default 5,  -- 0 = الأعلى
  guard_id      uuid references guards(id) on delete set null,
  site_id       uuid references sites(id) on delete set null,
  assignment_id uuid references assignments(id) on delete set null,
  title         text not null,
  body          text,
  status        text not null default 'open' check (status in ('open', 'resolved')),
  outcome       text,      -- نتيجة المكالمة أو القرار
  outcome_note  text,
  created_at    timestamptz not null default now(),
  resolved_at   timestamptz
);

-- البحث عن بديل لشيفت معيّن
create table replacement_requests (
  id                   uuid primary key default gen_random_uuid(),
  assignment_id        uuid not null unique references assignments(id),
  status               text not null default 'open' check (status in ('open', 'filled', 'escalated', 'cancelled')),
  attempts             int not null default 0,
  deadline             timestamptz,
  filled_assignment_id uuid references assignments(id),
  created_at           timestamptz not null default now()
);

-- العروض: بنعرض على فرد واحد بس في المرة، ونستنى رده
create table offers (
  id           uuid primary key default gen_random_uuid(),
  request_id   uuid not null references replacement_requests(id) on delete cascade,
  guard_id     uuid not null references guards(id) on delete cascade,
  status       text not null default 'pending' check (status in
                 ('pending', 'accepted', 'declined', 'timeout', 'superseded')),
  source       text not null default 'system' check (source in ('system', 'manager')),  -- مين اختار الفرد
  sent_at      timestamptz not null default now(),
  expires_at   timestamptz not null,
  responded_at timestamptz
);
-- عرض واحد مفتوح بس لكل شيفت، وعرض واحد مفتوح بس لكل فرد
create unique index one_pending_offer_per_request on offers (request_id) where status = 'pending';
create unique index one_pending_offer_per_guard   on offers (guard_id)   where status = 'pending';

-- Outbox: الرسايل الطالعة بتتكتب هنا في نفس الـ transaction، والـ worker بيبعتها بعدين
create table outbox (
  id              bigserial primary key,
  guard_id        uuid references guards(id) on delete set null,
  phone           text not null,
  channel         text not null check (channel in ('whatsapp', 'sms')),
  kind            text not null default 'text' check (kind in ('text', 'template')),
  template        text,
  params          jsonb not null default '[]',
  body            text not null,
  status          text not null default 'pending' check (status in ('pending', 'sent', 'failed', 'skipped')),  -- skipped = وضع المراقبة
  attempts        int not null default 0,
  next_attempt_at timestamptz not null default now(),
  last_error      text,
  created_at      timestamptz not null default now(),
  sent_at         timestamptz
);
create index outbox_due on outbox (next_attempt_at) where status = 'pending';

-- عشان الملخص اليومي للمالك يتبعت مرة واحدة
create table summary_sent (day date primary key);

-- عشان التكليف اليومي يتبعت مرة واحدة بس في اليوم
create table daily_notices (
  day      date not null,
  guard_id uuid not null references guards(id) on delete cascade,
  primary key (day, guard_id)
);

-- الإعدادات (صف واحد)
create table settings (
  id                              int primary key default 1 check (id = 1),
  grace_minutes                   int not null default 15,  -- بعده الشيفت يبقى أصفر
  absent_after_minutes            int not null default 30,  -- بعده يبقى أحمر (غائب)
  ring_cancel_minutes             int not null default 10,  -- رنّة تانية خلال المدة دي = إلغاء التمام
  offer_timeout_minutes           int not null default 10,
  sensitive_offer_timeout_minutes int not null default 5,
  max_offer_attempts              int not null default 3,
  replacement_deadline_minutes    int not null default 45,
  rest_hours                      int not null default 8,   -- راحة إلزامية بين شيفتين لغير اللي بيقبل دبل
  checkin_window_before_minutes   int not null default 60,  -- يقدر يعمل تمام قبل الشيفت بالمدة دي
  offer_lead_hours                int not null default 24,  -- نبدأ ندوّر على بديل لشيفت مستقبلي قبله بالمدة دي
  auto_replace                    boolean not null default true,
  checkin_ack                     text not null default 'تمام، ربنا معاك',
  salary_answer                   text,
  salary_answer_month             text,                     -- 'YYYY-MM'
  daily_notice_hour               int not null default 6,
  record_valid_months             int not null default 3,   -- صلاحية الفيش والتشبيه
  owner_phone                     text,                     -- الملخص اليومي بيروحله
  summary_hour                    int not null default 22,
  region_name                     text not null default 'التجمع الخامس',
  shadow_mode                     boolean not null default true,   -- وضع المراقبة: بيقرر ومابيبعتش
  deduct_absent                   numeric not null default 0,      -- خصم الغياب من غير ما يبلّغ (جنيه)
  deduct_absent_notified          numeric not null default 0,      -- خصم الغياب بعد ما بلّغ
  deduct_late                     numeric not null default 0,      -- خصم التأخير
  surprise_enabled                boolean not null default false,  -- تمام مفاجئ للمواقع اللي من غير مشرف
  surprise_timeout_minutes        int not null default 15,
  device_alert_minutes            int not null default 10          -- موبايل التمام يعتبر فاصل بعد كام دقيقة من غير إشارة
);
insert into settings (id) values (1);

-- سجل قرارات الإدارة (مين عمل إيه وإمتى)
create table audit_log (
  id         bigserial primary key,
  at         timestamptz not null default now(),
  actor      uuid default auth.uid(),
  actor_name text,
  action     text not null,
  details    text
);
create index audit_log_at on audit_log (at desc);

-- خصومات ومكافآت يدوية (الخصومات التلقائية بتتحسب من الإعدادات في التقرير)
create table adjustments (
  id         uuid primary key default gen_random_uuid(),
  guard_id   uuid not null references guards(id) on delete cascade,
  day        date not null,
  amount     numeric not null,           -- بالسالب = خصم، بالموجب = مكافأة
  reason     text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);

-- مراجعة فهم الرسايل (لتقييم وضع المراقبة)
create table message_reviews (
  message_id     bigint primary key references messages(id) on delete cascade,
  ok             boolean not null,
  correct_intent text,
  reviewed_at    timestamptz not null default now()
);

-- التمام المفاجئ للمواقع اللي من غير مشرف
create table surprise_checks (
  id            uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references assignments(id) on delete cascade,
  guard_id      uuid not null references guards(id) on delete cascade,
  site_id       uuid not null references sites(id) on delete cascade,
  method        text not null check (method in ('location', 'landline')),
  status        text not null default 'pending' check (status in ('pending', 'passed', 'failed')),
  sent_at       timestamptz not null default now(),
  deadline      timestamptz not null,
  responded_at  timestamptz
);
create index surprise_pending on surprise_checks (guard_id) where status = 'pending';

-- حالة موبايل التمام (Android)
create table device_status (
  id             int primary key default 1 check (id = 1),
  last_heartbeat timestamptz,
  battery        int,
  alerted        boolean not null default false
);
insert into device_status (id) values (1);
