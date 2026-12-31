-- Module 28 remediation (independent acceptance audit findings H1-H2, M1-M3, L1-L3).
-- Additive: replaces functions of 028001/028002 with CREATE OR REPLACE (same signatures) except trust_access_v1, whose result gains the grant id.
-- No table of another module is touched.

-- ---------------------------------------------------------------------------
-- A. Attribution by date (H2)
-- A placement is the half-open range [valid_from, valid_to). "Where was this student on day D" is the only question the
-- reports ask; a placement that starts after D does not exist yet, and one that has ended no longer counts.
-- ---------------------------------------------------------------------------
create index if not exists student_campus_placements_student_idx on public.student_campus_placements (tenant_id, student_id, valid_from);

create function private.mc_campus_on(p_tenant uuid, p_student uuid, p_day date) returns uuid
language sql stable security definer set search_path = '' as $$
  select p.campus_id from public.student_campus_placements p
   where p.tenant_id = p_tenant and p.student_id = p_student and p.valid_from <= p_day and (p.valid_to is null or p.valid_to > p_day)
   order by p.valid_from desc limit 1;
$$;
revoke all on function private.mc_campus_on(uuid, uuid, date) from public, anon, authenticated;
grant execute on function private.mc_campus_on(uuid, uuid, date) to service_role;

-- The campus an invoice belongs to: where the student was on the day it was raised; failing that the last campus before that day
-- (invoice raised after the student left), failing that the first campus the student ever had (invoice raised before the first
-- placement was recorded). Never the student's current campus.
create function private.mc_invoice_campus(p_tenant uuid, p_student uuid, p_day date) returns uuid
language sql stable security definer set search_path = '' as $$
  select coalesce(
    private.mc_campus_on(p_tenant, p_student, p_day),
    (select p.campus_id from public.student_campus_placements p where p.tenant_id = p_tenant and p.student_id = p_student and p.valid_from <= p_day order by p.valid_from desc limit 1),
    (select p.campus_id from public.student_campus_placements p where p.tenant_id = p_tenant and p.student_id = p_student order by p.valid_from asc limit 1));
$$;
revoke all on function private.mc_invoice_campus(uuid, uuid, date) from public, anon, authenticated;
grant execute on function private.mc_invoice_campus(uuid, uuid, date) to service_role;

-- Per open campus: students on the as-of day, attendance in the 30 days to the as-of day attributed to the campus the student was at
-- ON EACH DAY, invoices raised up to the as-of day attributed to the campus at the invoice date. A transfer moves nothing that already happened.
create or replace function private.campus_metrics(p_tenant uuid, p_now timestamptz)
returns table (campus_id uuid, code text, name text, status text, capacity integer, students bigint, att_days bigint, att_present bigint, billed_paise bigint, collected_paise bigint, outstanding_paise bigint, staff bigint)
language sql stable security definer set search_path = '' as $$
  with st as (
    select p.campus_id, count(*) as n from public.student_campus_placements p
      join public.students s on s.tenant_id = p.tenant_id and s.id = p.student_id and s.status = 'active'
     where p.tenant_id = p_tenant and p.valid_from <= p_now::date and (p.valid_to is null or p.valid_to > p_now::date) group by p.campus_id),
  att as (
    select p.campus_id, count(*) filter (where a.status::text <> 'leave') as total, count(*) filter (where a.status::text in ('present', 'late')) as present
      from public.attendance_daily a
      join public.student_campus_placements p on p.tenant_id = a.tenant_id and p.student_id = a.student_id and a.day >= p.valid_from and (p.valid_to is null or a.day < p.valid_to)
     where a.tenant_id = p_tenant and a.day > (p_now::date - 30) and a.day <= p_now::date group by p.campus_id),
  fee as (
    select x.cid as campus_id,
           coalesce(sum(x.gross_paise - x.sibling_discount_paise + x.late_fee_paise) filter (where x.status::text <> 'void'), 0)::bigint as billed,
           coalesce(sum(x.paid_paise) filter (where x.status::text <> 'void'), 0)::bigint as collected,
           coalesce(sum(x.balance_paise) filter (where x.status::text in ('open', 'partial')), 0)::bigint as outstanding
      from (select private.mc_invoice_campus(i.tenant_id, i.student_id, i.created_at::date) as cid, i.gross_paise, i.sibling_discount_paise, i.late_fee_paise, i.paid_paise, i.balance_paise, i.status
              from public.student_invoices i where i.tenant_id = p_tenant and i.created_at::date <= p_now::date) x
     where x.cid is not null group by x.cid),
  sf as (
    select s.ref_id as campus_id, count(distinct s.membership_id) as n from public.membership_scopes s
      join public.tenant_memberships m on m.id = s.membership_id and m.status = 'active'
     where s.tenant_id = p_tenant and s.kind = 'campus' and s.ref_id is not null group by s.ref_id)
  select c.id, c.code, c.name, c.status, c.student_capacity,
         coalesce(st.n, 0), coalesce(att.total, 0), coalesce(att.present, 0),
         coalesce(fee.billed, 0), coalesce(fee.collected, 0), coalesce(fee.outstanding, 0), coalesce(sf.n, 0)
    from public.campuses c
    left join st on st.campus_id = c.id left join att on att.campus_id = c.id left join fee on fee.campus_id = c.id left join sf on sf.campus_id = c.id
   where c.tenant_id = p_tenant and c.status <> 'closed';
$$;

