-- DronaIQ Module 26: Analytics & Reporting.
-- One report catalogue and runner over the data the other modules already own. It reuses, and does not replace:
--   * the MIS summaries (mis_financial_summary, mis_admissions_funnel), M28's campus_metrics / campus_comparison_v1 / school_rollup, the operational
--     intelligence summary (ops_summary_data) and attendance_chronic_absentees; the M24 event analytics when that module is installed.
-- What it adds: filters (session, class, section, campus, dates), small-group suppression for every report, role and campus access checked in the database,
-- saved reports, schedules and subscriptions, a run and export audit trail, a short-lived cache, and a principal dashboard.
-- Nothing here returns a student or an employee: every row is an aggregate, and cells that describe fewer people than the school's minimum group size are withheld.

-- ===========================================================================
-- 1. Tables (forced row level security, service role only)
-- ===========================================================================
create table public.rpt_saved (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  owner_id uuid not null,
  name text not null check (char_length(btrim(name)) between 2 and 120),
  report_key text not null,
  params jsonb not null default '{}'::jsonb check (jsonb_typeof(params) = 'object'),
  shared_roles text[] not null default '{}',
  archived boolean not null default false,
  version integer not null default 1,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (tenant_id, id)
);
create unique index rpt_saved_owner_name_uq on public.rpt_saved (tenant_id, owner_id, lower(name)) where not archived;
create index rpt_saved_key_idx on public.rpt_saved (tenant_id, report_key) where not archived;

create table public.rpt_schedules (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  saved_id uuid not null,
  cadence text not null check (cadence in ('daily', 'weekly', 'monthly')),
  weekday integer check (weekday between 1 and 7),
  month_day integer check (month_day between 1 and 28),
  hour_ist integer not null default 7 check (hour_ist between 0 and 23),
  format text not null default 'csv' check (format in ('csv', 'xlsx')),
  active boolean not null default true,
  next_run_at timestamptz not null,
  last_run_at timestamptz,
  failure_count integer not null default 0,
  created_by uuid not null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, saved_id) references public.rpt_saved (tenant_id, id) on delete cascade,
  check ((cadence = 'weekly') = (weekday is not null)),
  check ((cadence = 'monthly') = (month_day is not null))
);
create index rpt_schedules_due_idx on public.rpt_schedules (tenant_id, next_run_at) where active;
create index rpt_schedules_due_global_idx on public.rpt_schedules (next_run_at) where active;

create table public.rpt_subscriptions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  schedule_id uuid not null,
  user_id uuid not null,
  created_at timestamptz not null default now(),
  unique (tenant_id, schedule_id, user_id),
  foreign key (tenant_id, schedule_id) references public.rpt_schedules (tenant_id, id) on delete cascade
);
create index rpt_subscriptions_user_idx on public.rpt_subscriptions (tenant_id, user_id);

create table public.rpt_runs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  report_key text not null,
  saved_id uuid,
  schedule_id uuid,
  scheduled_for timestamptz,
  trigger text not null check (trigger in ('manual', 'export', 'schedule', 'dashboard')),
  requested_by uuid not null,
  requester_role text not null,
  params jsonb not null default '{}'::jsonb,
  campus_ids uuid[],
  format text,
  status text not null check (status in ('done', 'failed')),
  row_count integer not null default 0,
  suppressed_rows integer not null default 0,
  cached boolean not null default false,
  duration_ms integer,
  error text,
  result jsonb,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  unique (tenant_id, id)
);
create unique index rpt_runs_schedule_once on public.rpt_runs (tenant_id, schedule_id, scheduled_for) where schedule_id is not null;
create index rpt_runs_user_idx on public.rpt_runs (tenant_id, requested_by, created_at desc);
create index rpt_runs_recent_idx on public.rpt_runs (tenant_id, created_at desc);
create index rpt_runs_export_rate_idx on public.rpt_runs (tenant_id, requested_by, created_at desc) where trigger = 'export';

create table public.rpt_cache (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  cache_key text not null,
  result jsonb not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  unique (tenant_id, cache_key)
);
create index rpt_cache_expiry_idx on public.rpt_cache (tenant_id, expires_at);

alter table public.rpt_saved enable row level security; alter table public.rpt_saved force row level security;
alter table public.rpt_schedules enable row level security; alter table public.rpt_schedules force row level security;
alter table public.rpt_subscriptions enable row level security; alter table public.rpt_subscriptions force row level security;
alter table public.rpt_runs enable row level security; alter table public.rpt_runs force row level security;
alter table public.rpt_cache enable row level security; alter table public.rpt_cache force row level security;
revoke all on public.rpt_saved, public.rpt_schedules, public.rpt_subscriptions, public.rpt_runs, public.rpt_cache from public, anon, authenticated, service_role;
grant select on public.rpt_saved, public.rpt_schedules, public.rpt_subscriptions, public.rpt_runs, public.rpt_cache to service_role;

-- ===========================================================================
-- 2. Catalogue, access, scope, suppression
-- ===========================================================================
-- Who may run what. Teachers, parents and students have their own portals and no school-wide report access.
create function private.rpt_catalog() returns jsonb language sql immutable set search_path = '' as $$
  select '[
    {"key":"enrollment","label":"Enrolment and demographics","group":"students","roles":["super_admin","principal","admin_staff","trustee","accountant"],"campus_aware":true,"group_by":["class","section","gender","category","rte","age_band","campus"],"params":["academic_session_id","class_id","section_id","campus_id","group_by"]},
    {"key":"attendance","label":"Attendance","group":"students","roles":["super_admin","principal","admin_staff","trustee"],"campus_aware":true,"group_by":["overall","class","section","month","campus"],"params":["academic_session_id","class_id","section_id","campus_id","from","to","group_by"]},
    {"key":"results","label":"Examination results","group":"academics","roles":["super_admin","principal","admin_staff","trustee"],"campus_aware":true,"group_by":["class","section","campus"],"params":["exam_term_id","class_id","section_id","campus_id","group_by"]},
    {"key":"early_warning","label":"Early-warning indicators","group":"academics","roles":["super_admin","principal","admin_staff"],"campus_aware":true,"group_by":["class","section","campus"],"params":["academic_session_id","class_id","section_id","campus_id","as_of","group_by"]},
    {"key":"fees","label":"Fee collection","group":"finance","roles":["super_admin","principal","accountant","trustee"],"campus_aware":true,"group_by":["class","section","campus"],"params":["academic_session_id","class_id","section_id","campus_id","from","to","group_by"]},
    {"key":"admissions","label":"Admissions funnel","group":"admissions","roles":["super_admin","principal","admin_staff","trustee"],"campus_aware":false,"group_by":[],"params":["academic_session_id"]},
    {"key":"staff","label":"Staff headcount","group":"hr","roles":["super_admin","principal","trustee"],"campus_aware":true,"group_by":["category","department","designation","status","campus"],"params":["campus_id","group_by"]},
    {"key":"staff_leave","label":"Staff leave","group":"hr","roles":["super_admin","principal","trustee"],"campus_aware":true,"group_by":["leave_type","month","department"],"params":["campus_id","from","to","group_by"]},
    {"key":"transport","label":"Transport operations","group":"operations","roles":["super_admin","principal","admin_staff","trustee"],"campus_aware":false,"group_by":["route"],"params":["from","to"]},
    {"key":"inventory","label":"Inventory","group":"operations","roles":["super_admin","principal","admin_staff","accountant","trustee"],"campus_aware":false,"group_by":["category"],"params":[]},
    {"key":"operations","label":"Operational health","group":"operations","roles":["super_admin","principal","admin_staff","trustee"],"campus_aware":false,"group_by":[],"params":["as_of"]},
    {"key":"campus_comparison","label":"Campus comparison","group":"campus","roles":["super_admin","principal","admin_staff","accountant","trustee"],"campus_aware":true,"group_by":[],"params":[]},
    {"key":"events","label":"Events and activities","group":"campus_life","roles":["super_admin","principal","admin_staff","accountant"],"campus_aware":true,"group_by":[],"params":["from","to"]}
  ]'::jsonb
$$;

create function private.rpt_entry(p_key text) returns jsonb language sql immutable set search_path = '' as $$
  select e from jsonb_array_elements(private.rpt_catalog()) e where e->>'key' = p_key
$$;

create function private.rpt_role(p_tenant uuid, p_user uuid) returns text language sql stable security definer set search_path = '' as $$
  select m.role::text from public.tenant_memberships m where m.tenant_id = p_tenant and m.user_id = p_user and m.status = 'active' limit 1
$$;

create function private.rpt_may(p_tenant uuid, p_user uuid, p_key text) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select (private.rpt_entry(p_key)->'roles') ? private.rpt_role(p_tenant, p_user)), false)
$$;

-- The smallest group a report may describe: the linked trust's minimum group size, else 10. Never below 5.
create function private.rpt_k(p_tenant uuid) returns integer language sql stable security definer set search_path = '' as $$
  select greatest(5, coalesce((select t.min_cell_size from public.trust_schools ts join public.trusts t on t.id = ts.trust_id where ts.tenant_id = p_tenant and ts.status = 'active' limit 1), 10))
$$;

-- The campuses this person's reports may cover. null campus_ids = the whole school. A named campus must be one they may see.
create function private.rpt_scope(p_tenant uuid, p_user uuid, p_requested uuid, p_campus_aware boolean) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb := private.campus_scope_state(p_tenant, p_user); v_mode text := v->>'mode'; v_ids uuid[];
begin
  if v_mode not in ('school_wide', 'scoped') then raise exception 'reports are not available for this account' using errcode = '42501'; end if;
  if v_mode = 'scoped' then select coalesce(array_agg(x::uuid), '{}') into v_ids from jsonb_array_elements_text(v->'campus_ids') x; end if;
  if p_requested is not null then
    if not p_campus_aware then raise exception 'this report cannot be filtered by campus' using errcode = '22023'; end if;
    if not private.campus_allows_user(p_tenant, p_user, p_requested) then raise exception 'campus not found' using errcode = 'P0404'; end if;
    return jsonb_build_object('mode', v_mode, 'campus_ids', jsonb_build_array(p_requested));
  end if;
  -- a campus-scoped person cannot run a report that cannot be narrowed to their campuses
  if v_mode = 'scoped' and not p_campus_aware then raise exception 'this report covers the whole school' using errcode = '42501'; end if;
  return jsonb_build_object('mode', v_mode, 'campus_ids', case when v_mode = 'scoped' then to_jsonb(v_ids) else null end);
end $$;

-- Hold back every row that describes fewer than k people, and enough other rows that the held-back total cannot be worked out from the rest.
-- p_keep: the keys that stay on a withheld row (the labels); everything else on it is removed.
create function private.rpt_suppress(p_rows jsonb, p_k integer, p_keep text[]) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare v_n integer := coalesce(jsonb_array_length(p_rows), 0); v_sup boolean[] := array_fill(false, array[greatest(v_n, 1)]); i integer; j integer; v_sum bigint := 0; v_cnt integer := 0; v_best integer; v_min bigint;
        v_out jsonb := '[]'::jsonb; r jsonb;
