-- S13 follow-up: extend the database-derived campus boundary from the student list and export to student detail, guardian reads, enrolment reads and the Module 4 family reads.
--
-- Same rule as sis_list_students_scoped_v1 (migration 20261231000360): the caller is named, and the boundary is resolved here from that person's own active membership through
-- private.campus_scope_state (M27 role and status, M28 campus scope):
--   school_wide -> every student and guardian of the school (including a student with no campus placement yet and a guardian with no linked student);
--   scoped      -> only students whose CURRENT campus placement (valid_to is null) is one of the person's campuses, and only guardians linked to at least one such student;
--   anything else (no membership, parent or student account, unmapped legacy scope, strict scope without a campus, another school, a null actor) -> not found / empty.
-- Self-service (a parent's own children, a student's own record) does not use these functions and is not affected.
--
-- Added: private.sis_student_in_scope, private.sis_guardian_in_scope, public.sis_student_in_scope_v1, public.sis_guardian_in_scope_v1 (boolean guards used by the routes),
--        public.sis_get_student_scoped_v1 (detail with its nested enrolments and guardians), public.sis_list_guardians_scoped_v1 (guardian directory with in-scope child counts only),
--        public.fam_list_scoped_v1 (the Module 4 read listings: links, grants, custody, pickup, consents, dispatches and the rest, each limited by its own student, guardian or link column).
-- Replaced (same signature, same output shape): public.list_fam_guardians now applies the scope and counts only in-scope links.
-- Not changed: public.sis_get_student, public.sis_list_students and every other function. They remain service-role only and are no longer reached by a person-facing route without the guard.
--
-- Recovery: nothing here changes data. To undo, drop the six new functions and restore list_fam_guardians from migration 20261221000074, then restore the TypeScript callers
-- (lib/modules/sis/service.ts, lib/modules/family-guardian/service.ts and the routes named in docs/S13_CAMPUS_SCOPED_READ_SECURITY.md).