-- What belongs to no campus (L3): active students with no placement on the as-of day, attendance on days with no placement,
-- invoices of students who have never been placed.
create function private.unplaced_metrics(p_tenant uuid, p_now timestamptz)
returns table (students bigint, att_days bigint, att_present bigint, billed_paise bigint, collected_paise bigint, outstanding_paise bigint)
language sql stable security definer set search_path = '' as $$
  select
    (select count(*) from public.students s where s.tenant_id = p_tenant and s.status = 'active'
        and not exists (select 1 from public.student_campus_placements p where p.tenant_id = s.tenant_id and p.student_id = s.id and p.valid_from <= p_now::date and (p.valid_to is null or p.valid_to > p_now::date)))::bigint,
    (select count(*) filter (where a.status::text <> 'leave') from public.attendance_daily a
      where a.tenant_id = p_tenant and a.day > (p_now::date - 30) and a.day <= p_now::date
        and not exists (select 1 from public.student_campus_placements p where p.tenant_id = a.tenant_id and p.student_id = a.student_id and a.day >= p.valid_from and (p.valid_to is null or a.day < p.valid_to)))::bigint,
    (select count(*) filter (where a.status::text in ('present', 'late')) from public.attendance_daily a
      where a.tenant_id = p_tenant and a.day > (p_now::date - 30) and a.day <= p_now::date
        and not exists (select 1 from public.student_campus_placements p where p.tenant_id = a.tenant_id and p.student_id = a.student_id and a.day >= p.valid_from and (p.valid_to is null or a.day < p.valid_to)))::bigint,
    coalesce((select sum(i.gross_paise - i.sibling_discount_paise + i.late_fee_paise) filter (where i.status::text <> 'void') from public.student_invoices i
               where i.tenant_id = p_tenant and i.created_at::date <= p_now::date and private.mc_invoice_campus(i.tenant_id, i.student_id, i.created_at::date) is null), 0)::bigint,
    coalesce((select sum(i.paid_paise) filter (where i.status::text <> 'void') from public.student_invoices i
               where i.tenant_id = p_tenant and i.created_at::date <= p_now::date and private.mc_invoice_campus(i.tenant_id, i.student_id, i.created_at::date) is null), 0)::bigint,
    coalesce((select sum(i.balance_paise) filter (where i.status::text in ('open', 'partial')) from public.student_invoices i
               where i.tenant_id = p_tenant and i.created_at::date <= p_now::date and private.mc_invoice_campus(i.tenant_id, i.student_id, i.created_at::date) is null), 0)::bigint;
$$;
revoke all on function private.unplaced_metrics(uuid, timestamptz) from public, anon, authenticated;
grant execute on function private.unplaced_metrics(uuid, timestamptz) to service_role;

-- Roll-up over the chosen campuses (null = every open campus AND the unplaced remainder, so the school total is the true total).
-- Seat utilisation and students-per-staff use PLACED students only (they are per-campus ratios).
create or replace function private.school_rollup(p_tenant uuid, p_campus_ids uuid[], p_now timestamptz) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r record; v_cap bigint; us bigint := 0; uad bigint := 0; uap bigint := 0; ub bigint := 0; uc bigint := 0; uo bigint := 0;
begin
  select coalesce(sum(students), 0)::bigint as students, case when bool_or(capacity is null) then 0 else coalesce(sum(capacity), 0) end::bigint as capacity,
         coalesce(sum(att_days), 0)::bigint as att_days, coalesce(sum(att_present), 0)::bigint as att_present, coalesce(sum(billed_paise), 0)::bigint as billed,
         coalesce(sum(collected_paise), 0)::bigint as collected, coalesce(sum(outstanding_paise), 0)::bigint as outstanding, coalesce(sum(staff), 0)::bigint as staff
    into r from private.campus_metrics(p_tenant, p_now) m where m.status in ('active', 'suspended') and (p_campus_ids is null or m.campus_id = any (p_campus_ids));
  if p_campus_ids is null then
    select u.students, u.att_days, u.att_present, u.billed_paise, u.collected_paise, u.outstanding_paise into us, uad, uap, ub, uc, uo from private.unplaced_metrics(p_tenant, p_now) u;
  end if;
  v_cap := r.capacity;
  return private.metric_json(r.students + us, v_cap, r.att_days + uad, r.att_present + uap, r.billed + ub, r.collected + uc, r.outstanding + uo, r.staff)
    || jsonb_build_object('unplaced_students', us,
         'seat_utilization_pct', case when v_cap > 0 then round(r.students * 100.0 / v_cap, 1) end,
         'students_per_staff', case when r.staff > 0 then round(r.students * 1.0 / r.staff, 1) end);
end $$;

-- ---------------------------------------------------------------------------
-- B. Small-group privacy (M1, M2)
-- ---------------------------------------------------------------------------
-- Band a benchmark value so that a median is never one school's (or campus's) exact figure.
create function private.mc_band(p_metric text, p_value numeric) returns numeric language sql immutable set search_path = '' as $$
  select case when p_value is null then null when p_metric = 'students_per_staff' then round(p_value) else round(p_value / 5) * 5 end;
$$;
revoke all on function private.mc_band(text, numeric) from public, anon, authenticated;
grant execute on function private.mc_band(text, numeric) to service_role;