begin
  for i in 0 .. v_n - 1 loop
    if (p_rows->i->>'n') is not null and (p_rows->i->>'n')::bigint < p_k then v_sup[i + 1] := true; v_sum := v_sum + (p_rows->i->>'n')::bigint; v_cnt := v_cnt + 1; end if;
  end loop;
  if v_cnt > 0 and v_sum < p_k then
    loop
      v_best := null; v_min := null;
      for i in 0 .. v_n - 1 loop
        if not v_sup[i + 1] and (p_rows->i->>'n') is not null and (v_min is null or (p_rows->i->>'n')::bigint < v_min) then v_best := i; v_min := (p_rows->i->>'n')::bigint; end if;
      end loop;
      exit when v_best is null;
      v_sup[v_best + 1] := true; v_sum := v_sum + v_min; v_cnt := v_cnt + 1;
      exit when v_sum >= p_k;
    end loop;
  end if;
  for i in 0 .. v_n - 1 loop
    r := p_rows->i;
    if v_sup[i + 1] then
      r := coalesce((select jsonb_object_agg(e.key, e.value) from jsonb_each(r) e where e.key = any (p_keep)), '{}'::jsonb) || jsonb_build_object('n', null, 'suppressed', true);
    end if;
    v_out := v_out || jsonb_build_array(r);
  end loop;
  return jsonb_build_object('rows', v_out, 'suppressed_rows', v_cnt);
end $$;

-- Reports that stack several tables in one result (fees: by group, by payment mode, ageing) are suppressed one table at a time.
create function private.rpt_suppress_sections(p_rows jsonb, p_k integer, p_keep text[]) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare v_sec text; v_out jsonb := '[]'::jsonb; v_sup integer := 0; v_part jsonb; v_res jsonb;
begin
  if coalesce(jsonb_array_length(p_rows), 0) = 0 or (p_rows->0) ? 'section' is not true then return private.rpt_suppress(p_rows, p_k, p_keep); end if;
  for v_sec in select distinct e->>'section' from jsonb_array_elements(p_rows) e loop
    select coalesce(jsonb_agg(e), '[]'::jsonb) into v_part from jsonb_array_elements(p_rows) e where e->>'section' = v_sec;
    v_res := private.rpt_suppress(v_part, p_k, p_keep);
    v_out := v_out || (v_res->'rows'); v_sup := v_sup + (v_res->>'suppressed_rows')::integer;
  end loop;
  return jsonb_build_object('rows', v_out, 'suppressed_rows', v_sup);
end $$;

-- A count cell that is above zero and below k is withheld (used where a row holds several different counts).
create function private.rpt_cell(p_value bigint, p_k integer) returns bigint language sql immutable set search_path = '' as $$
  select case when p_value > 0 and p_value < p_k then null else p_value end
$$;

-- Students on the roll of a session, with the campus they are placed at today; filtered by class, section and campuses. Not exposed: only aggregated by the reports.
create function private.rpt_students(p_tenant uuid, p_session uuid, p_class uuid, p_section uuid, p_campuses uuid[])
returns table (student_id uuid, gender text, category text, rte boolean, dob date, class_id uuid, section_id uuid, campus_id uuid)
language sql stable security definer set search_path = '' as $$
  select s.id, coalesce(nullif(btrim(s.gender), ''), 'unspecified'), coalesce(nullif(btrim(s.category), ''), 'unspecified'), s.rte_beneficiary, s.dob, e.class_id, e.section_id, pl.campus_id
    from public.student_enrollments e
    join public.students s on s.tenant_id = e.tenant_id and s.id = e.student_id and s.status = 'active'
    left join lateral (select p.campus_id from public.student_campus_placements p where p.tenant_id = e.tenant_id and p.student_id = e.student_id and p.valid_to is null order by p.valid_from desc limit 1) pl on true
   where e.tenant_id = p_tenant and e.academic_session_id = p_session and e.enrollment_status in ('enrolled', 'promoted', 'detained')
     and (p_class is null or e.class_id = p_class) and (p_section is null or e.section_id = p_section)
     and (p_campuses is null or pl.campus_id = any (p_campuses))
$$;

create function private.rpt_today() returns date language sql stable set search_path = '' as $$ select (now() at time zone 'Asia/Kolkata')::date $$;

-- ===========================================================================
-- 3. The reports. Each returns {columns, rows, keep, meta}; rows carry "n" = the number of people the row describes. Nothing leaves here without suppression.
-- ===========================================================================
create function private.rpt_dim(p_gb text, p_class text, p_section text, p_gender text, p_category text, p_rte boolean, p_dob date, p_campus text, p_on date) returns text
language sql immutable set search_path = '' as $$
  select case p_gb
    when 'overall' then 'All'
    when 'class' then p_class
    when 'section' then p_class || ' ' || p_section
    when 'gender' then p_gender
    when 'category' then p_category
    when 'rte' then case when p_rte then 'RTE' else 'Non-RTE' end
    when 'age_band' then case when p_dob is null then 'unknown' else case
        when extract(year from age(p_on, p_dob)) < 6 then 'under 6' when extract(year from age(p_on, p_dob)) < 9 then '6-8' when extract(year from age(p_on, p_dob)) < 12 then '9-11'
        when extract(year from age(p_on, p_dob)) < 15 then '12-14' else '15+' end end
    when 'campus' then coalesce(p_campus, 'Unplaced')
  end
$$;

create function private.rpt_r_enrollment(p_tenant uuid, p jsonb, p_campuses uuid[]) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_sess uuid := (p->>'academic_session_id')::uuid; v_gb text := p->>'group_by'; v_on date; v_rows jsonb;
begin
  select a.starts_on into v_on from public.academic_sessions a where a.tenant_id = p_tenant and a.id = v_sess;
  with b as (
    select private.rpt_dim(v_gb, c.name, sec.name, st.gender, st.category, st.rte, st.dob, cp.name, coalesce(v_on, private.rpt_today())) as g, c.sort_order as so
      from private.rpt_students(p_tenant, v_sess, nullif(p->>'class_id', '')::uuid, nullif(p->>'section_id', '')::uuid, p_campuses) st
      join public.classes c on c.tenant_id = p_tenant and c.id = st.class_id join public.sections sec on sec.tenant_id = p_tenant and sec.id = st.section_id
      left join public.campuses cp on cp.tenant_id = p_tenant and cp.id = st.campus_id),
  g as (select g, min(so) as so, count(*) as n from b group by g), t as (select coalesce(sum(n), 0) as total from g)
  select coalesce(jsonb_agg(jsonb_build_object('group', g.g, 'n', g.n, 'share_pct', case when t.total > 0 then round(100.0 * g.n / t.total, 1) end) order by g.so, g.g), '[]'::jsonb) into v_rows from g, t;
  return jsonb_build_object('columns', jsonb_build_array(jsonb_build_object('key', 'group', 'label', 'Group', 'type', 'text'), jsonb_build_object('key', 'n', 'label', 'Students', 'type', 'count'), jsonb_build_object('key', 'share_pct', 'label', 'Share %', 'type', 'percent')),
    'rows', v_rows, 'keep', jsonb_build_array('group'));
end $$;

create function private.rpt_r_attendance(p_tenant uuid, p jsonb, p_campuses uuid[]) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_sess uuid := (p->>'academic_session_id')::uuid; v_gb text := p->>'group_by'; v_rows jsonb;
begin
  with rec as (
    select s.attendance_date as d, r.student_id, r.status, st.class_id, st.section_id, st.campus_id
      from public.attendance_sessions s
      join public.student_attendance_records r on r.tenant_id = s.tenant_id and r.attendance_session_id = s.id
      join private.rpt_students(p_tenant, v_sess, nullif(p->>'class_id', '')::uuid, nullif(p->>'section_id', '')::uuid, p_campuses) st on st.student_id = r.student_id
     where s.tenant_id = p_tenant and s.academic_session_id = v_sess and s.mode = 'daily' and s.status in ('submitted', 'locked') and s.attendance_date between (p->>'from')::date and (p->>'to')::date),
  lab as (
    select case v_gb when 'overall' then 'All' when 'class' then c.name when 'section' then c.name || ' ' || sec.name when 'month' then to_char(rec.d, 'YYYY-MM') when 'campus' then coalesce(cp.name, 'Unplaced') end as g,
           c.sort_order as so, rec.student_id, rec.status
      from rec join public.classes c on c.tenant_id = p_tenant and c.id = rec.class_id join public.sections sec on sec.tenant_id = p_tenant and sec.id = rec.section_id
      left join public.campuses cp on cp.tenant_id = p_tenant and cp.id = rec.campus_id),
  g as (select g, min(so) as so, count(distinct student_id) as n, count(*) filter (where status <> 'excused') as days,
               sum(case status when 'present' then 1 when 'late' then 1 when 'half_day' then 0.5 else 0 end) as attended from lab group by g)
  select coalesce(jsonb_agg(jsonb_build_object('group', g, 'n', n, 'days_marked', days, 'attended_days', attended, 'attendance_pct', case when days > 0 then round(100.0 * attended / days, 1) end) order by case when v_gb = 'month' then null else so end, g), '[]'::jsonb) into v_rows from g;
  return jsonb_build_object('columns', jsonb_build_array(jsonb_build_object('key', 'group', 'label', 'Group', 'type', 'text'), jsonb_build_object('key', 'n', 'label', 'Students', 'type', 'count'),
    jsonb_build_object('key', 'days_marked', 'label', 'Days marked', 'type', 'count'), jsonb_build_object('key', 'attended_days', 'label', 'Days attended', 'type', 'number'), jsonb_build_object('key', 'attendance_pct', 'label', 'Attendance %', 'type', 'percent')),
    'rows', v_rows, 'keep', jsonb_build_array('group'));
end $$;

create function private.rpt_r_results(p_tenant uuid, p jsonb, p_campuses uuid[]) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_sess uuid := (p->>'academic_session_id')::uuid; v_gb text := p->>'group_by'; v_rows jsonb;
begin
  with rc as (
    select r.result_status, r.overall_pct, r.student_id, st.class_id, st.section_id, st.campus_id
      from public.report_cards r join private.rpt_students(p_tenant, v_sess, nullif(p->>'class_id', '')::uuid, nullif(p->>'section_id', '')::uuid, p_campuses) st on st.student_id = r.student_id
     where r.tenant_id = p_tenant and r.exam_term_id = (p->>'exam_term_id')::uuid and r.status = 'published'),
  lab as (
    select case v_gb when 'class' then c.name when 'section' then c.name || ' ' || sec.name when 'campus' then coalesce(cp.name, 'Unplaced') end as g, c.sort_order as so, rc.*
      from rc join public.classes c on c.tenant_id = p_tenant and c.id = rc.class_id join public.sections sec on sec.tenant_id = p_tenant and sec.id = rc.section_id
      left join public.campuses cp on cp.tenant_id = p_tenant and cp.id = rc.campus_id),
  g as (select g, min(so) as so, count(*) as n, count(*) filter (where result_status in ('pass', 'promoted')) as passed, count(*) filter (where result_status = 'compartment') as comp, round(avg(overall_pct), 1) as avg_pct from lab group by g)
  select coalesce(jsonb_agg(jsonb_build_object('group', g, 'n', n, 'pass_rate_pct', round(100.0 * passed / n, 1), 'compartments', comp, 'average_pct', avg_pct) order by so, g), '[]'::jsonb) into v_rows from g;
  return jsonb_build_object('columns', jsonb_build_array(jsonb_build_object('key', 'group', 'label', 'Group', 'type', 'text'), jsonb_build_object('key', 'n', 'label', 'Students', 'type', 'count'),
    jsonb_build_object('key', 'pass_rate_pct', 'label', 'Pass rate %', 'type', 'percent'), jsonb_build_object('key', 'compartments', 'label', 'Compartments', 'type', 'count'), jsonb_build_object('key', 'average_pct', 'label', 'Average %', 'type', 'percent')),
    'rows', v_rows, 'keep', jsonb_build_array('group'));
end $$;

