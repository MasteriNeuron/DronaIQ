-- Module 31 fix: the school day is the Indian calendar day. The database runs in UTC, so current_date lags India between 00:00 and 05:30 IST
-- and "today" was refused for a roll-call in those hours. Forward-only: replaces the function body; grants are unchanged.
create or replace function public.hst_rollcall_open_v1(p_tenant_id uuid, p_actor_id uuid, p_hostel_id uuid, p_roll_date date, p_session text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare h public.hst_hostels := private.hst_need(p_tenant_id, p_actor_id, p_hostel_id, 'operate'); rc public.hst_rollcalls; v_n integer; v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if p_session not in ('morning', 'evening', 'night') then raise exception 'session is morning, evening or night' using errcode = '22023'; end if;
  if p_roll_date is null or p_roll_date > v_today or p_roll_date < v_today - 1 then raise exception 'a roll-call is for today or yesterday' using errcode = '22023'; end if;
  select * into rc from public.hst_rollcalls where tenant_id = p_tenant_id and hostel_id = h.id and roll_date = p_roll_date and session = p_session;
  if not found then
    begin
      insert into public.hst_rollcalls (tenant_id, hostel_id, roll_date, session, taken_by) values (p_tenant_id, h.id, p_roll_date, p_session, p_actor_id) returning * into rc;
    exception when unique_violation then select * into rc from public.hst_rollcalls where tenant_id = p_tenant_id and hostel_id = h.id and roll_date = p_roll_date and session = p_session; end;
    insert into public.hst_rollcall_marks (tenant_id, rollcall_id, student_id, allocation_id, status)
      select p_tenant_id, rc.id, a.student_id, a.id,
             case when exists (select 1 from public.hst_leaves l where l.tenant_id = a.tenant_id and l.allocation_id = a.id and l.status in ('departed', 'overdue', 'missing') and (l.departed_at at time zone 'Asia/Kolkata')::date <= p_roll_date) then 'on_leave' else 'unmarked' end
        from public.hst_allocations a where a.tenant_id = p_tenant_id and a.hostel_id = h.id and a.status = 'checked_in' and (a.check_in_at at time zone 'Asia/Kolkata')::date <= p_roll_date
      on conflict (tenant_id, rollcall_id, student_id) do nothing;
    perform private.hst_event(p_tenant_id, p_actor_id, 'rollcall.opened', h.id, null, 'rollcall', rc.id, jsonb_build_object('session', p_session));
  end if;
  select count(*) into v_n from public.hst_rollcall_marks where tenant_id = p_tenant_id and rollcall_id = rc.id and status = 'unmarked';
  return to_jsonb(rc) - 'tenant_id' || jsonb_build_object('unmarked', v_n);
end $$;
