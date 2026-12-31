-- M38 business-time arithmetic kept whole minutes per open interval, so the seconds of a start time were lost at each closing time:
-- a due time that crossed one came out up to 59 s late, and a pause spanning days was counted short.
-- Both functions now carry the exact remainder. Signatures, grants, calendar rules and stored ticket timestamps are unchanged;
-- a due time is recomputed only when the existing SLA functions recompute it. hdk_cal_between still returns whole minutes,
-- rounded down once over the whole span.
-- Recovery: re-create both functions as written in 20261230000240.

create or replace function private.hdk_cal_add(p_tenant uuid, p_cal uuid, p_from timestamptz, p_min integer) returns timestamptz language plpgsql stable security definer set search_path = '' as $$
declare c public.hdk_calendars; d date; cur timestamptz := p_from; rem interval := make_interval(mins => p_min); ws timestamptz; we timestamptz; i integer := 0;
begin
  select * into c from public.hdk_calendars where tenant_id = p_tenant and id = p_cal;
  if p_cal is null or not found then return p_from + rem; end if;
  d := (cur at time zone c.timezone)::date;
  while rem > interval '0' and i < 800 loop
    i := i + 1;
    if extract(isodow from d)::int = any (c.work_days) and not exists (select 1 from public.hdk_holidays h where h.calendar_id = c.id and h.day = d) then
      ws := (d + make_interval(mins => c.start_min)) at time zone c.timezone; we := (d + make_interval(mins => c.end_min)) at time zone c.timezone;
      if cur < ws then cur := ws; end if;
      if cur < we then
        if rem <= we - cur then return cur + rem; end if;
        rem := rem - (we - cur);
      end if;
    end if;
    d := d + 1;
  end loop;
  return cur + rem;
end $$;

create or replace function private.hdk_cal_between(p_tenant uuid, p_cal uuid, p_a timestamptz, p_b timestamptz) returns integer language plpgsql stable security definer set search_path = '' as $$
declare c public.hdk_calendars; d date; last_d date; total interval := interval '0'; ws timestamptz; we timestamptz; lo timestamptz; hi timestamptz; i integer := 0;
begin
  if p_b <= p_a then return 0; end if;
  select * into c from public.hdk_calendars where tenant_id = p_tenant and id = p_cal;
  if p_cal is null or not found then return floor(extract(epoch from (p_b - p_a)) / 60)::int; end if;
  d := (p_a at time zone c.timezone)::date; last_d := (p_b at time zone c.timezone)::date;
  while d <= last_d and i < 800 loop
    i := i + 1;
    if extract(isodow from d)::int = any (c.work_days) and not exists (select 1 from public.hdk_holidays h where h.calendar_id = c.id and h.day = d) then
      ws := (d + make_interval(mins => c.start_min)) at time zone c.timezone; we := (d + make_interval(mins => c.end_min)) at time zone c.timezone;
      lo := greatest(p_a, ws); hi := least(p_b, we);
      if hi > lo then total := total + (hi - lo); end if;
    end if;
    d := d + 1;
  end loop;
  return floor(extract(epoch from total) / 60)::int;
end $$;

revoke all on function private.hdk_cal_add(uuid,uuid,timestamptz,integer) from public, anon, authenticated;
grant execute on function private.hdk_cal_add(uuid,uuid,timestamptz,integer) to service_role;
revoke all on function private.hdk_cal_between(uuid,uuid,timestamptz,timestamptz) from public, anon, authenticated;
grant execute on function private.hdk_cal_between(uuid,uuid,timestamptz,timestamptz) to service_role;