-- Early warning counts, never names. Each indicator cell below the minimum group size is withheld on its own.
create function private.rpt_r_early_warning(p_tenant uuid, p jsonb, p_campuses uuid[], p_k integer) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_sess uuid := (p->>'academic_session_id')::uuid; v_gb text := p->>'group_by'; v_as_of date := (p->>'as_of')::date; v_rows jsonb;
begin
  with st as (select * from private.rpt_students(p_tenant, v_sess, nullif(p->>'class_id', '')::uuid, nullif(p->>'section_id', '')::uuid, p_campuses)),
  chronic as (select distinct (e->>'student_id')::uuid as sid from jsonb_array_elements(public.attendance_chronic_absentees(p_tenant, v_sess, 75, v_as_of, 3, 5)) e),
  gaps as (select distinct student_id as sid from public.learning_gap_detections where tenant_id = p_tenant and academic_session_id = v_sess and scope = 'student' and status = 'open'),
  risk as (select distinct r.student_id as sid from public.report_cards r where r.tenant_id = p_tenant and r.academic_session_id = v_sess and r.status = 'published' and r.result_status not in ('pass', 'promoted')),
  fee as (select distinct student_id as sid from public.student_invoices where tenant_id = p_tenant and status in ('open', 'partial') and balance_paise > 0 and due_date < v_as_of - 60),
  lab as (
    select case v_gb when 'class' then c.name when 'section' then c.name || ' ' || sec.name when 'campus' then coalesce(cp.name, 'Unplaced') end as g, c.sort_order as so,
           (st.student_id in (select sid from chronic)) as a, (st.student_id in (select sid from gaps)) as b, (st.student_id in (select sid from risk)) as c2, (st.student_id in (select sid from fee)) as d
      from st join public.classes c on c.tenant_id = p_tenant and c.id = st.class_id join public.sections sec on sec.tenant_id = p_tenant and sec.id = st.section_id
      left join public.campuses cp on cp.tenant_id = p_tenant and cp.id = st.campus_id),
  g as (select g, min(so) as so, count(*) as n, count(*) filter (where a) as a, count(*) filter (where b) as b, count(*) filter (where c2) as c2, count(*) filter (where d) as d, count(*) filter (where a or b or c2 or d) as any_ind from lab group by g)
  select coalesce(jsonb_agg(jsonb_build_object('group', g, 'n', n, 'chronic_absentees', private.rpt_cell(a, p_k), 'open_learning_gaps', private.rpt_cell(b, p_k), 'result_risk', private.rpt_cell(c2, p_k),
    'overdue_fees_60d', private.rpt_cell(d, p_k), 'with_any_indicator', private.rpt_cell(any_ind, p_k)) order by so, g), '[]'::jsonb) into v_rows from g;
  return jsonb_build_object('columns', jsonb_build_array(jsonb_build_object('key', 'group', 'label', 'Group', 'type', 'text'), jsonb_build_object('key', 'n', 'label', 'Students', 'type', 'count'),
    jsonb_build_object('key', 'chronic_absentees', 'label', 'Chronic absentees', 'type', 'count'), jsonb_build_object('key', 'open_learning_gaps', 'label', 'With an open learning gap', 'type', 'count'),
    jsonb_build_object('key', 'result_risk', 'label', 'Not passing last results', 'type', 'count'), jsonb_build_object('key', 'overdue_fees_60d', 'label', 'Fees overdue 60+ days', 'type', 'count'),
    jsonb_build_object('key', 'with_any_indicator', 'label', 'With any indicator', 'type', 'count')), 'rows', v_rows, 'keep', jsonb_build_array('group'));
end $$;

create function private.rpt_r_fees(p_tenant uuid, p_actor uuid, p jsonb, p_campuses uuid[]) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_sess uuid := (p->>'academic_session_id')::uuid; v_gb text := p->>'group_by'; v_rows jsonb; v_mis jsonb; v_whole boolean := p_campuses is null and p->>'class_id' is null and p->>'section_id' is null;
begin
  with inv as (
    select i.student_id, (i.gross_paise - i.sibling_discount_paise + i.late_fee_paise) as net, i.paid_paise, case when i.status in ('open', 'partial') then i.balance_paise else 0 end as bal, st.class_id, st.section_id, st.campus_id
      from public.student_invoices i join private.rpt_students(p_tenant, v_sess, nullif(p->>'class_id', '')::uuid, nullif(p->>'section_id', '')::uuid, p_campuses) st on st.student_id = i.student_id
     where i.tenant_id = p_tenant and i.status <> 'void' and i.due_date between (p->>'from')::date and (p->>'to')::date),
  lab as (
    select case v_gb when 'class' then c.name when 'section' then c.name || ' ' || sec.name when 'campus' then coalesce(cp.name, 'Unplaced') end as g, c.sort_order as so, inv.*
      from inv join public.classes c on c.tenant_id = p_tenant and c.id = inv.class_id join public.sections sec on sec.tenant_id = p_tenant and sec.id = inv.section_id
      left join public.campuses cp on cp.tenant_id = p_tenant and cp.id = inv.campus_id),
  g as (select g, min(so) as so, count(distinct student_id) as n, sum(net) as billed, sum(paid_paise) as coll, sum(bal) as pend from lab group by g)
  select coalesce(jsonb_agg(jsonb_build_object('section', 'by_group', 'group', g, 'n', n, 'billed_paise', billed, 'collected_paise', coll, 'pending_paise', pend,
    'collection_pct', case when billed > 0 then round(100.0 * coll / billed, 1) end) order by so, g), '[]'::jsonb) into v_rows from g;
  -- whole-school extras come from the existing MIS summary (payment modes, overdue ageing); they cannot be narrowed to a class or campus, so they are left out when a filter is set
  if v_whole then
    v_mis := public.mis_financial_summary(p_tenant, (p->>'from')::date, (p->>'to')::date, private.rpt_today());
    v_rows := v_rows
      || coalesce((select jsonb_agg(jsonb_build_object('section', 'by_payment_mode', 'group', m->>'method', 'n', (m->>'payments')::bigint, 'collected_paise', (m->>'amount_paise')::bigint) order by m->>'method') from jsonb_array_elements(v_mis->'by_payment_mode') m), '[]'::jsonb)
      || coalesce((select jsonb_agg(jsonb_build_object('section', 'overdue_ageing', 'group', m->>'bucket', 'n', (m->>'students')::bigint, 'pending_paise', (m->>'balance_paise')::bigint) order by m->>'bucket') from jsonb_array_elements(v_mis->'defaulter_aging') m), '[]'::jsonb);
  end if;
  return jsonb_build_object('columns', jsonb_build_array(jsonb_build_object('key', 'section', 'label', 'Section', 'type', 'text'), jsonb_build_object('key', 'group', 'label', 'Group', 'type', 'text'), jsonb_build_object('key', 'n', 'label', 'Students / payments', 'type', 'count'),
    jsonb_build_object('key', 'billed_paise', 'label', 'Billed', 'type', 'money'), jsonb_build_object('key', 'collected_paise', 'label', 'Collected', 'type', 'money'), jsonb_build_object('key', 'pending_paise', 'label', 'Pending', 'type', 'money'),
    jsonb_build_object('key', 'collection_pct', 'label', 'Collection %', 'type', 'percent')), 'rows', v_rows, 'keep', jsonb_build_array('section', 'group'));
end $$;