-- Campus rows of a trust report with COMPLEMENTARY suppression. Cells (campuses, plus the unplaced remainder when every campus is
-- in scope) smaller than the minimum are folded together with the next-smallest cells until the folded group itself reaches the
-- minimum; only the group's size is reported. So school total minus the visible cells is always a group of at least p_min students,
-- never a single small campus, and no cell below the minimum can be recovered by subtraction.
create function private.mc_group_cells(p_tenant uuid, p_campus_ids uuid[], p_now timestamptz, p_min integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_cells jsonb[] := '{}'; v_stu bigint[] := '{}'; v_ord integer[]; c record; u record; n integer; k integer := 0; v_sum bigint := 0; i integer; v_out jsonb := '[]'::jsonb;
begin
  for c in select * from private.campus_metrics(p_tenant, p_now) m where m.status in ('active', 'suspended') and (p_campus_ids is null or m.campus_id = any (p_campus_ids)) order by m.code loop
    v_cells := array_append(v_cells, jsonb_build_object('campus_id', c.campus_id, 'code', c.code, 'name', c.name, 'suppressed', false)
                       || private.metric_json(c.students, c.capacity, c.att_days, c.att_present, c.billed_paise, c.collected_paise, c.outstanding_paise, c.staff));
    v_stu := v_stu || c.students;
  end loop;
  if p_campus_ids is null then
    select * into u from private.unplaced_metrics(p_tenant, p_now);
    if u.students > 0 or u.billed_paise > 0 or u.att_days > 0 then
      v_cells := array_append(v_cells, jsonb_build_object('campus_id', null, 'code', '(unplaced)', 'name', 'Students without a campus', 'suppressed', false)
                         || private.metric_json(u.students, null, u.att_days, u.att_present, u.billed_paise, u.collected_paise, u.outstanding_paise, 0));
      v_stu := v_stu || u.students;
    end if;
  end if;
  n := coalesce(cardinality(v_stu), 0);
  if n = 0 then return v_out; end if;
  select array_agg(x.ord order by x.s, x.ord) into v_ord from (select g as ord, v_stu[g] as s from generate_series(1, n) g) x;
  -- number of leading (smallest) cells below the minimum
  while k < n and v_stu[v_ord[k + 1]] < p_min loop v_sum := v_sum + v_stu[v_ord[k + 1]]; k := k + 1; end loop;
  if k > 0 then
    while v_sum < p_min and k < n loop v_sum := v_sum + v_stu[v_ord[k + 1]]; k := k + 1; end loop;
  end if;
  for i in 1..n loop
    if k = 0 or not (i = any (v_ord[1:k])) then v_out := v_out || jsonb_build_array(v_cells[i]); end if;
  end loop;
  if k > 0 then v_out := v_out || jsonb_build_array(jsonb_build_object('suppressed', true, 'reason', 'below_minimum_group_size', 'campuses_in_group', k)); end if;
  return v_out;
end $$;
revoke all on function private.mc_group_cells(uuid, uuid[], timestamptz, integer) from public, anon, authenticated;
grant execute on function private.mc_group_cells(uuid, uuid[], timestamptz, integer) to service_role;

-- Two grants of one trust for one school must not differ by a group smaller than the minimum (otherwise two members comparing their
-- reports recover that group by subtraction). Differences are measured in students on the as-of day; the unplaced remainder counts
-- as a part that only an all-campus grant includes.
create function private.mc_grants_overlap_safe(p_tenant uuid, p_trust uuid, p_grant uuid, p_campus_ids uuid[], p_min integer, p_now timestamptz) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v_all uuid[]; a uuid[]; b uuid[]; r record; v_diff uuid[]; v_n bigint; v_unp bigint;
begin
  select coalesce(array_agg(id), '{}') into v_all from public.campuses where tenant_id = p_tenant and status in ('active', 'suspended');
  a := coalesce(p_campus_ids, v_all);
  for r in select g.campus_ids from public.trust_access_grants g join public.trust_memberships m on m.id = g.trust_membership_id and m.status = 'active'
            where g.tenant_id = p_tenant and g.trust_id = p_trust and g.id <> p_grant and g.status = 'active' and g.expires_at > p_now loop
    b := coalesce(r.campus_ids, v_all);
    select coalesce(array_agg(d.x), '{}') into v_diff from (
      (select x from unnest(a) x except select y from unnest(b) y) union all (select y from unnest(b) y except select x from unnest(a) x)) d(x);
    v_n := 0;
    if cardinality(v_diff) > 0 then
      select count(*) into v_n from public.student_campus_placements p join public.students s on s.tenant_id = p.tenant_id and s.id = p.student_id and s.status = 'active'
       where p.tenant_id = p_tenant and p.campus_id = any (v_diff) and p.valid_from <= p_now::date and (p.valid_to is null or p.valid_to > p_now::date);
    end if;
    if (p_campus_ids is null) <> (r.campus_ids is null) then
      select u.students into v_unp from private.unplaced_metrics(p_tenant, p_now) u; v_n := v_n + coalesce(v_unp, 0);
      if cardinality(v_diff) = 0 and coalesce(v_unp, 0) = 0 then continue; end if;
    elsif cardinality(v_diff) = 0 then continue;
    end if;
    if v_n < p_min then return false; end if;
  end loop;
  return true;
end $$;
revoke all on function private.mc_grants_overlap_safe(uuid, uuid, uuid, uuid[], integer, timestamptz) from public, anon, authenticated;
grant execute on function private.mc_grants_overlap_safe(uuid, uuid, uuid, uuid[], integer, timestamptz) to service_role;


-- ---------------------------------------------------------------------------
-- C. Trust access: the grant id travels with the access, and every use of a grant is written to the SCHOOL's audit trail (M3)
-- ---------------------------------------------------------------------------
drop function public.trust_access_v1(uuid, uuid, timestamptz);
create function public.trust_access_v1(p_user uuid, p_trust uuid, p_now timestamptz default now())
returns table (tenant_id uuid, level text, campus_ids uuid[], grant_id uuid) language sql stable security definer set search_path = '' as $$
  select g.tenant_id, g.level, g.campus_ids, g.id
    from public.trust_access_grants g
    join public.trust_memberships m on m.id = g.trust_membership_id and m.trust_id = g.trust_id and m.status = 'active' and m.user_id = p_user
    join public.trusts t on t.id = g.trust_id and t.status = 'active'
    join public.trust_schools l on l.tenant_id = g.tenant_id and l.trust_id = g.trust_id and l.status = 'active'
    join public.tenants tn on tn.id = g.tenant_id and tn.status <> 'suspended'
   where g.trust_id = p_trust and g.status = 'active' and g.expires_at > p_now;
$$;
revoke all on function public.trust_access_v1(uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.trust_access_v1(uuid, uuid, timestamptz) to service_role;

-- Writes one school-visible event per school read. The details hold the grant, its level and campus scope, the report kind and whether
-- the school's row was withheld. No student, guardian or staff identifier and no figure is ever put in the audit trail.
create function private.mc_audit_trust_read(p_trust uuid, p_tenant uuid, p_user uuid, p_grant uuid, p_report text, p_level text, p_campus_ids uuid[], p_withheld boolean, p_now timestamptz) returns void
language sql security definer set search_path = '' as $$
  select private.mc_audit(p_trust, p_tenant, p_user, 'trust.school_data_read', 'trust_access_grant', p_grant::text,
    jsonb_build_object('report', p_report, 'level', p_level, 'campus_scope', coalesce(to_jsonb(p_campus_ids), '"all"'::jsonb), 'withheld', p_withheld, 'as_of', p_now));
$$;
revoke all on function private.mc_audit_trust_read(uuid, uuid, uuid, uuid, text, text, uuid[], boolean, timestamptz) from public, anon, authenticated;
grant execute on function private.mc_audit_trust_read(uuid, uuid, uuid, uuid, text, text, uuid[], boolean, timestamptz) to service_role;

-- A member's most recent grant per school that no longer works (revoked, expired, link ended, school suspended) is recorded for that school,
-- once per day and reason, whenever the member asks for a report. A caller who is not a member of the trust leaves no school-visible trace:
-- no school is involved, and the refusal is returned as 42501.
create function private.mc_audit_trust_denied(p_trust uuid, p_user uuid, p_now timestamptz) returns void
language sql security definer set search_path = '' as $$
  insert into public.multicampus_audit_events (trust_id, tenant_id, actor_user_id, action, resource_type, resource_id, details)
  select p_trust, d.tenant_id, p_user, 'trust.access_denied', 'trust_access_grant', d.id::text,
         jsonb_build_object('reason', d.reason, 'level', d.level, 'campus_scope', coalesce(to_jsonb(d.campus_ids), '"all"'::jsonb), 'as_of', p_now, 'day', p_now::date)
    from (select distinct on (g.tenant_id) g.id, g.tenant_id, g.level, g.campus_ids,
                 case when g.status = 'revoked' then 'revoked'
                      when g.expires_at <= p_now then 'expired'
                      when not exists (select 1 from public.trust_schools l where l.tenant_id = g.tenant_id and l.trust_id = g.trust_id and l.status = 'active') then 'school_link_ended'
                      when exists (select 1 from public.tenants tn where tn.id = g.tenant_id and tn.status = 'suspended') then 'school_suspended' end as reason
            from public.trust_access_grants g
            join public.trust_memberships m on m.id = g.trust_membership_id and m.user_id = p_user and m.trust_id = p_trust and m.status = 'active'
           where g.trust_id = p_trust order by g.tenant_id, g.created_at desc, (g.status = 'active') desc, g.id) d
   where d.reason is not null
     and not exists (select 1 from public.multicampus_audit_events e where e.tenant_id = d.tenant_id and e.action = 'trust.access_denied' and e.resource_id = d.id::text
                        and e.actor_user_id = p_user and e.details->>'reason' = d.reason and e.details->>'day' = p_now::date::text);
$$;
revoke all on function private.mc_audit_trust_denied(uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function private.mc_audit_trust_denied(uuid, uuid, timestamptz) to service_role;

create or replace function public.trust_report_v1(p_user uuid, p_trust uuid, p_now timestamptz default now()) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_t public.trusts; g record; v_rows jsonb := '[]'::jsonb; v_row jsonb; v_cells jsonb; v_sup integer := 0; v_students bigint := 0; v_billed bigint := 0; v_coll bigint := 0; v_out bigint := 0; v_cap bigint := 0;
  v_name text; v_roll jsonb; v_reason text;
begin
  if private.trust_role(p_trust, p_user) is null then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into v_t from public.trusts where id = p_trust;
  for g in select * from public.trust_access_v1(p_user, p_trust, p_now) loop
    select tn.name into v_name from public.tenants tn where tn.id = g.tenant_id;
    v_roll := private.school_rollup(g.tenant_id, g.campus_ids, p_now) - 'unplaced_students';
    v_reason := null; v_cells := '[]'::jsonb;
    if (v_roll->>'students')::bigint < v_t.min_cell_size then v_reason := 'below_minimum_group_size';
    elsif not private.mc_grants_overlap_safe(g.tenant_id, p_trust, g.grant_id, g.campus_ids, v_t.min_cell_size, p_now) then v_reason := 'overlapping_grants_below_minimum_group_size';
    end if;
    if v_reason is null and g.level = 'campus_summary' then v_cells := private.mc_group_cells(g.tenant_id, g.campus_ids, p_now, v_t.min_cell_size); end if;
    if v_reason is not null then
      v_sup := v_sup + 1;
      v_row := jsonb_build_object('tenant_id', g.tenant_id, 'school', v_name, 'level', g.level, 'suppressed', true, 'reason', v_reason, 'campuses', '[]'::jsonb);
    else
      v_students := v_students + (v_roll->>'students')::bigint; v_cap := v_cap + (v_roll->>'capacity')::bigint;
      v_billed := v_billed + (v_roll->>'billed_paise')::bigint; v_coll := v_coll + (v_roll->>'collected_paise')::bigint; v_out := v_out + (v_roll->>'outstanding_paise')::bigint;
      v_row := jsonb_build_object('tenant_id', g.tenant_id, 'school', v_name, 'level', g.level, 'suppressed', false, 'campuses', v_cells) || v_roll;
    end if;
    v_rows := v_rows || jsonb_build_array(v_row);
    perform private.mc_audit_trust_read(p_trust, g.tenant_id, p_user, g.grant_id, 'trust_report', g.level, g.campus_ids, v_reason is not null, p_now);
  end loop;
  perform private.mc_audit_trust_denied(p_trust, p_user, p_now);
  perform private.mc_audit(p_trust, null, p_user, 'trust.report_read', 'trust', p_trust::text, jsonb_build_object('schools', jsonb_array_length(v_rows), 'suppressed', v_sup));
  return jsonb_build_object('as_of', p_now, 'min_group_size', v_t.min_cell_size, 'schools', v_rows, 'suppressed_schools', v_sup,
    'totals', jsonb_build_object('students', v_students, 'capacity', v_cap, 'billed_paise', v_billed, 'collected_paise', v_coll, 'outstanding_paise', v_out,
      'collection_rate_pct', case when v_billed > 0 then round(v_coll * 100.0 / v_billed, 1) end, 'note', 'Totals exclude suppressed schools.'));
end $$;

create or replace function public.trust_benchmark_v1(p_user uuid, p_trust uuid, p_metric text, p_now timestamptz default now()) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_t public.trusts; g record; v_rows jsonb := '[]'::jsonb; v_roll jsonb; v_med numeric; v_ok boolean;
begin
  if p_metric not in ('seat_utilization_pct', 'attendance_rate_pct', 'collection_rate_pct', 'students_per_staff') then raise exception 'unknown_metric' using errcode = '22023'; end if;
  if private.trust_role(p_trust, p_user) is null then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into v_t from public.trusts where id = p_trust;
  for g in select * from public.trust_access_v1(p_user, p_trust, p_now) loop
    v_roll := private.school_rollup(g.tenant_id, g.campus_ids, p_now);
    v_ok := (v_roll->>'students')::bigint >= v_t.min_cell_size and private.mc_grants_overlap_safe(g.tenant_id, p_trust, g.grant_id, g.campus_ids, v_t.min_cell_size, p_now);
    if v_ok and v_roll->>p_metric is not null then
      v_rows := v_rows || jsonb_build_array(jsonb_build_object('tenant_id', g.tenant_id, 'value', (v_roll->>p_metric)::numeric));
    end if;
    perform private.mc_audit_trust_read(p_trust, g.tenant_id, p_user, g.grant_id, 'trust_benchmark:' || p_metric, g.level, g.campus_ids, not v_ok, p_now);
  end loop;
  select percentile_cont(0.5) within group (order by (e->>'value')::numeric) into v_med from jsonb_array_elements(v_rows) e;
  perform private.mc_audit_trust_denied(p_trust, p_user, p_now);
  perform private.mc_audit(p_trust, null, p_user, 'trust.benchmark_read', 'trust', p_trust::text, jsonb_build_object('metric', p_metric));
  return jsonb_build_object('metric', p_metric, 'schools', v_rows, 'median', v_med, 'count', jsonb_array_length(v_rows));
end $$;

-- ---------------------------------------------------------------------------
-- D. Peer benchmarking needs every school's own opt-in, and shows a banded median (M2)
-- ---------------------------------------------------------------------------
alter table public.tenant_campus_settings add column if not exists benchmark_opt_in boolean not null default false;

create function public.campus_benchmark_optin_set_v1(p_tenant uuid, p_actor uuid, p_enabled boolean, p_now timestamptz default now()) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.mc_can_admin(p_tenant, p_actor, null) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_enabled is null then raise exception 'invalid_request_payload' using errcode = '22023'; end if;
  insert into public.tenant_campus_settings (tenant_id, benchmark_opt_in, updated_by, updated_at) values (p_tenant, p_enabled, p_actor, p_now)
  on conflict (tenant_id) do update set benchmark_opt_in = excluded.benchmark_opt_in, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  perform private.mc_audit(null, p_tenant, p_actor, case when p_enabled then 'school.benchmark_opt_in' else 'school.benchmark_opt_out' end, 'tenant', p_tenant::text, '{}'::jsonb);
end $$;
revoke all on function public.campus_benchmark_optin_set_v1(uuid, uuid, boolean, timestamptz) from public, anon, authenticated;
grant execute on function public.campus_benchmark_optin_set_v1(uuid, uuid, boolean, timestamptz) to service_role;

create or replace function public.school_benchmark_v1(p_tenant uuid, p_actor uuid, p_metric text, p_now timestamptz default now()) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_l public.trust_schools; v_t public.trusts; o record; v_vals numeric[] := '{}'; v_own jsonb; v_roll jsonb; v_n integer;
begin
  if p_metric not in ('seat_utilization_pct', 'attendance_rate_pct', 'collection_rate_pct', 'students_per_staff') then raise exception 'unknown_metric' using errcode = '22023'; end if;
  if not private.mc_can_admin(p_tenant, p_actor, null) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into v_l from public.trust_schools where tenant_id = p_tenant and status = 'active';
  if not found then raise exception 'school_not_linked_to_a_trust' using errcode = 'P0409'; end if;
  select * into v_t from public.trusts where id = v_l.trust_id and status = 'active';
  if not found or not v_t.peer_benchmark_visible then raise exception 'peer_benchmarking_not_enabled' using errcode = 'P0409'; end if;
  if not coalesce((select s.benchmark_opt_in from public.tenant_campus_settings s where s.tenant_id = p_tenant), false) then raise exception 'school_has_not_opted_in' using errcode = 'P0409'; end if;
  v_own := private.school_rollup(p_tenant, null, p_now);
  for o in select l.tenant_id from public.trust_schools l
             join public.tenants tn on tn.id = l.tenant_id and tn.status <> 'suspended'
             join public.tenant_campus_settings s on s.tenant_id = l.tenant_id and s.benchmark_opt_in
            where l.trust_id = v_l.trust_id and l.status = 'active' and l.tenant_id <> p_tenant loop
    v_roll := private.school_rollup(o.tenant_id, null, p_now);
    if (v_roll->>'students')::bigint >= v_t.min_cell_size and v_roll->>p_metric is not null then v_vals := v_vals || (v_roll->>p_metric)::numeric; end if;
  end loop;
  v_n := cardinality(v_vals);
  perform private.mc_audit(v_l.trust_id, p_tenant, p_actor, 'school.benchmark_read', 'tenant', p_tenant::text, jsonb_build_object('metric', p_metric, 'peers', v_n));
  if v_n < 5 then return jsonb_build_object('metric', p_metric, 'own', v_own->p_metric, 'peers_considered', v_n, 'suppressed', true, 'reason', 'fewer_than_five_opted_in_peer_schools'); end if;
  return jsonb_build_object('metric', p_metric, 'own', v_own->p_metric, 'peers_considered', v_n, 'suppressed', false, 'banded', true,
    'peer_median', private.mc_band(p_metric, (select percentile_cont(0.5) within group (order by x) from unnest(v_vals) x)::numeric));
end $$;

-- ---------------------------------------------------------------------------
-- E. Trust proposals: one neutral refusal, lapsing proposals, a cap (L1)
-- ---------------------------------------------------------------------------
create or replace function public.trust_school_propose_v1(p_trust uuid, p_actor uuid, p_tenant uuid, p_now timestamptz default now()) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_n integer;
begin
  if coalesce(private.trust_role(p_trust, p_actor), '') not in ('trust_owner', 'trust_admin') then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.trust_schools set status = 'rejected', decided_at = p_now where tenant_id = p_tenant and status = 'proposed' and proposed_at < p_now - interval '14 days';
  select count(*) into v_n from public.trust_schools where trust_id = p_trust and status = 'proposed';
  if v_n >= 25 then raise exception 'too_many_pending_proposals' using errcode = 'P0409'; end if;
  -- One answer for "no such school", "suspended", "already linked" and "someone else is already proposing": the caller learns nothing about other schools.
  if not exists (select 1 from public.tenants where id = p_tenant and status <> 'suspended') or exists (select 1 from public.trust_schools where tenant_id = p_tenant and status in ('proposed', 'active')) then
    raise exception 'school_unavailable' using errcode = 'P0409';
  end if;
  begin
    insert into public.trust_schools (tenant_id, trust_id, proposed_by, proposed_at) values (p_tenant, p_trust, p_actor, p_now) returning id into v_id;
  exception when unique_violation then raise exception 'school_unavailable' using errcode = 'P0409';
  end;
  perform private.mc_audit(p_trust, p_tenant, p_actor, 'trust.school_proposed', 'trust_school', v_id::text, '{}'::jsonb);
  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- F. Alias and campus code can never collide; re-pointing an alias records where it pointed before (L2)
-- ---------------------------------------------------------------------------
create or replace function public.campus_alias_set_v1(p_tenant uuid, p_actor uuid, p_alias text, p_campus uuid) returns void language plpgsql security definer set search_path = '' as $$
declare v_a text := lower(btrim(coalesce(p_alias, ''))); v_prev uuid;
begin
  if not private.mc_can_admin(p_tenant, p_actor, null) then raise exception 'forbidden' using errcode = '42501'; end if;
  if v_a = '' then raise exception 'empty_alias_is_the_primary_campus' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('mc-campus:' || p_tenant::text, 28));
  if not exists (select 1 from public.campuses where id = p_campus and tenant_id = p_tenant and status <> 'closed') then raise exception 'campus_not_found' using errcode = 'P0404'; end if;
  if exists (select 1 from public.campuses where tenant_id = p_tenant and code = v_a) then raise exception 'alias_collides_with_campus_code' using errcode = '23505'; end if;
  select a.campus_id into v_prev from public.campus_code_aliases a where a.tenant_id = p_tenant and a.alias = v_a;
  insert into public.campus_code_aliases (tenant_id, alias, campus_id, created_by) values (p_tenant, v_a, p_campus, p_actor)
  on conflict (tenant_id, alias) do update set campus_id = excluded.campus_id, created_by = excluded.created_by;
  perform private.mc_audit(null, p_tenant, p_actor, 'campus.alias_set', 'campus', p_campus::text, jsonb_build_object('alias', v_a, 'previous_campus_id', v_prev));
end $$;

-- ---------------------------------------------------------------------------
-- G. School-side reading
-- ---------------------------------------------------------------------------
create or replace function public.campus_report_v1(p_tenant uuid, p_user uuid, p_now timestamptz default now()) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb := private.campus_scope_state(p_tenant, p_user); v_ids uuid[]; v_rows jsonb; v_unplaced jsonb;
begin
  if v->>'role' is null or v->>'role' not in ('super_admin', 'principal', 'admin_staff', 'accountant', 'trustee') or v->>'mode' not in ('school_wide', 'scoped') then raise exception 'forbidden' using errcode = '42501'; end if;
  if v->>'mode' = 'scoped' then select coalesce(array_agg(x::uuid), '{}') into v_ids from jsonb_array_elements_text(v->'campus_ids') x; end if;
  select coalesce(jsonb_agg(jsonb_build_object('campus_id', m.campus_id, 'code', m.code, 'name', m.name, 'status', m.status) || private.metric_json(m.students, m.capacity, m.att_days, m.att_present, m.billed_paise, m.collected_paise, m.outstanding_paise, m.staff) order by m.code), '[]'::jsonb)
    into v_rows from private.campus_metrics(p_tenant, p_now) m where v_ids is null or m.campus_id = any (v_ids);
  if v->>'mode' = 'school_wide' then select to_jsonb(u) into v_unplaced from private.unplaced_metrics(p_tenant, p_now) u; end if;
  return jsonb_build_object('as_of', p_now, 'mode', v->>'mode', 'campuses', v_rows, 'unplaced_students', (v_unplaced->>'students')::bigint, 'unplaced', v_unplaced,
                            'totals', private.school_rollup(p_tenant, v_ids, p_now));
end $$;

create function public.trust_access_audit_list_v1(p_tenant uuid, p_actor uuid, p_limit integer default 100) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.mc_can_admin(p_tenant, p_actor, null) then raise exception 'forbidden' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'action', e.action, 'trust_id', e.trust_id, 'trust_name', t.name, 'accessed_by_user_id', e.actor_user_id, 'grant_id', e.resource_id,
            'level', e.details->>'level', 'campus_scope', e.details->'campus_scope', 'report', e.details->>'report', 'withheld', e.details->'withheld', 'reason', e.details->>'reason', 'created_at', e.created_at) order by e.id desc), '[]'::jsonb)
            from (select * from public.multicampus_audit_events where tenant_id = p_tenant and action in ('trust.school_data_read', 'trust.access_denied') order by id desc limit least(greatest(coalesce(p_limit, 100), 1), 500)) e
            left join public.trusts t on t.id = e.trust_id);
