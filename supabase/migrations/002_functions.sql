-- غرفة العمليات: قواعد الشغل (Domain) كـ SQL functions
-- كل تغيير في الحالة بيحصل جوه transaction واحدة، والـ locks بتمنع إن اتنين ياخدوا نفس الشيفت.

-- ============ أدوات مساعدة ============

-- الوقت بنظام 12 ساعة زي ما الناس متعودة (8:00 ص، 4:00 م)
create or replace function cairo_hm(t timestamptz) returns text
language sql immutable as $$
  select to_char(t at time zone 'Africa/Cairo', 'FMHH12:MI')
         || case when extract(hour from t at time zone 'Africa/Cairo') < 12 then ' ص' else ' م' end
$$;

create or replace function shift_kind(t timestamptz) returns text
language sql immutable as $$
  select case when extract(hour from t at time zone 'Africa/Cairo') between 6 and 17 then 'day' else 'night' end
$$;

-- نوع الوردية: 24 ساعة (full) أو صبح أو ليل
create or replace function slot_kind(p_start timestamptz, p_end timestamptz) returns text
language sql immutable as $$
  select case when p_end - p_start >= interval '20 hours' then 'full' else shift_kind(p_start) end
$$;

create or replace function is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from staff_users where user_id = auth.uid())
$$;

create or replace function is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from staff_users where user_id = auth.uid() and role = 'owner')
$$;

create or replace function can_see_area(p_area uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from staff_users
     where user_id = auth.uid() and (role = 'owner' or area_id is null or p_area is null or area_id = p_area)
  )
$$;

-- الدوال اللي اللوحة بتناديها: لازم المستخدم يكون من الإدارة (أو السيرفر نفسه)
create or replace function assert_staff() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if coalesce(auth.role(), '') = 'service_role' then return; end if;
  if not is_staff() then raise exception 'not allowed' using errcode = '42501'; end if;
end $$;

-- أي رسالة طالعة بتتكتب في الـ outbox (والسجل) في نفس الـ transaction
create or replace function queue_message(
  p_guard uuid, p_body text, p_template text default null, p_params jsonb default '[]'
) returns void
language plpgsql security definer set search_path = public as $$
declare g guards;
begin
  select * into g from guards where id = p_guard;
  if not found then return; end if;
  insert into outbox (guard_id, phone, channel, kind, template, params, body)
  values (g.id, g.phone,
          case when g.channel = 'whatsapp' then 'whatsapp' else 'sms' end,
          case when p_template is null or g.channel <> 'whatsapp' then 'text' else 'template' end,
          p_template, p_params, p_body);
  insert into messages (direction, channel, phone, guard_id, body, intent)
  values ('out', case when g.channel = 'whatsapp' then 'whatsapp' else 'sms' end, g.phone, g.id, p_body, p_template);
end $$;

create or replace function add_inbox(
  p_kind text, p_priority int, p_title text, p_body text,
  p_guard uuid default null, p_site uuid default null, p_assignment uuid default null
) returns void
language plpgsql security definer set search_path = public as $$
declare v_area uuid;
begin
  select area_id into v_area from sites where id = p_site;
  if v_area is null then select area_id into v_area from guards where id = p_guard; end if;
  insert into inbox (area_id, kind, priority, guard_id, site_id, assignment_id, title, body)
  values (v_area, p_kind, p_priority, p_guard, p_site, p_assignment, p_title, p_body);
end $$;

-- الشيفت الحالي (أو اللي قرب) لفرد معيّن
create or replace function current_assignment(p_guard uuid, p_at timestamptz) returns assignments
language sql stable security definer set search_path = public as $$
  select a.* from assignments a, settings s
   where a.guard_id = p_guard
     and a.status in ('scheduled', 'late', 'absent', 'needs_manager')
     and p_at between a.starts_at - make_interval(mins => s.checkin_window_before_minutes) and a.ends_at
   order by abs(extract(epoch from a.starts_at - p_at))
   limit 1
$$;

-- ============ الحضور ============

create or replace function record_checkin(
  p_guard uuid, p_at timestamptz, p_channel text, p_verified boolean default false
) returns uuid
language plpgsql security definer set search_path = public as $$
declare a assignments; r replacement_requests; o offers;
begin
  a := current_assignment(p_guard, p_at);
  if a.id is null then return null; end if;

  if a.status = 'absent' then
    select * into r from replacement_requests where assignment_id = a.id for update;
    if found and r.status = 'filled' then
      perform add_inbox('info', 3, 'وصل بعد ما البديل اتأكد',
        'الفرد بلّغ بوصوله بعد ما اتبعت بديل للشيفت. محتاج قرار.', p_guard, a.site_id, a.id);
      return null;
    end if;
    if found and r.status in ('open', 'escalated') then
      update replacement_requests set status = 'cancelled' where id = r.id;
      for o in select * from offers where request_id = r.id and status = 'pending' loop
        update offers set status = 'superseded', responded_at = p_at where id = o.id;
        perform queue_message(o.guard_id, 'شكراً، الشيفت اتغطّى خلاص.');
      end loop;
    end if;
  end if;

  update assignments
     set status = 'checked_in', checked_in_at = p_at, checkin_channel = p_channel,
         verified = verified or p_verified
   where id = a.id;
  update inbox set status = 'resolved', resolved_at = p_at
   where assignment_id = a.id and kind = 'call_requested' and status = 'open';
  return a.id;
end $$;

-- رنّة: واحدة = تمام. تانية خلال دقايق = إلغاء التمام ومستني المدير.
create or replace function handle_ring(p_phone text, p_at timestamptz default now()) returns text
language plpgsql security definer set search_path = public as $$
declare
  g guards; s settings; site_row sites; a assignments; prev messages; v_assignment uuid; v_msg bigint;
