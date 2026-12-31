-- Module 14 (Recruitment & Employee Lifecycle), part 1: configuration, workforce planning, requisitions, job descriptions, postings, forms,
-- candidates (privacy, consent, documents), applications, screening, interviews, scorecards and assessments.
-- Additive: the legacy job_openings / job_applications tables are left in place. Module 14 never writes staff_profiles (Module 13 owns employees).
-- Access model: every table has forced RLS; authenticated users get SELECT only where policies allow; ALL writes go through service_role-only SECURITY DEFINER RPCs.
-- Candidate personal data (rec_candidates, rec_candidate_documents, rec_candidate_tokens) is never selectable by an application role: it is read only through logged RPCs.

-- ===========================================================================
-- A. Helpers
-- ===========================================================================
create function private.rec_immutable_row() returns trigger language plpgsql security definer set search_path = ''
as $$ begin raise exception 'recruitment evidence is append-only' using errcode = 'P0414'; end $$;
revoke all on function private.rec_immutable_row() from public, anon, authenticated;

create function private.rec_jt(p jsonb) returns text language sql immutable set search_path = '' as $$ select coalesce(jsonb_typeof(p), 'null') $$;
revoke all on function private.rec_jt(jsonb) from public, anon, authenticated;

create function private.rec_text_unsafe(p text) returns boolean language sql immutable set search_path = ''
as $$ select p ~* '(<\s*/?\s*(script|iframe|object|embed|img|svg|style|link|meta)|javascript:|data:text/html|on[a-z]+\s*=)' or p ~ '[\x00-\x08\x0B\x0C\x0E-\x1F]' $$;
revoke all on function private.rec_text_unsafe(text) from public, anon, authenticated;

create function private.rec_safe_text(p text, p_min integer, p_max integer) returns boolean language sql immutable set search_path = ''
as $$ select p is not null and length(btrim(p)) between p_min and p_max and not private.rec_text_unsafe(p) $$;
revoke all on function private.rec_safe_text(text, integer, integer) from public, anon, authenticated;

create function private.rec_private_key_ok(p text) returns boolean language sql immutable set search_path = ''
as $$ select p is not null and length(p) between 3 and 300 and p !~* '^(https?://|data:|/|[a-z]:\\)' and p !~ '\.\.' and p ~ '^[A-Za-z0-9][A-Za-z0-9_./=-]*$' $$;
revoke all on function private.rec_private_key_ok(text) from public, anon, authenticated;

create function private.rec_has_role(p_tenant uuid, p_user uuid, p_roles text[]) returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.tenant_memberships m where m.tenant_id = p_tenant and m.user_id = p_user and m.status = 'active' and m.role::text = any (p_roles)) $$;
revoke all on function private.rec_has_role(uuid, uuid, text[]) from public, anon, authenticated;
grant execute on function private.rec_has_role(uuid, uuid, text[]) to service_role;

create function private.rec_next_code(p_tenant uuid, p_prefix text, p_table text) returns text language plpgsql security definer set search_path = ''
as $$
declare v_n bigint;
begin
  if p_table not in ('rec_requisitions','rec_job_descriptions','rec_postings','rec_candidates','rec_applications','rec_interviews','rec_offers','rec_verification_checks','rec_onboarding_handoffs') then raise exception 'bad table' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('rec_code:' || p_table || ':' || p_tenant::text, 0));
  execute format('select coalesce(max((substring(code from ''[0-9]+$''))::bigint), 0) + 1 from public.%I where tenant_id = $1', p_table) into v_n using p_tenant;
  return p_prefix || '-' || lpad(v_n::text, 6, '0');
end $$;
revoke all on function private.rec_next_code(uuid, text, text) from public, anon, authenticated;

-- ===========================================================================
-- B. Configuration (nothing school-specific is hard-coded: every policy below is a tenant setting with a default)
-- ===========================================================================
create table public.rec_settings (
  tenant_id  uuid not null references public.tenants(id) on delete cascade,
  config     jsonb not null default '{}'::jsonb check (jsonb_typeof(config) = 'object'),
  version    integer not null default 1,
  updated_by uuid not null,
  updated_at timestamptz not null default now(),
  primary key (tenant_id)
);

create function private.rec_defaults() returns jsonb language sql immutable set search_path = ''
as $$ select jsonb_build_object(
  'requisition_chain', jsonb_build_array(jsonb_build_array('principal')),
  'offer_chain', jsonb_build_array(jsonb_build_array('principal')),
  'handoff_chain', jsonb_build_array(jsonb_build_array('principal', 'super_admin')),
  'offer_extra_level_above_paise', null,
  'require_assessment', false,
  'require_interview_before_offer', true,
  'min_panel_size', 1,
  'blind_scoring', true,
  'offer_valid_days', 14,
  'retention_days_unsuccessful', 365,
  'talent_pool_days', 730,
  'verification_required_kinds', jsonb_build_array('identity'),
  'joining_checklist', jsonb_build_array('id_proof', 'address_proof', 'qualification_certificates', 'photo'),
  'max_active_applications_per_candidate', 5) $$;
revoke all on function private.rec_defaults() from public, anon, authenticated;

create function private.rec_cfg(p_tenant uuid) returns jsonb language sql stable security definer set search_path = ''
as $$ select private.rec_defaults() || coalesce((select config from public.rec_settings where tenant_id = p_tenant), '{}'::jsonb) $$;
revoke all on function private.rec_cfg(uuid) from public, anon, authenticated;
grant execute on function private.rec_cfg(uuid) to service_role;

