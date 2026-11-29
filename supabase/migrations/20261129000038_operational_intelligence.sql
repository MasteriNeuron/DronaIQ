-- DronaIQ Operational Intelligence / 038 — deterministic campus early-warning, data health and an explainable ops score.
--
-- Additive only. Reads the 031-033 campus tables through aggregate "feed" RPCs and stores:
--   ops_rule_configurations (versioned rules), ops_scan_runs (history and a one-scan-at-a-time lock),
--   ops_health_snapshots (immutable), ops_alerts (race-safe lifecycle).
-- Invariants:
--  * Clients are SELECT-only; every write is a SECURITY DEFINER RPC (search_path pinned) executable by service_role only.
--  * Nothing here scores missing, stale or failed data as healthy: a snapshot with too little coverage has a NULL score.
--  * Alerts are neutral review prompts. Titles and summaries cannot hold a long digit run (a phone number), and the scanners
--    never put a person's name, id or any medical detail into an alert.
--  * Alert changes are compare-and-set on `version`; a re-scan refreshes an alert and never reopens a dismissed one.
-- SQLSTATEs: P0404 not found, P0409 conflict or stale version, 22023 invalid, 42501 not allowed.

create table public.ops_rule_configurations (
  id                     uuid primary key default gen_random_uuid(),
  tenant_id              uuid not null references public.tenants(id) on delete cascade,
  rule_id                text not null,
  rule_version           integer not null,
  domain                 text not null,
  enabled                boolean not null default true,
  threshold_json         jsonb not null default '{}'::jsonb,
  evaluation_window_days integer not null,
  severity_policy        jsonb not null default '{}'::jsonb,
  effective_from         timestamptz not null default now(),
  effective_until        timestamptz,
  updated_by             uuid,
  created_at             timestamptz not null default now(),
  constraint ops_rules_domain check (domain in ('staffing', 'inventory', 'assets', 'library', 'gate', 'welfare', 'data_quality')),
  constraint ops_rules_version check (rule_version >= 1),
  constraint ops_rules_window check (evaluation_window_days between 1 and 365),
  constraint ops_rules_json check (jsonb_typeof(threshold_json) = 'object' and jsonb_typeof(severity_policy) = 'object'),
  constraint ops_rules_unique_version unique (tenant_id, rule_id, rule_version)
);
create unique index ops_rules_one_current on public.ops_rule_configurations (tenant_id, rule_id) where effective_until is null;
create index ops_rules_domain_idx on public.ops_rule_configurations (tenant_id, domain, rule_id);

create table public.ops_scan_runs (
  id                     uuid primary key default gen_random_uuid(),
  tenant_id              uuid not null references public.tenants(id) on delete cascade,
  scan_type              text not null default 'full',
  ruleset_version        text not null,
  status                 text not null default 'running',
  domains_evaluated_json jsonb not null default '[]'::jsonb,
  records_examined       integer not null default 0,
  alerts_created         integer not null default 0,
  alerts_updated         integer not null default 0,
  freshness_json         jsonb not null default '{}'::jsonb,
  errors_json            jsonb not null default '[]'::jsonb,
  duration_ms            integer,
  trigger_type           text not null default 'manual',
  triggered_by           uuid,
  started_at             timestamptz not null default now(),
  completed_at           timestamptz,
  constraint ops_runs_type check (scan_type in ('full')),
  constraint ops_runs_status check (status in ('queued', 'running', 'completed', 'completed_with_warnings', 'failed', 'cancelled')),
  constraint ops_runs_trigger check (trigger_type in ('manual', 'scheduled')),
  constraint ops_runs_json check (jsonb_typeof(domains_evaluated_json) = 'array' and jsonb_typeof(freshness_json) = 'object' and jsonb_typeof(errors_json) = 'array'),
  constraint ops_runs_tenant_id_id unique (tenant_id, id)
);
-- One active scan per school: a second concurrent start is refused by the database, not by a check that can race.
create unique index ops_runs_one_active on public.ops_scan_runs (tenant_id, scan_type) where status in ('queued', 'running');
create index ops_runs_tenant_time_idx on public.ops_scan_runs (tenant_id, started_at desc);

create table public.ops_health_snapshots (
  id                    uuid primary key default gen_random_uuid(),
  tenant_id             uuid not null references public.tenants(id) on delete cascade,
  scan_run_id           uuid not null,
  snapshot_date         date not null,
  health_state          text not null,
  overall_score         integer,
  ruleset_version       text not null,
  weights_version       text not null,
  domain_scores_json    jsonb not null default '{}'::jsonb,
  domain_coverage_json  jsonb not null default '{}'::jsonb,
  domain_freshness_json jsonb not null default '{}'::jsonb,
  alert_counts_json     jsonb not null default '{}'::jsonb,
  metrics_json          jsonb not null default '{}'::jsonb,
  computed_by           uuid,
  computed_at           timestamptz not null default now(),
  constraint ops_snap_state check (health_state in ('healthy', 'attention', 'at_risk', 'insufficient_data')),
  constraint ops_snap_score check (overall_score is null or overall_score between 0 and 100),
  -- an unscored snapshot is "insufficient_data"; a scored one is never that. Missing data is never turned into a number.
  constraint ops_snap_null_matches_state check ((health_state = 'insufficient_data') = (overall_score is null)),
  constraint ops_snap_json check (jsonb_typeof(domain_scores_json) = 'object' and jsonb_typeof(domain_coverage_json) = 'object' and jsonb_typeof(domain_freshness_json) = 'object'
    and jsonb_typeof(alert_counts_json) = 'object' and jsonb_typeof(metrics_json) = 'object'),
  constraint ops_snap_one_per_run unique (tenant_id, scan_run_id),
  foreign key (tenant_id, scan_run_id) references public.ops_scan_runs (tenant_id, id) on delete cascade
);
create index ops_snap_tenant_date_idx on public.ops_health_snapshots (tenant_id, snapshot_date desc, computed_at desc);