begin
  select * into s from settings where id = 1;
  select * into g from guards where phone = p_phone and active;

  if not found then
    -- رنّة من تليفون أرضي في موقع؟ يبقى حد في الموقع فعلاً
    select * into site_row from sites where landline = p_phone;
    if found then
      update surprise_checks set status = 'passed', responded_at = p_at
       where site_id = site_row.id and status = 'pending'
      returning guard_id into v_assignment;
      if v_assignment is not null then
        insert into messages (direction, channel, phone, guard_id, body, intent, created_at)
        values ('in', 'ring', p_phone, v_assignment, 'رنّة من تليفون الموقع (تمام مفاجئ)', 'surprise_ok', p_at);
        return 'surprise_passed';
      end if;
      select a2.* into a from assignments a2
       where a2.site_id = site_row.id and a2.status in ('scheduled', 'late', 'absent')
         and p_at between a2.starts_at - make_interval(mins => s.checkin_window_before_minutes) and a2.ends_at
       order by a2.starts_at limit 1;
      if a.id is not null then
        perform record_checkin(a.guard_id, p_at, 'landline', true);
        insert into messages (direction, channel, phone, guard_id, body, intent, created_at)
        values ('in', 'ring', p_phone, a.guard_id, 'رنّة من تليفون الموقع', 'checkin', p_at);
        return 'checkin_landline';
      end if;
    end if;
    insert into messages (direction, channel, phone, body, intent, created_at)
    values ('in', 'ring', p_phone, 'رنّة', 'unknown_number', p_at);
    perform add_inbox('unclear', 4, 'رنّة من رقم مش متسجّل', p_phone);
    return 'unknown_number';
  end if;

  insert into messages (direction, channel, phone, guard_id, body, intent, created_at)
  values ('in', 'ring', p_phone, g.id, 'رنّة', null, p_at) returning id into v_msg;

  -- لو عليه عرض شيفت مفتوح (اتبعتله SMS)، الرنّة = موافقة
  if exists (select 1 from offers where guard_id = g.id and status = 'pending') then
    perform respond_offer(g.id, true, p_at);
    update messages set intent = 'accept' where id = v_msg;
    return 'offer_accepted';
  end if;

  -- رنّة تانية بعد رنّة تمام قريبة = إلغاء
  select * into prev from messages
   where phone = p_phone and channel = 'ring' and intent = 'checkin' and id <> v_msg
     and created_at > p_at - make_interval(mins => s.ring_cancel_minutes)
   order by created_at desc limit 1;
  if found then
    select * into a from assignments
     where guard_id = g.id and status = 'checked_in' and checkin_channel = 'ring'
     order by checked_in_at desc limit 1;
    if a.id is not null then
      update assignments set status = 'needs_manager', checked_in_at = null where id = a.id;
    end if;
    update messages set intent = 'cancel_checkin' where id = v_msg;
    perform add_inbox('call_requested', 1, 'رنّتين: محتاج المدير يكلّمه',
      'الفرد لغى التمام بالرنّة التانية. كلّمه وشوف المشكلة، وبعدين حدد هو حاضر ولا محتاج بديل.',
      g.id, a.site_id, a.id);
    return 'cancel_checkin';
  end if;

  -- رنّة وهو أصلاً في شيفت ومسجّل حضور = محتاج المدير يكلّمه
  select * into a from assignments
   where guard_id = g.id and status = 'checked_in' and p_at between starts_at and ends_at
   order by starts_at desc limit 1;
  if a.id is not null then
    update messages set intent = 'call_request' where id = v_msg;
    perform add_inbox('call_requested', 1, 'رن وهو في الشيفت: محتاج المدير يكلّمه',
      'الفرد مسجّل حضور ورن تاني. كلّمه وشوف محتاج إيه.', g.id, a.site_id, a.id);
    return 'call_request';
  end if;

  v_assignment := record_checkin(g.id, p_at, 'ring', false);
  if v_assignment is null then
    update messages set intent = 'unmatched' where id = v_msg;
    perform add_inbox('info', 4, 'رنّة من غير شيفت', 'الفرد رن ومفيش عليه شيفت دلوقتي.', g.id);
    return 'unmatched';
  end if;
  update messages set intent = 'checkin' where id = v_msg;
  return 'checkin';
end $$;

-- ============ الرسايل المكتوبة ============
-- الـ intent بيتحدد بالـ parser (parser.js) قبل ما الدالة دي تتنادى.
-- p_parsed = {"intent": "...", "amount": 500, "from": "2026-12-20", "to": "2026-12-22", "minutes": 30}

create or replace function handle_text(
  p_phone text, p_body text, p_parsed jsonb, p_at timestamptz default now(), p_channel text default 'whatsapp'
) returns text
language plpgsql security definer set search_path = public as $$
declare
  g guards; s settings; c conversations; a assignments; v_intent text := p_parsed->>'intent';
  v_req uuid; v_assignment uuid; v_month text := to_char(p_at at time zone 'Africa/Cairo', 'YYYY-MM');
begin
  select * into s from settings where id = 1;
  select * into g from guards where phone = p_phone and active;
  insert into messages (direction, channel, phone, guard_id, body, intent, created_at)
  values ('in', p_channel, p_phone, g.id, p_body, v_intent, p_at);

  if g.id is null then
    perform add_inbox('unclear', 4, 'رسالة من رقم مش متسجّل', p_phone || ': ' || coalesce(p_body, ''));
    return 'unknown_number';
  end if;

  -- 1) الطوارئ قبل أي حاجة
  if v_intent = 'emergency' then
    a := current_assignment(g.id, p_at);
    perform add_inbox('emergency', 0, 'طوارئ', p_body, g.id, a.site_id, a.id);
    return 'emergency';
  end if;

  -- 2) لو النظام سأله سؤال ومستني إجابته
  select * into c from conversations where guard_id = g.id;
  if found and c.awaiting is not null then
    if c.awaiting = 'loan_amount' and (p_parsed ? 'amount') then
      update requests set amount = (p_parsed->>'amount')::numeric, status = 'pending' where id = c.request_id;
      delete from conversations where guard_id = g.id;
      perform queue_message(g.id, 'تمام، طلبك وصل وهيترد عليك.');
      return 'loan_amount';
    elsif c.awaiting = 'leave_dates' and (p_parsed ? 'from') then
      update requests set from_date = (p_parsed->>'from')::date,
                          to_date = coalesce((p_parsed->>'to')::date, (p_parsed->>'from')::date),
                          status = 'pending'
       where id = c.request_id;
      delete from conversations where guard_id = g.id;
      perform queue_message(g.id, 'تمام، طلب الإجازة وصل وهيترد عليك.');
      return 'leave_dates';
    end if;
    delete from conversations where guard_id = g.id;  -- مجاوبش، نكمّل عادي
  end if;

  -- 3) لو عليه عرض شيفت مفتوح، الرد غالباً عليه
  if exists (select 1 from offers where guard_id = g.id and status = 'pending') then
    if v_intent in ('accept', 'checkin') then
      perform respond_offer(g.id, true, p_at);
      return 'offer_accepted';
    elsif v_intent = 'decline' then
      perform respond_offer(g.id, false, p_at);
      return 'offer_declined';
    end if;
  end if;

  -- 4) باقي الأنواع
  if v_intent = 'checkin' then
    v_assignment := record_checkin(g.id, p_at, p_channel, coalesce((p_parsed->>'location')::boolean, false));
    if v_assignment is null then
      perform add_inbox('info', 4, 'تمام من غير شيفت', p_body, g.id);
      return 'unmatched';
    end if;
    perform queue_message(g.id, s.checkin_ack);
    return 'checkin';

  elsif v_intent = 'late' then
    a := current_assignment(g.id, p_at);
    if a.id is not null then
      update assignments set note = 'هيتأخر' || coalesce(' ' || (p_parsed->>'minutes') || ' دقيقة', '')
       where id = a.id;
    end if;
    perform add_inbox('info', 3, 'هيتأخر', p_body, g.id, a.site_id, a.id);
    perform queue_message(g.id, 'تمام.');
    return 'late';

  elsif v_intent = 'sick' then
    a := current_assignment(g.id, p_at);
    if a.id is null then
      select * into a from assignments
       where guard_id = g.id and status = 'scheduled' and starts_at > p_at
       order by starts_at limit 1;
    end if;
    if a.id is not null then
      update assignments set status = 'absent', note = 'بلّغ إنه مش جاي' where id = a.id;
      perform start_replacement(a.id, p_at);
    end if;
    perform add_inbox('info', 2, 'بلّغ إنه مش جاي', p_body, g.id, a.site_id, a.id);
    perform queue_message(g.id, 'ألف سلامة عليك.');
    return 'sick';

  elsif v_intent = 'loan' then
    if p_parsed ? 'amount' then
      insert into requests (guard_id, kind, status, amount, text)
      values (g.id, 'loan', 'pending', (p_parsed->>'amount')::numeric, p_body);
      perform queue_message(g.id, 'تمام، طلبك وصل وهيترد عليك.');
    else
      insert into requests (guard_id, kind, status, text) values (g.id, 'loan', 'awaiting_info', p_body)
      returning id into v_req;
      insert into conversations (guard_id, awaiting, request_id) values (g.id, 'loan_amount', v_req)
      on conflict (guard_id) do update set awaiting = excluded.awaiting, request_id = excluded.request_id, updated_at = now();
      perform queue_message(g.id, 'محتاج كام؟');
    end if;
    return 'loan';

  elsif v_intent = 'salary' then
    if s.salary_answer is not null and s.salary_answer_month = v_month then
      insert into requests (guard_id, kind, status, text, decision_note, decided_at)
      values (g.id, 'salary', 'answered', p_body, s.salary_answer, p_at);
      perform queue_message(g.id, s.salary_answer);
    else
      insert into requests (guard_id, kind, status, text) values (g.id, 'salary', 'pending', p_body);
    end if;
    return 'salary';

  elsif v_intent = 'leave' then
    if p_parsed ? 'from' then
      insert into requests (guard_id, kind, status, from_date, to_date, text)
      values (g.id, 'leave', 'pending', (p_parsed->>'from')::date,
              coalesce((p_parsed->>'to')::date, (p_parsed->>'from')::date), p_body);
      perform queue_message(g.id, 'تمام، طلب الإجازة وصل وهيترد عليك.');
    else
      insert into requests (guard_id, kind, status, text) values (g.id, 'leave', 'awaiting_info', p_body)
      returning id into v_req;
      insert into conversations (guard_id, awaiting, request_id) values (g.id, 'leave_dates', v_req)
      on conflict (guard_id) do update set awaiting = excluded.awaiting, request_id = excluded.request_id, updated_at = now();
      perform queue_message(g.id, 'من إمتى لإمتى؟');
    end if;
    return 'leave';

  elsif v_intent = 'location' then
    -- لوكيشن: يأكّد آخر تمام، ولو مفيش تمام يبقى هو التمام (ومتأكد من المكان)
    update surprise_checks set status = 'passed', responded_at = p_at where guard_id = g.id and status = 'pending';
    update assignments set verified = true
     where id = (select id from assignments where guard_id = g.id and status = 'checked_in'
                   and p_at between starts_at - interval '2 hours' and ends_at
                  order by checked_in_at desc limit 1);
    if found then return 'location'; end if;
    v_assignment := record_checkin(g.id, p_at, p_channel, true);
    if v_assignment is not null then
      perform queue_message(g.id, s.checkin_ack);
      return 'checkin';
    end if;
    return 'location';
  end if;

  perform add_inbox('unclear', 3, 'رسالة محتاجة رد', p_body, g.id);
  return 'unclear';