create function private.rpt_r_admissions(p_tenant uuid, p jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_f jsonb := public.mis_admissions_funnel(p_tenant, (p->>'academic_session_id')::uuid);
begin
  return jsonb_build_object('columns', jsonb_build_array(jsonb_build_object('key', 'group', 'label', 'Stage', 'type', 'text'), jsonb_build_object('key', 'n', 'label', 'Applications', 'type', 'count')),
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('group', e.key, 'n', (e.value #>> '{}')::bigint) order by array_position(array['draft', 'submitted', 'under_review', 'shortlisted', 'seat_offered', 'enrolled', 'rejected', 'withdrawn'], e.key)), '[]'::jsonb) from jsonb_each(v_f->'stages') e),
    'keep', jsonb_build_array('group'), 'meta', jsonb_build_object('total_applications', v_f->'total_applications', 'conversion_rate_pct', v_f->'conversion_rate_pct'));
end $$;

create function private.rpt_staff_base(p_tenant uuid, p_campuses uuid[]) returns table (id uuid, category text, department text, designation text, status text, campus_name text)
language sql stable security definer set search_path = '' as $$
  select sp.id, sp.staff_category, coalesce(nullif(btrim(sp.department), ''), 'unassigned'), coalesce(nullif(btrim(sp.designation), ''), 'unassigned'), sp.status, cp.name
    from public.staff_profiles sp
    left join lateral (select c.id as cid, c.name from public.tenant_memberships m join public.membership_scopes ms on ms.tenant_id = m.tenant_id and ms.membership_id = m.id and ms.kind = 'campus' and ms.ref_id is not null
                         join public.campuses c on c.tenant_id = m.tenant_id and c.id = ms.ref_id where m.tenant_id = sp.tenant_id and m.user_id = sp.user_id and sp.user_id is not null) cp on true
   where sp.tenant_id = p_tenant and (p_campuses is null or cp.cid = any (p_campuses))
$$;

create function private.rpt_r_staff(p_tenant uuid, p jsonb, p_campuses uuid[]) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_gb text := p->>'group_by'; v_rows jsonb;
begin
  with g as (select case v_gb when 'category' then b.category when 'department' then b.department when 'designation' then b.designation when 'status' then b.status when 'campus' then coalesce(b.campus_name, 'Not assigned') end as g, count(distinct b.id) as n
               from private.rpt_staff_base(p_tenant, p_campuses) b group by 1)
  select coalesce(jsonb_agg(jsonb_build_object('group', g, 'n', n) order by g), '[]'::jsonb) into v_rows from g;
  return jsonb_build_object('columns', jsonb_build_array(jsonb_build_object('key', 'group', 'label', 'Group', 'type', 'text'), jsonb_build_object('key', 'n', 'label', 'Staff', 'type', 'count')), 'rows', v_rows, 'keep', jsonb_build_array('group'));
end $$;

create function private.rpt_r_staff_leave(p_tenant uuid, p jsonb, p_campuses uuid[]) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_gb text := p->>'group_by'; v_rows jsonb;
begin
  with l as (select r.staff_id, r.leave_type, r.starts_on, r.total_days, b.department from public.staff_leave_requests r
               join (select distinct id, department from private.rpt_staff_base(p_tenant, p_campuses)) b on b.id = r.staff_id
              where r.tenant_id = p_tenant and r.status = 'approved' and r.starts_on <= (p->>'to')::date and r.ends_on >= (p->>'from')::date),
  g as (select case v_gb when 'leave_type' then leave_type when 'month' then to_char(starts_on, 'YYYY-MM') when 'department' then department end as g, count(distinct staff_id) as n, count(*) as requests, sum(total_days) as days from l group by 1)
  select coalesce(jsonb_agg(jsonb_build_object('group', g, 'n', n, 'requests', requests, 'days', days) order by g), '[]'::jsonb) into v_rows from g;
  return jsonb_build_object('columns', jsonb_build_array(jsonb_build_object('key', 'group', 'label', 'Group', 'type', 'text'), jsonb_build_object('key', 'n', 'label', 'Staff on leave', 'type', 'count'),
    jsonb_build_object('key', 'requests', 'label', 'Approved requests', 'type', 'count'), jsonb_build_object('key', 'days', 'label', 'Days', 'type', 'number')), 'rows', v_rows, 'keep', jsonb_build_array('group'));
end $$;

create function private.rpt_r_transport(p_tenant uuid, p jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_rows jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object('group', x.route_code || ' ' || x.name, 'n', x.riders, 'trips', x.trips, 'completed', x.completed, 'delayed_over_10_min', x.delayed, 'avg_delay_minutes', x.avg_delay) order by x.route_code), '[]'::jsonb) into v_rows
    from (select r.route_code, r.name,
                 (select count(*) from public.transport_trips t where t.tenant_id = p_tenant and t.route_id = r.id and t.trip_date between (p->>'from')::date and (p->>'to')::date) as trips,
                 (select count(*) from public.transport_trips t where t.tenant_id = p_tenant and t.route_id = r.id and t.trip_date between (p->>'from')::date and (p->>'to')::date and t.status = 'completed') as completed,
                 (select count(*) from public.transport_trips t where t.tenant_id = p_tenant and t.route_id = r.id and t.trip_date between (p->>'from')::date and (p->>'to')::date and coalesce(t.delay_minutes, 0) > 10) as delayed,
                 (select round(avg(t.delay_minutes), 1) from public.transport_trips t where t.tenant_id = p_tenant and t.route_id = r.id and t.trip_date between (p->>'from')::date and (p->>'to')::date and t.delay_minutes is not null) as avg_delay,
                 (select count(distinct be.student_id) from public.transport_boarding_events be join public.transport_trips t on t.tenant_id = be.tenant_id and t.id = be.trip_id
                   where be.tenant_id = p_tenant and t.route_id = r.id and t.trip_date between (p->>'from')::date and (p->>'to')::date) as riders
            from public.transport_routes r where r.tenant_id = p_tenant and r.status = 'active') x;
  return jsonb_build_object('columns', jsonb_build_array(jsonb_build_object('key', 'group', 'label', 'Route', 'type', 'text'), jsonb_build_object('key', 'n', 'label', 'Students who rode', 'type', 'count'),
    jsonb_build_object('key', 'trips', 'label', 'Trips', 'type', 'count'), jsonb_build_object('key', 'completed', 'label', 'Completed', 'type', 'count'),
    jsonb_build_object('key', 'delayed_over_10_min', 'label', 'Delayed over 10 min', 'type', 'count'), jsonb_build_object('key', 'avg_delay_minutes', 'label', 'Average delay (min)', 'type', 'number')),
    'rows', v_rows, 'keep', jsonb_build_array('group'));
end $$;

create function private.rpt_r_inventory(p_tenant uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_rows jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object('group', category, 'items', items, 'stock_value_paise', value, 'low_stock_items', low, 'out_of_stock_items', oos) order by category), '[]'::jsonb) into v_rows
    from (select category, count(*) as items, coalesce(sum((current_qty * unit_cost_paise)::bigint), 0) as value, count(*) filter (where reorder_level > 0 and current_qty <= reorder_level) as low, count(*) filter (where current_qty = 0) as oos
            from public.inventory_items where tenant_id = p_tenant and is_active group by category) x;
  return jsonb_build_object('columns', jsonb_build_array(jsonb_build_object('key', 'group', 'label', 'Category', 'type', 'text'), jsonb_build_object('key', 'items', 'label', 'Items', 'type', 'count'),
    jsonb_build_object('key', 'stock_value_paise', 'label', 'Stock value', 'type', 'money'), jsonb_build_object('key', 'low_stock_items', 'label', 'Low stock', 'type', 'count'), jsonb_build_object('key', 'out_of_stock_items', 'label', 'Out of stock', 'type', 'count')),
    'rows', v_rows, 'keep', jsonb_build_array('group'));
end $$;

create function private.rpt_r_operations(p_tenant uuid, p_actor uuid, p jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v jsonb := public.ops_summary_data(p_tenant, p_actor, (p->>'as_of')::date); v_rows jsonb;
begin
  v_rows := jsonb_build_array(jsonb_build_object('group', 'overall_health_score', 'value', v->'latest'->'overall_score'), jsonb_build_object('group', 'health_state', 'value', v->'latest'->'health_state'),
                              jsonb_build_object('group', 'last_snapshot_date', 'value', v->'latest'->'snapshot_date'))
    || coalesce((select jsonb_agg(jsonb_build_object('group', 'open_alerts: ' || e.key, 'value', e.value) order by e.key) from jsonb_each(v->'open_by_domain') e), '[]'::jsonb)
    || coalesce((select jsonb_agg(jsonb_build_object('group', 'open_alerts_severity: ' || e.key, 'value', e.value) order by e.key) from jsonb_each(v->'open_by_severity') e), '[]'::jsonb)
    || jsonb_build_array(jsonb_build_object('group', 'alerts_raised_90d', 'value', v->'outcomes'->'alerts_raised'), jsonb_build_object('group', 'alerts_resolved_by_people_90d', 'value', v->'outcomes'->'resolved_by_people'));
  return jsonb_build_object('columns', jsonb_build_array(jsonb_build_object('key', 'group', 'label', 'Measure', 'type', 'text'), jsonb_build_object('key', 'value', 'label', 'Value', 'type', 'text')), 'rows', v_rows, 'keep', jsonb_build_array('group', 'value'));
end $$;

create function private.rpt_r_campus_comparison(p_tenant uuid, p_actor uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v jsonb := public.campus_comparison_v1(p_tenant, p_actor, now());
begin
  return jsonb_build_object('columns', jsonb_build_array(jsonb_build_object('key', 'group', 'label', 'Campus', 'type', 'text'), jsonb_build_object('key', 'n', 'label', 'Students', 'type', 'count'),
      jsonb_build_object('key', 'seat_utilization_pct', 'label', 'Seat use %', 'type', 'percent'), jsonb_build_object('key', 'attendance_rate_pct', 'label', 'Attendance % (30 days)', 'type', 'percent'),
      jsonb_build_object('key', 'collection_rate_pct', 'label', 'Fee collection %', 'type', 'percent'), jsonb_build_object('key', 'students_per_staff', 'label', 'Students per staff', 'type', 'number')),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('group', c->>'name', 'n', (c->>'students')::bigint, 'seat_utilization_pct', c->'seat_utilization_pct', 'attendance_rate_pct', c->'attendance_rate_pct',
        'collection_rate_pct', c->'collection_rate_pct', 'students_per_staff', c->'students_per_staff') order by c->>'code') from jsonb_array_elements(v->'campuses') c), '[]'::jsonb),
    'keep', jsonb_build_array('group'), 'meta', jsonb_build_object('school_median', v->'school_median'));
end $$;

