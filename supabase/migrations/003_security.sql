-- غرفة العمليات: الصلاحيات (Row Level Security)
-- الإصدار الأول منطقة واحدة: أي حد من الإدارة بيشوف كل حاجة. لو اتضافت مناطق، مدير المنطقة بيشوف منطقته بس.
-- الـ Edge Functions بتستخدم service_role فبتعدّي الـ RLS.

alter table areas                enable row level security;
alter table staff_users          enable row level security;
alter table sites                enable row level security;
alter table guards               enable row level security;
alter table guard_preferences    enable row level security;
alter table guard_sites          enable row level security;
alter table rota                 enable row level security;
alter table summary_sent         enable row level security;
alter table guard_unavailability enable row level security;
alter table assignments          enable row level security;
alter table messages             enable row level security;
alter table conversations        enable row level security;
alter table requests             enable row level security;
alter table inbox                enable row level security;
alter table replacement_requests enable row level security;
alter table offers               enable row level security;
alter table outbox               enable row level security;
alter table daily_notices        enable row level security;
alter table settings             enable row level security;
alter table audit_log            enable row level security;
alter table adjustments          enable row level security;
alter table message_reviews      enable row level security;
alter table surprise_checks      enable row level security;
alter table device_status        enable row level security;

-- قراءة عامة للإدارة
create policy staff_read on areas                for select using (is_staff());
create policy self_read  on staff_users          for select using (user_id = auth.uid() or is_owner());
create policy staff_read on guard_preferences    for select using (is_staff());
create policy staff_read on guard_sites          for select using (is_staff());
create policy staff_read on rota                 for select using (is_staff());
create policy staff_read on guard_unavailability for select using (is_staff());
create policy staff_read on messages             for select using (is_staff());
create policy staff_read on offers               for select using (is_staff());
create policy staff_read on settings             for select using (is_staff());
create policy staff_read on outbox               for select using (is_staff());   -- عدد الرسايل (تقييم وضع المراقبة)
create policy staff_read on audit_log            for select using (is_staff());
create policy staff_read on surprise_checks      for select using (is_staff());
create policy staff_read on device_status        for select using (is_staff());
-- السجل: كل واحد بيكتب باسمه بس، ومحدش يعدّل أو يمسح
create policy staff_insert on audit_log for insert with check (is_staff() and actor = auth.uid());

-- حسب المنطقة
create policy area_read on sites  for select using (can_see_area(area_id));
create policy area_read on guards for select using (can_see_area(area_id));
create policy area_read on inbox  for select using (area_id is null or can_see_area(area_id));
create policy area_read on assignments for select using (
  exists (select 1 from sites s where s.id = site_id and can_see_area(s.area_id)));
create policy area_read on replacement_requests for select using (
  exists (select 1 from assignments a join sites s on s.id = a.site_id
           where a.id = assignment_id and can_see_area(s.area_id)));
create policy area_read on requests for select using (
  exists (select 1 from guards g where g.id = guard_id and can_see_area(g.area_id)));

-- تعديل البيانات الأساسية من اللوحة (المواقع، الأفراد، التصاريح، الجدول)
create policy staff_write on sites  for all using (can_see_area(area_id)) with check (can_see_area(area_id));
create policy staff_write on guards for all using (can_see_area(area_id)) with check (can_see_area(area_id));
create policy staff_write on guard_preferences    for all using (is_staff()) with check (is_staff());
create policy staff_write on guard_sites          for all using (is_staff()) with check (is_staff());
create policy staff_write on rota                 for all using (is_staff()) with check (is_staff());
create policy staff_write on guard_unavailability for all using (is_staff()) with check (is_staff());
create policy staff_write on adjustments          for all using (is_staff()) with check (is_staff());
create policy staff_write on message_reviews      for all using (is_staff()) with check (is_staff());
create policy staff_write on assignments for insert with check (
  exists (select 1 from sites s where s.id = site_id and can_see_area(s.area_id)));
create policy staff_update on assignments for update using (
  exists (select 1 from sites s where s.id = site_id and can_see_area(s.area_id)));
create policy owner_write on areas    for all using (is_owner()) with check (is_owner());
create policy staff_write on settings for update using (is_staff()) with check (is_staff());

-- اللوحة بتسمع التغييرات لحظياً
alter publication supabase_realtime add table assignments, inbox, requests, replacement_requests, offers, messages,
  surprise_checks, device_status, audit_log;