create function private.rec_chain_ok(p jsonb) returns boolean language plpgsql immutable set search_path = ''
as $$
declare lvl jsonb; r jsonb;
begin
  if private.rec_jt(p) <> 'array' or jsonb_array_length(p) not between 1 and 3 then return false; end if;
  for lvl in select * from jsonb_array_elements(p) loop
    if private.rec_jt(lvl) <> 'array' or jsonb_array_length(lvl) not between 1 and 4 then return false; end if;
    for r in select * from jsonb_array_elements(lvl) loop
      if private.rec_jt(r) <> 'string' or (r #>> '{}') not in ('principal','admin_staff','super_admin') then return false; end if;
    end loop;
  end loop;
  return true;
end $$;
revoke all on function private.rec_chain_ok(jsonb) from public, anon, authenticated;

create function public.set_rec_settings(p_tenant_id uuid, p_actor_user_id uuid, p_config jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare k text; v jsonb; v_known text[] := array(select jsonb_object_keys(private.rec_defaults()));
begin
  if private.rec_jt(p_config) <> 'object' then raise exception 'configuration must be an object' using errcode = '22023'; end if;
  for k, v in select * from jsonb_each(p_config) loop
    if not (k = any (v_known)) then raise exception 'unknown setting %', k using errcode = '22023'; end if;
    if k in ('requisition_chain','offer_chain','handoff_chain') and not private.rec_chain_ok(v) then raise exception '% must be 1 to 3 levels of principal, admin_staff or super_admin', k using errcode = '22023'; end if;
    if k in ('require_assessment','require_interview_before_offer','blind_scoring') and private.rec_jt(v) <> 'boolean' then raise exception '% must be true or false', k using errcode = '22023'; end if;
    if k in ('min_panel_size','offer_valid_days','retention_days_unsuccessful','talent_pool_days','max_active_applications_per_candidate') and (private.rec_jt(v) <> 'number' or (v #>> '{}')::numeric <> trunc((v #>> '{}')::numeric) or (v #>> '{}')::numeric not between 1 and 3650) then raise exception '% must be a whole number from 1 to 3650', k using errcode = '22023'; end if;
    if k = 'offer_extra_level_above_paise' and not (private.rec_jt(v) = 'null' or (private.rec_jt(v) = 'number' and (v #>> '{}')::numeric > 0)) then raise exception 'offer_extra_level_above_paise must be null or positive' using errcode = '22023'; end if;
    if k in ('verification_required_kinds') and (private.rec_jt(v) <> 'array' or exists (select 1 from jsonb_array_elements_text(v) e where e not in ('identity','education','employment','reference','criminal','address'))) then raise exception 'unknown verification kind' using errcode = '22023'; end if;
    if k = 'joining_checklist' and (private.rec_jt(v) <> 'array' or jsonb_array_length(v) > 30 or exists (select 1 from jsonb_array_elements_text(v) e where e !~ '^[a-z][a-z0-9_]{1,40}$')) then raise exception 'joining_checklist items must be snake_case codes' using errcode = '22023'; end if;
  end loop;
  insert into public.rec_settings (tenant_id, config, updated_by) values (p_tenant_id, p_config, p_actor_user_id)
  on conflict (tenant_id) do update set config = public.rec_settings.config || excluded.config, version = public.rec_settings.version + 1, updated_by = excluded.updated_by, updated_at = now();
  perform private.audit(p_tenant_id, 'recruitment.settings.updated', 'rec_settings', p_tenant_id::text, jsonb_build_object('keys', (select jsonb_agg(key) from jsonb_object_keys(p_config) key)), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'applied', 'config', private.rec_cfg(p_tenant_id));
end $$;
revoke all on function public.set_rec_settings(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.set_rec_settings(uuid, uuid, jsonb) to service_role;

-- ===========================================================================
-- C. Generic maker-checker approvals (requisitions, offers, joining/handoff)
-- ===========================================================================
create table public.rec_approvals (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  entity_type text not null check (entity_type in ('requisition','offer','handoff')),
  entity_id   uuid not null,
  level       integer not null check (level between 1 and 4),
  approver_id uuid not null,
  decision    text not null check (decision in ('approve','reject')),
  note        text not null check (length(btrim(note)) between 5 and 500),
  decided_at  timestamptz not null default now(),
  constraint rec_approvals_one_per_level unique (tenant_id, entity_type, entity_id, level),
  constraint rec_approvals_one_per_person unique (tenant_id, entity_type, entity_id, approver_id)
);
create index rec_approvals_entity_idx on public.rec_approvals (tenant_id, entity_type, entity_id);
create trigger rec_approvals_immutable before update or delete on public.rec_approvals for each row execute function private.rec_immutable_row();

-- Records one step; returns pending | approved | rejected. The caller has already locked the entity row.
create function private.rec_approve_step(p_tenant uuid, p_type text, p_id uuid, p_requester uuid, p_actor uuid, p_decision text, p_note text, p_chain jsonb) returns text
language plpgsql security definer set search_path = ''
as $$
declare v_level integer; v_roles text[];
begin
  if p_decision not in ('approve','reject') then raise exception 'decision must be approve or reject' using errcode = '22023'; end if;
  if not private.rec_safe_text(p_note, 5, 500) then raise exception 'a decision needs a note of 5 to 500 safe characters' using errcode = '22023'; end if;
  if p_actor = p_requester then raise exception 'the requester cannot decide their own request' using errcode = '42501'; end if;
  select count(*) + 1 into v_level from public.rec_approvals where tenant_id = p_tenant and entity_type = p_type and entity_id = p_id;
  if v_level > jsonb_array_length(p_chain) then raise exception 'the approval chain is already complete' using errcode = 'P0409'; end if;
  select array_agg(r) into v_roles from jsonb_array_elements_text(p_chain -> (v_level - 1)) r;
  if not private.rec_has_role(p_tenant, p_actor, v_roles) then raise exception 'level % needs one of: %', v_level, array_to_string(v_roles, ', ') using errcode = '42501'; end if;
  if exists (select 1 from public.rec_approvals where tenant_id = p_tenant and entity_type = p_type and entity_id = p_id and approver_id = p_actor) then raise exception 'the same person cannot approve two levels' using errcode = '42501'; end if;
  insert into public.rec_approvals (tenant_id, entity_type, entity_id, level, approver_id, decision, note) values (p_tenant, p_type, p_id, v_level, p_actor, p_decision, btrim(p_note));
  return case when p_decision = 'reject' then 'rejected' when v_level = jsonb_array_length(p_chain) then 'approved' else 'pending' end;
end $$;
revoke all on function private.rec_approve_step(uuid, text, uuid, uuid, uuid, text, text, jsonb) from public, anon, authenticated;

-- ===========================================================================
-- D. Workforce plans and requisitions
-- ===========================================================================
create table public.rec_workforce_plans (
  id                uuid primary key default gen_random_uuid(),
  tenant_id         uuid not null references public.tenants(id) on delete cascade,
  academic_year     text not null check (academic_year ~ '^[0-9]{4}(-[0-9]{2,4})?$'),
  department        text not null check (length(btrim(department)) between 1 and 80),
  designation       text not null check (length(btrim(designation)) between 1 and 80),
  planned_headcount integer not null check (planned_headcount between 0 and 1000),
  current_headcount integer not null default 0 check (current_headcount between 0 and 1000),
  budget_paise      bigint check (budget_paise is null or budget_paise >= 0),
  notes             text check (notes is null or length(notes) <= 1000),
  status            text not null default 'draft' check (status in ('draft','approved','archived')),
  created_by        uuid not null,
  approved_by       uuid,
  approved_at       timestamptz,
  version           integer not null default 1,
  created_at        timestamptz not null default now(),
  constraint rec_plans_unique unique (tenant_id, academic_year, department, designation),
  constraint rec_plans_tenant_id_id unique (tenant_id, id),
  constraint rec_plans_approval_complete check (status <> 'approved' or (approved_by is not null and approved_by <> created_by))
);
create index rec_plans_idx on public.rec_workforce_plans (tenant_id, academic_year, status);

create table public.rec_requisitions (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  code             text not null,
  plan_id          uuid,
  department       text not null check (length(btrim(department)) between 1 and 80),
  designation      text not null check (length(btrim(designation)) between 1 and 80),
  staff_category   text not null check (staff_category in ('teaching','non_teaching','admin')),
  employment_type  text not null default 'full_time' check (employment_type in ('full_time','part_time','contract','visiting')),
  campus_ref       uuid,                                        -- Module 28 reference, validated by its adapter when available; no foreign key by design
  headcount        integer not null check (headcount between 1 and 100),
  filled_count     integer not null default 0 check (filled_count >= 0),
  salary_min_paise bigint check (salary_min_paise is null or salary_min_paise >= 0),
  salary_max_paise bigint check (salary_max_paise is null or salary_max_paise >= 0),
  justification    text not null check (length(btrim(justification)) between 10 and 2000),
  target_join_date date,
  status           text not null default 'draft' check (status in ('draft','submitted','approved','rejected','cancelled','closed')),
  requested_by     uuid not null,
  submitted_at     timestamptz,
  approved_at      timestamptz,
  closed_at        timestamptz,
  closed_reason    text check (closed_reason is null or length(closed_reason) between 5 and 500),
  version          integer not null default 1,
  created_at       timestamptz not null default now(),
  constraint rec_requisitions_code_unique unique (tenant_id, code),
  constraint rec_requisitions_tenant_id_id unique (tenant_id, id),
  constraint rec_requisitions_filled check (filled_count <= headcount),
  constraint rec_requisitions_band check (salary_min_paise is null or salary_max_paise is null or salary_min_paise <= salary_max_paise),
  foreign key (tenant_id, plan_id) references public.rec_workforce_plans (tenant_id, id) on delete restrict
);
create index rec_requisitions_idx on public.rec_requisitions (tenant_id, status, created_at desc);

create function public.upsert_rec_workforce_plan(p_tenant_id uuid, p_actor_user_id uuid, p_academic_year text, p_department text, p_designation text, p_planned integer, p_current integer, p_budget_paise bigint, p_notes text default null) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare p public.rec_workforce_plans%rowtype;
begin
  if not private.rec_safe_text(p_department, 1, 80) or not private.rec_safe_text(p_designation, 1, 80) or (p_notes is not null and not private.rec_safe_text(p_notes, 1, 1000)) then raise exception 'invalid text' using errcode = '22023'; end if;
  insert into public.rec_workforce_plans (tenant_id, academic_year, department, designation, planned_headcount, current_headcount, budget_paise, notes, created_by)
  values (p_tenant_id, p_academic_year, btrim(p_department), btrim(p_designation), p_planned, coalesce(p_current, 0), p_budget_paise, nullif(btrim(coalesce(p_notes, '')), ''), p_actor_user_id)
  on conflict (tenant_id, academic_year, department, designation) do nothing returning * into p;
  if not found then
    select * into p from public.rec_workforce_plans where tenant_id = p_tenant_id and academic_year = p_academic_year and department = btrim(p_department) and designation = btrim(p_designation) for update;
    if p.status <> 'draft' then raise exception 'an approved plan is revised by a new academic year, not edited' using errcode = 'P0414'; end if;
    update public.rec_workforce_plans set planned_headcount = p_planned, current_headcount = coalesce(p_current, 0), budget_paise = p_budget_paise, notes = nullif(btrim(coalesce(p_notes, '')), ''), version = version + 1 where id = p.id returning * into p;
  end if;
  perform private.audit(p_tenant_id, 'recruitment.plan.saved', 'rec_workforce_plan', p.id::text, jsonb_build_object('planned', p.planned_headcount), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'applied', 'plan_id', p.id, 'version', p.version);
end $$;
revoke all on function public.upsert_rec_workforce_plan(uuid, uuid, text, text, text, integer, integer, bigint, text) from public, anon, authenticated;
grant execute on function public.upsert_rec_workforce_plan(uuid, uuid, text, text, text, integer, integer, bigint, text) to service_role;

create function public.approve_rec_workforce_plan(p_tenant_id uuid, p_actor_user_id uuid, p_plan_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare p public.rec_workforce_plans%rowtype;
begin
  select * into p from public.rec_workforce_plans where tenant_id = p_tenant_id and id = p_plan_id for update;
  if not found then raise exception 'plan not found' using errcode = 'P0404'; end if;
  if p.status = 'approved' and p.approved_by = p_actor_user_id then return jsonb_build_object('status', 'approved', 'replayed', true); end if;
  if p.status <> 'draft' then raise exception 'the plan is %', p.status using errcode = 'P0409'; end if;
  if p.created_by = p_actor_user_id then raise exception 'the author cannot approve their own plan' using errcode = '42501'; end if;
  update public.rec_workforce_plans set status = 'approved', approved_by = p_actor_user_id, approved_at = now() where id = p.id;
  perform private.audit(p_tenant_id, 'recruitment.plan.approved', 'rec_workforce_plan', p.id::text, '{}'::jsonb, p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'approved', 'replayed', false);
end $$;
revoke all on function public.approve_rec_workforce_plan(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.approve_rec_workforce_plan(uuid, uuid, uuid) to service_role;

create function public.create_rec_requisition(p_tenant_id uuid, p_actor_user_id uuid, p_plan_id uuid, p_department text, p_designation text, p_staff_category text, p_employment_type text, p_campus_ref uuid,
  p_headcount integer, p_salary_min_paise bigint, p_salary_max_paise bigint, p_justification text, p_target_join_date date) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_code text; v_id uuid; pl public.rec_workforce_plans%rowtype; v_used integer;
begin
  if not private.rec_safe_text(p_department, 1, 80) or not private.rec_safe_text(p_designation, 1, 80) or not private.rec_safe_text(p_justification, 10, 2000) then raise exception 'invalid text' using errcode = '22023'; end if;
  if p_plan_id is not null then
    select * into pl from public.rec_workforce_plans where tenant_id = p_tenant_id and id = p_plan_id for share;
    if not found then raise exception 'plan not found' using errcode = 'P0404'; end if;
    if pl.status <> 'approved' then raise exception 'the workforce plan is not approved' using errcode = 'P0422'; end if;
    if pl.department <> btrim(p_department) or pl.designation <> btrim(p_designation) then raise exception 'the requisition does not match the plan''s department and designation' using errcode = '22023'; end if;
    perform pg_advisory_xact_lock(hashtextextended('rec_plan:' || p_plan_id::text, 0));
    select coalesce(sum(headcount), 0) into v_used from public.rec_requisitions where tenant_id = p_tenant_id and plan_id = p_plan_id and status in ('draft','submitted','approved','closed');
    if pl.current_headcount + v_used + p_headcount > pl.planned_headcount then raise exception 'this requisition would exceed the planned headcount (planned %, current %, already requisitioned %)', pl.planned_headcount, pl.current_headcount, v_used using errcode = 'P0422'; end if;
  end if;
  v_code := private.rec_next_code(p_tenant_id, 'REQ', 'rec_requisitions');
  insert into public.rec_requisitions (tenant_id, code, plan_id, department, designation, staff_category, employment_type, campus_ref, headcount, salary_min_paise, salary_max_paise, justification, target_join_date, requested_by)
  values (p_tenant_id, v_code, p_plan_id, btrim(p_department), btrim(p_designation), p_staff_category, coalesce(p_employment_type, 'full_time'), p_campus_ref, p_headcount, p_salary_min_paise, p_salary_max_paise, btrim(p_justification), p_target_join_date, p_actor_user_id) returning id into v_id;
  perform private.audit(p_tenant_id, 'recruitment.requisition.created', 'rec_requisition', v_id::text, jsonb_build_object('code', v_code), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'applied', 'requisition_id', v_id, 'code', v_code);
end $$;
revoke all on function public.create_rec_requisition(uuid, uuid, uuid, text, text, text, text, uuid, integer, bigint, bigint, text, date) from public, anon, authenticated;
grant execute on function public.create_rec_requisition(uuid, uuid, uuid, text, text, text, text, uuid, integer, bigint, bigint, text, date) to service_role;

create function public.submit_rec_requisition(p_tenant_id uuid, p_actor_user_id uuid, p_requisition_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare r public.rec_requisitions%rowtype;
begin
  select * into r from public.rec_requisitions where tenant_id = p_tenant_id and id = p_requisition_id for update;
  if not found then raise exception 'requisition not found' using errcode = 'P0404'; end if;
  if r.status = 'submitted' then return jsonb_build_object('status', 'submitted', 'replayed', true); end if;
  if r.status <> 'draft' then raise exception 'the requisition is %', r.status using errcode = 'P0409'; end if;
  update public.rec_requisitions set status = 'submitted', submitted_at = now(), version = version + 1 where id = r.id;
  perform private.audit(p_tenant_id, 'recruitment.requisition.submitted', 'rec_requisition', r.id::text, '{}'::jsonb, p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'submitted', 'replayed', false);
end $$;
revoke all on function public.submit_rec_requisition(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.submit_rec_requisition(uuid, uuid, uuid) to service_role;

create function public.decide_rec_requisition(p_tenant_id uuid, p_actor_user_id uuid, p_requisition_id uuid, p_decision text, p_note text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare r public.rec_requisitions%rowtype; v_res text; v_chain jsonb := private.rec_cfg(p_tenant_id) -> 'requisition_chain';
begin
  select * into r from public.rec_requisitions where tenant_id = p_tenant_id and id = p_requisition_id for update;
  if not found then raise exception 'requisition not found' using errcode = 'P0404'; end if;
  if r.status <> 'submitted' then raise exception 'the requisition is %', r.status using errcode = 'P0409'; end if;
  v_res := private.rec_approve_step(p_tenant_id, 'requisition', r.id, r.requested_by, p_actor_user_id, p_decision, p_note, v_chain);
  if v_res = 'approved' then update public.rec_requisitions set status = 'approved', approved_at = now(), version = version + 1 where id = r.id;
  elsif v_res = 'rejected' then update public.rec_requisitions set status = 'rejected', version = version + 1 where id = r.id; end if;
  perform private.audit(p_tenant_id, 'recruitment.requisition.' || p_decision, 'rec_requisition', r.id::text, jsonb_build_object('result', v_res), p_actor_user_id, 'staff');
  if v_res = 'approved' then perform public.emit_domain_event(p_tenant_id, 'recruitment.requisition.approved', jsonb_build_object('schema_version', 1, 'requisition_id', r.id, 'code', r.code), 'recruitment.requisition.approved:' || r.id::text); end if;
  return jsonb_build_object('status', case v_res when 'pending' then 'submitted' else v_res end, 'result', v_res);
end $$;
revoke all on function public.decide_rec_requisition(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.decide_rec_requisition(uuid, uuid, uuid, text, text) to service_role;

create function public.close_rec_requisition(p_tenant_id uuid, p_actor_user_id uuid, p_requisition_id uuid, p_kind text, p_reason text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare r public.rec_requisitions%rowtype; v_open integer; v_closed integer := 0;
begin
  if p_kind not in ('cancel','close') then raise exception 'kind must be cancel or close' using errcode = '22023'; end if;
  if not private.rec_safe_text(p_reason, 5, 500) then raise exception 'a reason is required' using errcode = '22023'; end if;
  select * into r from public.rec_requisitions where tenant_id = p_tenant_id and id = p_requisition_id for update;
  if not found then raise exception 'requisition not found' using errcode = 'P0404'; end if;
  if r.status in ('closed','cancelled') then return jsonb_build_object('status', r.status, 'replayed', true); end if;
  if p_kind = 'cancel' and r.status = 'approved' and r.filled_count > 0 then raise exception 'a requisition with hires is closed, not cancelled' using errcode = 'P0409'; end if;
  select count(*) into v_open from public.rec_applications a where a.tenant_id = p_tenant_id and a.requisition_id = r.id and a.stage in ('offer','verification','joining');
  if v_open > 0 then raise exception '% application(s) are at the offer, verification or joining stage; finish or withdraw them first', v_open using errcode = 'P0422'; end if;
  update public.rec_postings set status = 'closed', closed_at = now() where tenant_id = p_tenant_id and requisition_id = r.id and status <> 'closed';
  with moved as (
    update public.rec_applications set stage = 'rejected', stage_changed_at = now(), rejection_reason_code = 'position_closed', version = version + 1
     where tenant_id = p_tenant_id and requisition_id = r.id and stage in ('applied','screening','shortlisted','assessment','interview') returning id)
  insert into public.rec_application_events (tenant_id, application_id, event_kind, to_stage, reason, actor_user_id) select p_tenant_id, id, 'closed_with_requisition', 'rejected', btrim(p_reason), p_actor_user_id from moved;
  get diagnostics v_closed = row_count;
  update public.rec_requisitions set status = case p_kind when 'cancel' then 'cancelled' else 'closed' end, closed_at = now(), closed_reason = btrim(p_reason), version = version + 1 where id = r.id;
  perform private.audit(p_tenant_id, 'recruitment.requisition.' || p_kind, 'rec_requisition', r.id::text, jsonb_build_object('applications_closed', v_closed), p_actor_user_id, 'staff');
  return jsonb_build_object('status', case p_kind when 'cancel' then 'cancelled' else 'closed' end, 'replayed', false, 'applications_closed', v_closed);
end $$;
revoke all on function public.close_rec_requisition(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.close_rec_requisition(uuid, uuid, uuid, text, text) to service_role;

-- ===========================================================================
-- E. Job descriptions, application forms and postings
-- ===========================================================================
create table public.rec_job_descriptions (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  code             text not null,
  version          integer not null default 1,
  title            text not null check (length(btrim(title)) between 3 and 120),
  summary          text not null check (length(btrim(summary)) between 10 and 2000),
  responsibilities jsonb not null check (jsonb_typeof(responsibilities) = 'array' and jsonb_array_length(responsibilities) between 1 and 30),
  qualifications   jsonb not null check (jsonb_typeof(qualifications) = 'array' and jsonb_array_length(qualifications) between 1 and 30),
  status           text not null default 'draft' check (status in ('draft','approved','retired')),
  created_by       uuid not null,
  approved_by      uuid,
  approved_at      timestamptz,
  created_at       timestamptz not null default now(),
  constraint rec_jd_unique unique (tenant_id, code, version),
  constraint rec_jd_tenant_id_id unique (tenant_id, id),
  constraint rec_jd_approval check (status = 'draft' or (approved_by is not null and approved_by <> created_by))
);
create index rec_jd_idx on public.rec_job_descriptions (tenant_id, code, version desc);

create function private.rec_freeze_jd() returns trigger language plpgsql security definer set search_path = ''
as $$ begin
  if old.status = 'approved' and (new.title, new.summary, new.responsibilities, new.qualifications) is distinct from (old.title, old.summary, old.responsibilities, old.qualifications) then raise exception 'an approved job description is immutable; create a new version' using errcode = 'P0414'; end if;
  return new;
end $$;
revoke all on function private.rec_freeze_jd() from public, anon, authenticated;
create trigger rec_jd_freeze before update on public.rec_job_descriptions for each row execute function private.rec_freeze_jd();

create function private.rec_text_list_ok(p jsonb, p_max integer) returns boolean language plpgsql immutable set search_path = ''
as $$ declare e text; begin
  if private.rec_jt(p) <> 'array' or jsonb_array_length(p) not between 1 and p_max then return false; end if;
  for e in select jsonb_array_elements_text(p) loop if not private.rec_safe_text(e, 2, 300) then return false; end if; end loop;
  return true; end $$;
revoke all on function private.rec_text_list_ok(jsonb, integer) from public, anon, authenticated;

create function public.save_rec_job_description(p_tenant_id uuid, p_actor_user_id uuid, p_code text, p_title text, p_summary text, p_responsibilities jsonb, p_qualifications jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_ver integer; v_id uuid;
begin
  if p_code !~ '^[A-Z0-9][A-Z0-9_-]{1,31}$' then raise exception 'code must be 2 to 32 upper-case letters, digits, - or _' using errcode = '22023'; end if;
  if not private.rec_safe_text(p_title, 3, 120) or not private.rec_safe_text(p_summary, 10, 2000) or not private.rec_text_list_ok(p_responsibilities, 30) or not private.rec_text_list_ok(p_qualifications, 30) then raise exception 'invalid job description text' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('rec_jd:' || p_tenant_id::text || ':' || p_code, 0));
  select coalesce(max(version), 0) + 1 into v_ver from public.rec_job_descriptions where tenant_id = p_tenant_id and code = p_code;
  insert into public.rec_job_descriptions (tenant_id, code, version, title, summary, responsibilities, qualifications, created_by) values (p_tenant_id, p_code, v_ver, btrim(p_title), btrim(p_summary), p_responsibilities, p_qualifications, p_actor_user_id) returning id into v_id;
  perform private.audit(p_tenant_id, 'recruitment.jd.saved', 'rec_job_description', v_id::text, jsonb_build_object('code', p_code, 'version', v_ver), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'draft', 'jd_id', v_id, 'version', v_ver);
end $$;
revoke all on function public.save_rec_job_description(uuid, uuid, text, text, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.save_rec_job_description(uuid, uuid, text, text, text, jsonb, jsonb) to service_role;

create function public.approve_rec_job_description(p_tenant_id uuid, p_actor_user_id uuid, p_jd_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare j public.rec_job_descriptions%rowtype;
begin
  select * into j from public.rec_job_descriptions where tenant_id = p_tenant_id and id = p_jd_id for update;
  if not found then raise exception 'job description not found' using errcode = 'P0404'; end if;
  if j.status = 'approved' and j.approved_by = p_actor_user_id then return jsonb_build_object('status', 'approved', 'replayed', true); end if;
  if j.status <> 'draft' then raise exception 'the job description is %', j.status using errcode = 'P0409'; end if;
  if j.created_by = p_actor_user_id then raise exception 'the author cannot approve their own job description' using errcode = '42501'; end if;
  update public.rec_job_descriptions set status = 'retired' where tenant_id = p_tenant_id and code = j.code and status = 'approved';
  update public.rec_job_descriptions set status = 'approved', approved_by = p_actor_user_id, approved_at = now() where id = j.id;
  perform private.audit(p_tenant_id, 'recruitment.jd.approved', 'rec_job_description', j.id::text, '{}'::jsonb, p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'approved', 'replayed', false);
end $$;
revoke all on function public.approve_rec_job_description(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.approve_rec_job_description(uuid, uuid, uuid) to service_role;

create table public.rec_application_forms (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  code        text not null check (code ~ '^[A-Z0-9][A-Z0-9_-]{1,31}$'),
  version     integer not null default 1,
  fields      jsonb not null check (jsonb_typeof(fields) = 'array' and jsonb_array_length(fields) between 1 and 40),
  status      text not null default 'draft' check (status in ('draft','approved','retired')),
  created_by  uuid not null,
  approved_by uuid,
  created_at  timestamptz not null default now(),
  constraint rec_forms_unique unique (tenant_id, code, version),
  constraint rec_forms_tenant_id_id unique (tenant_id, id),
  constraint rec_forms_approval check (status = 'draft' or (approved_by is not null and approved_by <> created_by))
);
create function private.rec_freeze_form() returns trigger language plpgsql security definer set search_path = ''
as $$ begin if old.status = 'approved' and new.fields is distinct from old.fields then raise exception 'an approved form is immutable; create a new version' using errcode = 'P0414'; end if; return new; end $$;
revoke all on function private.rec_freeze_form() from public, anon, authenticated;
create trigger rec_forms_freeze before update on public.rec_application_forms for each row execute function private.rec_freeze_form();

-- A field: {key, label, type: text|number|choice|boolean|document, required, options?, max?}
create function private.rec_form_ok(p jsonb) returns text language plpgsql immutable set search_path = ''
as $$
declare f jsonb; v_keys text[] := '{}';
begin
  if private.rec_jt(p) <> 'array' or jsonb_array_length(p) not between 1 and 40 then return 'a form needs 1 to 40 fields'; end if;
  for f in select * from jsonb_array_elements(p) loop
    if private.rec_jt(f) <> 'object' or coalesce(f->>'key', '') !~ '^[a-z][a-z0-9_]{0,39}$' or (f->>'key') = any (v_keys) then return 'field keys must be unique snake_case'; end if;
    v_keys := v_keys || (f->>'key');
    if not private.rec_safe_text(f->>'label', 1, 120) then return 'field ' || (f->>'key') || ' needs a safe label'; end if;
    if coalesce(f->>'type', '') not in ('text','number','choice','boolean','document') then return 'field ' || (f->>'key') || ' has an unknown type'; end if;
    if private.rec_jt(f->'required') not in ('boolean','null') then return 'required must be true or false'; end if;
    if f->>'type' = 'choice' and (private.rec_jt(f->'options') <> 'array' or jsonb_array_length(f->'options') not between 2 and 30) then return 'choice field ' || (f->>'key') || ' needs 2 to 30 options'; end if;
  end loop;
  return null;
end $$;
revoke all on function private.rec_form_ok(jsonb) from public, anon, authenticated;

create function public.save_rec_application_form(p_tenant_id uuid, p_actor_user_id uuid, p_code text, p_fields jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_err text := private.rec_form_ok(p_fields); v_ver integer; v_id uuid;
begin
  if v_err is not null then raise exception '%', v_err using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('rec_form:' || p_tenant_id::text || ':' || p_code, 0));
  select coalesce(max(version), 0) + 1 into v_ver from public.rec_application_forms where tenant_id = p_tenant_id and code = p_code;
  insert into public.rec_application_forms (tenant_id, code, version, fields, created_by) values (p_tenant_id, p_code, v_ver, p_fields, p_actor_user_id) returning id into v_id;
  return jsonb_build_object('status', 'draft', 'form_id', v_id, 'version', v_ver);
end $$;
revoke all on function public.save_rec_application_form(uuid, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.save_rec_application_form(uuid, uuid, text, jsonb) to service_role;

create function public.approve_rec_application_form(p_tenant_id uuid, p_actor_user_id uuid, p_form_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare f public.rec_application_forms%rowtype;
begin
  select * into f from public.rec_application_forms where tenant_id = p_tenant_id and id = p_form_id for update;
  if not found then raise exception 'form not found' using errcode = 'P0404'; end if;
  if f.status = 'approved' and f.approved_by = p_actor_user_id then return jsonb_build_object('status', 'approved', 'replayed', true); end if;
  if f.status <> 'draft' then raise exception 'the form is %', f.status using errcode = 'P0409'; end if;
  if f.created_by = p_actor_user_id then raise exception 'the author cannot approve their own form' using errcode = '42501'; end if;
  update public.rec_application_forms set status = 'approved', approved_by = p_actor_user_id where id = f.id;
  return jsonb_build_object('status', 'approved', 'replayed', false);
end $$;
revoke all on function public.approve_rec_application_form(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.approve_rec_application_form(uuid, uuid, uuid) to service_role;

create table public.rec_postings (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenants(id) on delete cascade,
  code           text not null,
  requisition_id uuid not null,
  jd_id          uuid not null,
  form_id        uuid not null,
  channel        text not null default 'internal' check (channel in ('internal','public')),
  public_slug    text unique check (public_slug is null or public_slug ~ '^[a-z0-9][a-z0-9-]{5,60}$'),
  vacancies      integer not null check (vacancies between 1 and 100),
  opens_at       timestamptz not null,
  closes_at      timestamptz not null,
  status         text not null default 'draft' check (status in ('draft','published','closed')),
  created_by     uuid not null,
  published_by   uuid,
  published_at   timestamptz,
  closed_at      timestamptz,
  created_at     timestamptz not null default now(),
  constraint rec_postings_code_unique unique (tenant_id, code),
  constraint rec_postings_tenant_id_id unique (tenant_id, id),
  constraint rec_postings_window check (closes_at > opens_at),
  constraint rec_postings_public_slug check (channel = 'internal' or public_slug is not null),
  foreign key (tenant_id, requisition_id) references public.rec_requisitions (tenant_id, id) on delete restrict,
  foreign key (tenant_id, jd_id) references public.rec_job_descriptions (tenant_id, id) on delete restrict,
  foreign key (tenant_id, form_id) references public.rec_application_forms (tenant_id, id) on delete restrict
);
create index rec_postings_idx on public.rec_postings (tenant_id, status, closes_at);

create function public.create_rec_posting(p_tenant_id uuid, p_actor_user_id uuid, p_requisition_id uuid, p_jd_id uuid, p_form_id uuid, p_channel text, p_public_slug text, p_vacancies integer, p_opens_at timestamptz, p_closes_at timestamptz) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare r public.rec_requisitions%rowtype; v_code text; v_id uuid; j public.rec_job_descriptions%rowtype; f public.rec_application_forms%rowtype;
begin
  select * into r from public.rec_requisitions where tenant_id = p_tenant_id and id = p_requisition_id;
  if not found then raise exception 'requisition not found' using errcode = 'P0404'; end if;
  if r.status <> 'approved' then raise exception 'only an approved requisition can be advertised' using errcode = 'P0422'; end if;
  select * into j from public.rec_job_descriptions where tenant_id = p_tenant_id and id = p_jd_id;
  if not found or j.status <> 'approved' then raise exception 'an approved job description is required' using errcode = 'P0422'; end if;
  select * into f from public.rec_application_forms where tenant_id = p_tenant_id and id = p_form_id;
  if not found or f.status <> 'approved' then raise exception 'an approved application form is required' using errcode = 'P0422'; end if;
  if p_vacancies > r.headcount - r.filled_count then raise exception 'only % vacancies remain on the requisition', r.headcount - r.filled_count using errcode = 'P0422'; end if;
  v_code := private.rec_next_code(p_tenant_id, 'POST', 'rec_postings');
  insert into public.rec_postings (tenant_id, code, requisition_id, jd_id, form_id, channel, public_slug, vacancies, opens_at, closes_at, created_by)
  values (p_tenant_id, v_code, r.id, j.id, f.id, coalesce(p_channel, 'internal'), case when p_channel = 'public' then p_public_slug end, p_vacancies, p_opens_at, p_closes_at, p_actor_user_id) returning id into v_id;
  perform private.audit(p_tenant_id, 'recruitment.posting.created', 'rec_posting', v_id::text, jsonb_build_object('code', v_code), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'draft', 'posting_id', v_id, 'code', v_code);
end $$;
revoke all on function public.create_rec_posting(uuid, uuid, uuid, uuid, uuid, text, text, integer, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.create_rec_posting(uuid, uuid, uuid, uuid, uuid, text, text, integer, timestamptz, timestamptz) to service_role;

create function public.publish_rec_posting(p_tenant_id uuid, p_actor_user_id uuid, p_posting_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare p public.rec_postings%rowtype; r public.rec_requisitions%rowtype;
begin
  select * into p from public.rec_postings where tenant_id = p_tenant_id and id = p_posting_id for update;
  if not found then raise exception 'posting not found' using errcode = 'P0404'; end if;
  if p.status = 'published' then return jsonb_build_object('status', 'published', 'replayed', true); end if;
  if p.status <> 'draft' then raise exception 'the posting is %', p.status using errcode = 'P0409'; end if;
  select * into r from public.rec_requisitions where tenant_id = p_tenant_id and id = p.requisition_id;
  if r.status <> 'approved' then raise exception 'the requisition is no longer approved' using errcode = 'P0422'; end if;
  if p.closes_at <= now() then raise exception 'the closing date has passed' using errcode = 'P0422'; end if;
  update public.rec_postings set status = 'published', published_by = p_actor_user_id, published_at = now() where id = p.id;
  perform private.audit(p_tenant_id, 'recruitment.posting.published', 'rec_posting', p.id::text, jsonb_build_object('channel', p.channel), p_actor_user_id, 'staff');
  perform public.emit_domain_event(p_tenant_id, 'recruitment.posting.published', jsonb_build_object('schema_version', 1, 'posting_id', p.id, 'code', p.code), 'recruitment.posting.published:' || p.id::text);
  return jsonb_build_object('status', 'published', 'replayed', false);
end $$;
revoke all on function public.publish_rec_posting(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.publish_rec_posting(uuid, uuid, uuid) to service_role;

create function public.close_rec_posting(p_tenant_id uuid, p_actor_user_id uuid, p_posting_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare p public.rec_postings%rowtype;
begin
  select * into p from public.rec_postings where tenant_id = p_tenant_id and id = p_posting_id for update;
  if not found then raise exception 'posting not found' using errcode = 'P0404'; end if;
  if p.status = 'closed' then return jsonb_build_object('status', 'closed', 'replayed', true); end if;
  update public.rec_postings set status = 'closed', closed_at = now() where id = p.id;
  perform private.audit(p_tenant_id, 'recruitment.posting.closed', 'rec_posting', p.id::text, '{}'::jsonb, p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'closed', 'replayed', false);
end $$;
revoke all on function public.close_rec_posting(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.close_rec_posting(uuid, uuid, uuid) to service_role;

-- ===========================================================================
-- F. Candidates: privacy, consent, documents, access log, one-time tokens
-- ===========================================================================
create table public.rec_candidates (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenants(id) on delete cascade,
  code           text not null,
  full_name      text not null check (length(btrim(full_name)) between 2 and 120),
  email          text check (email is null or (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(email) <= 254)),
  phone          text check (phone is null or phone ~ '^\+[1-9][0-9]{7,14}$'),
  qualification  text check (qualification is null or length(qualification) <= 200),
  experience_years numeric(4,1) check (experience_years is null or experience_years between 0 and 60),
  source         text not null default 'direct' check (source in ('direct','portal','referral','agency','campus','walk_in','talent_pool')),
  referrer_user_id uuid,
  status         text not null default 'active' check (status in ('active','blocked','anonymised')),
  retention_until date,
  anonymised_at  timestamptz,
  created_by     uuid,
  created_at     timestamptz not null default now(),
  constraint rec_candidates_code_unique unique (tenant_id, code),
  constraint rec_candidates_tenant_id_id unique (tenant_id, id),
  constraint rec_candidates_anonymised check (status <> 'anonymised' or (email is null and phone is null and anonymised_at is not null))
);
create unique index rec_candidates_email_unique on public.rec_candidates (tenant_id, email) where email is not null;
create index rec_candidates_idx on public.rec_candidates (tenant_id, status, created_at desc);

create table public.rec_candidate_consents (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants(id) on delete cascade,
  candidate_id uuid not null,
  purpose      text not null check (purpose in ('processing','talent_pool','background_check','communication')),
  granted      boolean not null,
  notice_version text not null check (length(notice_version) between 1 and 40),
  evidence     text check (evidence is null or length(evidence) <= 200),
  recorded_by  uuid,
  recorded_at  timestamptz not null default now(),
  foreign key (tenant_id, candidate_id) references public.rec_candidates (tenant_id, id) on delete restrict
);
create index rec_consents_idx on public.rec_candidate_consents (tenant_id, candidate_id, purpose, recorded_at desc);
create trigger rec_consents_immutable before update or delete on public.rec_candidate_consents for each row execute function private.rec_immutable_row();

create function private.rec_consented(p_tenant uuid, p_candidate uuid, p_purpose text) returns boolean language sql stable security definer set search_path = ''
as $$ select coalesce((select granted from public.rec_candidate_consents where tenant_id = p_tenant and candidate_id = p_candidate and purpose = p_purpose order by recorded_at desc, id desc limit 1), false) $$;
revoke all on function private.rec_consented(uuid, uuid, text) from public, anon, authenticated;
grant execute on function private.rec_consented(uuid, uuid, text) to service_role;

create table public.rec_candidate_documents (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants(id) on delete cascade,
  candidate_id uuid not null,
  application_id uuid,
  doc_type     text not null check (doc_type in ('resume','id_proof','address_proof','qualification_certificates','experience_letters','photo','other','reference_letter','police_clearance')),
  storage_key  text not null check (private.rec_private_key_ok(storage_key)),
  sha256       text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  mime_type    text not null check (mime_type in ('application/pdf','image/jpeg','image/png','application/vnd.openxmlformats-officedocument.wordprocessingml.document')),
  size_bytes   integer not null check (size_bytes between 1 and 10485760),
  status       text not null default 'pending' check (status in ('pending','accepted','rejected','removed')),
  reviewed_by  uuid,
  reviewed_at  timestamptz,
  uploaded_via text not null default 'staff' check (uploaded_via in ('staff','candidate')),
  m25_ref      text check (m25_ref is null or private.rec_private_key_ok(m25_ref)),
  created_at   timestamptz not null default now(),
  constraint rec_docs_unique unique (tenant_id, candidate_id, sha256),
  constraint rec_docs_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, candidate_id) references public.rec_candidates (tenant_id, id) on delete restrict
);
create index rec_docs_idx on public.rec_candidate_documents (tenant_id, candidate_id, doc_type);

create table public.rec_candidate_access_log (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants(id) on delete cascade,
  candidate_id uuid not null,
  actor_user_id uuid not null,
  access_kind  text not null check (access_kind in ('contact','document','export','panel_view')),
  purpose      text not null check (length(btrim(purpose)) between 5 and 200),
  at           timestamptz not null default now()
);
create index rec_access_log_idx on public.rec_candidate_access_log (tenant_id, candidate_id, at desc);
create trigger rec_access_log_immutable before update or delete on public.rec_candidate_access_log for each row execute function private.rec_immutable_row();

create table public.rec_candidate_tokens (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants(id) on delete cascade,
  candidate_id uuid not null,
  application_id uuid,
  purpose      text not null check (purpose in ('offer_response','document_upload','consent','status')),
  token_sha256 text not null unique check (token_sha256 ~ '^[0-9a-f]{64}$'),
  expires_at   timestamptz not null,
  used_at      timestamptz,
  created_by   uuid,
  created_at   timestamptz not null default now(),
  foreign key (tenant_id, candidate_id) references public.rec_candidates (tenant_id, id) on delete restrict
);
create index rec_tokens_idx on public.rec_candidate_tokens (tenant_id, candidate_id, purpose);

create function public.register_rec_candidate(p_tenant_id uuid, p_actor_user_id uuid, p_full_name text, p_email text, p_phone text, p_qualification text, p_experience_years numeric,
  p_source text, p_referrer_user_id uuid, p_notice_version text, p_consent_processing boolean, p_consent_talent_pool boolean, p_consent_evidence text default null) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_email text := nullif(lower(btrim(coalesce(p_email, ''))), ''); c public.rec_candidates%rowtype; v_code text; v_cfg jsonb := private.rec_cfg(p_tenant_id);
begin
  if not private.rec_safe_text(p_full_name, 2, 120) or (p_qualification is not null and not private.rec_safe_text(p_qualification, 1, 200)) then raise exception 'invalid candidate text' using errcode = '22023'; end if;
  if v_email is null and nullif(btrim(coalesce(p_phone, '')), '') is null then raise exception 'an email or a phone number is required' using errcode = '22023'; end if;
  if not coalesce(p_consent_processing, false) then raise exception 'consent to process the application is required' using errcode = '22023'; end if;
  if p_notice_version is null or length(btrim(p_notice_version)) = 0 then raise exception 'the privacy notice version is required' using errcode = '22023'; end if;
  if v_email is not null then
    perform pg_advisory_xact_lock(hashtextextended('rec_cand:' || p_tenant_id::text || ':' || v_email, 0));
    select * into c from public.rec_candidates where tenant_id = p_tenant_id and email = v_email;
    if found then
      if c.status = 'blocked' then raise exception 'this candidate cannot be registered' using errcode = 'P0422'; end if;
      return jsonb_build_object('status', 'applied', 'replayed', true, 'candidate_id', c.id, 'code', c.code);
    end if;
  end if;
  v_code := private.rec_next_code(p_tenant_id, 'CAN', 'rec_candidates');
  insert into public.rec_candidates (tenant_id, code, full_name, email, phone, qualification, experience_years, source, referrer_user_id, retention_until, created_by)
  values (p_tenant_id, v_code, btrim(p_full_name), v_email, nullif(btrim(coalesce(p_phone, '')), ''), nullif(btrim(coalesce(p_qualification, '')), ''), p_experience_years, coalesce(p_source, 'direct'), p_referrer_user_id,
          current_date + ((v_cfg->>'retention_days_unsuccessful')::integer), p_actor_user_id) returning * into c;
  insert into public.rec_candidate_consents (tenant_id, candidate_id, purpose, granted, notice_version, evidence, recorded_by) values (p_tenant_id, c.id, 'processing', true, btrim(p_notice_version), p_consent_evidence, p_actor_user_id);
  insert into public.rec_candidate_consents (tenant_id, candidate_id, purpose, granted, notice_version, evidence, recorded_by) values (p_tenant_id, c.id, 'communication', true, btrim(p_notice_version), p_consent_evidence, p_actor_user_id);
  if coalesce(p_consent_talent_pool, false) then insert into public.rec_candidate_consents (tenant_id, candidate_id, purpose, granted, notice_version, evidence, recorded_by) values (p_tenant_id, c.id, 'talent_pool', true, btrim(p_notice_version), p_consent_evidence, p_actor_user_id); end if;
  perform private.audit(p_tenant_id, 'recruitment.candidate.registered', 'rec_candidate', c.id::text, jsonb_build_object('code', v_code, 'source', c.source), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'applied', 'replayed', false, 'candidate_id', c.id, 'code', v_code);
end $$;
revoke all on function public.register_rec_candidate(uuid, uuid, text, text, text, text, numeric, text, uuid, text, boolean, boolean, text) from public, anon, authenticated;
grant execute on function public.register_rec_candidate(uuid, uuid, text, text, text, text, numeric, text, uuid, text, boolean, boolean, text) to service_role;

create function public.record_rec_consent(p_tenant_id uuid, p_actor_user_id uuid, p_candidate_id uuid, p_purpose text, p_granted boolean, p_notice_version text, p_evidence text default null) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare c public.rec_candidates%rowtype; v_active integer;
begin
  select * into c from public.rec_candidates where tenant_id = p_tenant_id and id = p_candidate_id for update;
  if not found then raise exception 'candidate not found' using errcode = 'P0404'; end if;
  if c.status = 'anonymised' then raise exception 'the candidate has been anonymised' using errcode = 'P0414'; end if;
  insert into public.rec_candidate_consents (tenant_id, candidate_id, purpose, granted, notice_version, evidence, recorded_by) values (p_tenant_id, c.id, p_purpose, p_granted, btrim(p_notice_version), p_evidence, p_actor_user_id);
  if p_purpose = 'talent_pool' and not p_granted then update public.rec_talent_pool set status = 'removed', removed_at = now(), removed_reason = 'consent withdrawn' where tenant_id = p_tenant_id and candidate_id = c.id and status = 'active'; end if;
  if p_purpose = 'processing' and not p_granted then
    select count(*) into v_active from public.rec_applications where tenant_id = p_tenant_id and candidate_id = c.id and stage in ('offer','verification','joining');
    if v_active > 0 then raise exception 'consent cannot be withdrawn while an offer, verification or joining is in progress; withdraw the application first' using errcode = 'P0422'; end if;
    update public.rec_applications set stage = 'withdrawn', stage_changed_at = now(), withdrawn_reason = 'consent withdrawn', version = version + 1 where tenant_id = p_tenant_id and candidate_id = c.id and stage in ('applied','screening','shortlisted','assessment','interview','talent_pool');
    update public.rec_candidates set retention_until = current_date where id = c.id;
  end if;
  perform private.audit(p_tenant_id, 'recruitment.consent.recorded', 'rec_candidate', c.id::text, jsonb_build_object('purpose', p_purpose, 'granted', p_granted), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'applied');
end $$;
revoke all on function public.record_rec_consent(uuid, uuid, uuid, text, boolean, text, text) from public, anon, authenticated;
grant execute on function public.record_rec_consent(uuid, uuid, uuid, text, boolean, text, text) to service_role;

create function public.add_rec_candidate_document(p_tenant_id uuid, p_actor_user_id uuid, p_candidate_id uuid, p_application_id uuid, p_doc_type text, p_storage_key text, p_sha256 text, p_mime_type text, p_size_bytes integer, p_uploaded_via text default 'staff') returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare d public.rec_candidate_documents%rowtype;
begin
  if not exists (select 1 from public.rec_candidates where tenant_id = p_tenant_id and id = p_candidate_id and status = 'active') then raise exception 'candidate not found' using errcode = 'P0404'; end if;
  if p_application_id is not null and not exists (select 1 from public.rec_applications where tenant_id = p_tenant_id and id = p_application_id and candidate_id = p_candidate_id) then raise exception 'application does not belong to this candidate' using errcode = '22023'; end if;
  if not private.rec_private_key_ok(p_storage_key) then raise exception 'storage key must be a private object key, never a URL' using errcode = '22023'; end if;
  select * into d from public.rec_candidate_documents where tenant_id = p_tenant_id and candidate_id = p_candidate_id and sha256 = p_sha256;
  if found then return jsonb_build_object('status', 'applied', 'replayed', true, 'document_id', d.id); end if;
  insert into public.rec_candidate_documents (tenant_id, candidate_id, application_id, doc_type, storage_key, sha256, mime_type, size_bytes, uploaded_via) values (p_tenant_id, p_candidate_id, p_application_id, p_doc_type, p_storage_key, p_sha256, p_mime_type, p_size_bytes, coalesce(p_uploaded_via, 'staff')) returning * into d;
  perform private.audit(p_tenant_id, 'recruitment.document.added', 'rec_candidate_document', d.id::text, jsonb_build_object('type', p_doc_type, 'size', p_size_bytes), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'applied', 'replayed', false, 'document_id', d.id);
end $$;
revoke all on function public.add_rec_candidate_document(uuid, uuid, uuid, uuid, text, text, text, text, integer, text) from public, anon, authenticated;
grant execute on function public.add_rec_candidate_document(uuid, uuid, uuid, uuid, text, text, text, text, integer, text) to service_role;

create function public.review_rec_candidate_document(p_tenant_id uuid, p_actor_user_id uuid, p_document_id uuid, p_decision text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare d public.rec_candidate_documents%rowtype;
begin
  if p_decision not in ('accepted','rejected') then raise exception 'decision must be accepted or rejected' using errcode = '22023'; end if;
  select * into d from public.rec_candidate_documents where tenant_id = p_tenant_id and id = p_document_id for update;
  if not found then raise exception 'document not found' using errcode = 'P0404'; end if;
  if d.status = p_decision then return jsonb_build_object('status', d.status, 'replayed', true); end if;
  update public.rec_candidate_documents set status = p_decision, reviewed_by = p_actor_user_id, reviewed_at = now() where id = d.id;
  perform private.audit(p_tenant_id, 'recruitment.document.' || p_decision, 'rec_candidate_document', d.id::text, '{}'::jsonb, p_actor_user_id, 'staff');
  return jsonb_build_object('status', p_decision, 'replayed', false);
end $$;
revoke all on function public.review_rec_candidate_document(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.review_rec_candidate_document(uuid, uuid, uuid, text) to service_role;

-- Controlled read of personal data: every call is logged with its purpose. This is the only way contact details leave the database.
create function public.read_rec_candidate(p_tenant_id uuid, p_actor_user_id uuid, p_candidate_id uuid, p_purpose text, p_include_documents boolean default false) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare c public.rec_candidates%rowtype; v_docs jsonb := '[]'::jsonb;
begin
  if not private.rec_safe_text(p_purpose, 5, 200) then raise exception 'a purpose of 5 to 200 characters is required' using errcode = '22023'; end if;
  select * into c from public.rec_candidates where tenant_id = p_tenant_id and id = p_candidate_id;
  if not found then raise exception 'candidate not found' using errcode = 'P0404'; end if;
  insert into public.rec_candidate_access_log (tenant_id, candidate_id, actor_user_id, access_kind, purpose) values (p_tenant_id, c.id, p_actor_user_id, case when p_include_documents then 'document' else 'contact' end, btrim(p_purpose));
  if p_include_documents then
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'doc_type', doc_type, 'storage_key', storage_key, 'mime_type', mime_type, 'size_bytes', size_bytes, 'status', status) order by created_at), '[]'::jsonb) into v_docs
      from public.rec_candidate_documents where tenant_id = p_tenant_id and candidate_id = c.id and status <> 'removed';
  end if;
  return jsonb_build_object('candidate_id', c.id, 'code', c.code, 'full_name', c.full_name, 'email', c.email, 'phone', c.phone, 'qualification', c.qualification, 'experience_years', c.experience_years,
    'status', c.status, 'source', c.source, 'documents', v_docs,
    'consents', (select coalesce(jsonb_object_agg(purpose, granted), '{}'::jsonb) from (select distinct on (purpose) purpose, granted from public.rec_candidate_consents where tenant_id = p_tenant_id and candidate_id = c.id order by purpose, recorded_at desc, id desc) x));
end $$;
revoke all on function public.read_rec_candidate(uuid, uuid, uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.read_rec_candidate(uuid, uuid, uuid, text, boolean) to service_role;

-- A one-time, expiring, hash-only token lets a candidate respond (offer, uploads) without an account. The plain token is returned once and never stored.
create function public.issue_rec_candidate_token(p_tenant_id uuid, p_actor_user_id uuid, p_candidate_id uuid, p_application_id uuid, p_purpose text, p_token_sha256 text, p_ttl_hours integer) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  if p_ttl_hours not between 1 and 720 then raise exception 'ttl must be 1 to 720 hours' using errcode = '22023'; end if;
  if not exists (select 1 from public.rec_candidates where tenant_id = p_tenant_id and id = p_candidate_id and status = 'active') then raise exception 'candidate not found' using errcode = 'P0404'; end if;
  update public.rec_candidate_tokens set expires_at = now() where tenant_id = p_tenant_id and candidate_id = p_candidate_id and purpose = p_purpose and coalesce(application_id, p_candidate_id) = coalesce(p_application_id, p_candidate_id) and used_at is null and expires_at > now();
  insert into public.rec_candidate_tokens (tenant_id, candidate_id, application_id, purpose, token_sha256, expires_at, created_by) values (p_tenant_id, p_candidate_id, p_application_id, p_purpose, p_token_sha256, now() + make_interval(hours => p_ttl_hours), p_actor_user_id) returning id into v_id;
  return jsonb_build_object('status', 'applied', 'token_id', v_id);
end $$;
revoke all on function public.issue_rec_candidate_token(uuid, uuid, uuid, uuid, text, text, integer) from public, anon, authenticated;
grant execute on function public.issue_rec_candidate_token(uuid, uuid, uuid, uuid, text, text, integer) to service_role;

-- ===========================================================================
-- G. Applications (the pipeline) and screening
-- ===========================================================================
create table public.rec_applications (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references public.tenants(id) on delete cascade,
  code            text not null,
  candidate_id    uuid not null,
  posting_id      uuid not null,
  requisition_id  uuid not null,
  stage           text not null default 'applied' check (stage in ('applied','screening','shortlisted','assessment','interview','offer','verification','joining','hired','rejected','withdrawn','talent_pool')),
  answers         jsonb not null default '{}'::jsonb check (jsonb_typeof(answers) = 'object'),
  form_id         uuid not null,
  screening_score numeric(6,2),
  rejection_reason_code text check (rejection_reason_code is null or rejection_reason_code ~ '^[a-z][a-z0-9_]{2,40}$'),
  withdrawn_reason text,
  stage_changed_at timestamptz not null default now(),
  applied_at      timestamptz not null default now(),
  version         integer not null default 1,
  idempotency_key text,
  constraint rec_applications_code_unique unique (tenant_id, code),
  constraint rec_applications_once unique (tenant_id, candidate_id, posting_id),
  constraint rec_applications_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, candidate_id) references public.rec_candidates (tenant_id, id) on delete restrict,
  foreign key (tenant_id, posting_id) references public.rec_postings (tenant_id, id) on delete restrict,
  foreign key (tenant_id, requisition_id) references public.rec_requisitions (tenant_id, id) on delete restrict,
  foreign key (tenant_id, form_id) references public.rec_application_forms (tenant_id, id) on delete restrict
);
create unique index rec_applications_idem on public.rec_applications (tenant_id, idempotency_key) where idempotency_key is not null;
create index rec_applications_stage_idx on public.rec_applications (tenant_id, requisition_id, stage);
create index rec_applications_candidate_idx on public.rec_applications (tenant_id, candidate_id, stage);

create table public.rec_application_events (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenants(id) on delete cascade,
  application_id uuid not null,
  seq            bigint generated always as identity,
  event_kind     text not null check (length(event_kind) between 3 and 60),
  from_stage     text,
  to_stage       text,
  reason         text check (reason is null or length(reason) <= 500),
  details        jsonb not null default '{}'::jsonb,
  actor_user_id  uuid,
  at             timestamptz not null default now(),
  foreign key (tenant_id, application_id) references public.rec_applications (tenant_id, id) on delete restrict
);
create index rec_application_events_idx on public.rec_application_events (tenant_id, application_id, seq);
create trigger rec_application_events_immutable before update or delete on public.rec_application_events for each row execute function private.rec_immutable_row();

create function private.rec_event(p_tenant uuid, p_app uuid, p_kind text, p_from text, p_to text, p_reason text, p_details jsonb, p_actor uuid) returns void language sql security definer set search_path = ''
as $$ insert into public.rec_application_events (tenant_id, application_id, event_kind, from_stage, to_stage, reason, details, actor_user_id) values (p_tenant, p_app, p_kind, p_from, p_to, p_reason, coalesce(p_details, '{}'::jsonb), p_actor) $$;
revoke all on function private.rec_event(uuid, uuid, text, text, text, text, jsonb, uuid) from public, anon, authenticated;

-- Which stages a generic move may reach. Offer, verification, joining and hired are reached only through their own workflows.
create function private.rec_move_allowed(p_from text, p_to text) returns boolean language sql immutable set search_path = ''
as $$ select case p_from
  when 'applied'     then p_to in ('screening','rejected','withdrawn')
  when 'screening'   then p_to in ('shortlisted','rejected','withdrawn','talent_pool')
  when 'shortlisted' then p_to in ('assessment','interview','rejected','withdrawn','talent_pool')
  when 'assessment'  then p_to in ('interview','rejected','withdrawn','talent_pool')
  when 'interview'   then p_to in ('assessment','rejected','withdrawn','talent_pool')
  when 'talent_pool' then p_to in ('screening','withdrawn')
  else false end $$;
revoke all on function private.rec_move_allowed(text, text) from public, anon, authenticated;

create function private.rec_answers_ok(p_fields jsonb, p_answers jsonb) returns text language plpgsql immutable set search_path = ''
as $$
declare f jsonb; k text; v jsonb;
begin
  if private.rec_jt(p_answers) <> 'object' then return 'answers must be an object'; end if;
  for k in select jsonb_object_keys(p_answers) loop
    if not exists (select 1 from jsonb_array_elements(p_fields) e where e->>'key' = k) then return 'unknown answer ' || k; end if;
  end loop;
  for f in select * from jsonb_array_elements(p_fields) loop
    v := p_answers -> (f->>'key');
    if (f->>'required')::boolean is true and (v is null or private.rec_jt(v) = 'null' or (private.rec_jt(v) = 'string' and btrim(v #>> '{}') = '')) then return 'field ' || (f->>'key') || ' is required'; end if;
    if v is null or private.rec_jt(v) = 'null' then continue; end if;
    case f->>'type'
      when 'text' then if private.rec_jt(v) <> 'string' or not private.rec_safe_text(v #>> '{}', 0, 2000) then return 'field ' || (f->>'key') || ' must be safe text up to 2000 characters'; end if;
      when 'number' then if private.rec_jt(v) <> 'number' then return 'field ' || (f->>'key') || ' must be a number'; end if;
      when 'boolean' then if private.rec_jt(v) <> 'boolean' then return 'field ' || (f->>'key') || ' must be true or false'; end if;
      when 'choice' then if private.rec_jt(v) <> 'string' or not exists (select 1 from jsonb_array_elements_text(f->'options') o where o = v #>> '{}') then return 'field ' || (f->>'key') || ' must be one of the options'; end if;
      when 'document' then if private.rec_jt(v) <> 'string' or not private.rec_private_key_ok(v #>> '{}') then return 'field ' || (f->>'key') || ' must be a private document key'; end if;
    end case;
  end loop;
  return null;
end $$;
revoke all on function private.rec_answers_ok(jsonb, jsonb) from public, anon, authenticated;

create function public.submit_rec_application(p_tenant_id uuid, p_actor_user_id uuid, p_posting_id uuid, p_candidate_id uuid, p_answers jsonb, p_idempotency_key text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare p public.rec_postings%rowtype; f public.rec_application_forms%rowtype; c public.rec_candidates%rowtype; a public.rec_applications%rowtype; v_err text; v_code text; v_active integer; v_cfg jsonb := private.rec_cfg(p_tenant_id);
begin
  if p_idempotency_key is null or length(btrim(p_idempotency_key)) < 8 then raise exception 'idempotency key must be at least 8 characters' using errcode = '22023'; end if;
  select * into a from public.rec_applications where tenant_id = p_tenant_id and idempotency_key = p_idempotency_key;
  if found then
    if a.posting_id <> p_posting_id or a.candidate_id <> p_candidate_id then raise exception 'the idempotency key was used for a different application' using errcode = 'P0409'; end if;
    return jsonb_build_object('status', 'applied', 'replayed', true, 'application_id', a.id, 'code', a.code);
  end if;
  select * into p from public.rec_postings where tenant_id = p_tenant_id and id = p_posting_id;
  if not found then raise exception 'posting not found' using errcode = 'P0404'; end if;
  if p.status <> 'published' or now() not between p.opens_at and p.closes_at then raise exception 'the posting is not open for applications' using errcode = 'P0422'; end if;
  select * into c from public.rec_candidates where tenant_id = p_tenant_id and id = p_candidate_id for update;
  if not found or c.status <> 'active' then raise exception 'candidate not found' using errcode = 'P0404'; end if;
  -- a concurrent request with the same key may have committed while this one waited for the candidate lock: replay it
  select * into a from public.rec_applications where tenant_id = p_tenant_id and idempotency_key = p_idempotency_key;
  if found then
    if a.posting_id <> p_posting_id or a.candidate_id <> p_candidate_id then raise exception 'the idempotency key was used for a different application' using errcode = 'P0409'; end if;
    return jsonb_build_object('status', 'applied', 'replayed', true, 'application_id', a.id, 'code', a.code);
  end if;
  if not private.rec_consented(p_tenant_id, c.id, 'processing') then raise exception 'the candidate has not consented to processing' using errcode = 'P0422'; end if;
  select * into f from public.rec_application_forms where tenant_id = p_tenant_id and id = p.form_id;
  v_err := private.rec_answers_ok(f.fields, coalesce(p_answers, '{}'::jsonb));
  if v_err is not null then raise exception '%', v_err using errcode = '22023'; end if;
  select count(*) into v_active from public.rec_applications where tenant_id = p_tenant_id and candidate_id = c.id and stage not in ('hired','rejected','withdrawn');
  if v_active >= (v_cfg->>'max_active_applications_per_candidate')::integer then raise exception 'the candidate already has % active applications', v_active using errcode = 'P0422'; end if;
  if exists (select 1 from public.rec_applications where tenant_id = p_tenant_id and candidate_id = c.id and posting_id = p.id) then raise exception 'the candidate has already applied to this posting' using errcode = 'P0409'; end if;
  v_code := private.rec_next_code(p_tenant_id, 'APP', 'rec_applications');
  insert into public.rec_applications (tenant_id, code, candidate_id, posting_id, requisition_id, answers, form_id, idempotency_key) values (p_tenant_id, v_code, c.id, p.id, p.requisition_id, coalesce(p_answers, '{}'::jsonb), f.id, p_idempotency_key) returning * into a;
  perform private.rec_event(p_tenant_id, a.id, 'applied', null, 'applied', null, jsonb_build_object('posting', p.code), p_actor_user_id);
  perform private.rec_enqueue(p_tenant_id, c.id, a.id, 'application_received', 'application_received:' || a.id::text);
  perform private.audit(p_tenant_id, 'recruitment.application.submitted', 'rec_application', a.id::text, jsonb_build_object('code', v_code), p_actor_user_id, 'staff');
  perform public.emit_domain_event(p_tenant_id, 'recruitment.application.submitted', jsonb_build_object('schema_version', 1, 'application_id', a.id, 'posting_id', p.id), 'recruitment.application.submitted:' || a.id::text);
  return jsonb_build_object('status', 'applied', 'replayed', false, 'application_id', a.id, 'code', v_code);
end $$;
revoke all on function public.submit_rec_application(uuid, uuid, uuid, uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.submit_rec_application(uuid, uuid, uuid, uuid, jsonb, text) to service_role;

create function public.move_rec_application(p_tenant_id uuid, p_actor_user_id uuid, p_application_id uuid, p_to_stage text, p_reason text, p_reason_code text default null, p_expected_version integer default null) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare a public.rec_applications%rowtype; v_cfg jsonb := private.rec_cfg(p_tenant_id); v_ok integer;
begin
  select * into a from public.rec_applications where tenant_id = p_tenant_id and id = p_application_id for update;
  if not found then raise exception 'application not found' using errcode = 'P0404'; end if;
  if p_expected_version is not null and p_expected_version <> a.version then raise exception 'the application changed (version % now %)', p_expected_version, a.version using errcode = 'P0409'; end if;
  if a.stage = p_to_stage then return jsonb_build_object('status', a.stage, 'replayed', true); end if;
  if not private.rec_move_allowed(a.stage, p_to_stage) then raise exception 'an application cannot move from % to %', a.stage, p_to_stage using errcode = 'P0409'; end if;
  if p_to_stage in ('rejected','withdrawn') and not private.rec_safe_text(p_reason, 5, 500) then raise exception 'a reason is required' using errcode = '22023'; end if;
  if p_to_stage = 'rejected' and (p_reason_code is null or p_reason_code !~ '^[a-z][a-z0-9_]{2,40}$') then raise exception 'a reason code is required to reject' using errcode = '22023'; end if;
  if p_to_stage = 'talent_pool' and not private.rec_consented(p_tenant_id, a.candidate_id, 'talent_pool') then raise exception 'the candidate has not consented to the talent pool' using errcode = 'P0422'; end if;
  if p_to_stage = 'interview' and a.stage = 'shortlisted' and (v_cfg->>'require_assessment')::boolean and not exists (select 1 from public.rec_assessments s where s.tenant_id = p_tenant_id and s.application_id = a.id and (s.passed or s.status = 'waived')) then raise exception 'a passed or waived assessment is required before the interview' using errcode = 'P0422'; end if;
  if p_to_stage = 'interview' and a.stage = 'assessment' and not exists (select 1 from public.rec_assessments s where s.tenant_id = p_tenant_id and s.application_id = a.id and (s.passed or s.status = 'waived')) then raise exception 'the assessment has not been passed or waived' using errcode = 'P0422'; end if;
  update public.rec_applications set stage = p_to_stage, stage_changed_at = now(), version = version + 1,
         rejection_reason_code = case when p_to_stage = 'rejected' then p_reason_code else rejection_reason_code end,
         withdrawn_reason = case when p_to_stage = 'withdrawn' then btrim(p_reason) else withdrawn_reason end where id = a.id;
  if p_to_stage in ('rejected','withdrawn') then
    update public.rec_interviews set status = 'cancelled', cancel_reason = 'application ' || p_to_stage where tenant_id = p_tenant_id and application_id = a.id and status = 'scheduled';
    update public.rec_assessments set status = 'waived' where tenant_id = p_tenant_id and application_id = a.id and status = 'assigned';
  end if;
  perform private.rec_event(p_tenant_id, a.id, 'stage_changed', a.stage, p_to_stage, nullif(btrim(coalesce(p_reason, '')), ''), jsonb_build_object('reason_code', p_reason_code), p_actor_user_id);
  if p_to_stage = 'rejected' then perform private.rec_enqueue(p_tenant_id, a.candidate_id, a.id, 'application_rejected', 'application_rejected:' || a.id::text); end if;
  perform private.audit(p_tenant_id, 'recruitment.application.' || p_to_stage, 'rec_application', a.id::text, jsonb_build_object('from', a.stage), p_actor_user_id, 'staff');
  return jsonb_build_object('status', p_to_stage, 'replayed', false, 'version', a.version + 1);
end $$;
revoke all on function public.move_rec_application(uuid, uuid, uuid, text, text, text, integer) from public, anon, authenticated;
grant execute on function public.move_rec_application(uuid, uuid, uuid, text, text, text, integer) to service_role;

-- Configurable screening: filter by qualification/experience/answers, score, shortlist. Returns the matches; with p_apply it records a screening score on each.
create function public.screen_rec_applications(p_tenant_id uuid, p_actor_user_id uuid, p_posting_id uuid, p_min_experience numeric, p_qualification_contains text, p_answer_equals jsonb, p_apply boolean default false) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare r record; v_hits jsonb := '[]'::jsonb; v_score numeric; v_n integer := 0;
begin
  if p_answer_equals is not null and private.rec_jt(p_answer_equals) <> 'object' then raise exception 'answer_equals must be an object' using errcode = '22023'; end if;
  for r in select a.id, a.code, a.answers, a.stage, c.qualification, c.experience_years, c.code ccode from public.rec_applications a join public.rec_candidates c on c.tenant_id = a.tenant_id and c.id = a.candidate_id
            where a.tenant_id = p_tenant_id and a.posting_id = p_posting_id and a.stage in ('applied','screening') and c.status = 'active' order by a.applied_at loop
    v_score := 0;
    if p_min_experience is not null then if coalesce(r.experience_years, 0) >= p_min_experience then v_score := v_score + 40; else continue; end if; end if;
    if p_qualification_contains is not null then if lower(coalesce(r.qualification, '')) like '%' || lower(left(p_qualification_contains, 60)) || '%' then v_score := v_score + 30; else continue; end if; end if;
    if p_answer_equals is not null then if r.answers @> p_answer_equals then v_score := v_score + 30; else continue; end if; end if;
    v_n := v_n + 1;
    v_hits := v_hits || jsonb_build_object('application_id', r.id, 'code', r.code, 'candidate_code', r.ccode, 'score', v_score);
    if p_apply then
      update public.rec_applications set screening_score = v_score, version = version + 1 where id = r.id;
      perform private.rec_event(p_tenant_id, r.id, 'screened', r.stage, r.stage, null, jsonb_build_object('score', v_score), p_actor_user_id);
    end if;
  end loop;
  return jsonb_build_object('matches', v_n, 'applications', v_hits, 'applied', p_apply);
end $$;
revoke all on function public.screen_rec_applications(uuid, uuid, uuid, numeric, text, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.screen_rec_applications(uuid, uuid, uuid, numeric, text, jsonb, boolean) to service_role;

create function public.list_rec_applications(p_tenant_id uuid, p_posting_id uuid default null, p_stage text default null, p_limit integer default 100) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(x order by x->>'applied_at' desc), '[]'::jsonb) from (
    select jsonb_build_object('application_id', a.id, 'code', a.code, 'stage', a.stage, 'candidate_code', c.code, 'candidate_name', c.full_name, 'qualification', c.qualification, 'experience_years', c.experience_years,
      'posting_id', a.posting_id, 'screening_score', a.screening_score, 'applied_at', a.applied_at, 'version', a.version) x
      from public.rec_applications a join public.rec_candidates c on c.tenant_id = a.tenant_id and c.id = a.candidate_id
     where a.tenant_id = p_tenant_id and (p_posting_id is null or a.posting_id = p_posting_id) and (p_stage is null or a.stage = p_stage) order by a.applied_at desc limit least(greatest(p_limit, 1), 500)) q
$$;
revoke all on function public.list_rec_applications(uuid, uuid, text, integer) from public, anon, authenticated;
grant execute on function public.list_rec_applications(uuid, uuid, text, integer) to service_role;

-- ===========================================================================
-- H. Assessments (configurable templates and scoring)
-- ===========================================================================
create table public.rec_assessment_templates (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  code        text not null check (code ~ '^[A-Z0-9][A-Z0-9_-]{1,31}$'),
  version     integer not null default 1,
  kind        text not null check (kind in ('written_test','subject_test','demo_lesson','typing_test','practical','psychometric')),
  criteria    jsonb not null check (jsonb_typeof(criteria) = 'array' and jsonb_array_length(criteria) between 1 and 20),
  max_score   numeric(6,2) not null check (max_score > 0),
  pass_score  numeric(6,2) not null check (pass_score >= 0),
  status      text not null default 'draft' check (status in ('draft','approved','retired')),
  created_by  uuid not null,
  approved_by uuid,
  created_at  timestamptz not null default now(),
  constraint rec_atpl_unique unique (tenant_id, code, version),
  constraint rec_atpl_tenant_id_id unique (tenant_id, id),
  constraint rec_atpl_pass check (pass_score <= max_score),
  constraint rec_atpl_approval check (status = 'draft' or (approved_by is not null and approved_by <> created_by))
);
create function private.rec_freeze_tpl() returns trigger language plpgsql security definer set search_path = ''
as $$ begin if old.status = 'approved' and (new.criteria, new.max_score, new.pass_score) is distinct from (old.criteria, old.max_score, old.pass_score) then raise exception 'an approved template is immutable; create a new version' using errcode = 'P0414'; end if; return new; end $$;
revoke all on function private.rec_freeze_tpl() from public, anon, authenticated;
create trigger rec_atpl_freeze before update on public.rec_assessment_templates for each row execute function private.rec_freeze_tpl();

-- criteria: [{key, title, max}] ; the sum of max must equal max_score
create function private.rec_criteria_ok(p jsonb, p_expected numeric) returns text language plpgsql immutable set search_path = ''
as $$
declare c jsonb; v_keys text[] := '{}'; v_sum numeric := 0;
begin
  if private.rec_jt(p) <> 'array' or jsonb_array_length(p) not between 1 and 20 then return 'criteria must be 1 to 20 items'; end if;
  for c in select * from jsonb_array_elements(p) loop
    if private.rec_jt(c) <> 'object' or coalesce(c->>'key', '') !~ '^[a-z][a-z0-9_]{0,39}$' or (c->>'key') = any (v_keys) then return 'criterion keys must be unique snake_case'; end if;
    v_keys := v_keys || (c->>'key');
    if not private.rec_safe_text(c->>'title', 1, 120) then return 'criterion ' || (c->>'key') || ' needs a safe title'; end if;
    if private.rec_jt(c->'max') <> 'number' or (c->>'max')::numeric <= 0 or (c->>'max')::numeric > 1000 then return 'criterion ' || (c->>'key') || ' needs max > 0'; end if;
    v_sum := v_sum + (c->>'max')::numeric;
  end loop;
  if p_expected is not null and v_sum <> p_expected then return 'criteria maxima total ' || v_sum || ' but the maximum score is ' || p_expected; end if;
  return null;
end $$;
revoke all on function private.rec_criteria_ok(jsonb, numeric) from public, anon, authenticated;

create function public.save_rec_assessment_template(p_tenant_id uuid, p_actor_user_id uuid, p_code text, p_kind text, p_criteria jsonb, p_max_score numeric, p_pass_score numeric) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_err text := private.rec_criteria_ok(p_criteria, p_max_score); v_ver integer; v_id uuid;
begin
  if v_err is not null then raise exception '%', v_err using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('rec_atpl:' || p_tenant_id::text || ':' || p_code, 0));
  select coalesce(max(version), 0) + 1 into v_ver from public.rec_assessment_templates where tenant_id = p_tenant_id and code = p_code;
  insert into public.rec_assessment_templates (tenant_id, code, version, kind, criteria, max_score, pass_score, created_by) values (p_tenant_id, p_code, v_ver, p_kind, p_criteria, p_max_score, p_pass_score, p_actor_user_id) returning id into v_id;
  return jsonb_build_object('status', 'draft', 'template_id', v_id, 'version', v_ver);
end $$;
revoke all on function public.save_rec_assessment_template(uuid, uuid, text, text, jsonb, numeric, numeric) from public, anon, authenticated;
grant execute on function public.save_rec_assessment_template(uuid, uuid, text, text, jsonb, numeric, numeric) to service_role;

create function public.approve_rec_assessment_template(p_tenant_id uuid, p_actor_user_id uuid, p_template_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare t public.rec_assessment_templates%rowtype;
begin
  select * into t from public.rec_assessment_templates where tenant_id = p_tenant_id and id = p_template_id for update;
  if not found then raise exception 'template not found' using errcode = 'P0404'; end if;
  if t.status = 'approved' and t.approved_by = p_actor_user_id then return jsonb_build_object('status', 'approved', 'replayed', true); end if;
  if t.status <> 'draft' then raise exception 'the template is %', t.status using errcode = 'P0409'; end if;
  if t.created_by = p_actor_user_id then raise exception 'the author cannot approve their own template' using errcode = '42501'; end if;
  update public.rec_assessment_templates set status = 'retired' where tenant_id = p_tenant_id and code = t.code and status = 'approved';
  update public.rec_assessment_templates set status = 'approved', approved_by = p_actor_user_id where id = t.id;
  return jsonb_build_object('status', 'approved', 'replayed', false);
end $$;
revoke all on function public.approve_rec_assessment_template(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.approve_rec_assessment_template(uuid, uuid, uuid) to service_role;

create table public.rec_assessments (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenants(id) on delete cascade,
  application_id uuid not null,
  template_id    uuid not null,
  status         text not null default 'assigned' check (status in ('assigned','scored','waived')),
  scores         jsonb check (scores is null or jsonb_typeof(scores) = 'object'),
  total          numeric(6,2),
  passed         boolean not null default false,
  due_at         timestamptz,
  assigned_by    uuid not null,
  scored_by      uuid,
  scored_at      timestamptz,
  waive_reason   text check (waive_reason is null or length(waive_reason) between 5 and 500),
  waived_by      uuid,
  created_at     timestamptz not null default now(),
  constraint rec_assessments_unique unique (tenant_id, application_id, template_id),
  foreign key (tenant_id, application_id) references public.rec_applications (tenant_id, id) on delete restrict,
  foreign key (tenant_id, template_id) references public.rec_assessment_templates (tenant_id, id) on delete restrict,
  constraint rec_assessments_scored check (status <> 'scored' or (scores is not null and total is not null and scored_by is not null))
);
create index rec_assessments_idx on public.rec_assessments (tenant_id, application_id);

create function public.assign_rec_assessment(p_tenant_id uuid, p_actor_user_id uuid, p_application_id uuid, p_template_id uuid, p_due_at timestamptz) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare a public.rec_applications%rowtype; t public.rec_assessment_templates%rowtype; s public.rec_assessments%rowtype;
begin
  select * into a from public.rec_applications where tenant_id = p_tenant_id and id = p_application_id for update;
  if not found then raise exception 'application not found' using errcode = 'P0404'; end if;
  select * into t from public.rec_assessment_templates where tenant_id = p_tenant_id and id = p_template_id;
  if not found or t.status <> 'approved' then raise exception 'an approved template is required' using errcode = 'P0422'; end if;
  if a.stage not in ('shortlisted','assessment','interview') then raise exception 'assessments are for shortlisted candidates (stage is %)', a.stage using errcode = 'P0422'; end if;
  select * into s from public.rec_assessments where tenant_id = p_tenant_id and application_id = a.id and template_id = t.id;
  if found then return jsonb_build_object('status', s.status, 'replayed', true, 'assessment_id', s.id); end if;
  insert into public.rec_assessments (tenant_id, application_id, template_id, due_at, assigned_by) values (p_tenant_id, a.id, t.id, p_due_at, p_actor_user_id) returning * into s;
  if a.stage = 'shortlisted' then update public.rec_applications set stage = 'assessment', stage_changed_at = now(), version = version + 1 where id = a.id; perform private.rec_event(p_tenant_id, a.id, 'stage_changed', 'shortlisted', 'assessment', null, '{}'::jsonb, p_actor_user_id); end if;
  perform private.rec_event(p_tenant_id, a.id, 'assessment_assigned', null, null, null, jsonb_build_object('template', t.code, 'version', t.version), p_actor_user_id);
  return jsonb_build_object('status', 'assigned', 'replayed', false, 'assessment_id', s.id);
end $$;
revoke all on function public.assign_rec_assessment(uuid, uuid, uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.assign_rec_assessment(uuid, uuid, uuid, uuid, timestamptz) to service_role;

create function public.score_rec_assessment(p_tenant_id uuid, p_actor_user_id uuid, p_assessment_id uuid, p_scores jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare s public.rec_assessments%rowtype; t public.rec_assessment_templates%rowtype; c jsonb; v_total numeric := 0; v_val numeric;
begin
  select * into s from public.rec_assessments where tenant_id = p_tenant_id and id = p_assessment_id for update;
  if not found then raise exception 'assessment not found' using errcode = 'P0404'; end if;
  if s.status = 'scored' then raise exception 'the assessment is already scored' using errcode = 'P0414'; end if;
  if s.status <> 'assigned' then raise exception 'the assessment is %', s.status using errcode = 'P0409'; end if;
  select * into t from public.rec_assessment_templates where id = s.template_id;
  if private.rec_jt(p_scores) <> 'object' or (select count(*) from jsonb_object_keys(p_scores)) <> jsonb_array_length(t.criteria) then raise exception 'every criterion must be scored exactly once' using errcode = '22023'; end if;
  for c in select * from jsonb_array_elements(t.criteria) loop
    if private.rec_jt(p_scores -> (c->>'key')) <> 'number' then raise exception 'criterion % needs a numeric score', c->>'key' using errcode = '22023'; end if;
    v_val := (p_scores ->> (c->>'key'))::numeric;
    if v_val < 0 or v_val > (c->>'max')::numeric or v_val <> round(v_val, 2) then raise exception 'criterion % is out of range', c->>'key' using errcode = '22003'; end if;
    v_total := v_total + v_val;
  end loop;
  update public.rec_assessments set status = 'scored', scores = p_scores, total = v_total, passed = v_total >= t.pass_score, scored_by = p_actor_user_id, scored_at = now() where id = s.id;
  perform private.rec_event(p_tenant_id, s.application_id, 'assessment_scored', null, null, null, jsonb_build_object('total', v_total, 'passed', v_total >= t.pass_score), p_actor_user_id);
  return jsonb_build_object('status', 'scored', 'total', v_total, 'passed', v_total >= t.pass_score);
end $$;
revoke all on function public.score_rec_assessment(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.score_rec_assessment(uuid, uuid, uuid, jsonb) to service_role;

create function public.waive_rec_assessment(p_tenant_id uuid, p_actor_user_id uuid, p_assessment_id uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare s public.rec_assessments%rowtype;
begin
  if not private.rec_safe_text(p_reason, 5, 500) then raise exception 'a reason is required' using errcode = '22023'; end if;
  select * into s from public.rec_assessments where tenant_id = p_tenant_id and id = p_assessment_id for update;
  if not found then raise exception 'assessment not found' using errcode = 'P0404'; end if;
  if s.status = 'waived' then return jsonb_build_object('status', 'waived', 'replayed', true); end if;
  if s.status <> 'assigned' then raise exception 'the assessment is %', s.status using errcode = 'P0409'; end if;
  if s.assigned_by = p_actor_user_id then raise exception 'the person who assigned the assessment cannot waive it' using errcode = '42501'; end if;
  update public.rec_assessments set status = 'waived', waive_reason = btrim(p_reason), waived_by = p_actor_user_id where id = s.id;
  perform private.rec_event(p_tenant_id, s.application_id, 'assessment_waived', null, null, btrim(p_reason), '{}'::jsonb, p_actor_user_id);
  return jsonb_build_object('status', 'waived', 'replayed', false);
end $$;
revoke all on function public.waive_rec_assessment(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.waive_rec_assessment(uuid, uuid, uuid, text) to service_role;

-- ===========================================================================
-- I. Interviews, panels and scorecards
-- ===========================================================================
create table public.rec_scorecard_templates (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  code        text not null check (code ~ '^[A-Z0-9][A-Z0-9_-]{1,31}$'),
  version     integer not null default 1,
  criteria    jsonb not null check (jsonb_typeof(criteria) = 'array' and jsonb_array_length(criteria) between 1 and 20),
  max_score   numeric(6,2) not null check (max_score > 0),
  status      text not null default 'draft' check (status in ('draft','approved','retired')),
  created_by  uuid not null,
  approved_by uuid,
  created_at  timestamptz not null default now(),
  constraint rec_stpl_unique unique (tenant_id, code, version),
  constraint rec_stpl_tenant_id_id unique (tenant_id, id),
  constraint rec_stpl_approval check (status = 'draft' or (approved_by is not null and approved_by <> created_by))
);
create function private.rec_freeze_stpl() returns trigger language plpgsql security definer set search_path = ''
as $$ begin if old.status = 'approved' and (new.criteria, new.max_score) is distinct from (old.criteria, old.max_score) then raise exception 'an approved scorecard template is immutable' using errcode = 'P0414'; end if; return new; end $$;
revoke all on function private.rec_freeze_stpl() from public, anon, authenticated;
create trigger rec_stpl_freeze before update on public.rec_scorecard_templates for each row execute function private.rec_freeze_stpl();

create function public.save_rec_scorecard_template(p_tenant_id uuid, p_actor_user_id uuid, p_code text, p_criteria jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_err text := private.rec_criteria_ok(p_criteria, null); v_ver integer; v_id uuid; v_max numeric;
begin
  if v_err is not null then raise exception '%', v_err using errcode = '22023'; end if;
  select sum((c->>'max')::numeric) into v_max from jsonb_array_elements(p_criteria) c;
  perform pg_advisory_xact_lock(hashtextextended('rec_stpl:' || p_tenant_id::text || ':' || p_code, 0));
  select coalesce(max(version), 0) + 1 into v_ver from public.rec_scorecard_templates where tenant_id = p_tenant_id and code = p_code;
  insert into public.rec_scorecard_templates (tenant_id, code, version, criteria, max_score, created_by) values (p_tenant_id, p_code, v_ver, p_criteria, v_max, p_actor_user_id) returning id into v_id;
  return jsonb_build_object('status', 'draft', 'template_id', v_id, 'version', v_ver, 'max_score', v_max);
end $$;
revoke all on function public.save_rec_scorecard_template(uuid, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.save_rec_scorecard_template(uuid, uuid, text, jsonb) to service_role;

create function public.approve_rec_scorecard_template(p_tenant_id uuid, p_actor_user_id uuid, p_template_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare t public.rec_scorecard_templates%rowtype;
begin
  select * into t from public.rec_scorecard_templates where tenant_id = p_tenant_id and id = p_template_id for update;
  if not found then raise exception 'template not found' using errcode = 'P0404'; end if;
  if t.status = 'approved' and t.approved_by = p_actor_user_id then return jsonb_build_object('status', 'approved', 'replayed', true); end if;
  if t.status <> 'draft' then raise exception 'the template is %', t.status using errcode = 'P0409'; end if;
  if t.created_by = p_actor_user_id then raise exception 'the author cannot approve their own template' using errcode = '42501'; end if;
  update public.rec_scorecard_templates set status = 'retired' where tenant_id = p_tenant_id and code = t.code and status = 'approved';
  update public.rec_scorecard_templates set status = 'approved', approved_by = p_actor_user_id where id = t.id;
  return jsonb_build_object('status', 'approved', 'replayed', false);
end $$;
revoke all on function public.approve_rec_scorecard_template(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.approve_rec_scorecard_template(uuid, uuid, uuid) to service_role;

create table public.rec_interviews (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenants(id) on delete cascade,
  code           text not null,
  application_id uuid not null,
  round_no       integer not null check (round_no between 1 and 10),
  template_id    uuid not null,
  mode           text not null check (mode in ('in_person','video','phone','demo_lesson')),
  starts_at      timestamptz not null,
  ends_at        timestamptz not null,
  location_ref   text check (location_ref is null or length(location_ref) <= 200),
  status         text not null default 'scheduled' check (status in ('scheduled','completed','cancelled','no_show')),
  cancel_reason  text check (cancel_reason is null or length(cancel_reason) <= 500),
  scheduled_by   uuid not null,
  completed_at   timestamptz,
  version        integer not null default 1,
  created_at     timestamptz not null default now(),
  constraint rec_interviews_code_unique unique (tenant_id, code),
  constraint rec_interviews_tenant_id_id unique (tenant_id, id),
  constraint rec_interviews_window check (ends_at > starts_at and ends_at - starts_at <= interval '8 hours'),
  foreign key (tenant_id, application_id) references public.rec_applications (tenant_id, id) on delete restrict,
  foreign key (tenant_id, template_id) references public.rec_scorecard_templates (tenant_id, id) on delete restrict
);
create unique index rec_interviews_one_live_round on public.rec_interviews (tenant_id, application_id, round_no) where status in ('scheduled','completed');
create index rec_interviews_idx on public.rec_interviews (tenant_id, starts_at) where status = 'scheduled';

create table public.rec_interview_panel (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants(id) on delete cascade,
  interview_id  uuid not null,
  user_id       uuid not null,
  panel_role    text not null default 'member' check (panel_role in ('lead','member','observer')),
  response      text not null default 'invited' check (response in ('invited','accepted','declined')),
  conflict_declared boolean not null default false,
  created_at    timestamptz not null default now(),
  constraint rec_panel_unique unique (tenant_id, interview_id, user_id),
  foreign key (tenant_id, interview_id) references public.rec_interviews (tenant_id, id) on delete cascade
);
create index rec_panel_user_idx on public.rec_interview_panel (tenant_id, user_id);

create table public.rec_scorecards (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants(id) on delete cascade,
  interview_id  uuid not null,
  panelist_id   uuid not null,
  scores        jsonb not null check (jsonb_typeof(scores) = 'object'),
  total         numeric(6,2) not null,
  recommendation text not null check (recommendation in ('strong_yes','yes','no','strong_no')),
  comments      text check (comments is null or length(comments) <= 2000),
  submitted_at  timestamptz not null default now(),
  constraint rec_scorecards_one unique (tenant_id, interview_id, panelist_id),
  foreign key (tenant_id, interview_id) references public.rec_interviews (tenant_id, id) on delete restrict
);
create trigger rec_scorecards_immutable before update or delete on public.rec_scorecards for each row execute function private.rec_immutable_row();

create function public.schedule_rec_interview(p_tenant_id uuid, p_actor_user_id uuid, p_application_id uuid, p_template_id uuid, p_mode text, p_starts_at timestamptz, p_ends_at timestamptz, p_location_ref text, p_panel jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare a public.rec_applications%rowtype; t public.rec_scorecard_templates%rowtype; v_round integer; v_code text; v_id uuid; u jsonb; v_uid uuid; v_cfg jsonb := private.rec_cfg(p_tenant_id); v_n integer := 0; c public.rec_candidates%rowtype;
begin
  select * into a from public.rec_applications where tenant_id = p_tenant_id and id = p_application_id for update;
  if not found then raise exception 'application not found' using errcode = 'P0404'; end if;
  if a.stage not in ('shortlisted','interview','assessment') then raise exception 'interviews are for shortlisted candidates (stage is %)', a.stage using errcode = 'P0422'; end if;
  if (v_cfg->>'require_assessment')::boolean and a.stage = 'shortlisted' and not exists (select 1 from public.rec_assessments s where s.tenant_id = p_tenant_id and s.application_id = a.id and (s.passed or s.status = 'waived')) then raise exception 'a passed or waived assessment is required first' using errcode = 'P0422'; end if;
  select * into t from public.rec_scorecard_templates where tenant_id = p_tenant_id and id = p_template_id;
  if not found or t.status <> 'approved' then raise exception 'an approved scorecard template is required' using errcode = 'P0422'; end if;
  if p_starts_at < now() then raise exception 'an interview cannot start in the past' using errcode = '22023'; end if;
  if private.rec_jt(p_panel) <> 'array' or jsonb_array_length(p_panel) < (v_cfg->>'min_panel_size')::integer or jsonb_array_length(p_panel) > 8 then raise exception 'the panel needs % to 8 interviewers', v_cfg->>'min_panel_size' using errcode = '22023'; end if;
  select * into c from public.rec_candidates where tenant_id = p_tenant_id and id = a.candidate_id;
  select coalesce(max(round_no), 0) + 1 into v_round from public.rec_interviews where tenant_id = p_tenant_id and application_id = a.id and status in ('scheduled','completed');
  if exists (select 1 from public.rec_interviews where tenant_id = p_tenant_id and application_id = a.id and status = 'scheduled') then raise exception 'finish or cancel the scheduled interview first' using errcode = 'P0409'; end if;
  v_code := private.rec_next_code(p_tenant_id, 'INT', 'rec_interviews');
  insert into public.rec_interviews (tenant_id, code, application_id, round_no, template_id, mode, starts_at, ends_at, location_ref, scheduled_by) values (p_tenant_id, v_code, a.id, v_round, t.id, p_mode, p_starts_at, p_ends_at, p_location_ref, p_actor_user_id) returning id into v_id;
  begin
    for v_uid in select distinct (u2->>'user_id')::uuid from jsonb_array_elements(p_panel) u2 order by 1 loop
      perform pg_advisory_xact_lock(hashtextextended('rec_panel:' || p_tenant_id::text || ':' || v_uid::text, 0));
    end loop;
  exception when others then raise exception 'panel user ids must be uuids' using errcode = '22023';
  end;
  for u in select * from jsonb_array_elements(p_panel) loop
    begin v_uid := (u->>'user_id')::uuid; exception when others then raise exception 'panel user ids must be uuids' using errcode = '22023'; end;
    if not private.rec_has_role(p_tenant_id, v_uid, array['principal','admin_staff','teacher','super_admin']) then raise exception 'a panelist must be active staff' using errcode = '22023'; end if;
    if v_uid = c.referrer_user_id then raise exception 'the candidate''s referrer cannot sit on the panel' using errcode = '42501'; end if;
    if exists (select 1 from public.rec_interview_panel pp join public.rec_interviews ii on ii.tenant_id = pp.tenant_id and ii.id = pp.interview_id where pp.tenant_id = p_tenant_id and pp.user_id = v_uid and ii.status = 'scheduled' and ii.id <> v_id and tstzrange(ii.starts_at, ii.ends_at) && tstzrange(p_starts_at, p_ends_at)) then raise exception 'a panelist already has an interview at that time' using errcode = 'P0409'; end if;
    insert into public.rec_interview_panel (tenant_id, interview_id, user_id, panel_role) values (p_tenant_id, v_id, v_uid, coalesce(u->>'role', 'member'));
    v_n := v_n + 1;
  end loop;
  if a.stage <> 'interview' then
    update public.rec_applications set stage = 'interview', stage_changed_at = now(), version = version + 1 where id = a.id;
    perform private.rec_event(p_tenant_id, a.id, 'stage_changed', a.stage, 'interview', null, '{}'::jsonb, p_actor_user_id);
  end if;
  perform private.rec_event(p_tenant_id, a.id, 'interview_scheduled', null, null, null, jsonb_build_object('code', v_code, 'round', v_round, 'panel', v_n), p_actor_user_id);
  perform private.rec_enqueue(p_tenant_id, a.candidate_id, a.id, 'interview_invited', 'interview_invited:' || v_id::text);
  perform private.audit(p_tenant_id, 'recruitment.interview.scheduled', 'rec_interview', v_id::text, jsonb_build_object('code', v_code), p_actor_user_id, 'staff');
  perform public.emit_domain_event(p_tenant_id, 'recruitment.interview.scheduled', jsonb_build_object('schema_version', 1, 'interview_id', v_id, 'application_id', a.id, 'starts_at', p_starts_at), 'recruitment.interview.scheduled:' || v_id::text);
  return jsonb_build_object('status', 'scheduled', 'interview_id', v_id, 'code', v_code, 'round', v_round);
end $$;
revoke all on function public.schedule_rec_interview(uuid, uuid, uuid, uuid, text, timestamptz, timestamptz, text, jsonb) from public, anon, authenticated;
grant execute on function public.schedule_rec_interview(uuid, uuid, uuid, uuid, text, timestamptz, timestamptz, text, jsonb) to service_role;

create function public.reschedule_rec_interview(p_tenant_id uuid, p_actor_user_id uuid, p_interview_id uuid, p_starts_at timestamptz, p_ends_at timestamptz, p_reason text, p_expected_version integer) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare i public.rec_interviews%rowtype; v_uid uuid;
begin
  if not private.rec_safe_text(p_reason, 5, 500) then raise exception 'a reason is required' using errcode = '22023'; end if;
  select * into i from public.rec_interviews where tenant_id = p_tenant_id and id = p_interview_id for update;
  if not found then raise exception 'interview not found' using errcode = 'P0404'; end if;
  if i.status <> 'scheduled' then raise exception 'the interview is %', i.status using errcode = 'P0409'; end if;
  if p_expected_version is distinct from i.version then raise exception 'the interview changed (version %)', i.version using errcode = 'P0409'; end if;
  if p_starts_at < now() or p_ends_at <= p_starts_at then raise exception 'invalid interview time' using errcode = '22023'; end if;
  for v_uid in select user_id from public.rec_interview_panel where tenant_id = p_tenant_id and interview_id = i.id order by user_id loop
    perform pg_advisory_xact_lock(hashtextextended('rec_panel:' || p_tenant_id::text || ':' || v_uid::text, 0));
  end loop;
  if exists (select 1 from public.rec_interview_panel pp join public.rec_interviews ii on ii.tenant_id = pp.tenant_id and ii.id = pp.interview_id
              where pp.tenant_id = p_tenant_id and pp.user_id in (select user_id from public.rec_interview_panel where interview_id = i.id) and ii.status = 'scheduled' and ii.id <> i.id and tstzrange(ii.starts_at, ii.ends_at) && tstzrange(p_starts_at, p_ends_at)) then
    raise exception 'a panelist already has an interview at that time' using errcode = 'P0409';
  end if;
  update public.rec_interviews set starts_at = p_starts_at, ends_at = p_ends_at, version = version + 1 where id = i.id;
  update public.rec_interview_panel set response = 'invited' where interview_id = i.id and response = 'accepted';
  perform private.rec_event(p_tenant_id, i.application_id, 'interview_rescheduled', null, null, btrim(p_reason), jsonb_build_object('code', i.code), p_actor_user_id);
  perform public.emit_domain_event(p_tenant_id, 'recruitment.interview.rescheduled', jsonb_build_object('schema_version', 1, 'interview_id', i.id, 'starts_at', p_starts_at), 'recruitment.interview.rescheduled:' || i.id::text || ':' || (i.version + 1)::text);
  return jsonb_build_object('status', 'scheduled', 'version', i.version + 1);
end $$;
revoke all on function public.reschedule_rec_interview(uuid, uuid, uuid, timestamptz, timestamptz, text, integer) from public, anon, authenticated;
grant execute on function public.reschedule_rec_interview(uuid, uuid, uuid, timestamptz, timestamptz, text, integer) to service_role;

create function public.cancel_rec_interview(p_tenant_id uuid, p_actor_user_id uuid, p_interview_id uuid, p_kind text, p_reason text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare i public.rec_interviews%rowtype;
begin
  if p_kind not in ('cancelled','no_show') then raise exception 'kind must be cancelled or no_show' using errcode = '22023'; end if;
  if not private.rec_safe_text(p_reason, 5, 500) then raise exception 'a reason is required' using errcode = '22023'; end if;
  select * into i from public.rec_interviews where tenant_id = p_tenant_id and id = p_interview_id for update;
  if not found then raise exception 'interview not found' using errcode = 'P0404'; end if;
  if i.status = p_kind then return jsonb_build_object('status', i.status, 'replayed', true); end if;
  if i.status <> 'scheduled' then raise exception 'the interview is %', i.status using errcode = 'P0409'; end if;
  update public.rec_interviews set status = p_kind, cancel_reason = btrim(p_reason), version = version + 1 where id = i.id;
  perform private.rec_event(p_tenant_id, i.application_id, 'interview_' || p_kind, null, null, btrim(p_reason), jsonb_build_object('code', i.code), p_actor_user_id);
  perform public.emit_domain_event(p_tenant_id, 'recruitment.interview.cancelled', jsonb_build_object('schema_version', 1, 'interview_id', i.id), 'recruitment.interview.cancelled:' || i.id::text);
  return jsonb_build_object('status', p_kind, 'replayed', false);
end $$;
revoke all on function public.cancel_rec_interview(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.cancel_rec_interview(uuid, uuid, uuid, text, text) to service_role;

create function public.respond_rec_panel(p_tenant_id uuid, p_actor_user_id uuid, p_interview_id uuid, p_response text, p_conflict boolean default false) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare pp public.rec_interview_panel%rowtype;
begin
  if p_response not in ('accepted','declined') then raise exception 'response must be accepted or declined' using errcode = '22023'; end if;
  select * into pp from public.rec_interview_panel where tenant_id = p_tenant_id and interview_id = p_interview_id and user_id = p_actor_user_id for update;
  if not found then raise exception 'you are not on this panel' using errcode = 'P0404'; end if;
  if coalesce(p_conflict, false) then p_response := 'declined'; end if;
  update public.rec_interview_panel set response = p_response, conflict_declared = coalesce(p_conflict, false) where id = pp.id;
  return jsonb_build_object('status', p_response);
end $$;
revoke all on function public.respond_rec_panel(uuid, uuid, uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.respond_rec_panel(uuid, uuid, uuid, text, boolean) to service_role;

create function public.submit_rec_scorecard(p_tenant_id uuid, p_actor_user_id uuid, p_interview_id uuid, p_scores jsonb, p_recommendation text, p_comments text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare i public.rec_interviews%rowtype; pp public.rec_interview_panel%rowtype; t public.rec_scorecard_templates%rowtype; c jsonb; v_total numeric := 0; v_val numeric; s public.rec_scorecards%rowtype;
begin
  select * into i from public.rec_interviews where tenant_id = p_tenant_id and id = p_interview_id for update;
  if not found then raise exception 'interview not found' using errcode = 'P0404'; end if;
  select * into pp from public.rec_interview_panel where tenant_id = p_tenant_id and interview_id = i.id and user_id = p_actor_user_id;
  if not found or pp.panel_role = 'observer' or pp.response = 'declined' then raise exception 'only a panelist who has not declined can score' using errcode = '42501'; end if;
  select * into s from public.rec_scorecards where tenant_id = p_tenant_id and interview_id = i.id and panelist_id = p_actor_user_id;
  if found then return jsonb_build_object('status', 'submitted', 'replayed', true, 'total', s.total); end if;
  if i.status not in ('scheduled','completed') then raise exception 'the interview is %', i.status using errcode = 'P0409'; end if;
  if i.starts_at > now() then raise exception 'the interview has not started' using errcode = 'P0422'; end if;
  if p_comments is not null and not private.rec_safe_text(p_comments, 1, 2000) then raise exception 'invalid comments' using errcode = '22023'; end if;
  select * into t from public.rec_scorecard_templates where id = i.template_id;
  if private.rec_jt(p_scores) <> 'object' or (select count(*) from jsonb_object_keys(p_scores)) <> jsonb_array_length(t.criteria) then raise exception 'every criterion must be scored exactly once' using errcode = '22023'; end if;
  for c in select * from jsonb_array_elements(t.criteria) loop
    if private.rec_jt(p_scores -> (c->>'key')) <> 'number' then raise exception 'criterion % needs a numeric score', c->>'key' using errcode = '22023'; end if;
    v_val := (p_scores ->> (c->>'key'))::numeric;
    if v_val < 0 or v_val > (c->>'max')::numeric or v_val <> round(v_val, 2) then raise exception 'criterion % is out of range', c->>'key' using errcode = '22003'; end if;
    v_total := v_total + v_val;
  end loop;
  insert into public.rec_scorecards (tenant_id, interview_id, panelist_id, scores, total, recommendation, comments) values (p_tenant_id, i.id, p_actor_user_id, p_scores, v_total, p_recommendation, nullif(btrim(coalesce(p_comments, '')), ''));
  perform private.rec_event(p_tenant_id, i.application_id, 'scorecard_submitted', null, null, null, jsonb_build_object('interview', i.code), p_actor_user_id);
  return jsonb_build_object('status', 'submitted', 'replayed', false, 'total', v_total);
end $$;
revoke all on function public.submit_rec_scorecard(uuid, uuid, uuid, jsonb, text, text) from public, anon, authenticated;
grant execute on function public.submit_rec_scorecard(uuid, uuid, uuid, jsonb, text, text) to service_role;

-- Completion requires every non-observer, non-declined panelist to have scored. Blind scoring: a panelist sees others' scorecards only after submitting their own.
create function public.complete_rec_interview(p_tenant_id uuid, p_actor_user_id uuid, p_interview_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare i public.rec_interviews%rowtype; v_missing integer; v_avg numeric; v_yes integer; v_no integer;
begin
  select * into i from public.rec_interviews where tenant_id = p_tenant_id and id = p_interview_id for update;
  if not found then raise exception 'interview not found' using errcode = 'P0404'; end if;
  if i.status = 'completed' then return jsonb_build_object('status', 'completed', 'replayed', true); end if;
  if i.status <> 'scheduled' then raise exception 'the interview is %', i.status using errcode = 'P0409'; end if;
  select count(*) into v_missing from public.rec_interview_panel pp where pp.tenant_id = p_tenant_id and pp.interview_id = i.id and pp.panel_role <> 'observer' and pp.response <> 'declined'
     and not exists (select 1 from public.rec_scorecards s where s.tenant_id = pp.tenant_id and s.interview_id = pp.interview_id and s.panelist_id = pp.user_id);
  if v_missing > 0 then raise exception '% panelist(s) have not submitted a scorecard', v_missing using errcode = 'P0422'; end if;
  if not exists (select 1 from public.rec_scorecards where tenant_id = p_tenant_id and interview_id = i.id) then raise exception 'at least one scorecard is required' using errcode = 'P0422'; end if;
  update public.rec_interviews set status = 'completed', completed_at = now(), version = version + 1 where id = i.id;
  select round(avg(total), 2), count(*) filter (where recommendation in ('strong_yes','yes')), count(*) filter (where recommendation in ('no','strong_no')) into v_avg, v_yes, v_no from public.rec_scorecards where tenant_id = p_tenant_id and interview_id = i.id;
  perform private.rec_event(p_tenant_id, i.application_id, 'interview_completed', null, null, null, jsonb_build_object('code', i.code, 'average', v_avg, 'yes', v_yes, 'no', v_no), p_actor_user_id);
  return jsonb_build_object('status', 'completed', 'replayed', false, 'average', v_avg, 'yes', v_yes, 'no', v_no);
end $$;
revoke all on function public.complete_rec_interview(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.complete_rec_interview(uuid, uuid, uuid) to service_role;

-- What an interviewer may see: pseudonymous application facts (no contact details), and colleagues' scorecards only once their own is in (when blind scoring is on).
create function public.panel_view_rec_application(p_tenant_id uuid, p_actor_user_id uuid, p_interview_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare i public.rec_interviews%rowtype; a public.rec_applications%rowtype; c public.rec_candidates%rowtype; v_mine boolean; v_blind boolean := (private.rec_cfg(p_tenant_id)->>'blind_scoring')::boolean;
begin
  select * into i from public.rec_interviews where tenant_id = p_tenant_id and id = p_interview_id;
  if not found or not exists (select 1 from public.rec_interview_panel where tenant_id = p_tenant_id and interview_id = i.id and user_id = p_actor_user_id and response <> 'declined') then raise exception 'interview not found' using errcode = 'P0404'; end if;
  select * into a from public.rec_applications where tenant_id = p_tenant_id and id = i.application_id;
  select * into c from public.rec_candidates where tenant_id = p_tenant_id and id = a.candidate_id;
  insert into public.rec_candidate_access_log (tenant_id, candidate_id, actor_user_id, access_kind, purpose) values (p_tenant_id, c.id, p_actor_user_id, 'panel_view', 'interview panel preparation ' || i.code);
  v_mine := exists (select 1 from public.rec_scorecards where tenant_id = p_tenant_id and interview_id = i.id and panelist_id = p_actor_user_id);
  return jsonb_build_object('interview_code', i.code, 'round', i.round_no, 'starts_at', i.starts_at, 'candidate_code', c.code, 'qualification', c.qualification, 'experience_years', c.experience_years, 'answers', a.answers,
    'scorecards', case when v_blind and not v_mine then '[]'::jsonb else (select coalesce(jsonb_agg(jsonb_build_object('panelist_id', panelist_id, 'total', total, 'recommendation', recommendation)), '[]'::jsonb) from public.rec_scorecards where tenant_id = p_tenant_id and interview_id = i.id) end,
    'own_scorecard_submitted', v_mine);
end $$;
revoke all on function public.panel_view_rec_application(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.panel_view_rec_application(uuid, uuid, uuid) to service_role;

-- ===========================================================================
-- J. Row level security (forced) and grants
-- ===========================================================================
alter table public.rec_settings enable row level security;               alter table public.rec_settings force row level security;
alter table public.rec_approvals enable row level security;              alter table public.rec_approvals force row level security;
alter table public.rec_workforce_plans enable row level security;        alter table public.rec_workforce_plans force row level security;
alter table public.rec_requisitions enable row level security;           alter table public.rec_requisitions force row level security;
alter table public.rec_job_descriptions enable row level security;       alter table public.rec_job_descriptions force row level security;
alter table public.rec_application_forms enable row level security;     alter table public.rec_application_forms force row level security;
alter table public.rec_postings enable row level security;               alter table public.rec_postings force row level security;
alter table public.rec_candidates enable row level security;             alter table public.rec_candidates force row level security;
alter table public.rec_candidate_consents enable row level security;     alter table public.rec_candidate_consents force row level security;
alter table public.rec_candidate_documents enable row level security;    alter table public.rec_candidate_documents force row level security;
alter table public.rec_candidate_access_log enable row level security;   alter table public.rec_candidate_access_log force row level security;
alter table public.rec_candidate_tokens enable row level security;       alter table public.rec_candidate_tokens force row level security;
alter table public.rec_applications enable row level security;           alter table public.rec_applications force row level security;
alter table public.rec_application_events enable row level security;    alter table public.rec_application_events force row level security;
alter table public.rec_assessment_templates enable row level security;   alter table public.rec_assessment_templates force row level security;
alter table public.rec_assessments enable row level security;            alter table public.rec_assessments force row level security;
alter table public.rec_scorecard_templates enable row level security;    alter table public.rec_scorecard_templates force row level security;
alter table public.rec_interviews enable row level security;             alter table public.rec_interviews force row level security;
alter table public.rec_interview_panel enable row level security;        alter table public.rec_interview_panel force row level security;
alter table public.rec_scorecards enable row level security;             alter table public.rec_scorecards force row level security;

revoke all on public.rec_settings, public.rec_approvals, public.rec_workforce_plans, public.rec_requisitions, public.rec_job_descriptions, public.rec_application_forms, public.rec_postings,
  public.rec_candidates, public.rec_candidate_consents, public.rec_candidate_documents, public.rec_candidate_access_log, public.rec_candidate_tokens, public.rec_applications,
  public.rec_application_events, public.rec_assessment_templates, public.rec_assessments, public.rec_scorecard_templates, public.rec_interviews, public.rec_interview_panel, public.rec_scorecards
  from public, anon, authenticated, service_role;
-- Personal data tables (rec_candidates, rec_candidate_documents, rec_candidate_tokens) have NO select grant for any application role: they are reached only through logged RPCs.
grant select on public.rec_settings, public.rec_approvals, public.rec_workforce_plans, public.rec_requisitions, public.rec_job_descriptions, public.rec_application_forms, public.rec_postings,
  public.rec_candidate_consents, public.rec_candidate_access_log, public.rec_applications, public.rec_application_events, public.rec_assessment_templates, public.rec_assessments,
  public.rec_scorecard_templates, public.rec_interviews, public.rec_interview_panel, public.rec_scorecards to authenticated;
grant select on public.rec_settings, public.rec_approvals, public.rec_workforce_plans, public.rec_requisitions, public.rec_job_descriptions, public.rec_application_forms, public.rec_postings,
  public.rec_applications, public.rec_application_events, public.rec_assessment_templates, public.rec_assessments, public.rec_scorecard_templates, public.rec_interviews, public.rec_interview_panel to service_role;

create policy rec_settings_select on public.rec_settings for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy rec_approvals_select on public.rec_approvals for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy rec_plans_select on public.rec_workforce_plans for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy rec_requisitions_select on public.rec_requisitions for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy rec_jd_select on public.rec_job_descriptions for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy rec_forms_select on public.rec_application_forms for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy rec_postings_select on public.rec_postings for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']) or (status = 'published' and channel = 'internal' and private.member_role_in(tenant_id, array['teacher'])));
create policy rec_consents_select on public.rec_candidate_consents for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal']));
create policy rec_access_log_select on public.rec_candidate_access_log for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal']));
create policy rec_applications_select on public.rec_applications for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy rec_app_events_select on public.rec_application_events for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy rec_atpl_select on public.rec_assessment_templates for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy rec_assessments_select on public.rec_assessments for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy rec_stpl_select on public.rec_scorecard_templates for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff','teacher']));
create policy rec_interviews_select on public.rec_interviews for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff'])
  or exists (select 1 from public.rec_interview_panel pp where pp.tenant_id = rec_interviews.tenant_id and pp.interview_id = rec_interviews.id and pp.user_id = (select auth.uid())));
create policy rec_panel_select on public.rec_interview_panel for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']) or user_id = (select auth.uid()));
create policy rec_scorecards_select on public.rec_scorecards for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal'])
  or panelist_id = (select auth.uid()));

-- Module 14 replaces the legacy direct conversion: a candidate becomes an employee only through the Module 13 onboarding handoff (migration 061).
-- The legacy function stays callable for already-converted rows (idempotent replay) but can no longer create a staff profile.
create or replace function public.convert_candidate_to_staff(p_tenant_id uuid, p_application_id uuid, p_employee_code text, p_joining_date date, p_actor_user_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_app record;
begin
  select * into v_app from public.job_applications where tenant_id = p_tenant_id and id = p_application_id;
  if not found then raise exception 'Job application not found' using errcode = 'P0404'; end if;
  if v_app.stage = 'hired' and v_app.converted_staff_id is not null then return jsonb_build_object('application_id', p_application_id, 'staff_id', v_app.converted_staff_id, 'already_converted', true); end if;
  raise exception 'Direct conversion is retired. Use the recruitment onboarding handoff to Module 13.' using errcode = 'P0422';
end $$;