end $$;
revoke all on function public.trust_access_audit_list_v1(uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.trust_access_audit_list_v1(uuid, uuid, integer) to service_role;


-- campus code / alias collision (L2), close check that also counts a student still leaving or arriving (H2)

create or replace function public.campus_create_v1(p_tenant uuid, p_actor uuid, p_code text, p_name text, p_attrs jsonb default '{}'::jsonb,
                                        p_make_primary boolean default false, p_now timestamptz default now())
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_first boolean; v_code text := lower(btrim(coalesce(p_code, '')));
begin
  if not private.mc_can_admin(p_tenant, p_actor, null) then raise exception 'forbidden' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('mc-campus:' || p_tenant::text, 28));
  if v_code !~ '^[a-z0-9][a-z0-9_-]{1,29}$' then raise exception 'invalid_campus_code' using errcode = '22023'; end if;
  if exists (select 1 from public.campus_code_aliases where tenant_id = p_tenant and alias = v_code) then raise exception 'campus_code_collides_with_alias' using errcode = '23505'; end if;
  v_first := not exists (select 1 from public.campuses where tenant_id = p_tenant and status <> 'closed');
  insert into public.campuses (tenant_id, code, name, status, address_line, city, state, pincode, timezone, student_capacity, created_by, created_at, updated_at)
  values (p_tenant, v_code, btrim(coalesce(p_name, '')), 'draft', p_attrs->>'address_line', p_attrs->>'city', p_attrs->>'state', p_attrs->>'pincode',
          coalesce(p_attrs->>'timezone', 'Asia/Kolkata'), nullif(p_attrs->>'student_capacity', '')::integer, p_actor, p_now, p_now)
  returning id into v_id;
  if v_first or p_make_primary then perform private.mc_make_primary(p_tenant, v_id); end if;
  perform private.mc_audit(null, p_tenant, p_actor, 'campus.created', 'campus', v_id::text, jsonb_build_object('code', v_code, 'primary', v_first or p_make_primary));
  perform public.emit_domain_event(p_tenant, 'campus.created', jsonb_build_object('campus_id', v_id, 'code', v_code, 'contract', '1.0.0'), 'campus:created:' || v_id::text);
  return v_id;