-- Event analytics belong to Module 24; used only when it is installed.
create function private.rpt_r_events(p_tenant uuid, p_actor uuid, p jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  if to_regprocedure('public.activities_event_analytics_v1(uuid,uuid,date,date)') is null then raise exception 'the events module is not installed' using errcode = 'P0503'; end if;
  execute 'select public.activities_event_analytics_v1($1, $2, $3, $4)' into v using p_tenant, p_actor, nullif(p->>'from', '')::date, nullif(p->>'to', '')::date;
  return jsonb_build_object('columns', jsonb_build_array(jsonb_build_object('key', 'group', 'label', 'Measure', 'type', 'text'), jsonb_build_object('key', 'value', 'label', 'Value', 'type', 'text')),
    'rows', jsonb_build_array(jsonb_build_object('group', 'events', 'value', v->'total_events'), jsonb_build_object('group', 'registrations', 'value', v->'total_participants'), jsonb_build_object('group', 'checked_in', 'value', v->'checked_in'),
      jsonb_build_object('group', 'capacity_utilization', 'value', v->'capacity_utilization'), jsonb_build_object('group', 'attendance_rate', 'value', v->'attendance_rate')), 'keep', jsonb_build_array('group', 'value'));
end $$;

-- ===========================================================================
-- 4. Parameters, the runner, audit
-- ===========================================================================
create function private.rpt_audit(p_tenant uuid, p_actor uuid, p_action text, p_type text, p_id uuid, p_meta jsonb default '{}'::jsonb) returns void
language sql volatile security definer set search_path = '' as $$
  insert into public.dpdp_audit_logs (tenant_id, actor_user_id, actor_role, action, resource_type, resource_id, metadata)
  values (p_tenant, p_actor, coalesce(private.rpt_role(p_tenant, p_actor), 'system'), p_action, p_type, p_id::text, coalesce(p_meta, '{}'::jsonb))
$$;

-- Only the parameters a report declares are accepted; everything is cast and defaulted here, so a cache key and a saved report are always canonical.
create function private.rpt_canon(p_tenant uuid, p_key text, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare e jsonb := private.rpt_entry(p_key); v_allowed text[]; k text; v jsonb := '{}'::jsonb; v_sess uuid; v_term uuid; v_gb text; v_from date; v_to date; v_class uuid; v_section uuid; v_s record; v_today date := private.rpt_today(); v_needs_session boolean;
begin
  if e is null then raise exception 'unknown report' using errcode = 'P0404'; end if;
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'parameters must be an object' using errcode = '22023'; end if;
  v_allowed := array(select jsonb_array_elements_text(e->'params'));
  for k in select jsonb_object_keys(p) loop if not (k = any (v_allowed)) then raise exception 'unknown parameter: %', k using errcode = '22023'; end if; end loop;
  begin
    v_needs_session := p_key in ('enrollment', 'attendance', 'results', 'early_warning', 'fees', 'admissions');
    v_term := nullif(p->>'exam_term_id', '')::uuid;
    if p_key = 'results' then
      if v_term is null then raise exception 'choose an exam term' using errcode = '22023'; end if;
      select t.academic_session_id into v_sess from public.exam_terms t where t.tenant_id = p_tenant and t.id = v_term;
      if v_sess is null then raise exception 'exam term not found' using errcode = 'P0404'; end if;
      v := v || jsonb_build_object('exam_term_id', v_term);
    end if;
    if v_needs_session then
      v_sess := coalesce(v_sess, nullif(p->>'academic_session_id', '')::uuid);
      if v_sess is null then select a.id into v_sess from public.academic_sessions a where a.tenant_id = p_tenant and a.is_active order by a.starts_on desc limit 1; end if;
      if v_sess is null then raise exception 'no active academic session' using errcode = '22023'; end if;
      select a.starts_on, a.ends_on into v_s from public.academic_sessions a where a.tenant_id = p_tenant and a.id = v_sess;
      if not found then raise exception 'academic session not found' using errcode = 'P0404'; end if;
      v := v || jsonb_build_object('academic_session_id', v_sess);
    end if;
    if 'from' = any (v_allowed) then
      v_from := nullif(p->>'from', '')::date; v_to := nullif(p->>'to', '')::date;
      if p_key in ('attendance', 'fees') then v_from := coalesce(v_from, v_s.starts_on); v_to := coalesce(v_to, case when p_key = 'fees' then v_s.ends_on else v_today end);
      elsif p_key = 'events' then null;
      else v_to := coalesce(v_to, v_today); v_from := coalesce(v_from, v_to - 30); end if;
      if v_from is not null and v_to is not null and (v_to < v_from or v_to - v_from > 800) then raise exception 'choose a date range of at most 800 days' using errcode = '22023'; end if;
      if v_from is not null then v := v || jsonb_build_object('from', v_from); end if;
      if v_to is not null then v := v || jsonb_build_object('to', v_to); end if;
    end if;
    if 'as_of' = any (v_allowed) then v := v || jsonb_build_object('as_of', coalesce(nullif(p->>'as_of', '')::date, v_today)); end if;
    v_class := nullif(p->>'class_id', '')::uuid; v_section := nullif(p->>'section_id', '')::uuid;
    if v_class is not null then
      if not exists (select 1 from public.classes c where c.tenant_id = p_tenant and c.id = v_class) then raise exception 'class not found' using errcode = 'P0404'; end if;
      v := v || jsonb_build_object('class_id', v_class);
    end if;
    if v_section is not null then
      if not exists (select 1 from public.sections s where s.tenant_id = p_tenant and s.id = v_section and (v_class is null or s.class_id = v_class)) then raise exception 'section not found' using errcode = 'P0404'; end if;
      v := v || jsonb_build_object('section_id', v_section);
    end if;
    if nullif(p->>'campus_id', '') is not null then v := v || jsonb_build_object('campus_id', (p->>'campus_id')::uuid); end if;
  exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow then raise exception 'invalid parameter value' using errcode = '22023'; end;
  if 'group_by' = any (v_allowed) then
    v_gb := coalesce(nullif(p->>'group_by', ''), e->'group_by'->>0);
    if not (e->'group_by') ? v_gb then raise exception 'group_by must be one of: %', (select string_agg(x, ', ') from jsonb_array_elements_text(e->'group_by') x) using errcode = '22023'; end if;
    v := v || jsonb_build_object('group_by', v_gb);
  end if;
  return v;
end $$;

create function private.rpt_covers(p_tenant uuid, p_user uuid, p_campuses uuid[]) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v jsonb := private.campus_scope_state(p_tenant, p_user); c uuid;
begin
  if v->>'mode' = 'school_wide' then return true; end if;
  if v->>'mode' <> 'scoped' or p_campuses is null then return false; end if;
  foreach c in array p_campuses loop if not private.campus_allows_user(p_tenant, p_user, c) then return false; end if; end loop;
  return true;
end $$;

-- Runs one report for one person: access, scope, the report, suppression, a short cache. Returns the finished, safe result.
create function private.rpt_execute(p_tenant uuid, p_actor uuid, p_key text, p_params jsonb, p_use_cache boolean default true) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare e jsonb := private.rpt_entry(p_key); v_p jsonb; v_scope jsonb; v_campuses uuid[]; v_k integer; v_ck text; v_hit jsonb; v_raw jsonb; v_sup jsonb; v_rows jsonb; v_res jsonb; v_t timestamptz := clock_timestamp(); v_aware boolean;
begin
  if e is null then raise exception 'unknown report' using errcode = 'P0404'; end if;
  if not private.rpt_may(p_tenant, p_actor, p_key) then raise exception 'role is not allowed to run this report' using errcode = '42501'; end if;
  perform set_config('statement_timeout', '20000', true);
  v_p := private.rpt_canon(p_tenant, p_key, p_params);
  v_aware := (e->>'campus_aware')::boolean;
  v_scope := private.rpt_scope(p_tenant, p_actor, nullif(v_p->>'campus_id', '')::uuid, v_aware);
  if v_scope->'campus_ids' is not null and jsonb_typeof(v_scope->'campus_ids') = 'array' then select coalesce(array_agg(x::uuid), '{}') into v_campuses from jsonb_array_elements_text(v_scope->'campus_ids') x; end if;
  v_k := private.rpt_k(p_tenant);
  v_ck := md5(p_key || '|' || v_p::text || '|' || coalesce(v_campuses::text, '*') || '|' || v_k::text || '|' || (case when p_key in ('operations', 'events', 'campus_comparison') then p_actor::text else '' end));
  if p_use_cache then
    select c.result into v_hit from public.rpt_cache c where c.tenant_id = p_tenant and c.cache_key = v_ck and c.expires_at > now();
    if v_hit is not null then return jsonb_set(v_hit, '{meta,cached}', 'true'::jsonb); end if;
  end if;
  v_raw := case p_key
    when 'enrollment' then private.rpt_r_enrollment(p_tenant, v_p, v_campuses)
    when 'attendance' then private.rpt_r_attendance(p_tenant, v_p, v_campuses)
    when 'results' then private.rpt_r_results(p_tenant, v_p, v_campuses)
    when 'early_warning' then private.rpt_r_early_warning(p_tenant, v_p, v_campuses, v_k)
    when 'fees' then private.rpt_r_fees(p_tenant, p_actor, v_p, v_campuses)
    when 'admissions' then private.rpt_r_admissions(p_tenant, v_p)
    when 'staff' then private.rpt_r_staff(p_tenant, v_p, v_campuses)
    when 'staff_leave' then private.rpt_r_staff_leave(p_tenant, v_p, v_campuses)
    when 'transport' then private.rpt_r_transport(p_tenant, v_p)
    when 'inventory' then private.rpt_r_inventory(p_tenant)
    when 'operations' then private.rpt_r_operations(p_tenant, p_actor, v_p)
    when 'campus_comparison' then private.rpt_r_campus_comparison(p_tenant, p_actor)
    when 'events' then private.rpt_r_events(p_tenant, p_actor, v_p)
  end;
  if jsonb_array_length(v_raw->'rows') > 5000 then raise exception 'too many rows; narrow the filters' using errcode = '22023'; end if;
  v_sup := private.rpt_suppress_sections(v_raw->'rows', v_k, array(select jsonb_array_elements_text(v_raw->'keep')));
  v_rows := v_sup->'rows';
  v_res := jsonb_build_object('report', p_key, 'label', e->>'label', 'columns', v_raw->'columns', 'rows', v_rows,
    'meta', coalesce(v_raw->'meta', '{}'::jsonb) - case when (v_sup->>'suppressed_rows')::integer > 0 then 'total_applications' else '' end - case when (v_sup->>'suppressed_rows')::integer > 0 then 'conversion_rate_pct' else '' end
      || jsonb_build_object('params', v_p, 'min_group_size', v_k, 'suppressed_rows', (v_sup->>'suppressed_rows')::integer, 'row_count', jsonb_array_length(v_rows), 'cached', false, 'generated_at', now(),
           'campus_ids', case when v_campuses is null then null else to_jsonb(v_campuses) end, 'campus_filter_applied', v_campuses is not null,
           'note', 'Groups smaller than the minimum group size are withheld, and so are other groups needed to stop them being worked out.', 'duration_ms', (extract(epoch from clock_timestamp() - v_t) * 1000)::integer));
  if p_use_cache then
    insert into public.rpt_cache (tenant_id, cache_key, result, expires_at) values (p_tenant, v_ck, v_res, now() + interval '5 minutes')
      on conflict (tenant_id, cache_key) do update set result = excluded.result, expires_at = excluded.expires_at, created_at = now();
    delete from public.rpt_cache where tenant_id = p_tenant and expires_at < now() - interval '1 hour';
  end if;
  return v_res;
end $$;

create function private.rpt_log_run(p_tenant uuid, p_actor uuid, p_key text, p_trigger text, p_res jsonb, p_saved uuid default null, p_format text default null) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare v_id uuid;
begin
  insert into public.rpt_runs (tenant_id, report_key, saved_id, trigger, requested_by, requester_role, params, campus_ids, format, status, row_count, suppressed_rows, cached, duration_ms)
  values (p_tenant, p_key, p_saved, p_trigger, p_actor, coalesce(private.rpt_role(p_tenant, p_actor), 'unknown'), p_res->'meta'->'params',
          case when p_res->'meta'->'campus_ids' is null or jsonb_typeof(p_res->'meta'->'campus_ids') <> 'array' then null else array(select jsonb_array_elements_text(p_res->'meta'->'campus_ids')::uuid) end,
          p_format, 'done', coalesce((p_res->'meta'->>'row_count')::integer, 0), coalesce((p_res->'meta'->>'suppressed_rows')::integer, 0), coalesce((p_res->'meta'->>'cached')::boolean, false), (p_res->'meta'->>'duration_ms')::integer)
  returning id into v_id;
  return v_id;
end $$;

-- Guards against probing by volume: manual runs and exports per person per hour.
create function private.rpt_rate_ok(p_tenant uuid, p_actor uuid, p_trigger text, p_limit integer) returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  -- one person's runs are counted one at a time, so two requests at the same moment cannot both pass the last free slot
  perform pg_advisory_xact_lock(hashtextextended('rpt:' || p_tenant::text || ':' || p_actor::text || ':' || p_trigger, 0));
  if (select count(*) from public.rpt_runs r where r.tenant_id = p_tenant and r.requested_by = p_actor and r.trigger = p_trigger and r.created_at > now() - interval '1 hour') >= p_limit then
    raise exception 'too many reports in the last hour' using errcode = 'P0414';
  end if;
end $$;

-- ===========================================================================
-- 5. The reporting API (service role only)
-- ===========================================================================
create function public.report_catalog_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_role text := private.rpt_role(p_tenant_id, p_actor_id); v_scope jsonb;
begin
  if v_role is null then raise exception 'active tenant membership required' using errcode = '42501'; end if;
  v_scope := private.campus_scope_state(p_tenant_id, p_actor_id);
  return jsonb_build_object('role', v_role, 'campus_scope', v_scope->>'mode', 'min_group_size', private.rpt_k(p_tenant_id),
    'reports', coalesce((select jsonb_agg((e - 'roles') || jsonb_build_object('available', case e->>'key' when 'events' then to_regprocedure('public.activities_event_analytics_v1(uuid,uuid,date,date)') is not null else true end,
        'blocked_by_scope', coalesce(v_scope->>'mode' = 'scoped' and not (e->>'campus_aware')::boolean, false))) from jsonb_array_elements(private.rpt_catalog()) e where (e->'roles') ? v_role), '[]'::jsonb));
end $$;

create function public.report_run_v1(p_tenant_id uuid, p_actor_id uuid, p_key text, p_params jsonb default '{}'::jsonb, p_use_cache boolean default true) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_res jsonb; v_id uuid;
begin
  if not private.rpt_may(p_tenant_id, p_actor_id, p_key) then raise exception 'role is not allowed to run this report' using errcode = '42501'; end if;
  perform private.rpt_rate_ok(p_tenant_id, p_actor_id, 'manual', 300);
  v_res := private.rpt_execute(p_tenant_id, p_actor_id, p_key, p_params, p_use_cache);
  v_id := private.rpt_log_run(p_tenant_id, p_actor_id, p_key, 'manual', v_res);
  perform private.rpt_audit(p_tenant_id, p_actor_id, 'reports.run', 'rpt_runs', v_id, jsonb_build_object('report', p_key, 'rows', v_res->'meta'->'row_count', 'suppressed', v_res->'meta'->'suppressed_rows'));
  return v_res || jsonb_build_object('run_id', v_id);
end $$;

-- An export is a run that is audited as an export and rate-limited harder. The file itself is built by the service from this result: nothing the run did not already withhold can reach it.
create function public.report_export_v1(p_tenant_id uuid, p_actor_id uuid, p_key text, p_params jsonb, p_format text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_res jsonb; v_id uuid;
begin
  if p_format not in ('csv', 'xlsx') then raise exception 'format must be csv or xlsx' using errcode = '22023'; end if;
  if not private.rpt_may(p_tenant_id, p_actor_id, p_key) then raise exception 'role is not allowed to export this report' using errcode = '42501'; end if;
  perform private.rpt_rate_ok(p_tenant_id, p_actor_id, 'export', 30);
  v_res := private.rpt_execute(p_tenant_id, p_actor_id, p_key, p_params, false);
  v_id := private.rpt_log_run(p_tenant_id, p_actor_id, p_key, 'export', v_res, null, p_format);
  perform private.rpt_audit(p_tenant_id, p_actor_id, 'reports.export', 'rpt_runs', v_id, jsonb_build_object('report', p_key, 'format', p_format, 'rows', v_res->'meta'->'row_count', 'suppressed', v_res->'meta'->'suppressed_rows'));
  return v_res || jsonb_build_object('run_id', v_id);
end $$;

-- The principal's headline numbers: one cached call, campus-aware, small groups withheld, finance tiles only for roles that may see finance.
create function public.report_dashboard_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_role text := private.rpt_role(p_tenant_id, p_actor_id); v_campus uuid := nullif(p->>'campus_id', '')::uuid; v_scope jsonb; v_campuses uuid[]; v_k integer := private.rpt_k(p_tenant_id); v_ck text; v_hit jsonb;
        v_roll jsonb; v_small boolean; v_fin boolean; v_wide boolean; v_sess uuid; v_f jsonb; v_o jsonb; v_t jsonb; v_res jsonb;
begin
  if v_role is null or v_role not in ('super_admin', 'principal', 'admin_staff', 'accountant', 'trustee') then raise exception 'role is not allowed to see the dashboard' using errcode = '42501'; end if;
  v_scope := private.rpt_scope(p_tenant_id, p_actor_id, v_campus, true);
  if jsonb_typeof(v_scope->'campus_ids') = 'array' then select coalesce(array_agg(x::uuid), '{}') into v_campuses from jsonb_array_elements_text(v_scope->'campus_ids') x; end if;
  v_ck := md5('dashboard|' || v_role || '|' || coalesce(v_campuses::text, '*') || '|' || v_k::text);
  select c.result into v_hit from public.rpt_cache c where c.tenant_id = p_tenant_id and c.cache_key = v_ck and c.expires_at > now();
  if v_hit is not null then return jsonb_set(v_hit, '{meta,cached}', 'true'::jsonb); end if;
  v_roll := private.school_rollup(p_tenant_id, v_campuses, now());
  v_small := coalesce((v_roll->>'students')::bigint, 0) < v_k;
  v_fin := v_role in ('super_admin', 'principal', 'accountant', 'trustee');
  v_wide := v_campuses is null and v_role <> 'accountant';
  select a.id into v_sess from public.academic_sessions a where a.tenant_id = p_tenant_id and a.is_active order by a.starts_on desc limit 1;
  if v_wide and v_sess is not null then v_f := public.mis_admissions_funnel(p_tenant_id, v_sess); end if;
  if v_wide then v_o := public.ops_summary_data(p_tenant_id, p_actor_id, private.rpt_today()); end if;
  v_t := jsonb_build_object(
    'students', case when v_small then null else v_roll->'students' end,
    'seat_utilization_pct', case when v_small then null else v_roll->'seat_utilization_pct' end,
    'attendance_rate_pct_30d', case when v_small or v_role = 'accountant' then null else v_roll->'attendance_rate_pct' end,
    'staff', case when v_role in ('super_admin', 'principal', 'trustee') then v_roll->'staff' else null end,
    'students_per_staff', case when v_role in ('super_admin', 'principal', 'trustee') and not v_small then v_roll->'students_per_staff' else null end,
    'billed_paise', case when v_fin then v_roll->'billed_paise' end, 'collected_paise', case when v_fin then v_roll->'collected_paise' end,
    'outstanding_paise', case when v_fin then v_roll->'outstanding_paise' end, 'collection_rate_pct', case when v_fin then v_roll->'collection_rate_pct' end,
    'admission_applications', case when v_f is not null and (v_f->>'total_applications')::bigint >= v_k then v_f->'total_applications' end,
    'admission_conversion_pct', case when v_f is not null and (v_f->>'total_applications')::bigint >= v_k then v_f->'conversion_rate_pct' end,
    'operations_health_score', v_o->'latest'->'overall_score', 'operations_health_state', v_o->'latest'->'health_state',
    'open_operational_alerts', case when v_o is null then null else (select coalesce(sum(value::bigint), 0) from jsonb_each_text(v_o->'open_by_severity')) end,
    'low_stock_items', case when v_wide then (select count(*) from public.inventory_items i where i.tenant_id = p_tenant_id and i.is_active and i.reorder_level > 0 and i.current_qty <= i.reorder_level) end);
  v_res := jsonb_build_object('tiles', v_t, 'meta', jsonb_build_object('min_group_size', v_k, 'people_tiles_withheld', v_small, 'campus_ids', case when v_campuses is null then null else to_jsonb(v_campuses) end,
    'campus_filter_applied', v_campuses is not null, 'cached', false, 'generated_at', now(), 'role', v_role,
    'covers', case when v_wide then 'whole school' else 'your campuses only; school-level measures are not shown' end));
  insert into public.rpt_cache (tenant_id, cache_key, result, expires_at) values (p_tenant_id, v_ck, v_res, now() + interval '2 minutes')
    on conflict (tenant_id, cache_key) do update set result = excluded.result, expires_at = excluded.expires_at, created_at = now();
  return v_res;
end $$;

-- ===========================================================================
-- 6. Saved reports, schedules, subscriptions, snapshots, audit
-- ===========================================================================
create function private.rpt_next_run(p_cadence text, p_weekday integer, p_month_day integer, p_hour integer, p_from timestamptz) returns timestamptz
language plpgsql stable set search_path = '' as $$
declare d date := (p_from at time zone 'Asia/Kolkata')::date; i integer; c date; ts timestamptz;
begin
  for i in 0 .. 62 loop
    c := d + i;
    if p_cadence = 'daily' or (p_cadence = 'weekly' and extract(isodow from c) = p_weekday) or (p_cadence = 'monthly' and extract(day from c) = p_month_day) then
      ts := (c::timestamp + make_interval(hours => p_hour)) at time zone 'Asia/Kolkata';
      if ts > p_from then return ts; end if;
    end if;
  end loop;
  raise exception 'could not work out the next run' using errcode = '22023';
end $$;

create function private.rpt_saved_visible(p_tenant uuid, p_user uuid, p_saved_id uuid) returns public.rpt_saved
language plpgsql stable security definer set search_path = '' as $$
declare s public.rpt_saved; v_role text := private.rpt_role(p_tenant, p_user);
begin
  select * into s from public.rpt_saved x where x.tenant_id = p_tenant and x.id = p_saved_id;
  if not found or s.archived then raise exception 'saved report not found' using errcode = 'P0404'; end if;
  if s.owner_id <> p_user and not (v_role is not null and s.shared_roles @> array[v_role]) then raise exception 'saved report not found' using errcode = 'P0404'; end if;
  if not private.rpt_may(p_tenant, p_user, s.report_key) then raise exception 'role is not allowed to run this report' using errcode = '42501'; end if;
  return s;
end $$;

create function public.report_saved_save_v1(p_tenant_id uuid, p_actor_id uuid, p_id uuid, p_name text, p_key text, p_params jsonb, p_shared_roles text[], p_expected_version integer default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare e jsonb := private.rpt_entry(p_key); s public.rpt_saved; v_roles text[] := coalesce(p_shared_roles, '{}'); r text;
begin
  if e is null then raise exception 'unknown report' using errcode = 'P0404'; end if;
  if not private.rpt_may(p_tenant_id, p_actor_id, p_key) then raise exception 'role is not allowed to use this report' using errcode = '42501'; end if;
  perform private.rpt_canon(p_tenant_id, p_key, coalesce(p_params, '{}'::jsonb));
  foreach r in array v_roles loop if not (e->'roles') ? r then raise exception 'role % cannot see this report, so it cannot be shared with them', r using errcode = '22023'; end if; end loop;
  if p_name is null or char_length(btrim(p_name)) < 2 then raise exception 'name is required' using errcode = '22023'; end if;
  if p_id is null then
    begin
      insert into public.rpt_saved (tenant_id, owner_id, name, report_key, params, shared_roles) values (p_tenant_id, p_actor_id, btrim(p_name), p_key, coalesce(p_params, '{}'::jsonb), v_roles) returning * into s;
    exception when unique_violation then raise exception 'you already have a saved report with this name' using errcode = 'P0409'; end;
  else
    select * into s from public.rpt_saved where tenant_id = p_tenant_id and id = p_id for update;
    if not found or s.owner_id <> p_actor_id or s.archived then raise exception 'saved report not found' using errcode = 'P0404'; end if;
    if p_expected_version is not null and p_expected_version <> s.version then raise exception 'the saved report changed; reload it' using errcode = 'P0409'; end if;
    if s.report_key <> p_key then raise exception 'a saved report cannot change its report type' using errcode = '22023'; end if;
    begin
      update public.rpt_saved set name = btrim(p_name), params = coalesce(p_params, '{}'::jsonb), shared_roles = v_roles, version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = p_id returning * into s;
    exception when unique_violation then raise exception 'you already have a saved report with this name' using errcode = 'P0409'; end;
  end if;
  perform private.rpt_audit(p_tenant_id, p_actor_id, 'reports.saved_save', 'rpt_saved', s.id, jsonb_build_object('report', p_key, 'shared_roles', v_roles));
  return to_jsonb(s);
end $$;

create function public.report_saved_list_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_role text := private.rpt_role(p_tenant_id, p_actor_id);
begin
  if v_role is null then raise exception 'active tenant membership required' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(s) || jsonb_build_object('mine', s.owner_id = p_actor_id,
            'schedules', (select count(*) from public.rpt_schedules z where z.tenant_id = s.tenant_id and z.saved_id = s.id and z.active)) order by s.updated_at desc)
       from public.rpt_saved s where s.tenant_id = p_tenant_id and not s.archived and (s.owner_id = p_actor_id or s.shared_roles @> array[v_role]) and private.rpt_may(p_tenant_id, p_actor_id, s.report_key)), '[]'::jsonb);
end $$;

create function public.report_saved_archive_v1(p_tenant_id uuid, p_actor_id uuid, p_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare s public.rpt_saved;
begin
  select * into s from public.rpt_saved where tenant_id = p_tenant_id and id = p_id for update;
  if not found or s.owner_id <> p_actor_id or s.archived then raise exception 'saved report not found' using errcode = 'P0404'; end if;
  update public.rpt_saved set archived = true, version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = p_id returning * into s;
  update public.rpt_schedules set active = false, updated_at = now() where tenant_id = p_tenant_id and saved_id = p_id and active;
  perform private.rpt_audit(p_tenant_id, p_actor_id, 'reports.saved_archive', 'rpt_saved', p_id, jsonb_build_object('report', s.report_key));
  return to_jsonb(s);
end $$;

create function public.report_saved_run_v1(p_tenant_id uuid, p_actor_id uuid, p_id uuid, p_format text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare s public.rpt_saved := private.rpt_saved_visible(p_tenant_id, p_actor_id, p_id); v_res jsonb; v_run uuid; v_trigger text := case when p_format is null then 'manual' else 'export' end;
begin
  if p_format is not null and p_format not in ('csv', 'xlsx') then raise exception 'format must be csv or xlsx' using errcode = '22023'; end if;
  perform private.rpt_rate_ok(p_tenant_id, p_actor_id, v_trigger, case when p_format is null then 300 else 30 end);
  v_res := private.rpt_execute(p_tenant_id, p_actor_id, s.report_key, s.params, p_format is null);
  v_run := private.rpt_log_run(p_tenant_id, p_actor_id, s.report_key, v_trigger, v_res, s.id, p_format);
  perform private.rpt_audit(p_tenant_id, p_actor_id, case when p_format is null then 'reports.run' else 'reports.export' end, 'rpt_runs', v_run, jsonb_build_object('report', s.report_key, 'saved', s.id, 'rows', v_res->'meta'->'row_count', 'suppressed', v_res->'meta'->'suppressed_rows'));
  return v_res || jsonb_build_object('run_id', v_run, 'saved_id', s.id, 'saved_name', s.name);
end $$;

create function public.report_schedule_save_v1(p_tenant_id uuid, p_actor_id uuid, p_saved_id uuid, p_cadence text, p_weekday integer, p_month_day integer, p_hour_ist integer, p_format text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare s public.rpt_saved; z public.rpt_schedules; v_next timestamptz;
begin
  select * into s from public.rpt_saved where tenant_id = p_tenant_id and id = p_saved_id and not archived;
  if not found or s.owner_id <> p_actor_id then raise exception 'saved report not found' using errcode = 'P0404'; end if;
  if not private.rpt_may(p_tenant_id, p_actor_id, s.report_key) then raise exception 'role is not allowed to schedule this report' using errcode = '42501'; end if;
  if p_cadence not in ('daily', 'weekly', 'monthly') then raise exception 'cadence must be daily, weekly or monthly' using errcode = '22023'; end if;
  if (p_cadence = 'weekly') <> (p_weekday is not null) or (p_cadence = 'monthly') <> (p_month_day is not null) then raise exception 'weekday goes with weekly and month_day with monthly' using errcode = '22023'; end if;
  if coalesce(p_format, 'csv') not in ('csv', 'xlsx') or coalesce(p_hour_ist, 7) not between 0 and 23 or coalesce(p_weekday, 1) not between 1 and 7 or coalesce(p_month_day, 1) not between 1 and 28 then raise exception 'invalid schedule' using errcode = '22023'; end if;
  if (select count(*) from public.rpt_schedules x where x.tenant_id = p_tenant_id and x.created_by = p_actor_id and x.active) >= 20 then raise exception 'too many active schedules' using errcode = 'P0413'; end if;
  v_next := private.rpt_next_run(p_cadence, p_weekday, p_month_day, coalesce(p_hour_ist, 7), now());
  insert into public.rpt_schedules (tenant_id, saved_id, cadence, weekday, month_day, hour_ist, format, next_run_at, created_by)
  values (p_tenant_id, p_saved_id, p_cadence, p_weekday, p_month_day, coalesce(p_hour_ist, 7), coalesce(p_format, 'csv'), v_next, p_actor_id) returning * into z;
  insert into public.rpt_subscriptions (tenant_id, schedule_id, user_id) values (p_tenant_id, z.id, p_actor_id);
  perform private.rpt_audit(p_tenant_id, p_actor_id, 'reports.schedule_save', 'rpt_schedules', z.id, jsonb_build_object('report', s.report_key, 'cadence', p_cadence));
  return to_jsonb(z);
end $$;

create function public.report_schedule_list_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if private.rpt_role(p_tenant_id, p_actor_id) is null then raise exception 'active tenant membership required' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(z) || jsonb_build_object('saved_name', s.name, 'report_key', s.report_key, 'mine', z.created_by = p_actor_id,
            'subscribed', exists (select 1 from public.rpt_subscriptions u where u.tenant_id = z.tenant_id and u.schedule_id = z.id and u.user_id = p_actor_id),
            'subscribers', case when z.created_by = p_actor_id then (select count(*) from public.rpt_subscriptions u where u.tenant_id = z.tenant_id and u.schedule_id = z.id) end) order by z.next_run_at)
      from public.rpt_schedules z join public.rpt_saved s on s.tenant_id = z.tenant_id and s.id = z.saved_id
     where z.tenant_id = p_tenant_id and not s.archived and (z.created_by = p_actor_id or exists (select 1 from public.rpt_subscriptions u where u.tenant_id = z.tenant_id and u.schedule_id = z.id and u.user_id = p_actor_id)
            or (s.shared_roles @> array[private.rpt_role(p_tenant_id, p_actor_id)] and private.rpt_may(p_tenant_id, p_actor_id, s.report_key)))), '[]'::jsonb);
end $$;

create function public.report_schedule_set_active_v1(p_tenant_id uuid, p_actor_id uuid, p_id uuid, p_active boolean) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare z public.rpt_schedules;
begin
  select * into z from public.rpt_schedules where tenant_id = p_tenant_id and id = p_id for update;
  if not found or z.created_by <> p_actor_id then raise exception 'schedule not found' using errcode = 'P0404'; end if;
  update public.rpt_schedules set active = p_active, failure_count = case when p_active then 0 else failure_count end,
    next_run_at = case when p_active then private.rpt_next_run(z.cadence, z.weekday, z.month_day, z.hour_ist, now()) else next_run_at end, updated_at = now()
   where tenant_id = p_tenant_id and id = p_id returning * into z;
  perform private.rpt_audit(p_tenant_id, p_actor_id, 'reports.schedule_active', 'rpt_schedules', p_id, jsonb_build_object('active', p_active));
  return to_jsonb(z);
end $$;

create function public.report_subscribe_v1(p_tenant_id uuid, p_actor_id uuid, p_schedule_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare z public.rpt_schedules; s public.rpt_saved;
begin
  select * into z from public.rpt_schedules where tenant_id = p_tenant_id and id = p_schedule_id;
  if not found then raise exception 'schedule not found' using errcode = 'P0404'; end if;
  s := private.rpt_saved_visible(p_tenant_id, p_actor_id, z.saved_id);
  perform private.rpt_scope(p_tenant_id, p_actor_id, null, (private.rpt_entry(s.report_key)->>'campus_aware')::boolean);
  insert into public.rpt_subscriptions (tenant_id, schedule_id, user_id) values (p_tenant_id, p_schedule_id, p_actor_id) on conflict do nothing;
  perform private.rpt_audit(p_tenant_id, p_actor_id, 'reports.subscribe', 'rpt_schedules', p_schedule_id, '{}'::jsonb);
  return jsonb_build_object('schedule_id', p_schedule_id, 'subscribed', true);
end $$;

create function public.report_unsubscribe_v1(p_tenant_id uuid, p_actor_id uuid, p_schedule_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  delete from public.rpt_subscriptions where tenant_id = p_tenant_id and schedule_id = p_schedule_id and user_id = p_actor_id;
  perform private.rpt_audit(p_tenant_id, p_actor_id, 'reports.unsubscribe', 'rpt_schedules', p_schedule_id, '{}'::jsonb);
  return jsonb_build_object('schedule_id', p_schedule_id, 'subscribed', false);
end $$;

-- Own runs, plus finished scheduled snapshots this person is subscribed to, still allowed by their role and campus scope.
create function public.report_runs_list_v1(p_tenant_id uuid, p_actor_id uuid, p_limit integer default 50) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if private.rpt_role(p_tenant_id, p_actor_id) is null then raise exception 'active tenant membership required' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(x order by (x->>'created_at') desc) from (
    select jsonb_build_object('id', r.id, 'report_key', r.report_key, 'trigger', r.trigger, 'format', r.format, 'status', r.status, 'row_count', r.row_count, 'suppressed_rows', r.suppressed_rows,
             'created_at', r.created_at, 'saved_id', r.saved_id, 'schedule_id', r.schedule_id, 'has_snapshot', r.result is not null and (r.expires_at is null or r.expires_at > now()), 'expires_at', r.expires_at, 'mine', r.requested_by = p_actor_id) as x
      from public.rpt_runs r
     where r.tenant_id = p_tenant_id and (r.requested_by = p_actor_id
         or (r.schedule_id is not null and r.status = 'done' and exists (select 1 from public.rpt_subscriptions u where u.tenant_id = r.tenant_id and u.schedule_id = r.schedule_id and u.user_id = p_actor_id)
             and private.rpt_may(p_tenant_id, p_actor_id, r.report_key) and private.rpt_covers(p_tenant_id, p_actor_id, r.campus_ids)))
     order by r.created_at desc limit least(greatest(coalesce(p_limit, 50), 1), 200)) t), '[]'::jsonb);
end $$;

create function public.report_run_get_v1(p_tenant_id uuid, p_actor_id uuid, p_run_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare r public.rpt_runs;
begin
  select * into r from public.rpt_runs where tenant_id = p_tenant_id and id = p_run_id;
  if not found then raise exception 'run not found' using errcode = 'P0404'; end if;
  if r.requested_by <> p_actor_id then
    if r.schedule_id is null or not exists (select 1 from public.rpt_subscriptions u where u.tenant_id = r.tenant_id and u.schedule_id = r.schedule_id and u.user_id = p_actor_id)
       or not private.rpt_may(p_tenant_id, p_actor_id, r.report_key) or not private.rpt_covers(p_tenant_id, p_actor_id, r.campus_ids) then raise exception 'run not found' using errcode = 'P0404'; end if;
  elsif not private.rpt_may(p_tenant_id, p_actor_id, r.report_key) then raise exception 'role is not allowed to see this report' using errcode = '42501'; end if;
  if r.result is null or (r.expires_at is not null and r.expires_at <= now()) then raise exception 'this report was not kept or has expired; run it again' using errcode = 'P0404'; end if;
  perform private.rpt_audit(p_tenant_id, p_actor_id, 'reports.snapshot_read', 'rpt_runs', p_run_id, jsonb_build_object('report', r.report_key));
  return r.result || jsonb_build_object('run_id', r.id, 'snapshot', true);
end $$;

-- Cron: run every schedule that is due, as the person who owns it, once per due time. Failures are counted; three in a row pause the schedule.
create function public.report_run_due_v1(p_tenant_id uuid, p_limit integer default 25) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare z record; v_res jsonb; v_run uuid; v_ok integer := 0; v_fail integer := 0; v_skip integer := 0; v_saved public.rpt_saved; u record; v_purged integer; v_due timestamptz;
begin
  for z in select * from public.rpt_schedules where tenant_id = p_tenant_id and active and next_run_at <= now() order by next_run_at limit least(greatest(coalesce(p_limit, 25), 1), 100) for update skip locked loop
    v_due := z.next_run_at;
    begin
      select * into v_saved from public.rpt_saved where tenant_id = p_tenant_id and id = z.saved_id;
      if not found or v_saved.archived then raise exception 'the saved report is gone'; end if;
      v_res := private.rpt_execute(p_tenant_id, z.created_by, v_saved.report_key, v_saved.params, false);
      insert into public.rpt_runs (tenant_id, report_key, saved_id, schedule_id, scheduled_for, trigger, requested_by, requester_role, params, campus_ids, format, status, row_count, suppressed_rows, duration_ms, result, expires_at)
      values (p_tenant_id, v_saved.report_key, v_saved.id, z.id, v_due, 'schedule', z.created_by, coalesce(private.rpt_role(p_tenant_id, z.created_by), 'unknown'), v_res->'meta'->'params',
              case when v_res->'meta'->'campus_ids' is null or jsonb_typeof(v_res->'meta'->'campus_ids') <> 'array' then null else array(select jsonb_array_elements_text(v_res->'meta'->'campus_ids')::uuid) end,
              z.format, 'done', (v_res->'meta'->>'row_count')::integer, (v_res->'meta'->>'suppressed_rows')::integer, (v_res->'meta'->>'duration_ms')::integer, v_res, now() + interval '30 days')
      on conflict (tenant_id, schedule_id, scheduled_for) where schedule_id is not null do nothing returning id into v_run;
      if v_run is null then v_skip := v_skip + 1;
      else
        for u in select sb.user_id from public.rpt_subscriptions sb where sb.tenant_id = p_tenant_id and sb.schedule_id = z.id loop
          if private.rpt_may(p_tenant_id, u.user_id, v_saved.report_key)
             and private.rpt_covers(p_tenant_id, u.user_id, case when v_res->'meta'->'campus_ids' is null or jsonb_typeof(v_res->'meta'->'campus_ids') <> 'array' then null else array(select jsonb_array_elements_text(v_res->'meta'->'campus_ids')::uuid) end) then
            perform private.notify(p_tenant_id, u.user_id, 'system', 'Scheduled report ready: ' || v_saved.name, 'Your ' || z.cadence || ' report is ready to open in Reports.', '/reports/runs/' || v_run::text);
          end if;
        end loop;
        perform private.rpt_audit(p_tenant_id, z.created_by, 'reports.scheduled_run', 'rpt_runs', v_run, jsonb_build_object('report', v_saved.report_key, 'schedule', z.id));
        v_ok := v_ok + 1;
      end if;
      update public.rpt_schedules set last_run_at = now(), failure_count = 0, next_run_at = private.rpt_next_run(z.cadence, z.weekday, z.month_day, z.hour_ist, greatest(now(), v_due)), updated_at = now() where tenant_id = p_tenant_id and id = z.id;
    exception when others then
      v_fail := v_fail + 1;
      insert into public.rpt_runs (tenant_id, report_key, saved_id, schedule_id, scheduled_for, trigger, requested_by, requester_role, format, status, error)
      values (p_tenant_id, coalesce(v_saved.report_key, 'unknown'), z.saved_id, z.id, v_due, 'schedule', z.created_by, coalesce(private.rpt_role(p_tenant_id, z.created_by), 'unknown'), z.format, 'failed', left(sqlerrm, 300))
      on conflict (tenant_id, schedule_id, scheduled_for) where schedule_id is not null do nothing;
      update public.rpt_schedules set failure_count = failure_count + 1, active = (failure_count + 1) < 3, next_run_at = private.rpt_next_run(z.cadence, z.weekday, z.month_day, z.hour_ist, greatest(now(), v_due)), updated_at = now() where tenant_id = p_tenant_id and id = z.id;
    end;
    v_run := null;
  end loop;
  update public.rpt_runs set result = null where tenant_id = p_tenant_id and result is not null and expires_at < now();
  get diagnostics v_purged = row_count;
  delete from public.rpt_cache where tenant_id = p_tenant_id and expires_at < now();
  return jsonb_build_object('ran', v_ok, 'failed', v_fail, 'already_done', v_skip, 'snapshots_expired', v_purged);
end $$;

create function public.report_audit_list_v1(p_tenant_id uuid, p_actor_id uuid, p_from timestamptz default null, p_to timestamptz default null, p_limit integer default 100) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if private.rpt_role(p_tenant_id, p_actor_id) not in ('super_admin', 'principal') then raise exception 'only the principal or an administrator can see the report audit' using errcode = '42501'; end if;
  return jsonb_build_object('runs', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'report_key', r.report_key, 'trigger', r.trigger, 'format', r.format, 'requested_by', r.requested_by, 'requester_role', r.requester_role,
        'campus_ids', r.campus_ids, 'params', r.params, 'row_count', r.row_count, 'suppressed_rows', r.suppressed_rows, 'status', r.status, 'cached', r.cached, 'created_at', r.created_at) order by r.created_at desc)
     from (select * from public.rpt_runs x where x.tenant_id = p_tenant_id and (p_from is null or x.created_at >= p_from) and (p_to is null or x.created_at < p_to) order by x.created_at desc limit least(greatest(coalesce(p_limit, 100), 1), 500)) r), '[]'::jsonb),
    'exports_last_24h', (select count(*) from public.rpt_runs x where x.tenant_id = p_tenant_id and x.trigger = 'export' and x.created_at > now() - interval '24 hours'));