create function private.ops_snapshot_immutable()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if pg_trigger_depth() < 2 then raise exception 'health snapshots are immutable' using errcode = '42501'; end if;
  return old;
end $$;
revoke all on function private.ops_snapshot_immutable() from public, anon, authenticated;
create trigger ops_snapshots_immutable before update or delete on public.ops_health_snapshots for each row execute function private.ops_snapshot_immutable();

create table public.ops_alerts (
  id                uuid primary key default gen_random_uuid(),
  tenant_id         uuid not null references public.tenants(id) on delete cascade,
  domain            text not null,
  severity          text not null,
  signal_type       text not null,
  rule_id           text not null,
  rule_version      integer not null default 0,
  dedupe_key        text not null,
  title             text not null,
  summary           text not null,
  evidence_json     jsonb not null default '{}'::jsonb,
  related_alert_ids uuid[] not null default '{}'::uuid[],
  status            text not null default 'open',
  version           integer not null default 1,
  occurrence_count  integer not null default 1,
  first_seen_at     timestamptz not null default now(),
  last_seen_at      timestamptz not null default now(),
  assigned_to       uuid,
  acknowledged_by   uuid,
  acknowledged_at   timestamptz,
  due_at            timestamptz,
  resolved_by       uuid,
  resolved_at       timestamptz,
  dismissed_at      timestamptz,
  resolution_type   text,
  resolution_note   text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint ops_alerts_domain check (domain in ('staffing', 'inventory', 'assets', 'library', 'gate', 'welfare', 'data_quality')),
  constraint ops_alerts_severity check (severity in ('info', 'attention', 'high')),
  constraint ops_alerts_signal check (signal_type in ('observed_exception', 'recurring_pattern', 'early_warning')),
  constraint ops_alerts_status check (status in ('open', 'acknowledged', 'resolved', 'dismissed')),
  constraint ops_alerts_resolution_type check (resolution_type is null or resolution_type in ('completed', 'no_longer_applicable', 'false_positive', 'auto_cleared', 'dismissed_by_reviewer')),
  constraint ops_alerts_closed_fields check ((status <> 'resolved' or resolved_at is not null) and (status <> 'dismissed' or dismissed_at is not null)),
  constraint ops_alerts_json check (jsonb_typeof(evidence_json) = 'object'),
  constraint ops_alerts_counts check (version >= 1 and occurrence_count >= 1),
  -- a phone-number-length digit run in free text is refused: alerts describe the situation, never a person
  constraint ops_alerts_text_no_phone check (title !~ '[0-9]{10}' and summary !~ '[0-9]{10}'),
  constraint ops_alerts_text_len check (length(btrim(title)) between 1 and 200 and length(btrim(summary)) between 1 and 1000),
  constraint ops_alerts_tenant_id_id unique (tenant_id, id)
);
create unique index ops_alerts_one_active_per_key on public.ops_alerts (tenant_id, dedupe_key) where status in ('open', 'acknowledged');
create index ops_alerts_tenant_status_idx on public.ops_alerts (tenant_id, status, domain, severity);
create index ops_alerts_tenant_seen_idx on public.ops_alerts (tenant_id, last_seen_at desc);
create index ops_alerts_tenant_key_idx on public.ops_alerts (tenant_id, dedupe_key, last_seen_at desc);

-- ---------------------------------------------------------------------------
-- RLS: select only
-- ---------------------------------------------------------------------------
alter table public.ops_rule_configurations enable row level security;
alter table public.ops_rule_configurations force  row level security;
alter table public.ops_scan_runs           enable row level security;
alter table public.ops_scan_runs           force  row level security;
alter table public.ops_health_snapshots    enable row level security;
alter table public.ops_health_snapshots    force  row level security;
alter table public.ops_alerts              enable row level security;
alter table public.ops_alerts              force  row level security;

revoke all on public.ops_rule_configurations, public.ops_scan_runs, public.ops_health_snapshots, public.ops_alerts from public, anon, authenticated;
grant select on public.ops_rule_configurations, public.ops_scan_runs, public.ops_health_snapshots, public.ops_alerts to authenticated;
grant select, insert, update, delete on public.ops_rule_configurations, public.ops_scan_runs, public.ops_alerts to service_role;
grant select, insert on public.ops_health_snapshots to service_role;

create policy ops_rules_select on public.ops_rule_configurations for select to authenticated using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff', 'trustee']));
create policy ops_runs_select on public.ops_scan_runs for select to authenticated using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff', 'trustee']));
create policy ops_snap_select on public.ops_health_snapshots for select to authenticated using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff', 'trustee']));
create policy ops_alerts_select on public.ops_alerts for select to authenticated using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff', 'trustee']));
create policy ops_alerts_select_assigned on public.ops_alerts for select to authenticated using (assigned_to = (select auth.uid()) and private.is_tenant_member(tenant_id));