end $$;


create or replace function public.campus_request_decide_v1(p_tenant uuid, p_actor uuid, p_request uuid, p_approve boolean, p_note text default null, p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_r public.campus_change_requests; v_p jsonb; v_mem record; v_cur record; v_c public.campuses; v_n integer; v_eff date; v_from uuid; v_to uuid;
begin
  if not private.mc_can_admin(p_tenant, p_actor, null) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into v_r from public.campus_change_requests where id = p_request and tenant_id = p_tenant for update;
  if not found then raise exception 'request_not_found' using errcode = 'P0404'; end if;
  if v_r.status <> 'pending' then raise exception 'request_not_pending' using errcode = 'P0409'; end if;
  if v_r.requested_by = p_actor then raise exception 'four_eyes_required' using errcode = '42501'; end if;
  if not p_approve then
    update public.campus_change_requests set status = 'rejected', decided_by = p_actor, decided_at = p_now, decision_note = p_note where id = p_request;
    perform private.mc_audit(null, p_tenant, p_actor, 'campus.request_rejected', 'campus_change_request', p_request::text, jsonb_build_object('kind', v_r.kind, 'note', p_note));
    return jsonb_build_object('status', 'rejected');
  end if;
  if p_now > v_r.expires_at then raise exception 'request_expired' using errcode = 'P0410'; end if;
  v_p := v_r.payload;
  perform pg_advisory_xact_lock(hashtextextended('mc-campus:' || p_tenant::text, 28));
  if v_r.kind = 'staff_reassign' then
    v_from := (v_p->>'from_campus_id')::uuid; v_to := (v_p->>'to_campus_id')::uuid;
    select m.id, m.status::text as status, m.role::text as role into v_mem from public.tenant_memberships m where m.id = (v_p->>'membership_id')::uuid and m.tenant_id = p_tenant for update;
    if not found or v_mem.status <> 'active' then raise exception 'membership_not_active' using errcode = 'P0409'; end if;
    if not private.mc_campus_open_locked(p_tenant, v_to, true) then raise exception 'campus_not_active' using errcode = 'P0409'; end if;
    delete from public.membership_scopes where membership_id = v_mem.id and kind = 'campus' and ref_id = v_from returning designation into v_cur;
    get diagnostics v_n = row_count;
    if v_n = 0 then raise exception 'staff_not_scoped_to_source_campus' using errcode = 'P0409'; end if;
    insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id, designation, created_by) values (p_tenant, v_mem.id, 'campus', v_to, v_cur.designation, p_actor)
    on conflict (membership_id, kind, (coalesce(ref_id::text, ref_label))) do nothing;
    perform public.emit_domain_event(p_tenant, 'campus.staff_reassigned', jsonb_build_object('membership_id', v_mem.id, 'from_campus_id', v_from, 'to_campus_id', v_to, 'contract', '1.0.0'), 'campus:staff:' || p_request::text);
  elsif v_r.kind = 'student_transfer' then
    v_to := (v_p->>'to_campus_id')::uuid; v_eff := coalesce((v_p->>'effective_on')::date, p_now::date);
    select * into v_cur from public.student_campus_placements where tenant_id = p_tenant and student_id = (v_p->>'student_id')::uuid and valid_to is null for update;
    if not found then raise exception 'student_not_placed' using errcode = 'P0409'; end if;
    if not private.mc_campus_open_locked(p_tenant, v_to, true) then raise exception 'campus_not_active' using errcode = 'P0409'; end if;
    if v_eff < v_cur.valid_from then raise exception 'effective_date_before_current_placement' using errcode = '22023'; end if;
    update public.student_campus_placements set valid_to = v_eff where id = v_cur.id;
    insert into public.student_campus_placements (tenant_id, student_id, campus_id, valid_from, created_by) values (p_tenant, v_cur.student_id, v_to, v_eff, p_actor);
    perform public.emit_domain_event(p_tenant, 'campus.student_transferred', jsonb_build_object('student_id', v_cur.student_id, 'from_campus_id', v_cur.campus_id, 'to_campus_id', v_to, 'effective_on', v_eff, 'contract', '1.0.0'), 'campus:student:' || p_request::text);
  elsif v_r.kind = 'campus_close' then
    select * into v_c from public.campuses where id = (v_p->>'campus_id')::uuid and tenant_id = p_tenant for update;
    if not found then raise exception 'campus_not_found' using errcode = 'P0404'; end if;
    if v_c.is_primary then raise exception 'primary_campus_cannot_be_closed' using errcode = 'P0409'; end if;
    if v_c.status = 'closed' then raise exception 'campus_closed' using errcode = 'P0409'; end if;
    if exists (select 1 from public.student_campus_placements where tenant_id = p_tenant and campus_id = v_c.id and (valid_to is null or valid_to > p_now::date)) then raise exception 'campus_still_has_students' using errcode = 'P0409'; end if;
    if exists (select 1 from public.membership_scopes where tenant_id = p_tenant and kind = 'campus' and ref_id = v_c.id) then raise exception 'campus_still_has_staff' using errcode = 'P0409'; end if;
    update public.campuses set status = 'closed', closed_on = p_now::date, updated_at = p_now where id = v_c.id;
    perform public.emit_domain_event(p_tenant, 'campus.status_changed', jsonb_build_object('campus_id', v_c.id, 'from', v_c.status, 'to', 'closed', 'contract', '1.0.0'), 'campus:closed:' || v_c.id::text);
  elsif v_r.kind = 'strict_scope' then
    if (v_p->>'enabled')::boolean and not exists (
         select 1 from public.tenant_memberships m join public.membership_scopes s on s.membership_id = m.id and s.kind = 'campus' and s.ref_id is null and s.ref_label = '*'
          where m.tenant_id = p_tenant and m.status = 'active' and m.role in ('principal', 'super_admin')) then
      raise exception 'strict_scope_would_lock_everyone_out' using errcode = 'P0409';
    end if;
    insert into public.tenant_campus_settings (tenant_id, strict_scope, updated_by, updated_at) values (p_tenant, (v_p->>'enabled')::boolean, p_actor, p_now)
    on conflict (tenant_id) do update set strict_scope = excluded.strict_scope, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  end if;
  update public.campus_change_requests set status = 'applied', decided_by = p_actor, decided_at = p_now, decision_note = p_note where id = p_request;
  perform private.mc_audit(null, p_tenant, p_actor, 'campus.request_applied', 'campus_change_request', p_request::text, jsonb_build_object('kind', v_r.kind, 'requested_by', v_r.requested_by, 'payload', v_p));
  return jsonb_build_object('status', 'applied');
