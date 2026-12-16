-- غرفة العمليات: قواعد الشغل (Domain) كـ SQL functions
-- كل تغيير في الحالة بيحصل جوه transaction واحدة، والـ locks بتمنع إن اتنين ياخدوا نفس الشيفت.

-- ============ أدوات مساعدة ============

create or replace function cairo_hm(t timestamptz) returns text
language sql immutable as $$ select to_char(t at time zone 'Africa/Cairo', 'HH24:MI') $$;

create or replace function shift_kind(t timestamptz) returns text
language sql immutable as $$
  select case when extract(hour from t at time zone 'Africa/Cairo') between 6 and 17 then 'day' else 'night' end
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
     where user_id = auth.uid() and (role = 'owner' or area_id = p_area)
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

-- المرشحين لشيفت، مترتبين. الشروط الإلزامية فلتر، والتفضيلات ترتيب.
create or replace function replacement_candidates(p_request uuid)
returns table (guard_id uuid, name text, phone text, channel text, is_floater boolean, preferred boolean, same_area boolean)
language plpgsql stable security definer set search_path = public as $$
declare r replacement_requests; a assignments; st sites; s settings; v_kind text; v_dow int; v_day date;
begin
  perform assert_staff();
  select * into r from replacement_requests where id = p_request;
  select * into a from assignments where id = r.assignment_id;
  select * into st from sites where id = a.site_id;
  select * into s from settings where id = 1;
  v_kind := shift_kind(a.starts_at);
  v_day := (a.starts_at at time zone 'Africa/Cairo')::date;
  v_dow := extract(dow from v_day);

  return query
  select g.id, g.name, g.phone, g.channel, g.is_floater,
         (st.id = any(coalesce(p.preferred_site_ids, '{}'))) as preferred,
         (g.area_id = st.area_id) as same_area
    from guards g
    left join guard_preferences p on p.guard_id = g.id
   where g.active and g.role = 'guard' and g.id <> a.guard_id
     -- ماتعرضش عليه نفس الشيفت تاني، ومعندوش عرض مفتوح تاني
     and not exists (select 1 from offers o where o.request_id = r.id and o.guard_id = g.id)
     and not exists (select 1 from offers o where o.guard_id = g.id and o.status = 'pending')
     -- مش في شيفت تاني (ومعاه راحة لو مش بيقبل دبل). اللي غايب عن شيفته مايتعرضش عليه بديل في نفس الوقت.
     and not exists (
       select 1 from assignments x
        where x.guard_id = g.id and x.status <> 'cancelled'
          and coalesce(x.note, '') <> 'إجازة'
          and tstzrange(x.starts_at - make_interval(hours => case when coalesce(p.accepts_double, false) then 0 else s.rest_hours end),
                        x.ends_at   + make_interval(hours => case when coalesce(p.accepts_double, false) then 0 else s.rest_hours end))
              && tstzrange(a.starts_at, a.ends_at))
     -- مش في إجازة
     and not exists (select 1 from guard_unavailability u
                      where u.guard_id = g.id and v_day between u.from_date and u.to_date)
     -- شروط الموقع الإلزامية: التصريح والمؤهلات
     and (not st.permit_required or exists (
            select 1 from permits pm where pm.guard_id = g.id and pm.site_id = st.id and pm.valid_until >= v_day))
     and st.requirements <@ g.qualifications
     -- تفضيلات الفرد
     and (p.guard_id is null or cardinality(p.allowed_area_ids) = 0 or st.area_id = any(p.allowed_area_ids))
     and (p.guard_id is null or not (st.id = any(p.blocked_site_ids)))
     and (p.guard_id is null or v_kind = any(p.shift_kinds))
     and (p.guard_id is null or v_dow = any(p.available_days))
   order by preferred desc, g.is_floater desc, same_area desc, g.priority asc, g.name;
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

  insert into offers (request_id, guard_id, sent_at, expires_at)
  values (r.id, cand.guard_id, p_at, p_at + make_interval(mins => v_mins))
  returning id into v_offer;
  update replacement_requests set attempts = attempts + 1 where id = r.id;

  perform queue_message(cand.guard_id,
    'فاضي تمسك شيفت في ' || st.name || ' من ' || cairo_hm(a.starts_at) || ' لـ ' || cairo_hm(a.ends_at) || '؟'
    || case when cand.channel = 'ring' then ' لو موافق رن على رقم العمليات.' else ' رد بـ «موافق» أو «لا».' end,
    'shift_offer',
    jsonb_build_array(st.name, cairo_hm(a.starts_at), cairo_hm(a.ends_at)));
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
declare s settings; a assignments; r replacement_requests; o offers;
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

-- المدير يختار البديل بنفسه
create or replace function manager_offer(p_request uuid, p_guard uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare r replacement_requests; a assignments; st sites; s settings; v_offer uuid; v_ch text;
begin
  perform assert_staff();
  select * into r from replacement_requests where id = p_request for update;
  update offers set status = 'superseded', responded_at = now() where request_id = r.id and status = 'pending';
  update replacement_requests set status = 'open' where id = r.id and status = 'escalated';
  select * into a from assignments where id = r.assignment_id;
  select * into st from sites where id = a.site_id;
  select * into s from settings where id = 1;
  select channel into v_ch from guards where id = p_guard;
  insert into offers (request_id, guard_id, expires_at)
  values (r.id, p_guard, now() + make_interval(mins => s.offer_timeout_minutes)) returning id into v_offer;
  update replacement_requests set attempts = attempts + 1,
         deadline = greatest(coalesce(deadline, now()), now() + make_interval(mins => s.offer_timeout_minutes))
   where id = r.id;
  perform queue_message(p_guard,
    'فاضي تمسك شيفت في ' || st.name || ' من ' || cairo_hm(a.starts_at) || ' لـ ' || cairo_hm(a.ends_at) || '؟'
    || case when v_ch = 'ring' then ' لو موافق رن على رقم العمليات.' else ' رد بـ «موافق» أو «لا».' end,
    'shift_offer', jsonb_build_array(st.name, cairo_hm(a.starts_at), cairo_hm(a.ends_at)));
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

create or replace function resolve_inbox(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform assert_staff();
  update inbox set status = 'resolved', resolved_at = now() where id = p_id;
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