-- ---------------------------------------------------------------------------
-- Feeds: aggregate, person-free facts from the campus tables. The scanners are pure functions of these.
-- ---------------------------------------------------------------------------
create function public.ops_feed(p_tenant_id uuid, p_domain text, p_as_of date, p_window_days integer, p_params jsonb)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare v_sess uuid; v_w integer := greatest(coalesce(p_window_days, 7), 1); r jsonb;
begin
  select id into v_sess from public.academic_sessions where tenant_id = p_tenant_id and is_active limit 1;

  if p_domain = 'staffing' then
    r := jsonb_build_object(
      'active_teaching_staff', (select count(*) from public.staff_profiles where tenant_id = p_tenant_id and staff_category = 'teaching' and status in ('active', 'on_leave')),
      'timetable_slots_active', (select count(*) from public.timetable_slots where tenant_id = p_tenant_id and academic_session_id = v_sess and is_active),
      'pending_total', (select count(distinct staff_id) from public.staff_leave_requests where tenant_id = p_tenant_id and status = 'pending' and ends_on >= p_as_of and starts_on <= p_as_of + v_w),
      'record_count', (select count(*) from public.staff_leave_requests where tenant_id = p_tenant_id) + (select count(*) from public.timetable_slots where tenant_id = p_tenant_id),
      'last_activity_at', (select max(t) from (select max(updated_at) t from public.staff_leave_requests where tenant_id = p_tenant_id union all select max(updated_at) from public.timetable_slots where tenant_id = p_tenant_id) x),
      'days', coalesce((
        select jsonb_agg(jsonb_build_object('date', g.d, 'closed', (extract(isodow from g.d) = 7 or exists (select 1 from public.school_calendar_events e where e.tenant_id = p_tenant_id and e.is_school_closed and g.d between e.starts_on and e.ends_on)),
                 'approved_staff', a.n, 'half_day_staff', a.h, 'periods_affected', c.aff, 'periods_uncovered', c.unc) order by g.d)
          from generate_series(p_as_of, p_as_of + v_w, interval '1 day') gs(ts)
          cross join lateral (select gs.ts::date as d) g
          cross join lateral (select count(distinct l.staff_id) n, count(distinct l.staff_id) filter (where l.is_half_day) h from public.staff_leave_requests l
                               where l.tenant_id = p_tenant_id and l.status = 'approved' and g.d between l.starts_on and l.ends_on) a
          cross join lateral (select count(*) aff,
                                     count(*) filter (where not exists (select 1 from public.teacher_substitutions s where s.tenant_id = p_tenant_id and s.timetable_slot_id = t.id and s.substitution_date = g.d
                                                                         and s.status <> 'cancelled' and s.substitute_staff_id is not null)) unc
                                from public.timetable_slots t
                               where t.tenant_id = p_tenant_id and t.academic_session_id = v_sess and t.is_active and t.day_of_week = extract(isodow from g.d)
                                 and t.staff_id in (select l2.staff_id from public.staff_leave_requests l2 where l2.tenant_id = p_tenant_id and l2.status = 'approved' and g.d between l2.starts_on and l2.ends_on)) c
      ), '[]'::jsonb));

  elsif p_domain = 'inventory' then
    r := jsonb_build_object(
      'record_count', (select count(*) from public.inventory_items where tenant_id = p_tenant_id),
      'last_activity_at', (select max(t) from (select max(updated_at) t from public.inventory_items where tenant_id = p_tenant_id union all select max(created_at) from public.inventory_transactions where tenant_id = p_tenant_id) x),
      'low_count', (select count(*) from public.inventory_items where tenant_id = p_tenant_id and is_active and current_qty <= reorder_level),
      'zero_count', (select count(*) from public.inventory_items where tenant_id = p_tenant_id and is_active and current_qty <= 0),
      'low_items', coalesce((select jsonb_agg(jsonb_build_object('code', x.item_code, 'name', x.name, 'qty', x.current_qty, 'reorder_level', x.reorder_level, 'unit', x.unit) order by x.current_qty - x.reorder_level)
                               from (select * from public.inventory_items where tenant_id = p_tenant_id and is_active and current_qty <= reorder_level order by current_qty - reorder_level limit 25) x), '[]'::jsonb),
      -- net weekly issues per item, newest week first: issues minus returns to store. Adjustments and write-offs are not consumption.
      'spikes', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'code', i.item_code, 'name', i.name, 'unit', i.unit, 'weeks', w.weeks))
                            from (select * from public.inventory_items ii where ii.tenant_id = p_tenant_id and ii.is_active
                                    and exists (select 1 from public.inventory_transactions t where t.tenant_id = p_tenant_id and t.item_id = ii.id and t.txn_type = 'issue' and (t.created_at at time zone 'Asia/Kolkata')::date >= p_as_of - 62)
                                  limit 300) i
                            cross join lateral (select jsonb_agg(coalesce(wk.q, 0) order by k.k) weeks from generate_series(0, 8) k(k)
                                                  left join lateral (select sum(case when t.txn_type = 'issue' then t.quantity else -t.quantity end) q from public.inventory_transactions t
                                                                      where t.tenant_id = p_tenant_id and t.item_id = i.id and t.txn_type in ('issue', 'return_to_store')
                                                                        and (t.created_at at time zone 'Asia/Kolkata')::date between p_as_of - (k.k * 7 + 6) and p_as_of - k.k * 7) wk on true) w), '[]'::jsonb));

  elsif p_domain = 'library' then
    r := jsonb_build_object(
      'record_count', (select count(*) from public.library_loans where tenant_id = p_tenant_id),
      'last_activity_at', (select max(updated_at) from public.library_loans where tenant_id = p_tenant_id),
      'issued_open', (select count(*) from public.library_loans where tenant_id = p_tenant_id and status = 'issued' and returned_on is null),
      'overdue_days', coalesce((select jsonb_agg(p_as_of - x.due_on) from (select due_on from public.library_loans where tenant_id = p_tenant_id and status = 'issued' and returned_on is null and due_on < p_as_of limit 5000) x), '[]'::jsonb));

  elsif p_domain = 'assets' then
    r := jsonb_build_object(
      'record_count', (select count(*) from public.fixed_assets where tenant_id = p_tenant_id),
      'last_activity_at', (select max(t) from (select max(updated_at) t from public.fixed_assets where tenant_id = p_tenant_id union all select max(created_at) from public.asset_maintenance_logs where tenant_id = p_tenant_id
                                                 union all select max(created_at) from public.asset_custody_logs where tenant_id = p_tenant_id) x),
      'active_assets', (select count(*) from public.fixed_assets where tenant_id = p_tenant_id and status in ('active', 'under_maintenance')),
      'missing_count', (select count(*) from public.fixed_assets where tenant_id = p_tenant_id and status = 'missing'),
      'open_maintenance_ages', coalesce((select jsonb_agg(p_as_of - m.reported_on) from public.asset_maintenance_logs m join public.fixed_assets a on a.tenant_id = m.tenant_id and a.id = m.asset_id
                                          where m.tenant_id = p_tenant_id and m.status in ('open', 'in_progress') and a.status <> 'disposed'), '[]'::jsonb),
      'amc_days', coalesce((select jsonb_agg(a.amc_expires_on - p_as_of) from public.fixed_assets a where a.tenant_id = p_tenant_id and a.status in ('active', 'under_maintenance')
                             and a.amc_expires_on between p_as_of and p_as_of + 90), '[]'::jsonb),
      'unacknowledged_transfer_ages', coalesce((select jsonb_agg(p_as_of - (x.created_at at time zone 'Asia/Kolkata')::date)
                                                  from (select distinct on (c.asset_id) c.created_at, c.to_staff_id, c.acknowledged_at, c.asset_id from public.asset_custody_logs c
                                                         where c.tenant_id = p_tenant_id order by c.asset_id, c.created_at desc) x
                                                  join public.fixed_assets a on a.tenant_id = p_tenant_id and a.id = x.asset_id and a.status <> 'disposed'
                                                 where x.to_staff_id is not null and x.acknowledged_at is null), '[]'::jsonb));

  elsif p_domain = 'gate' then
    r := jsonb_build_object(
      'record_count', (select count(*) from public.gate_visitors where tenant_id = p_tenant_id) + (select count(*) from public.student_gate_passes where tenant_id = p_tenant_id),
      'last_activity_at', (select max(t) from (select max(updated_at) t from public.gate_visitors where tenant_id = p_tenant_id union all select max(updated_at) from public.student_gate_passes where tenant_id = p_tenant_id) x),
      'inside_since', coalesce((select jsonb_agg(checked_in_at) from public.gate_visitors where tenant_id = p_tenant_id and status = 'checked_in' and checked_out_at is null and checked_in_at >= p_as_of - 3), '[]'::jsonb),
      'pending_exit_since', coalesce((select jsonb_agg(approved_at) from public.student_gate_passes where tenant_id = p_tenant_id and status = 'approved' and exited_at is null and approved_at >= p_as_of - 3), '[]'::jsonb),
      'exit_times', coalesce((select jsonb_agg(x.exited_at) from (select exited_at from public.student_gate_passes where tenant_id = p_tenant_id and status = 'exited' and exited_at >= p_as_of - v_w order by exited_at desc limit 3000) x), '[]'::jsonb),
      'closed_dates', coalesce((select jsonb_agg(distinct g.d) from public.school_calendar_events e cross join lateral generate_series(greatest(e.starts_on, p_as_of - v_w), least(e.ends_on, p_as_of + 1), interval '1 day') gs(ts)
                                  cross join lateral (select gs.ts::date d) g where e.tenant_id = p_tenant_id and e.is_school_closed), '[]'::jsonb));

  elsif p_domain = 'welfare' then
    r := jsonb_build_object(
      'record_count', (select count(*) from public.infirmary_visits where tenant_id = p_tenant_id),
      'last_activity_at', (select max(created_at) from public.infirmary_visits where tenant_id = p_tenant_id),
      -- counts only: no student, no complaint, no treatment ever leaves this function
      'all', (select jsonb_build_object('enrolled', (select count(distinct e.student_id) from public.student_enrollments e where e.tenant_id = p_tenant_id and e.academic_session_id = v_sess and e.enrollment_status not in ('transferred', 'withdrawn')),
                       'cur_visits', count(*) filter (where d between p_as_of - (v_w - 1) and p_as_of), 'cur_students', count(distinct student_id) filter (where d between p_as_of - (v_w - 1) and p_as_of),
                       'prev_visits', count(*) filter (where d between p_as_of - (2 * v_w - 1) and p_as_of - v_w), 'prev_students', count(distinct student_id) filter (where d between p_as_of - (2 * v_w - 1) and p_as_of - v_w))
                from (select student_id, (visited_at at time zone 'Asia/Kolkata')::date d from public.infirmary_visits where tenant_id = p_tenant_id and visited_at >= (p_as_of - 2 * v_w)::timestamptz) q),
      'groups', coalesce((select jsonb_agg(jsonb_build_object('label', c.name, 'enrolled', en.n, 'cur_visits', cu.v, 'cur_students', cu.s, 'prev_visits', pr.v, 'prev_students', pr.s) order by c.name)
                            from public.classes c
                            cross join lateral (select count(distinct e.student_id) n from public.student_enrollments e where e.tenant_id = p_tenant_id and e.class_id = c.id and e.academic_session_id = v_sess and e.enrollment_status not in ('transferred', 'withdrawn')) en
                            cross join lateral (select count(*) v, count(distinct iv.student_id) s from public.infirmary_visits iv join public.student_enrollments e on e.tenant_id = iv.tenant_id and e.student_id = iv.student_id and e.academic_session_id = v_sess and e.class_id = c.id
                                                 where iv.tenant_id = p_tenant_id and (iv.visited_at at time zone 'Asia/Kolkata')::date between p_as_of - (v_w - 1) and p_as_of) cu
                            cross join lateral (select count(*) v, count(distinct iv.student_id) s from public.infirmary_visits iv join public.student_enrollments e on e.tenant_id = iv.tenant_id and e.student_id = iv.student_id and e.academic_session_id = v_sess and e.class_id = c.id
                                                 where iv.tenant_id = p_tenant_id and (iv.visited_at at time zone 'Asia/Kolkata')::date between p_as_of - (2 * v_w - 1) and p_as_of - v_w) pr
                           where c.tenant_id = p_tenant_id and en.n > 0), '[]'::jsonb));
  else
    raise exception 'unknown domain' using errcode = '22023';
  end if;
  return r;