end $$;

-- ============ البدلاء ============

-- ============ الشروط ============

create or replace function edu_level(v text) returns int language sql immutable as $$
  select case v when 'literate' then 1 when 'diploma' then 2 when 'university' then 3 else 0 end $$;
create or replace function edu_label(v text) returns text language sql immutable as $$
  select case v when 'none' then 'بدون' when 'literate' then 'يقرا ويكتب' when 'diploma' then 'دبلوم / متوسط'
                when 'university' then 'عالي' else '—' end $$;

-- أسباب إن الفرد مايروحش الموقع (فاضية = ينفع). نفس القواعد في docs/js/domain/eligibility.js
create or replace function site_reasons(g guards, st sites, p_day date) returns text[]
language plpgsql stable security definer set search_path = public as $$
declare r text[] := '{}'; v_age int; s settings; l guard_sites; v_missing text[];
begin
  select * into s from settings where id = 1;
  select * into l from guard_sites where guard_id = g.id and site_id = st.id;
  if st.min_education is not null and edu_level(g.education) < edu_level(st.min_education) then
    r := array_append(r, 'المؤهل أقل من ' || edu_label(st.min_education));
  end if;
  if st.military_required and coalesce(g.military, '') not in ('done', 'exempt') then
    r := array_append(r, 'مش مخلّص جيش');
  end if;
  if (st.min_age is not null or st.max_age is not null) and g.birth_year is null then
    r := array_append(r, 'السن مش متسجّل');
  else
    v_age := extract(year from p_day)::int - g.birth_year;
    if st.min_age is not null and v_age < st.min_age then r := array_append(r, format('سنه %s (أقل من %s)', v_age, st.min_age)); end if;
    if st.max_age is not null and v_age > st.max_age then r := array_append(r, format('سنه %s (أكبر من %s)', v_age, st.max_age)); end if;
  end if;
  if st.record_required then
    if g.record_date is null then r := array_append(r, 'الفيش مش متسجّل');
    elsif not g.record_clean then r := array_append(r, 'الفيش مش سليم');
    elsif g.record_date + make_interval(months => s.record_valid_months) < p_day then r := array_append(r, 'الفيش منتهي');
    end if;
  end if;
  select array_agg(q) into v_missing from unnest(st.requirements) q where not (q = any(g.qualifications));
  if v_missing is not null then r := array_append(r, 'ناقصه: ' || array_to_string(v_missing, '، ')); end if;
  if st.permit_required then
    if l.permit_until is null then r := array_append(r, 'مفيش تصريح');
    elsif l.permit_until < p_day then r := array_append(r, 'التصريح انتهى');
    end if;
  end if;
  if coalesce(l.blocked, false) then r := array_append(r, 'اتشال من القايمة'); end if;
  return r;
end $$;

-- التزام الفرد آخر 30 يوم: الغياب بـ 3 والتأخير بـ 1 (الأقل أحسن)
create or replace function guard_score(p_guard uuid, p_at timestamptz default now()) returns int
language sql stable security definer set search_path = public as $$
  select coalesce(sum(case when a.status in ('absent', 'replaced') then 3
                           when a.checked_in_at > a.starts_at + make_interval(mins => s.grace_minutes) then 1 else 0 end), 0)::int
    from assignments a, settings s
   where a.guard_id = p_guard and a.starts_at between p_at - interval '30 days' and p_at
     and a.status <> 'cancelled' and coalesce(a.note, '') <> 'إجازة'
$$;

-- هل الفرد من فريق الموقع الثابت؟ (بيعرف المكان فبيتعرض عليه الأول)
create or replace function is_team(p_guard uuid, p_site uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from rota where guard_id = p_guard and site_id = p_site and active)
$$;