end $$;

-- median shown to a campus-scoped viewer needs five campuses and is banded (M2)

create or replace function public.campus_comparison_v1(p_tenant uuid, p_user uuid, p_now timestamptz default now()) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb := private.campus_scope_state(p_tenant, p_user); v_ids uuid[]; v_all jsonb; v_own jsonb; v_med jsonb := null; v_n integer;
begin
  if v->>'role' is null or v->>'role' not in ('super_admin', 'principal', 'admin_staff', 'accountant', 'trustee') or v->>'mode' not in ('school_wide', 'scoped') then raise exception 'forbidden' using errcode = '42501'; end if;
  if v->>'mode' = 'scoped' then select coalesce(array_agg(x::uuid), '{}') into v_ids from jsonb_array_elements_text(v->'campus_ids') x; end if;
  select coalesce(jsonb_agg(jsonb_build_object('campus_id', m.campus_id, 'code', m.code, 'name', m.name) || private.metric_json(m.students, m.capacity, m.att_days, m.att_present, m.billed_paise, m.collected_paise, m.outstanding_paise, m.staff) order by m.code), '[]'::jsonb), count(*)::integer
    into v_all, v_n from private.campus_metrics(p_tenant, p_now) m where m.status = 'active';
  select coalesce(jsonb_agg(e), '[]'::jsonb) into v_own from jsonb_array_elements(v_all) e where v_ids is null or (e->>'campus_id')::uuid = any (v_ids);
  if v_n >= 5 then
    select jsonb_object_agg(k2, (select to_jsonb(private.mc_band(k2, (percentile_cont(0.5) within group (order by (e->>k2)::numeric))::numeric)) from jsonb_array_elements(v_all) e where e->>k2 is not null))
      into v_med from unnest(array['seat_utilization_pct', 'attendance_rate_pct', 'collection_rate_pct', 'students_per_staff']) k2;
  end if;
  return jsonb_build_object('as_of', p_now, 'mode', v->>'mode', 'campuses', v_own, 'school_median', v_med, 'active_campuses_compared', case when v->>'mode' = 'school_wide' then v_n end);