end $$;

-- ---------------------------------------------------------------------------
-- Rules
-- ---------------------------------------------------------------------------
create function public.ops_rules_list(p_tenant_id uuid, p_actor uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal', 'admin_staff', 'trustee']);
  return coalesce((select jsonb_agg(to_jsonb(r) order by r.rule_id) from public.ops_rule_configurations r where r.tenant_id = p_tenant_id and r.effective_until is null), '[]'::jsonb);
end $$;

-- Editing a rule closes the current version and opens the next one, so alerts and snapshots keep pointing at the rule they were judged by.
create function public.ops_rule_upsert(p_tenant_id uuid, p_actor uuid, p_now timestamptz, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare cur public.ops_rule_configurations%rowtype; v_new public.ops_rule_configurations%rowtype;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal', 'admin_staff']);
  select * into cur from public.ops_rule_configurations where tenant_id = p_tenant_id and rule_id = p_data->>'rule_id' and effective_until is null for update;
  if cur.id is not null then update public.ops_rule_configurations set effective_until = p_now where id = cur.id; end if;
  insert into public.ops_rule_configurations (tenant_id, rule_id, rule_version, domain, enabled, threshold_json, evaluation_window_days, severity_policy, effective_from, updated_by)
  values (p_tenant_id, p_data->>'rule_id', coalesce(cur.rule_version, 0) + 1, p_data->>'domain', coalesce((p_data->>'enabled')::boolean, true), coalesce(p_data->'threshold_json', '{}'::jsonb),
          (p_data->>'evaluation_window_days')::integer, coalesce(p_data->'severity_policy', '{}'::jsonb), p_now, p_actor) returning * into v_new;
  perform private.audit(p_tenant_id, 'ops.rule_updated', 'ops_rule', v_new.rule_id, jsonb_build_object('version', v_new.rule_version, 'enabled', v_new.enabled), p_actor, private.fin_actor_role(p_tenant_id, p_actor));
  return to_jsonb(v_new);
end $$;

-- ---------------------------------------------------------------------------
-- Scan lifecycle
-- ---------------------------------------------------------------------------
create function public.ops_scan_begin(p_tenant_id uuid, p_actor uuid, p_now timestamptz, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v public.ops_scan_runs%rowtype;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal', 'admin_staff']);
  -- a scan that died without finishing must not block the school forever
  update public.ops_scan_runs set status = 'failed', completed_at = p_now, errors_json = jsonb_build_array(jsonb_build_object('code', 'stale_lock'))
   where tenant_id = p_tenant_id and status in ('queued', 'running') and started_at < p_now - interval '10 minutes';
  begin
    insert into public.ops_scan_runs (tenant_id, scan_type, ruleset_version, status, trigger_type, triggered_by, started_at)
    values (p_tenant_id, coalesce(p_data->>'scan_type', 'full'), p_data->>'ruleset_version', 'running', coalesce(p_data->>'trigger_type', 'manual'), p_actor, p_now) returning * into v;
  exception when unique_violation then
    raise exception 'a scan is already running for this school' using errcode = 'P0409';
  end;
  return to_jsonb(v);
end $$;

create function public.ops_scan_fail(p_tenant_id uuid, p_run_id uuid, p_now timestamptz, p_errors jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v public.ops_scan_runs%rowtype;
begin
  update public.ops_scan_runs set status = 'failed', completed_at = p_now, errors_json = coalesce(p_errors, '[]'::jsonb), duration_ms = (extract(epoch from (p_now - started_at)) * 1000)::integer
   where tenant_id = p_tenant_id and id = p_run_id and status in ('queued', 'running') returning * into v;
  return to_jsonb(v);
end $$;

-- Applies one scan's findings: refresh the active alert, never reopen a dismissed one inside its quiet window, create what is new,
-- clear what the scan no longer sees (only in domains it could actually assess), then link alerts that belong together.
create function public.ops_alerts_apply(p_tenant_id uuid, p_run_id uuid, p_now timestamptz, p_detections jsonb, p_assessed_domains text[], p_suppress_days integer)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare d jsonb; a public.ops_alerts%rowtype; v_created integer := 0; v_updated integer := 0; v_cleared integer := 0; v_keys text[] := '{}'; v_out jsonb := '[]'::jsonb; v_id uuid; rk text;
begin
  if not exists (select 1 from public.ops_scan_runs where tenant_id = p_tenant_id and id = p_run_id and status = 'running') then raise exception 'scan is not running' using errcode = 'P0409'; end if;
  for d in select * from jsonb_array_elements(coalesce(p_detections, '[]'::jsonb)) loop
    v_keys := v_keys || (d->>'dedupe_key');
    select * into a from public.ops_alerts where tenant_id = p_tenant_id and dedupe_key = d->>'dedupe_key' and status in ('open', 'acknowledged');
    if a.id is not null then
      update public.ops_alerts set last_seen_at = p_now, occurrence_count = occurrence_count + 1, severity = d->>'severity', title = left(d->>'title', 200), summary = left(d->>'summary', 1000),
             evidence_json = coalesce(d->'evidence', '{}'::jsonb), rule_version = (d->>'rule_version')::integer, updated_at = p_now where id = a.id;
      v_updated := v_updated + 1; v_id := a.id; a.status := a.status;
    else
      select * into a from public.ops_alerts where tenant_id = p_tenant_id and dedupe_key = d->>'dedupe_key' and status = 'dismissed'
         and last_seen_at >= p_now - make_interval(days => greatest(coalesce(p_suppress_days, 30), 0)) order by last_seen_at desc limit 1;
      if a.id is not null then
        -- reviewed and dismissed: keep it dismissed, keep counting that it is still seen
        update public.ops_alerts set last_seen_at = p_now, occurrence_count = occurrence_count + 1, updated_at = p_now where id = a.id;
        v_id := a.id;
      else
        insert into public.ops_alerts (tenant_id, domain, severity, signal_type, rule_id, rule_version, dedupe_key, title, summary, evidence_json, first_seen_at, last_seen_at, due_at, created_at, updated_at)
        values (p_tenant_id, d->>'domain', d->>'severity', d->>'signal_type', d->>'rule_id', (d->>'rule_version')::integer, d->>'dedupe_key', left(d->>'title', 200), left(d->>'summary', 1000),
                coalesce(d->'evidence', '{}'::jsonb), p_now, p_now, nullif(d->>'due_at', '')::timestamptz, p_now, p_now) returning * into a;
        v_created := v_created + 1; v_id := a.id;
      end if;
    end if;
    select status into a.status from public.ops_alerts where id = v_id;
    v_out := v_out || jsonb_build_object('dedupe_key', d->>'dedupe_key', 'id', v_id, 'status', a.status, 'domain', d->>'domain', 'severity', d->>'severity');
  end loop;

  with cleared as (
    update public.ops_alerts set status = 'resolved', resolved_at = p_now, resolution_type = 'auto_cleared', resolution_note = 'The scan no longer detects this condition.', version = version + 1, updated_at = p_now
     where tenant_id = p_tenant_id and status in ('open', 'acknowledged') and domain = any (coalesce(p_assessed_domains, '{}')) and dedupe_key <> all (v_keys) returning 1)
  select count(*) into v_cleared from cleared;

  for d in select * from jsonb_array_elements(coalesce(p_detections, '[]'::jsonb)) loop
    if jsonb_typeof(d->'related_keys') = 'array' and jsonb_array_length(d->'related_keys') > 0 then
      update public.ops_alerts self set related_alert_ids = coalesce((select array_agg(distinct o.id) from public.ops_alerts o where o.tenant_id = p_tenant_id and o.id <> self.id
                                                                       and o.dedupe_key in (select jsonb_array_elements_text(d->'related_keys')) and o.status in ('open', 'acknowledged')), '{}')
       where self.tenant_id = p_tenant_id and self.dedupe_key = d->>'dedupe_key' and self.status in ('open', 'acknowledged');
    end if;
  end loop;
  return jsonb_build_object('created', v_created, 'updated', v_updated, 'auto_cleared', v_cleared, 'alerts', v_out);
end $$;

create function public.ops_scan_complete(p_tenant_id uuid, p_run_id uuid, p_actor uuid, p_now timestamptz, p_snapshot jsonb, p_run jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_run public.ops_scan_runs%rowtype; v_snap public.ops_health_snapshots%rowtype;
begin
  update public.ops_scan_runs set status = p_run->>'status', domains_evaluated_json = coalesce(p_run->'domains_evaluated', '[]'::jsonb), records_examined = coalesce((p_run->>'records_examined')::integer, 0),
         alerts_created = coalesce((p_run->>'alerts_created')::integer, 0), alerts_updated = coalesce((p_run->>'alerts_updated')::integer, 0), freshness_json = coalesce(p_run->'freshness', '{}'::jsonb),
         errors_json = coalesce(p_run->'errors', '[]'::jsonb), duration_ms = (extract(epoch from (p_now - started_at)) * 1000)::integer, completed_at = p_now
   where tenant_id = p_tenant_id and id = p_run_id and status = 'running' returning * into v_run;
  if v_run.id is null then raise exception 'scan is not running' using errcode = 'P0409'; end if;
  insert into public.ops_health_snapshots (tenant_id, scan_run_id, snapshot_date, health_state, overall_score, ruleset_version, weights_version, domain_scores_json, domain_coverage_json, domain_freshness_json, alert_counts_json, metrics_json, computed_by, computed_at)
  values (p_tenant_id, p_run_id, (p_snapshot->>'snapshot_date')::date, p_snapshot->>'health_state', (p_snapshot->>'overall_score')::integer, v_run.ruleset_version, p_snapshot->>'weights_version',
          coalesce(p_snapshot->'domain_scores', '{}'::jsonb), coalesce(p_snapshot->'domain_coverage', '{}'::jsonb), coalesce(p_snapshot->'domain_freshness', '{}'::jsonb),
          coalesce(p_snapshot->'alert_counts', '{}'::jsonb), coalesce(p_snapshot->'metrics', '{}'::jsonb), p_actor, p_now) returning * into v_snap;
  perform private.audit(p_tenant_id, 'ops.scan_completed', 'ops_scan_run', p_run_id::text, jsonb_build_object('status', v_run.status, 'health_state', v_snap.health_state), p_actor, private.fin_actor_role(p_tenant_id, p_actor));
  return jsonb_build_object('run', to_jsonb(v_run), 'snapshot', to_jsonb(v_snap));
end $$;

-- ---------------------------------------------------------------------------
-- Reads
-- ---------------------------------------------------------------------------
create function public.ops_runs_list(p_tenant_id uuid, p_actor uuid, p_limit integer, p_offset integer)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal', 'admin_staff', 'trustee']);
  return jsonb_build_object('items', coalesce((select jsonb_agg(to_jsonb(x)) from (select * from public.ops_scan_runs where tenant_id = p_tenant_id order by started_at desc, id
          limit greatest(least(coalesce(p_limit, 50), 200), 1) offset greatest(coalesce(p_offset, 0), 0)) x), '[]'::jsonb));
end $$;

create function public.ops_alerts_list(p_tenant_id uuid, p_actor uuid, p_filters jsonb, p_limit integer, p_offset integer)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare f jsonb := coalesce(p_filters, '{}'::jsonb);
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal', 'admin_staff', 'trustee']);
  return jsonb_build_object('items', coalesce((select jsonb_agg(to_jsonb(x)) from (
    select * from public.ops_alerts a where a.tenant_id = p_tenant_id and (not f ? 'status' or a.status = f->>'status') and (not f ? 'domain' or a.domain = f->>'domain') and (not f ? 'severity' or a.severity = f->>'severity')
       and (not (f ? 'active') or (f->>'active')::boolean = false or a.status in ('open', 'acknowledged'))
     order by case a.severity when 'high' then 0 when 'attention' then 1 else 2 end, a.last_seen_at desc, a.id
     limit greatest(least(coalesce(p_limit, 50), 200), 1) offset greatest(coalesce(p_offset, 0), 0)) x), '[]'::jsonb));
end $$;

create function public.ops_summary_data(p_tenant_id uuid, p_actor uuid, p_as_of date)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare v_latest public.ops_health_snapshots%rowtype; v_prev jsonb; v_d7 jsonb; v_d30 jsonb;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal', 'admin_staff', 'trustee']);
  select s.* into v_latest from public.ops_health_snapshots s join public.ops_scan_runs r on r.tenant_id = s.tenant_id and r.id = s.scan_run_id
   where s.tenant_id = p_tenant_id and r.status in ('completed', 'completed_with_warnings') order by s.computed_at desc limit 1;
  if v_latest.id is not null then
    select to_jsonb(s) into v_prev from public.ops_health_snapshots s join public.ops_scan_runs r on r.tenant_id = s.tenant_id and r.id = s.scan_run_id
     where s.tenant_id = p_tenant_id and r.status in ('completed', 'completed_with_warnings') and s.computed_at < v_latest.computed_at order by s.computed_at desc limit 1;
    select to_jsonb(s) into v_d7 from public.ops_health_snapshots s where s.tenant_id = p_tenant_id and s.snapshot_date <= v_latest.snapshot_date - 7 and s.computed_at < v_latest.computed_at order by s.snapshot_date desc, s.computed_at desc limit 1;
    select to_jsonb(s) into v_d30 from public.ops_health_snapshots s where s.tenant_id = p_tenant_id and s.snapshot_date <= v_latest.snapshot_date - 30 and s.computed_at < v_latest.computed_at order by s.snapshot_date desc, s.computed_at desc limit 1;
  end if;
  return jsonb_build_object(
    'latest', case when v_latest.id is null then null else to_jsonb(v_latest) end, 'previous', v_prev, 'd7', v_d7, 'd30', v_d30,
    'last_run', (select to_jsonb(r) from public.ops_scan_runs r where r.tenant_id = p_tenant_id order by r.started_at desc limit 1),
    'open_by_domain', coalesce((select jsonb_object_agg(domain, n) from (select domain, count(*) n from public.ops_alerts where tenant_id = p_tenant_id and status in ('open', 'acknowledged') group by domain) x), '{}'::jsonb),
    'open_by_severity', coalesce((select jsonb_object_agg(severity, n) from (select severity, count(*) n from public.ops_alerts where tenant_id = p_tenant_id and status in ('open', 'acknowledged') group by severity) x), '{}'::jsonb),
    'outcomes', (select jsonb_build_object(
        'window_days', 90,
        'alerts_raised', count(*),
        'acknowledged', count(*) filter (where acknowledged_at is not null),
        'avg_minutes_to_acknowledge', round(avg(extract(epoch from (acknowledged_at - first_seen_at)) / 60) filter (where acknowledged_at is not null)),
        'resolved_by_people', count(*) filter (where status = 'resolved' and resolution_type <> 'auto_cleared'),
        'avg_minutes_to_resolve', round(avg(extract(epoch from (resolved_at - first_seen_at)) / 60) filter (where status = 'resolved' and resolution_type <> 'auto_cleared')),
        'auto_cleared', count(*) filter (where resolution_type = 'auto_cleared'),
        'dismissed', count(*) filter (where status = 'dismissed'),
        'recurring_conditions', (select count(*) from (select dedupe_key from public.ops_alerts where tenant_id = p_tenant_id and created_at >= p_as_of - 90 group by dedupe_key having count(*) > 1) z))
       from public.ops_alerts where tenant_id = p_tenant_id and created_at >= p_as_of - 90));
end $$;

-- ---------------------------------------------------------------------------
-- Alert lifecycle: compare-and-set on version; only the allowed edges.
-- ---------------------------------------------------------------------------
create function public.ops_alert_transition(p_tenant_id uuid, p_actor uuid, p_alert_id uuid, p_now timestamptz, p_to text, p_expected_version integer, p_resolution_type text, p_note text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare a public.ops_alerts%rowtype; v_role text;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal', 'admin_staff']);
  v_role := private.fin_actor_role(p_tenant_id, p_actor);
  if p_to not in ('acknowledged', 'resolved', 'dismissed') then raise exception 'unsupported change' using errcode = '22023'; end if;
  select * into a from public.ops_alerts where tenant_id = p_tenant_id and id = p_alert_id for update;
  if a.id is null then raise exception 'alert not found' using errcode = 'P0404'; end if;
  if a.version <> p_expected_version then raise exception 'this alert changed since you opened it' using errcode = 'P0409'; end if;
  if not ((a.status = 'open' and p_to in ('acknowledged', 'resolved', 'dismissed')) or (a.status = 'acknowledged' and p_to in ('resolved', 'dismissed'))) then
    raise exception 'an alert that is % cannot move to %', a.status, p_to using errcode = '22023';
  end if;
  if p_to = 'resolved' and (p_resolution_type is null or p_resolution_type not in ('completed', 'no_longer_applicable', 'false_positive')) then raise exception 'say how it was resolved' using errcode = '22023'; end if;
  if p_to = 'dismissed' and length(btrim(coalesce(p_note, ''))) < 3 then raise exception 'a dismissal needs a short reason' using errcode = '22023'; end if;
  update public.ops_alerts set status = p_to, version = version + 1, updated_at = p_now,
         acknowledged_by = case when p_to = 'acknowledged' then p_actor else acknowledged_by end, acknowledged_at = case when p_to = 'acknowledged' then p_now else acknowledged_at end,
         resolved_by = case when p_to = 'resolved' then p_actor else resolved_by end, resolved_at = case when p_to = 'resolved' then p_now else resolved_at end,
         dismissed_at = case when p_to = 'dismissed' then p_now else dismissed_at end,
         resolution_type = case when p_to = 'resolved' then p_resolution_type when p_to = 'dismissed' then 'dismissed_by_reviewer' else resolution_type end,
         resolution_note = case when p_to in ('resolved', 'dismissed') then left(btrim(coalesce(p_note, '')), 500) else resolution_note end
   where id = a.id returning * into a;
  perform private.audit(p_tenant_id, 'ops.alert_' || p_to, 'ops_alert', a.id::text, jsonb_build_object('rule_id', a.rule_id, 'domain', a.domain), p_actor, v_role);
  return to_jsonb(a);
end $$;

-- ---------------------------------------------------------------------------
-- Privileges: service_role only
-- ---------------------------------------------------------------------------
revoke all on function public.ops_feed(uuid, text, date, integer, jsonb) from public, anon, authenticated;
revoke all on function public.ops_rules_list(uuid, uuid) from public, anon, authenticated;
revoke all on function public.ops_rule_upsert(uuid, uuid, timestamptz, jsonb) from public, anon, authenticated;
revoke all on function public.ops_scan_begin(uuid, uuid, timestamptz, jsonb) from public, anon, authenticated;
revoke all on function public.ops_scan_fail(uuid, uuid, timestamptz, jsonb) from public, anon, authenticated;
revoke all on function public.ops_alerts_apply(uuid, uuid, timestamptz, jsonb, text[], integer) from public, anon, authenticated;
revoke all on function public.ops_scan_complete(uuid, uuid, uuid, timestamptz, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.ops_runs_list(uuid, uuid, integer, integer) from public, anon, authenticated;
revoke all on function public.ops_alerts_list(uuid, uuid, jsonb, integer, integer) from public, anon, authenticated;
revoke all on function public.ops_summary_data(uuid, uuid, date) from public, anon, authenticated;
revoke all on function public.ops_alert_transition(uuid, uuid, uuid, timestamptz, text, integer, text, text) from public, anon, authenticated;
grant execute on function public.ops_feed(uuid, text, date, integer, jsonb) to service_role;
grant execute on function public.ops_rules_list(uuid, uuid) to service_role;
grant execute on function public.ops_rule_upsert(uuid, uuid, timestamptz, jsonb) to service_role;
grant execute on function public.ops_scan_begin(uuid, uuid, timestamptz, jsonb) to service_role;
grant execute on function public.ops_scan_fail(uuid, uuid, timestamptz, jsonb) to service_role;
grant execute on function public.ops_alerts_apply(uuid, uuid, timestamptz, jsonb, text[], integer) to service_role;
grant execute on function public.ops_scan_complete(uuid, uuid, uuid, timestamptz, jsonb, jsonb) to service_role;
grant execute on function public.ops_runs_list(uuid, uuid, integer, integer) to service_role;
grant execute on function public.ops_alerts_list(uuid, uuid, jsonb, integer, integer) to service_role;
grant execute on function public.ops_summary_data(uuid, uuid, date) to service_role;
grant execute on function public.ops_alert_transition(uuid, uuid, uuid, timestamptz, text, integer, text, text) to service_role;