-- كل الأسباب إن فرد مايتعرضش عليه وردية: شروط الموقع + إنه متاح + تفضيلاته
create or replace function slot_reasons(p_site uuid, p_start timestamptz, p_end timestamptz, p_guard uuid, p_request uuid default null)
returns text[]
language plpgsql stable security definer set search_path = public as $$
declare g guards; st sites; s settings; p guard_preferences; r text[] := '{}';
        v_day date; v_kind text; v_rest int;
begin
  select * into g from guards where id = p_guard;
  select * into st from sites where id = p_site;
  select * into s from settings where id = 1;
  select * into p from guard_preferences where guard_id = p_guard;
  v_day := (p_start at time zone 'Africa/Cairo')::date;
  v_kind := slot_kind(p_start, p_end);
  v_rest := case when coalesce(p.accepts_double, false) then 0 else s.rest_hours end;

  if p_request is not null and exists (select 1 from offers o where o.request_id = p_request and o.guard_id = p_guard) then
    r := array_append(r, 'اتعرض عليه قبل كده');
  end if;
  if exists (select 1 from offers o where o.guard_id = p_guard and o.status = 'pending') then
    r := array_append(r, 'عليه عرض تاني مفتوح');
  end if;
  if exists (select 1 from assignments x
              where x.guard_id = p_guard and x.status <> 'cancelled' and coalesce(x.note, '') <> 'إجازة'
                and tstzrange(x.starts_at - make_interval(hours => v_rest), x.ends_at + make_interval(hours => v_rest))
                    && tstzrange(p_start, p_end)) then
    r := array_append(r, 'عنده شيفت قريب');
  end if;
  if exists (select 1 from guard_unavailability u where u.guard_id = p_guard and v_day between u.from_date and u.to_date) then
    r := array_append(r, 'في إجازة');
  end if;
  r := r || site_reasons(g, st, v_day);
  if p.guard_id is not null then
    if not (v_kind = any(p.shift_kinds)) then
      r := array_append(r, case v_kind when 'day' then 'مابيقبلش صبح' when 'night' then 'مابيقبلش ليل' else 'مابيقبلش 24 ساعة' end);
    end if;
    if not (extract(dow from v_day)::int = any(p.available_days)) then r := array_append(r, 'مش متاح اليوم ده'); end if;
  end if;
  return r;
end $$;

create or replace function guard_reasons(p_assignment uuid, p_guard uuid, p_request uuid default null) returns text[]
language sql stable security definer set search_path = public as $$
  select slot_reasons(a.site_id, a.starts_at, a.ends_at, p_guard, p_request) from assignments a where a.id = p_assignment
$$;

-- المرشحين لشيفت، مترتبين: فريق الموقع، بيفضّل الموقع، بديل راحات، الأكثر التزاماً، الأولوية
create or replace function replacement_candidates(p_request uuid)
returns table (guard_id uuid, name text, phone text, channel text, is_floater boolean, team boolean, preferred boolean, score int)
language plpgsql stable security definer set search_path = public as $$
declare r replacement_requests; a assignments;
begin
  perform assert_staff();
  select * into r from replacement_requests where id = p_request;
  select * into a from assignments where id = r.assignment_id;
  return query
  select g.id, g.name, g.phone, g.channel, g.is_floater, is_team(g.id, a.site_id),
         coalesce(a.site_id = any(p.preferred_site_ids), false), guard_score(g.id)
    from guards g left join guard_preferences p on p.guard_id = g.id
   where g.active and g.role = 'guard' and g.id <> a.guard_id
     and cardinality(guard_reasons(a.id, g.id, r.id)) = 0
   order by 6 desc, 7 desc, g.is_floater desc, 8 asc, g.priority asc, g.name;
end $$;