end $$;

-- ===========================================================================
-- 7. Grants: the service role only
-- ===========================================================================
revoke all on function private.rpt_catalog() from public, anon, authenticated;
grant execute on function private.rpt_catalog() to service_role;
revoke all on function private.rpt_entry(text) from public, anon, authenticated;
grant execute on function private.rpt_entry(text) to service_role;
revoke all on function private.rpt_role(uuid,uuid) from public, anon, authenticated;
grant execute on function private.rpt_role(uuid,uuid) to service_role;
revoke all on function private.rpt_may(uuid,uuid,text) from public, anon, authenticated;
grant execute on function private.rpt_may(uuid,uuid,text) to service_role;
revoke all on function private.rpt_k(uuid) from public, anon, authenticated;
grant execute on function private.rpt_k(uuid) to service_role;
revoke all on function private.rpt_scope(uuid,uuid,uuid,boolean) from public, anon, authenticated;
grant execute on function private.rpt_scope(uuid,uuid,uuid,boolean) to service_role;
revoke all on function private.rpt_suppress(jsonb,integer,text[]) from public, anon, authenticated;
grant execute on function private.rpt_suppress(jsonb,integer,text[]) to service_role;
revoke all on function private.rpt_cell(bigint,integer) from public, anon, authenticated;
grant execute on function private.rpt_cell(bigint,integer) to service_role;
revoke all on function private.rpt_students(uuid,uuid,uuid,uuid,uuid[]) from public, anon, authenticated;
grant execute on function private.rpt_students(uuid,uuid,uuid,uuid,uuid[]) to service_role;
revoke all on function private.rpt_today() from public, anon, authenticated;
grant execute on function private.rpt_today() to service_role;
revoke all on function private.rpt_dim(text,text,text,text,text,boolean,date,text,date) from public, anon, authenticated;
grant execute on function private.rpt_dim(text,text,text,text,text,boolean,date,text,date) to service_role;
revoke all on function private.rpt_r_enrollment(uuid,jsonb,uuid[]) from public, anon, authenticated;
grant execute on function private.rpt_r_enrollment(uuid,jsonb,uuid[]) to service_role;
revoke all on function private.rpt_r_attendance(uuid,jsonb,uuid[]) from public, anon, authenticated;
grant execute on function private.rpt_r_attendance(uuid,jsonb,uuid[]) to service_role;
revoke all on function private.rpt_r_results(uuid,jsonb,uuid[]) from public, anon, authenticated;
grant execute on function private.rpt_r_results(uuid,jsonb,uuid[]) to service_role;
revoke all on function private.rpt_r_early_warning(uuid,jsonb,uuid[],integer) from public, anon, authenticated;
grant execute on function private.rpt_r_early_warning(uuid,jsonb,uuid[],integer) to service_role;
revoke all on function private.rpt_r_fees(uuid,uuid,jsonb,uuid[]) from public, anon, authenticated;
grant execute on function private.rpt_r_fees(uuid,uuid,jsonb,uuid[]) to service_role;
revoke all on function private.rpt_r_admissions(uuid,jsonb) from public, anon, authenticated;
grant execute on function private.rpt_r_admissions(uuid,jsonb) to service_role;
revoke all on function private.rpt_staff_base(uuid,uuid[]) from public, anon, authenticated;
grant execute on function private.rpt_staff_base(uuid,uuid[]) to service_role;
revoke all on function private.rpt_r_staff(uuid,jsonb,uuid[]) from public, anon, authenticated;
grant execute on function private.rpt_r_staff(uuid,jsonb,uuid[]) to service_role;
revoke all on function private.rpt_r_staff_leave(uuid,jsonb,uuid[]) from public, anon, authenticated;
grant execute on function private.rpt_r_staff_leave(uuid,jsonb,uuid[]) to service_role;
revoke all on function private.rpt_r_transport(uuid,jsonb) from public, anon, authenticated;
grant execute on function private.rpt_r_transport(uuid,jsonb) to service_role;
revoke all on function private.rpt_r_inventory(uuid) from public, anon, authenticated;
grant execute on function private.rpt_r_inventory(uuid) to service_role;
revoke all on function private.rpt_r_operations(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function private.rpt_r_operations(uuid,uuid,jsonb) to service_role;
revoke all on function private.rpt_r_campus_comparison(uuid,uuid) from public, anon, authenticated;
grant execute on function private.rpt_r_campus_comparison(uuid,uuid) to service_role;
revoke all on function private.rpt_r_events(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function private.rpt_r_events(uuid,uuid,jsonb) to service_role;
revoke all on function private.rpt_audit(uuid,uuid,text,text,uuid,jsonb) from public, anon, authenticated;
grant execute on function private.rpt_audit(uuid,uuid,text,text,uuid,jsonb) to service_role;
revoke all on function private.rpt_canon(uuid,text,jsonb) from public, anon, authenticated;
grant execute on function private.rpt_canon(uuid,text,jsonb) to service_role;
revoke all on function private.rpt_covers(uuid,uuid,uuid[]) from public, anon, authenticated;
grant execute on function private.rpt_covers(uuid,uuid,uuid[]) to service_role;
revoke all on function private.rpt_execute(uuid,uuid,text,jsonb,boolean) from public, anon, authenticated;
grant execute on function private.rpt_execute(uuid,uuid,text,jsonb,boolean) to service_role;
revoke all on function private.rpt_log_run(uuid,uuid,text,text,jsonb,uuid,text) from public, anon, authenticated;
grant execute on function private.rpt_log_run(uuid,uuid,text,text,jsonb,uuid,text) to service_role;
revoke all on function private.rpt_rate_ok(uuid,uuid,text,integer) from public, anon, authenticated;
grant execute on function private.rpt_rate_ok(uuid,uuid,text,integer) to service_role;
revoke all on function public.report_catalog_v1(uuid,uuid) from public, anon, authenticated;
grant execute on function public.report_catalog_v1(uuid,uuid) to service_role;
revoke all on function public.report_run_v1(uuid,uuid,text,jsonb,boolean) from public, anon, authenticated;
grant execute on function public.report_run_v1(uuid,uuid,text,jsonb,boolean) to service_role;
revoke all on function public.report_export_v1(uuid,uuid,text,jsonb,text) from public, anon, authenticated;
grant execute on function public.report_export_v1(uuid,uuid,text,jsonb,text) to service_role;
revoke all on function public.report_dashboard_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.report_dashboard_v1(uuid,uuid,jsonb) to service_role;
revoke all on function private.rpt_next_run(text,integer,integer,integer,timestamptz) from public, anon, authenticated;
grant execute on function private.rpt_next_run(text,integer,integer,integer,timestamptz) to service_role;
revoke all on function private.rpt_saved_visible(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function private.rpt_saved_visible(uuid,uuid,uuid) to service_role;
revoke all on function public.report_saved_save_v1(uuid,uuid,uuid,text,text,jsonb,text[],integer) from public, anon, authenticated;
grant execute on function public.report_saved_save_v1(uuid,uuid,uuid,text,text,jsonb,text[],integer) to service_role;
revoke all on function public.report_saved_list_v1(uuid,uuid) from public, anon, authenticated;
grant execute on function public.report_saved_list_v1(uuid,uuid) to service_role;
revoke all on function public.report_saved_archive_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.report_saved_archive_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.report_saved_run_v1(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.report_saved_run_v1(uuid,uuid,uuid,text) to service_role;
revoke all on function public.report_schedule_save_v1(uuid,uuid,uuid,text,integer,integer,integer,text) from public, anon, authenticated;
grant execute on function public.report_schedule_save_v1(uuid,uuid,uuid,text,integer,integer,integer,text) to service_role;
revoke all on function public.report_schedule_list_v1(uuid,uuid) from public, anon, authenticated;
grant execute on function public.report_schedule_list_v1(uuid,uuid) to service_role;
revoke all on function public.report_schedule_set_active_v1(uuid,uuid,uuid,boolean) from public, anon, authenticated;
grant execute on function public.report_schedule_set_active_v1(uuid,uuid,uuid,boolean) to service_role;
revoke all on function public.report_subscribe_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.report_subscribe_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.report_unsubscribe_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.report_unsubscribe_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.report_runs_list_v1(uuid,uuid,integer) from public, anon, authenticated;
grant execute on function public.report_runs_list_v1(uuid,uuid,integer) to service_role;
revoke all on function public.report_run_get_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.report_run_get_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.report_run_due_v1(uuid,integer) from public, anon, authenticated;
grant execute on function public.report_run_due_v1(uuid,integer) to service_role;
revoke all on function public.report_audit_list_v1(uuid,uuid,timestamptz,timestamptz,integer) from public, anon, authenticated;
grant execute on function public.report_audit_list_v1(uuid,uuid,timestamptz,timestamptz,integer) to service_role;
revoke all on function private.rpt_suppress_sections(jsonb,integer,text[]) from public, anon, authenticated;
grant execute on function private.rpt_suppress_sections(jsonb,integer,text[]) to service_role;