end $$;

-- unplaced = no placement on the as-of day

create or replace function public.campus_quality_alerts_v1(p_tenant uuid, p_user uuid, p_now timestamptz default now())
returns table (code text, severity text, campus_id uuid, affected bigint, detail text) language plpgsql security definer set search_path = '' as $$
declare v jsonb := private.campus_scope_state(p_tenant, p_user); v_ids uuid[]; v_wide boolean; v_active integer; v_strict boolean;
begin
  if v->>'role' is null or v->>'role' not in ('super_admin', 'principal', 'admin_staff', 'trustee') or v->>'mode' not in ('school_wide', 'scoped') then raise exception 'forbidden' using errcode = '42501'; end if;
  v_wide := v->>'mode' = 'school_wide';
  if not v_wide then select coalesce(array_agg(x::uuid), '{}') into v_ids from jsonb_array_elements_text(v->'campus_ids') x; end if;
  select count(*) into v_active from public.campuses where tenant_id = p_tenant and status = 'active';
  select coalesce(s.strict_scope, false) into v_strict from (select 1) x left join public.tenant_campus_settings s on s.tenant_id = p_tenant;
  return query
  with m as (select * from private.campus_metrics(p_tenant, p_now)),
  alerts as (
    select 'NO_PRIMARY_CAMPUS'::text as code, 'high'::text as severity, null::uuid as campus_id, 0::bigint as affected, 'The school has campuses but none is marked primary; legacy empty campus codes cannot resolve.'::text as detail
      where exists (select 1 from public.campuses where tenant_id = p_tenant and status <> 'closed') and not exists (select 1 from public.campuses where tenant_id = p_tenant and is_primary)
    union all
    select 'CAMPUS_HAS_NO_LEAD', 'medium', c.id, 0, 'Active campus with no principal assigned to it.' from public.campuses c
      where c.tenant_id = p_tenant and c.status = 'active' and not exists (
        select 1 from public.membership_scopes s join public.tenant_memberships tm on tm.id = s.membership_id and tm.status = 'active' and tm.role::text in ('principal', 'super_admin')
         where s.tenant_id = c.tenant_id and s.kind = 'campus' and s.ref_id = c.id)
    union all
    select 'UNPLACED_STUDENTS', 'medium', null, count(*), 'Active students with no campus placement.' from public.students s
      where s.tenant_id = p_tenant and s.status = 'active' and v_active > 0
        and not exists (select 1 from public.student_campus_placements p where p.tenant_id = s.tenant_id and p.student_id = s.id and p.valid_from <= p_now::date and (p.valid_to is null or p.valid_to > p_now::date))
      having count(*) > 0
    union all
    select 'PLACEMENT_ON_INACTIVE_CAMPUS', 'medium', m.campus_id, m.students, 'Students are still placed on a campus that is not active.' from m where m.status <> 'active' and m.students > 0
    union all
    select 'OVER_CAPACITY', 'low', m.campus_id, m.students - m.capacity, 'Enrolled students exceed the campus capacity.' from m where m.capacity is not null and m.students > m.capacity
    union all
    select 'LEGACY_CAMPUS_SCOPE_UNMAPPED', 'high', null, count(*), 'Staff scoped by free-text campus label are locked out of campus data until the label is mapped to a campus.'
      from public.membership_scopes s where s.tenant_id = p_tenant and s.kind = 'campus' and s.ref_id is null and s.ref_label <> '*' having count(*) > 0
    union all
    select 'UNMAPPED_LEGACY_CAMPUS_CODE', 'medium', null, coalesce(sum(a.row_count), 0)::bigint, 'Rows in other modules carry a campus_code that matches no campus or alias.'
      from public.campus_legacy_code_audit_v1(p_tenant) a where not a.resolved having count(*) > 0
    union all
    select 'TRUST_GRANT_EXPIRING', 'low', null, count(*), 'Trust access grants end within 14 days.' from public.trust_access_grants g
      where g.tenant_id = p_tenant and g.status = 'active' and g.expires_at > p_now and g.expires_at <= p_now + interval '14 days' having count(*) > 0
    union all
    select 'STRICT_SCOPE_WITHOUT_SCHOOL_WIDE_PRINCIPAL', 'high', null, 0, 'Strict scope is on and no principal holds the school-wide marker.'
      where v_strict and not exists (select 1 from public.tenant_memberships tm join public.membership_scopes s on s.membership_id = tm.id and s.kind = 'campus' and s.ref_id is null and s.ref_label = '*'
                                      where tm.tenant_id = p_tenant and tm.status = 'active' and tm.role::text in ('principal', 'super_admin'))
    union all
    select 'REQUEST_PENDING_TOO_LONG', 'low', null, count(*), 'Campus change requests waiting for approval for more than 7 days.' from public.campus_change_requests r
      where r.tenant_id = p_tenant and r.status = 'pending' and r.requested_at < p_now - interval '7 days' having count(*) > 0
  )
  select a.* from alerts a where v_wide or (a.campus_id is not null and a.campus_id = any (v_ids));
end $$;