-- الأسباب لكل الأفراد لوردية (اللوحة بتعرض مين ينفع ومين لأ وليه)
create or replace function slot_eligibility(p_site uuid, p_start timestamptz, p_end timestamptz, p_exclude uuid default null)
returns table (guard_id uuid, name text, reasons text[], score int, team boolean, preferred boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_staff();
  return query
  select g.id, g.name, slot_reasons(p_site, p_start, p_end, g.id, null), guard_score(g.id), is_team(g.id, p_site),
         coalesce(p_site = any(p.preferred_site_ids), false)
    from guards g left join guard_preferences p on p.guard_id = g.id
   where g.active and g.role = 'guard' and g.id is distinct from p_exclude
   order by cardinality(slot_reasons(p_site, p_start, p_end, g.id, null)), 5 desc, 6 desc, g.is_floater desc, 4, g.priority, g.name;
end $$;

create or replace function assignment_eligibility(p_assignment uuid)
returns table (guard_id uuid, name text, reasons text[], score int, team boolean, preferred boolean)
language plpgsql stable security definer set search_path = public as $$
declare a assignments;
begin
  perform assert_staff();
  select * into a from assignments where id = p_assignment;
  return query select * from slot_eligibility(a.site_id, a.starts_at, a.ends_at, a.guard_id);
end $$;

create or replace function escalate_request(p_request uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare a assignments; st sites;
begin
  update replacement_requests set status = 'escalated' where id = p_request and status = 'open';
  select a2.* into a from assignments a2 join replacement_requests r on r.assignment_id = a2.id where r.id = p_request;
  select * into st from sites where id = a.site_id;
  perform add_inbox('no_candidate', 1, 'مفيش بديل لـ ' || st.name,
    p_reason || ' — شيفت ' || cairo_hm(a.starts_at) || ' لـ ' || cairo_hm(a.ends_at)
    || case when st.permit_required then '. الموقع محتاج تصريح مسبق.' else '' end,
    a.guard_id, st.id, a.id);
end $$;

-- يبعت عرض الشيفت لفرد واحد ويسجّله
create or replace function send_offer(p_request uuid, p_guard uuid, p_mins int, p_at timestamptz default now()) returns uuid
language plpgsql security definer set search_path = public as $$
declare r replacement_requests; a assignments; st sites; v_offer uuid; v_ch text;
begin
  select * into r from replacement_requests where id = p_request;
  select * into a from assignments where id = r.assignment_id;
  select * into st from sites where id = a.site_id;
  select channel into v_ch from guards where id = p_guard;
  insert into offers (request_id, guard_id, sent_at, expires_at)
  values (r.id, p_guard, p_at, p_at + make_interval(mins => p_mins)) returning id into v_offer;
  update replacement_requests set attempts = attempts + 1 where id = r.id;
  perform queue_message(p_guard,
    'فاضي تمسك شيفت في ' || st.name || ' من ' || cairo_hm(a.starts_at) || ' لـ ' || cairo_hm(a.ends_at) || '؟'
    || ' رد بـ «موافق» أو «لا»، أو رن على رقم العمليات لو موافق.',
    'shift_offer', jsonb_build_array(st.name, cairo_hm(a.starts_at), cairo_hm(a.ends_at)));
  return v_offer;
end $$;

-- اعرض الشيفت على أول مرشح بس، واستنى رده
create or replace function offer_next(p_request uuid, p_at timestamptz default now()) returns uuid
language plpgsql security definer set search_path = public as $$
declare r replacement_requests; a assignments; st sites; s settings; cand record; v_offer uuid; v_mins int;
begin
  select * into r from replacement_requests where id = p_request for update;  -- lock: واحد بس يعرض في المرة
  if not found or r.status <> 'open' then return null; end if;
  if exists (select 1 from offers where request_id = r.id and status = 'pending') then return null; end if;

  select * into s from settings where id = 1;
  if r.attempts >= s.max_offer_attempts then
    perform escalate_request(r.id, 'اتعرض على ' || r.attempts || ' ومحدش وافق');
    return null;
  end if;
  if r.deadline is not null and p_at > r.deadline then
    perform escalate_request(r.id, 'عدّى الوقت المحدد للبحث عن بديل');
    return null;
  end if;

  select * into cand from replacement_candidates(r.id) limit 1;
  if cand.guard_id is null then
    perform escalate_request(r.id, 'مفيش حد مستوفي الشروط ومتاح');
    return null;
  end if;

  select * into a from assignments where id = r.assignment_id;
  select * into st from sites where id = a.site_id;
  v_mins := case when st.sensitive then s.sensitive_offer_timeout_minutes else s.offer_timeout_minutes end;
  v_offer := send_offer(r.id, cand.guard_id, v_mins, p_at);
  return v_offer;
end $$;

create or replace function start_replacement(p_assignment uuid, p_at timestamptz default now()) returns uuid
language plpgsql security definer set search_path = public as $$
declare a assignments; s settings; v_req uuid;
begin
  select * into a from assignments where id = p_assignment;
  select * into s from settings where id = 1;
  insert into replacement_requests (assignment_id, deadline)
  values (a.id, greatest(p_at, a.starts_at) + make_interval(mins => s.replacement_deadline_minutes))
  on conflict (assignment_id) do nothing
  returning id into v_req;
  if v_req is null then
    select id into v_req from replacement_requests where assignment_id = a.id;
    update replacement_requests set status = 'open', attempts = 0,
           deadline = greatest(p_at, a.starts_at) + make_interval(mins => s.replacement_deadline_minutes)
     where id = v_req and status in ('cancelled', 'escalated');
  end if;
  if a.starts_at - make_interval(hours => s.offer_lead_hours) <= p_at then
    perform offer_next(v_req, p_at);
  end if;
  return v_req;
end $$;

-- رد البديل على العرض
create or replace function respond_offer(p_guard uuid, p_accept boolean, p_at timestamptz default now()) returns text
language plpgsql security definer set search_path = public as $$
declare o offers; r replacement_requests; a assignments; st sites; v_new uuid;
begin
  select * into o from offers where guard_id = p_guard and status = 'pending' for update;
  if not found then return 'no_offer'; end if;
  select * into r from replacement_requests where id = o.request_id for update;

  if not p_accept then
    update offers set status = 'declined', responded_at = p_at where id = o.id;
    perform offer_next(r.id, p_at);
    return 'declined';
  end if;

  if r.status <> 'open' then
    update offers set status = 'superseded', responded_at = p_at where id = o.id;
    perform queue_message(p_guard, 'شكراً، الشيفت اتغطّى خلاص.');
    return 'already_filled';
  end if;

  select * into a from assignments where id = r.assignment_id;
  select * into st from sites where id = a.site_id;
  begin
    insert into assignments (site_id, guard_id, starts_at, ends_at, replaces_assignment_id, note)
    values (a.site_id, p_guard, greatest(a.starts_at, p_at), a.ends_at, a.id, 'بديل')
    returning id into v_new;
  exception when exclusion_violation then
    -- الداتابيز منعت إنه يبقى في مكانين في نفس الوقت
    update offers set status = 'declined', responded_at = p_at where id = o.id;
    perform offer_next(r.id, p_at);
    return 'conflict';
  end;

  update offers set status = 'accepted', responded_at = p_at where id = o.id;
  update replacement_requests set status = 'filled', filled_assignment_id = v_new where id = r.id;
  update assignments set status = 'replaced' where id = a.id and status in ('absent', 'needs_manager', 'late');

  perform queue_message(p_guard,
    'تمام، الشيفت ليك. ' || st.name || coalesce(' — ' || st.address, '')
    || coalesce('. ' || st.entry_instructions, '') || '. ابعت «وصلت» أول ما توصل.');
  if st.notify_client_on_change then
    perform add_inbox('notify_client', 2, 'بلّغ العميل بالبديل', st.client || ' — ' || st.name, p_guard, st.id, v_new);
  end if;
  return 'accepted';
end $$;

-- ============ التقييم الدوري (كل دقيقة) ============

create or replace function evaluate(p_at timestamptz default now()) returns void
language plpgsql security definer set search_path = public as $$
declare s settings; a assignments; r replacement_requests; o offers; sc surprise_checks; dv device_status;
begin
  select * into s from settings where id = 1;

  -- مفيش تمام بعد فترة السماح = أصفر
  update assignments set status = 'late'
   where status = 'scheduled' and p_at > starts_at + make_interval(mins => s.grace_minutes) and p_at < ends_at;

  -- مفيش تمام بعد مدة أطول = أحمر، ونبدأ ندوّر على بديل
  for a in select * from assignments
            where status = 'late' and p_at > starts_at + make_interval(mins => s.absent_after_minutes) loop
    update assignments set status = 'absent' where id = a.id;
    if s.auto_replace then perform start_replacement(a.id, p_at); end if;
  end loop;

  -- عروض عدّى وقتها من غير رد
  for o in select * from offers where status = 'pending' and expires_at < p_at loop
    update offers set status = 'timeout', responded_at = p_at where id = o.id;
  end loop;

  -- أي طلب بديل مفتوح ومفيش عليه عرض: اعرض على اللي بعده
  for r in select rr.* from replacement_requests rr join assignments x on x.id = rr.assignment_id
            where rr.status = 'open'
              and not exists (select 1 from offers where request_id = rr.id and status = 'pending')
              and x.starts_at - make_interval(hours => s.offer_lead_hours) <= p_at loop
    perform offer_next(r.id, p_at);
  end loop;

  -- التمام المفاجئ: اللي مارد في الوقت يروح للمدير
  for sc in select * from surprise_checks where status = 'pending' and deadline < p_at loop
    update surprise_checks set status = 'failed' where id = sc.id;
    perform add_inbox('surprise', 1, 'مارد على التمام المفاجئ',
      'اتطلب منه يأكّد مكانه ومردّش خلال ' || s.surprise_timeout_minutes || ' دقيقة. كلّمه.',
      sc.guard_id, sc.site_id, sc.assignment_id);
  end loop;

  -- مرة واحدة في وقت عشوائي جوه كل وردية في المواقع اللي من غير مشرف
  if s.surprise_enabled then
    for a in select x.* from assignments x join sites st on st.id = x.site_id join guards g on g.id = x.guard_id
              where x.status = 'checked_in' and not st.supervised
                and p_at > x.checked_in_at + interval '1 hour' and p_at < x.ends_at - interval '1 hour'
                and (g.channel = 'whatsapp' or st.landline is not null)
                and not exists (select 1 from surprise_checks c where c.assignment_id = x.id)
                and random() < 1.0 / greatest(1, extract(epoch from (x.ends_at - interval '1 hour' - p_at)) / 60) loop
      perform send_surprise(a.id, p_at);
    end loop;
  end if;

  -- موبايل التمام فاصل؟
  select * into dv from device_status where id = 1;
  if dv.last_heartbeat is not null and not dv.alerted
     and dv.last_heartbeat < p_at - make_interval(mins => s.device_alert_minutes) then
    update device_status set alerted = true where id = 1;
    perform add_inbox('device', 0, 'موبايل التمام فاصل',
      'آخر إشارة منه الساعة ' || cairo_hm(dv.last_heartbeat) || '. الرنّات والـ SMS مش هتوصل، والنظام ممكن يسجّل ناس غياب غلط. اتأكد إنه شغال ومتوصل بالنت.');
  end if;
end $$;

-- أي رد ينفع: لوكيشن من الواتساب أو رنّة من تليفون الموقع
create or replace function surprise_text(p_method text, p_landline boolean) returns text
language sql immutable as $$
  select case
    when p_method = 'location' and p_landline then 'تمام مفاجئ: ابعت اللوكيشن بتاعك دلوقتي من الواتساب، أو رن من تليفون الموقع.'
    when p_method = 'location' then 'تمام مفاجئ: ابعت اللوكيشن بتاعك دلوقتي من الواتساب.'
    else 'تمام مفاجئ: رن دلوقتي من تليفون الموقع.' end
$$;

create or replace function send_surprise(p_assignment uuid, p_at timestamptz default now()) returns uuid
language plpgsql security definer set search_path = public as $$
declare a assignments; st sites; g guards; s settings; v_id uuid; v_method text;
begin
  select * into a from assignments where id = p_assignment;
  select * into st from sites where id = a.site_id;
  select * into g from guards where id = a.guard_id;
  select * into s from settings where id = 1;
  v_method := case when g.channel = 'whatsapp' then 'location' else 'landline' end;
  if v_method = 'landline' and st.landline is null then raise exception 'الفرد ده معهوش واتساب، والموقع مفيهوش تليفون أرضي'; end if;
  update surprise_checks set status = 'failed' where assignment_id = a.id and status = 'pending';
  insert into surprise_checks (assignment_id, guard_id, site_id, method, sent_at, deadline)
  values (a.id, g.id, st.id, v_method, p_at, p_at + make_interval(mins => s.surprise_timeout_minutes)) returning id into v_id;
  perform queue_message(g.id,
    surprise_text(v_method, st.landline is not null), 'request_update',
    jsonb_build_array(surprise_text(v_method, st.landline is not null)));
  return v_id;
end $$;

create or replace function manager_surprise(p_assignment uuid) returns uuid
language plpgsql security definer set search_path = public as $$
begin
  perform assert_staff();
  return send_surprise(p_assignment);
end $$;

-- إشارة من موبايل التمام (كل 5 دقايق)
create or replace function device_heartbeat(p_battery int default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_was boolean;
begin
  select alerted into v_was from device_status where id = 1;
  update device_status set last_heartbeat = now(), battery = coalesce(p_battery, battery), alerted = false where id = 1;
  if v_was then
    update inbox set status = 'resolved', resolved_at = now(), outcome = 'رجع لوحده' where kind = 'device' and status = 'open';
  end if;
end $$;

-- المدير يكلّف فرد بوردية مكشوفة (مفيش حد متسجّل فيها)
create or replace function assign_gap(p_site uuid, p_start timestamptz, p_end timestamptz, p_guard uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_reasons text[]; v_name text; v_id uuid; st sites;
begin
  perform assert_staff();
  v_reasons := slot_reasons(p_site, p_start, p_end, p_guard, null);
  if cardinality(v_reasons) > 0 then
    select name into v_name from guards where id = p_guard;
    raise exception '% مينفعش: %', v_name, array_to_string(v_reasons, '، ');
  end if;
  select * into st from sites where id = p_site;
  insert into assignments (site_id, guard_id, starts_at, ends_at, note)
  values (p_site, p_guard, p_start, p_end, 'تكليف') returning id into v_id;
  perform queue_message(p_guard,
    'اتكلّفت بشيفت في ' || st.name || ' يوم ' || to_char(p_start at time zone 'Africa/Cairo', 'DD/MM') || ' من '
    || cairo_hm(p_start) || ' لـ ' || cairo_hm(p_end) || coalesce('. ' || st.entry_instructions, '') || '. ابعت «وصلت» أول ما توصل.',
    'request_update', jsonb_build_array(st.name || ' ' || cairo_hm(p_start) || '–' || cairo_hm(p_end)));
  return v_id;
end $$;

-- ============ قرارات المدير ============

create or replace function set_assignment_status(p_id uuid, p_status text, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare s settings;
begin
  perform assert_staff();
  select * into s from settings where id = 1;
  if p_status = 'checked_in' then
    update assignments set status = 'checked_in', checked_in_at = coalesce(checked_in_at, now()),
                           verified = true, note = coalesce(p_note, note)
     where id = p_id;
    update replacement_requests set status = 'cancelled' where assignment_id = p_id and status in ('open', 'escalated');
    update offers set status = 'superseded', responded_at = now()
     where status = 'pending' and request_id in (select id from replacement_requests where assignment_id = p_id);
  elsif p_status = 'absent' then
    update assignments set status = 'absent', note = coalesce(p_note, note) where id = p_id;
    if s.auto_replace then perform start_replacement(p_id); end if;
  elsif p_status = 'cancelled' then
    update assignments set status = 'cancelled', note = coalesce(p_note, note) where id = p_id;
  else
    raise exception 'status not allowed';
  end if;
  update inbox set status = 'resolved', resolved_at = now()
   where assignment_id = p_id and kind = 'call_requested' and status = 'open';
end $$;

create or replace function manager_start_replacement(p_assignment uuid) returns uuid
language plpgsql security definer set search_path = public as $$
begin
  perform assert_staff();
  update assignments set status = 'absent' where id = p_assignment and status in ('scheduled', 'late', 'needs_manager');
  return start_replacement(p_assignment);
end $$;

-- المدير يختار البديل بنفسه (من صفحة البدلاء)
create or replace function manager_offer(p_request uuid, p_guard uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare r replacement_requests; s settings; v_offer uuid;
begin
  perform assert_staff();
  select * into r from replacement_requests where id = p_request for update;
  select * into s from settings where id = 1;
  update offers set status = 'superseded', responded_at = now() where request_id = r.id and status = 'pending';
  update replacement_requests set status = 'open',
         deadline = greatest(coalesce(deadline, now()), now() + make_interval(mins => s.offer_timeout_minutes))
   where id = r.id and status in ('open', 'escalated');
  v_offer := send_offer(r.id, p_guard, s.offer_timeout_minutes);
  update offers set source = 'manager' where id = v_offer;
  return v_offer;
end $$;

-- المدير يختار فرد لشيفت مباشرة (سحب وإفلات أو «اختار بديل» من اللوحة)
create or replace function offer_to_assignment(p_assignment uuid, p_guard uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare a assignments; r replacement_requests; s settings; v_reasons text[]; v_name text; v_offer uuid;
begin
  perform assert_staff();
  select * into a from assignments where id = p_assignment for update;
  select * into s from settings where id = 1;
  v_reasons := guard_reasons(a.id, p_guard, null);
  if cardinality(v_reasons) > 0 then
    select name into v_name from guards where id = p_guard;
    raise exception '% مينفعش: %', v_name, array_to_string(v_reasons, '، ');
  end if;
  update assignments set status = 'absent' where id = a.id and status in ('scheduled', 'late', 'needs_manager');
  insert into replacement_requests (assignment_id, deadline)
  values (a.id, greatest(now(), a.starts_at) + make_interval(mins => s.replacement_deadline_minutes))
  on conflict (assignment_id) do nothing;
  select * into r from replacement_requests where assignment_id = a.id for update;
  if r.status = 'filled' then raise exception 'الشيفت ده اتغطّى خلاص'; end if;
  update offers set status = 'superseded', responded_at = now() where request_id = r.id and status = 'pending';
  update replacement_requests set status = 'open',
         deadline = greatest(coalesce(deadline, now()), now() + make_interval(mins => s.offer_timeout_minutes))
   where id = r.id;
  v_offer := send_offer(r.id, p_guard, s.offer_timeout_minutes);
  update offers set source = 'manager' where id = v_offer;
  return v_offer;
end $$;

create or replace function decide_request(p_id uuid, p_approve boolean, p_amount numeric default null, p_note text default null)
returns void
language plpgsql security definer set search_path = public as $$
declare q requests; x assignments; v_msg text;
begin
  perform assert_staff();
  select * into q from requests where id = p_id for update;
  update requests set status = case when p_approve then 'approved' else 'rejected' end,
         amount = coalesce(p_amount, amount), decision_note = p_note, decided_by = auth.uid(), decided_at = now()
   where id = p_id;

  if q.kind = 'loan' then
    v_msg := case when p_approve then 'السلفة اتوافق عليها: ' || coalesce(p_amount, q.amount)::text || ' جنيه.'
                  else 'معلش، السلفة مش متاحة دلوقتي.' end;
  elsif q.kind = 'leave' then
    if p_approve then
      insert into guard_unavailability (guard_id, from_date, to_date, reason) values (q.guard_id, q.from_date, q.to_date, 'إجازة');
      -- شيفتاته في الأيام دي تتلغي ونبدأ ندوّر على بدلاء
      for x in select * from assignments
                where guard_id = q.guard_id and status = 'scheduled'
                  and (starts_at at time zone 'Africa/Cairo')::date between q.from_date and q.to_date loop
        update assignments set status = 'absent', note = 'إجازة' where id = x.id;
        perform start_replacement(x.id);
      end loop;
      v_msg := 'الإجازة اتوافق عليها من ' || to_char(q.from_date, 'DD/MM') || ' لـ ' || to_char(q.to_date, 'DD/MM') || '.';
    else
      v_msg := 'معلش، الإجازة مش هينفع في الأيام دي.';
    end if;
  else
    v_msg := coalesce(p_note, case when p_approve then 'تمام.' else 'معلش.' end);
  end if;
  if p_note is not null and q.kind in ('loan', 'leave') then v_msg := v_msg || ' ' || p_note; end if;
  perform queue_message(q.guard_id, v_msg, 'request_update', jsonb_build_array(v_msg));
end $$;

-- إجابة سؤال (زي المرتب). لو p_remember، النظام يرد بيها لوحده باقي الشهر.
create or replace function answer_request(p_id uuid, p_text text, p_remember boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare q requests; v_month text := to_char(now() at time zone 'Africa/Cairo', 'YYYY-MM');
begin
  perform assert_staff();
  select * into q from requests where id = p_id;
  update requests set status = 'answered', decision_note = p_text, decided_by = auth.uid(), decided_at = now() where id = p_id;
  perform queue_message(q.guard_id, p_text, 'request_update', jsonb_build_array(p_text));
  if p_remember and q.kind = 'salary' then
    update settings set salary_answer = p_text, salary_answer_month = v_month where id = 1;
    -- نرد على كل اللي سألوا نفس السؤال ومستنيين
    for q in select * from requests where kind = 'salary' and status = 'pending' loop
      update requests set status = 'answered', decision_note = p_text, decided_at = now() where id = q.id;
      perform queue_message(q.guard_id, p_text, 'request_update', jsonb_build_array(p_text));
    end loop;
  end if;
end $$;

create or replace function send_text(p_guard uuid, p_body text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform assert_staff();
  perform queue_message(p_guard, p_body, 'request_update', jsonb_build_array(p_body));
end $$;

create or replace function resolve_inbox(p_id uuid, p_outcome text default null, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform assert_staff();
  update inbox set status = 'resolved', resolved_at = now(), outcome = p_outcome, outcome_note = p_note where id = p_id;
end $$;

-- التكليف اليومي للبدلاء واللي بيطبّقوا في أكتر من مكان (مرة واحدة في اليوم)
create or replace function send_daily_assignments(p_day date default (now() at time zone 'Africa/Cairo')::date) returns int
language plpgsql security definer set search_path = public as $$
declare g guards; v_list text; v_count int := 0;
begin
  for g in select * from guards where active and is_floater
            and not exists (select 1 from daily_notices d where d.day = p_day and d.guard_id = guards.id) loop
    select string_agg(st.name || ' من ' || cairo_hm(a.starts_at) || ' لـ ' || cairo_hm(a.ends_at), ' — ' order by a.starts_at)
      into v_list
      from assignments a join sites st on st.id = a.site_id
     where a.guard_id = g.id and a.status = 'scheduled'
       and (a.starts_at at time zone 'Africa/Cairo')::date = p_day;
    if v_list is not null then
      perform queue_message(g.id, 'انهارده: ' || v_list, 'daily_assignment', jsonb_build_array(v_list));
      insert into daily_notices (day, guard_id) values (p_day, g.id);
      v_count := v_count + 1;
    end if;
  end loop;
  return v_count;
end $$;

-- ============ الجدول الأسبوعي ============

-- بيعمل شيفتات الأيام الجاية من الجدول الثابت. أي شيفت اتلغى مابيرجعش (unique على rota_id + اليوم).
create or replace function generate_rota(p_days int default 8) returns int
language plpgsql security definer set search_path = public as $$
declare ro rota; d date; v_start timestamptz; v_end timestamptz; v_today date := (now() at time zone 'Africa/Cairo')::date;
        v_count int := 0; v_id uuid; v_leave boolean;
begin
  perform assert_staff();
  for i in 0 .. p_days - 1 loop
    d := v_today + i;
    for ro in select * from rota
               where active and (
                 (cycle_on is null and extract(dow from d)::int = any(weekdays))
                 or (cycle_on is not null and d >= cycle_start
                     and ((d - cycle_start) % (cycle_on + cycle_off)) < cycle_on))
               order by site_id, position loop
      v_start := (d + ro.start_time) at time zone 'Africa/Cairo';
      v_end := (d + ro.end_time) at time zone 'Africa/Cairo';
      if v_end <= v_start then v_end := v_end + interval '1 day'; end if;
      continue when v_end < now() - interval '12 hours';
      v_leave := exists (select 1 from guard_unavailability u where u.guard_id = ro.guard_id and d between u.from_date and u.to_date);
      begin
        insert into assignments (site_id, guard_id, starts_at, ends_at, rota_id, rota_day, status, note)
        values (ro.site_id, ro.guard_id, v_start, v_end, ro.id, d,
                case when v_leave then 'absent' else 'scheduled' end, case when v_leave then 'إجازة' end)
        on conflict (rota_id, rota_day) where rota_id is not null do nothing
        returning id into v_id;
        if v_id is not null then
          v_count := v_count + 1;
          if v_leave then perform start_replacement(v_id); end if;
        end if;
      exception when exclusion_violation then
        null;  -- الفرد عنده شيفت تاني في نفس الوقت: نسيبه للمدير
      end;
    end loop;
  end loop;
  return v_count;
end $$;

-- لما سطر في الجدول يتعدّل: الشيفتات الجاية منه اللي لسه مابدأتش تتمسح وتتعمل تاني بالمواعيد الجديدة
create or replace function reset_rota_future(p_rota uuid) returns int
language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  perform assert_staff();
  delete from assignments a
   where a.rota_id = p_rota and a.status = 'scheduled' and a.starts_at > now()
     and not exists (select 1 from replacement_requests r where r.assignment_id = a.id)
     and not exists (select 1 from assignments x where x.replaces_assignment_id = a.id);
  get diagnostics v_n = row_count;
  perform generate_rota();
  return v_n;
end $$;

-- ============ الملخص اليومي للمالك ============

create or replace function daily_summary_text(p_day date default (now() at time zone 'Africa/Cairo')::date) returns text
language sql stable security definer set search_path = public as $$
  with a as (select * from assignments where (starts_at at time zone 'Africa/Cairo')::date = p_day and status <> 'cancelled'),
       r as (select rr.* from replacement_requests rr join a on a.id = rr.assignment_id)
  select format('ملخص %s: %s شيفت. حضور %s، غياب %s، تأخير %s. بدلاء اتغطّوا %s، ومحتاجين تدخل %s. طلبات مستنية قرار %s، وطوارئ %s.',
    to_char(p_day, 'DD/MM'),
    (select count(*) from a where replaces_assignment_id is null),
    (select count(*) from a where status = 'checked_in'),
    (select count(*) from a where status in ('absent', 'replaced') and coalesce(note, '') <> 'إجازة'),
    (select count(*) from a, settings s where a.checked_in_at > a.starts_at + make_interval(mins => s.grace_minutes)),
    (select count(*) from r where status = 'filled'),
    (select count(*) from r where status = 'escalated'),
    (select count(*) from requests where status = 'pending'),
    (select count(*) from inbox where kind = 'emergency' and (created_at at time zone 'Africa/Cairo')::date = p_day))
$$;

create or replace function send_daily_summary() returns boolean
language plpgsql security definer set search_path = public as $$
declare s settings; v_today date := (now() at time zone 'Africa/Cairo')::date; v_text text;
begin
  select * into s from settings where id = 1;
  if s.owner_phone is null or s.owner_phone = '' then return false; end if;
  if extract(hour from now() at time zone 'Africa/Cairo') < s.summary_hour then return false; end if;
  insert into summary_sent (day) values (v_today) on conflict do nothing;
  if not found then return false; end if;
  v_text := daily_summary_text(v_today);
  insert into outbox (phone, channel, kind, template, params, body)
  values (s.owner_phone, 'whatsapp', 'template', 'daily_summary', jsonb_build_array(v_text), v_text);
  return true;
end $$;

-- ============ الـ Outbox (للـ worker) ============

-- بياخد دفعة رسايل جاهزة للإرسال ويحجزها دقيقتين (عشان لو tick اشتغل مرتين مايبعتوش نفس الرسالة)
create or replace function claim_outbox(p_limit int default 50) returns setof outbox
language sql security definer set search_path = public as $$
  update outbox set next_attempt_at = now() + interval '2 minutes'
   where id in (select id from outbox where status = 'pending' and next_attempt_at <= now()
                 order by id limit p_limit for update skip locked)
  returning *
$$;

create or replace function mark_outbox(p_id bigint, p_ok boolean, p_error text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_attempts int;
begin
  if p_ok and p_error = 'shadow' then
    update outbox set status = 'skipped', last_error = 'وضع المراقبة: ماتبعتتش' where id = p_id;
  elsif p_ok then
    update outbox set status = 'sent', sent_at = now(), attempts = attempts + 1 where id = p_id;
  else
    update outbox set attempts = attempts + 1, last_error = p_error,
           next_attempt_at = now() + make_interval(secs => least(300, 30 * power(2, attempts))),
           status = case when attempts + 1 >= 20 then 'failed' else 'pending' end
     where id = p_id returning attempts into v_attempts;
  end if;
end $$;

-- الدوال الداخلية: السيرفر بس (service_role)
revoke execute on function replacement_candidates(uuid) from public, anon;
revoke execute on function assignment_eligibility(uuid) from public, anon;
revoke execute on function slot_eligibility(uuid, timestamptz, timestamptz, uuid) from public, anon;
revoke execute on function assign_gap(uuid, timestamptz, timestamptz, uuid) from public, anon;
revoke execute on function manager_surprise(uuid) from public, anon;
revoke execute on function reset_rota_future(uuid) from public, anon;
revoke execute on function send_surprise(uuid, timestamptz) from public, anon, authenticated;
revoke execute on function device_heartbeat(int) from public, anon, authenticated;
revoke execute on function send_offer(uuid, uuid, int, timestamptz) from public, anon, authenticated;
revoke execute on function generate_rota(int) from public, anon;
revoke execute on function send_daily_summary() from public, anon, authenticated;
revoke execute on function claim_outbox(int) from public, anon, authenticated;
revoke execute on function mark_outbox(bigint, boolean, text) from public, anon, authenticated;
revoke execute on function handle_ring(text, timestamptz) from public, anon, authenticated;
revoke execute on function handle_text(text, text, jsonb, timestamptz, text) from public, anon, authenticated;
revoke execute on function evaluate(timestamptz) from public, anon, authenticated;
revoke execute on function record_checkin(uuid, timestamptz, text, boolean) from public, anon, authenticated;
revoke execute on function respond_offer(uuid, boolean, timestamptz) from public, anon, authenticated;
revoke execute on function offer_next(uuid, timestamptz) from public, anon, authenticated;
revoke execute on function start_replacement(uuid, timestamptz) from public, anon, authenticated;
revoke execute on function queue_message(uuid, text, text, jsonb) from public, anon, authenticated;
revoke execute on function add_inbox(text, int, text, text, uuid, uuid, uuid) from public, anon, authenticated;
revoke execute on function escalate_request(uuid, text) from public, anon, authenticated;
revoke execute on function send_daily_assignments(date) from public, anon, authenticated;