create function private.sis_student_in_scope(p_tenant uuid, p_actor uuid, p_student uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb; v_mode text; v_ids uuid[] := '{}';
begin
  if p_actor is null or p_student is null then return false; end if;
  v := private.campus_scope_state(p_tenant, p_actor); v_mode := v->>'mode';
  if v_mode = 'school_wide' then
    return exists (select 1 from public.students s where s.tenant_id = p_tenant and s.id = p_student and s.erased_at is null);
  elsif v_mode = 'scoped' then
    select coalesce(array_agg(x::uuid), '{}') into v_ids from jsonb_array_elements_text(v->'campus_ids') x;
    return exists (select 1 from public.students s join public.student_campus_placements cp on cp.tenant_id = s.tenant_id and cp.student_id = s.id and cp.valid_to is null and cp.campus_id = any (v_ids)
                    where s.tenant_id = p_tenant and s.id = p_student and s.erased_at is null);
  end if;
  return false;
end $$;
revoke all on function private.sis_student_in_scope(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function private.sis_student_in_scope(uuid, uuid, uuid) to service_role;

create function private.sis_guardian_in_scope(p_tenant uuid, p_actor uuid, p_guardian uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb; v_mode text; v_ids uuid[] := '{}';
begin
  if p_actor is null or p_guardian is null then return false; end if;
  v := private.campus_scope_state(p_tenant, p_actor); v_mode := v->>'mode';
  if v_mode = 'school_wide' then
    return exists (select 1 from public.guardians g where g.tenant_id = p_tenant and g.id = p_guardian);
  elsif v_mode = 'scoped' then
    select coalesce(array_agg(x::uuid), '{}') into v_ids from jsonb_array_elements_text(v->'campus_ids') x;
    return exists (select 1 from public.student_guardians sg
                     join public.students s on s.tenant_id = sg.tenant_id and s.id = sg.student_id and s.erased_at is null
                     join public.student_campus_placements cp on cp.tenant_id = s.tenant_id and cp.student_id = s.id and cp.valid_to is null and cp.campus_id = any (v_ids)
                    where sg.tenant_id = p_tenant and sg.guardian_id = p_guardian);
  end if;
  return false;
end $$;
revoke all on function private.sis_guardian_in_scope(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function private.sis_guardian_in_scope(uuid, uuid, uuid) to service_role;

create function public.sis_student_in_scope_v1(p_tenant_id uuid, p_actor_id uuid, p_student_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$ select private.sis_student_in_scope(p_tenant_id, p_actor_id, p_student_id); $$;
create function public.sis_guardian_in_scope_v1(p_tenant_id uuid, p_actor_id uuid, p_guardian_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$ select private.sis_guardian_in_scope(p_tenant_id, p_actor_id, p_guardian_id); $$;

-- Student detail (record, enrolments, linked guardians for THIS student). null when the student is outside the caller's scope: the same answer as a student that does not exist.
create function public.sis_get_student_scoped_v1(p_tenant_id uuid, p_actor_id uuid, p_student_id uuid, p_include_medical boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when private.sis_student_in_scope(p_tenant_id, p_actor_id, p_student_id) then public.sis_get_student(p_tenant_id, p_student_id, p_include_medical) end;
$$;

-- Guardian directory (core SIS). A campus-limited caller gets only guardians linked to a student at their campuses, and the child count covers only those students.
create function public.sis_list_guardians_scoped_v1(p_tenant_id uuid, p_actor_id uuid, p_q text, p_limit integer, p_offset integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb; v_mode text; v_ids uuid[] := '{}'; v_q text := nullif(btrim(coalesce(p_q, '')), ''); v_total bigint; v_items jsonb;
begin
  if p_actor_id is null then return jsonb_build_object('total', 0, 'items', '[]'::jsonb); end if;
  v := private.campus_scope_state(p_tenant_id, p_actor_id); v_mode := v->>'mode';
  if v_mode = 'scoped' then select coalesce(array_agg(x::uuid), '{}') into v_ids from jsonb_array_elements_text(v->'campus_ids') x;
  elsif v_mode <> 'school_wide' then return jsonb_build_object('total', 0, 'items', '[]'::jsonb);
  end if;
  select count(*) into v_total from public.guardians g
   where g.tenant_id = p_tenant_id and (v_q is null or g.full_name ilike '%' || v_q || '%' or g.phone = v_q)
     and (v_mode = 'school_wide' or exists (select 1 from public.student_guardians sx join public.student_campus_placements cx on cx.tenant_id = sx.tenant_id and cx.student_id = sx.student_id and cx.valid_to is null and cx.campus_id = any (v_ids)
                                             where sx.tenant_id = g.tenant_id and sx.guardian_id = g.id));
  select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) into v_items from (
    select g.id, g.full_name, g.phone, g.email, (g.user_id is not null) as has_login,
           (select count(*) from public.student_guardians sg where sg.tenant_id = g.tenant_id and sg.guardian_id = g.id
               and (v_mode = 'school_wide' or exists (select 1 from public.student_campus_placements cz where cz.tenant_id = sg.tenant_id and cz.student_id = sg.student_id and cz.valid_to is null and cz.campus_id = any (v_ids)))) as children
      from public.guardians g
     where g.tenant_id = p_tenant_id and (v_q is null or g.full_name ilike '%' || v_q || '%' or g.phone = v_q)
       and (v_mode = 'school_wide' or exists (select 1 from public.student_guardians sx join public.student_campus_placements cx on cx.tenant_id = sx.tenant_id and cx.student_id = sx.student_id and cx.valid_to is null and cx.campus_id = any (v_ids)
                                               where sx.tenant_id = g.tenant_id and sx.guardian_id = g.id))
     order by g.full_name, g.id limit greatest(least(coalesce(p_limit, 50), 200), 1) offset greatest(coalesce(p_offset, 0), 0)) x;
  return jsonb_build_object('total', v_total, 'items', v_items);
end $$;

-- Module 4 read listings, scoped. Table and scope rule are chosen here from a fixed list; nothing from the request reaches the SQL text except values compared as strings.
create function public.fam_list_scoped_v1(p_tenant_id uuid, p_actor_id uuid, p_what text, p_filters jsonb, p_limit integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v jsonb; v_mode text; v_ids uuid[] := '{}'; v_tbl text; v_pred text := 'true'; v_where text := ''; v_out jsonb; k text;
  v_lim integer := greatest(least(coalesce(p_limit, 100), 500), 1);
  stud constant text := 'exists (select 1 from public.student_campus_placements cp where cp.tenant_id = t.tenant_id and cp.student_id = %s and cp.valid_to is null and cp.campus_id = any ($3))';
  gst constant text := 'exists (select 1 from public.student_guardians sg join public.student_campus_placements cp on cp.tenant_id = sg.tenant_id and cp.student_id = sg.student_id and cp.valid_to is null and cp.campus_id = any ($3) where sg.tenant_id = t.tenant_id and sg.guardian_id = %s)';
begin
  v_tbl := case p_what
    when 'links' then 'student_guardians' when 'evidence' then 'fam_relationship_evidence' when 'grants' then 'fam_access_grants' when 'link_events' then 'fam_link_events'
    when 'custody_orders' then 'fam_custody_orders' when 'custody_restrictions' then 'fam_custody_restrictions' when 'households' then 'fam_households' when 'household_members' then 'fam_household_members'
    when 'student_relations' then 'fam_student_relations' when 'emergency_contacts' then 'fam_emergency_contacts' when 'pickup_persons' then 'fam_pickup_authorizations'
    when 'consent_notices' then 'fam_consent_notices' when 'consent_requests' then 'fam_consent_requests' when 'consents' then 'fam_consents' when 'consent_state' then 'fam_consent_state'
    when 'dispatches' then 'fam_dispatches' when 'duplicates' then 'fam_duplicate_candidates' when 'merges' then 'fam_merge_requests' when 'access_log' then 'fam_access_log' when 'adapters' then 'fam_adapters' end;
  if v_tbl is null then raise exception 'not found' using errcode = 'P0404'; end if;
  if p_actor_id is null then return jsonb_build_object('items', '[]'::jsonb); end if;
  v := private.campus_scope_state(p_tenant_id, p_actor_id); v_mode := v->>'mode';
  if v_mode = 'scoped' then
    select coalesce(array_agg(x::uuid), '{}') into v_ids from jsonb_array_elements_text(v->'campus_ids') x;
    v_pred := case p_what
      when 'links' then format(stud, 't.student_id')
      when 'evidence' then 'exists (select 1 from public.student_guardians l where l.id = t.link_id and l.tenant_id = t.tenant_id and ' || format(replace(stud, 't.tenant_id', 'l.tenant_id'), 'l.student_id') || ')'
      when 'grants' then 'exists (select 1 from public.student_guardians l where l.id = t.link_id and l.tenant_id = t.tenant_id and ' || format(replace(stud, 't.tenant_id', 'l.tenant_id'), 'l.student_id') || ')'
      when 'link_events' then format(stud, 't.student_id')
      when 'custody_orders' then format(stud, 't.student_id') when 'custody_restrictions' then format(stud, 't.student_id')
      when 'households' then 'exists (select 1 from public.fam_household_members hm where hm.household_id = t.id and hm.tenant_id = t.tenant_id and ' || format(replace(stud, 't.tenant_id', 'hm.tenant_id'), 'hm.student_id') || ')'
      when 'household_members' then format(stud, 't.student_id')
      when 'student_relations' then format(stud, 't.student_a') || ' and ' || format(stud, 't.student_b')
      when 'emergency_contacts' then format(stud, 't.student_id') when 'pickup_persons' then format(stud, 't.student_id')
      when 'consent_requests' then format(stud, 't.student_id') when 'consents' then format(stud, 't.student_id') when 'consent_state' then format(stud, 't.student_id')
      when 'dispatches' then format(stud, 't.student_id') when 'access_log' then format(stud, 't.student_id')
      when 'duplicates' then format(gst, 't.a_id') || ' and ' || format(gst, 't.b_id')
      when 'merges' then format(gst, 't.survivor_id') || ' and ' || format(gst, 't.merged_id')
      else 'true' end;     -- consent_notices and adapters hold school configuration, not student or guardian data
  elsif v_mode <> 'school_wide' then
    return jsonb_build_object('items', '[]'::jsonb);
  end if;
  foreach k in array array['status', 'student_id', 'guardian_id', 'link_id', 'purpose', 'decision', 'kind'] loop
    if p_filters is not null and p_filters ? k then v_where := v_where || format(' and (to_jsonb(t) ->> %L) = %L', k, p_filters ->> k); end if;
  end loop;
  execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from (select t.* from public.%I t where t.tenant_id = $1 and (%s)%s order by (to_jsonb(t) ->> ''created_at'') desc nulls last limit $2) x', v_tbl, v_pred, v_where)
    using p_tenant_id, v_lim, v_ids into v_out;
  return jsonb_build_object('items', v_out);
end $$;

-- Guardian directory of Module 4 (same shape, now scoped)
create or replace function public.list_fam_guardians(p_tenant_id uuid, p_actor_user_id uuid, p_q text, p_status text, p_limit integer, p_offset integer) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare v_q text := nullif(btrim(coalesce(p_q, '')), ''); v_digits text; v_like text; v_total integer; v_rows jsonb;
  v_state jsonb; v_mode text; v_ids uuid[] := '{}';
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal','admin_staff']);
  -- S13 follow-up: a campus-limited person sees only guardians linked to a student at one of their campuses, and counts only those students.
  v_state := private.campus_scope_state(p_tenant_id, p_actor_user_id); v_mode := v_state->>'mode';
  if v_mode = 'scoped' then select coalesce(array_agg(x::uuid), '{}') into v_ids from jsonb_array_elements_text(v_state->'campus_ids') x;
  elsif v_mode <> 'school_wide' then return jsonb_build_object('items', '[]'::jsonb, 'total', 0, 'limit', p_limit, 'offset', p_offset);
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 100 then raise exception 'limit must be 1-100' using errcode = '22003'; end if;
  if p_offset is null or p_offset < 0 or p_offset > 100000 then raise exception 'offset out of range' using errcode = '22003'; end if;
  if p_status is not null and p_status not in ('active','inactive','merged','all') then raise exception 'invalid status' using errcode = '22023'; end if;
  if v_q is not null and char_length(v_q) > 80 then raise exception 'search text is too long' using errcode = '22023'; end if;
  v_digits := case when v_q is null then null else nullif(regexp_replace(v_q, '\D', '', 'g'), '') end;
  v_like := case when v_q is null then null else '%' || replace(replace(replace(lower(v_q), '\', '\\'), '%', '\%'), '_', '\_') || '%' end;
  with hit as (
    select g.* from public.guardians g
     where g.tenant_id = p_tenant_id
       and (v_mode = 'school_wide' or exists (select 1 from public.student_guardians sx join public.student_campus_placements cx on cx.tenant_id = sx.tenant_id and cx.student_id = sx.student_id and cx.valid_to is null and cx.campus_id = any (v_ids)
                                                where sx.tenant_id = g.tenant_id and sx.guardian_id = g.id))
       and (coalesce(p_status, 'active') = 'all' or g.status = coalesce(p_status, 'active'))
       and (v_q is null or lower(g.full_name) like v_like or lower(coalesce(g.email, '')) like v_like or (v_digits is not null and length(v_digits) >= 3 and regexp_replace(coalesce(g.phone, ''), '\D', '', 'g') like '%' || v_digits || '%'))
  )
  select (select count(*) from hit)::integer, coalesce(jsonb_agg(to_jsonb(x) order by x.full_name, x.id), '[]'::jsonb) into v_total, v_rows from (
    select h.id, h.full_name, h.phone, h.email, h.occupation, h.status, (h.user_id is not null) as login_bound, h.created_at, h.updated_at,
           (select count(*) from public.student_guardians s where s.tenant_id = h.tenant_id and s.guardian_id = h.id and s.verification_status = 'verified' and (v_mode = 'school_wide' or exists (select 1 from public.student_campus_placements cz where cz.tenant_id = s.tenant_id and cz.student_id = s.student_id and cz.valid_to is null and cz.campus_id = any (v_ids))))::integer as verified_links,
           (select count(*) from public.student_guardians s where s.tenant_id = h.tenant_id and s.guardian_id = h.id and s.verification_status = 'pending' and (v_mode = 'school_wide' or exists (select 1 from public.student_campus_placements cz where cz.tenant_id = s.tenant_id and cz.student_id = s.student_id and cz.valid_to is null and cz.campus_id = any (v_ids))))::integer as pending_links
      from hit h order by h.full_name, h.id limit p_limit offset p_offset) x;
  return jsonb_build_object('items', v_rows, 'total', coalesce(v_total, 0), 'limit', p_limit, 'offset', p_offset);
end $$;

revoke all on function public.sis_student_in_scope_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.sis_student_in_scope_v1(uuid, uuid, uuid) to service_role;
revoke all on function public.sis_guardian_in_scope_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.sis_guardian_in_scope_v1(uuid, uuid, uuid) to service_role;
revoke all on function public.sis_get_student_scoped_v1(uuid, uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.sis_get_student_scoped_v1(uuid, uuid, uuid, boolean) to service_role;
revoke all on function public.sis_list_guardians_scoped_v1(uuid, uuid, text, integer, integer) from public, anon, authenticated;
grant execute on function public.sis_list_guardians_scoped_v1(uuid, uuid, text, integer, integer) to service_role;
revoke all on function public.fam_list_scoped_v1(uuid, uuid, text, jsonb, integer) from public, anon, authenticated;
grant execute on function public.fam_list_scoped_v1(uuid, uuid, text, jsonb, integer) to service_role;
