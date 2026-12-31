-- Module 4: four read/update contracts the guardian screens need (guardian directory, communication preferences read, guardian profile update, case notes read).
-- Additive: no existing function, table or policy is changed. Same authorization helpers as the rest of Module 4 (private.fam_require / fam_actor_kind), service_role only.

-- 1. Guardian directory: search by name, phone or email, paged. Leadership and front office only (the same people who may create a guardian).
create function public.list_fam_guardians(p_tenant_id uuid, p_actor_user_id uuid, p_q text, p_status text, p_limit integer, p_offset integer) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare v_q text := nullif(btrim(coalesce(p_q, '')), ''); v_digits text; v_like text; v_total integer; v_rows jsonb;
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal','admin_staff']);
  if p_limit is null or p_limit < 1 or p_limit > 100 then raise exception 'limit must be 1-100' using errcode = '22003'; end if;
  if p_offset is null or p_offset < 0 or p_offset > 100000 then raise exception 'offset out of range' using errcode = '22003'; end if;
  if p_status is not null and p_status not in ('active','inactive','merged','all') then raise exception 'invalid status' using errcode = '22023'; end if;
  if v_q is not null and char_length(v_q) > 80 then raise exception 'search text is too long' using errcode = '22023'; end if;
  v_digits := case when v_q is null then null else nullif(regexp_replace(v_q, '\D', '', 'g'), '') end;
  v_like := case when v_q is null then null else '%' || replace(replace(replace(lower(v_q), '\', '\\'), '%', '\%'), '_', '\_') || '%' end;
  with hit as (
    select g.* from public.guardians g
     where g.tenant_id = p_tenant_id
       and (coalesce(p_status, 'active') = 'all' or g.status = coalesce(p_status, 'active'))
       and (v_q is null or lower(g.full_name) like v_like or lower(coalesce(g.email, '')) like v_like or (v_digits is not null and length(v_digits) >= 3 and regexp_replace(coalesce(g.phone, ''), '\D', '', 'g') like '%' || v_digits || '%'))
  )
  select (select count(*) from hit)::integer, coalesce(jsonb_agg(to_jsonb(x) order by x.full_name, x.id), '[]'::jsonb) into v_total, v_rows from (
    select h.id, h.full_name, h.phone, h.email, h.occupation, h.status, (h.user_id is not null) as login_bound, h.created_at, h.updated_at,
           (select count(*) from public.student_guardians s where s.tenant_id = h.tenant_id and s.guardian_id = h.id and s.verification_status = 'verified')::integer as verified_links,
           (select count(*) from public.student_guardians s where s.tenant_id = h.tenant_id and s.guardian_id = h.id and s.verification_status = 'pending')::integer as pending_links
      from hit h order by h.full_name, h.id limit p_limit offset p_offset) x;
  return jsonb_build_object('items', v_rows, 'total', coalesce(v_total, 0), 'limit', p_limit, 'offset', p_offset);
end $$;
revoke all on function public.list_fam_guardians(uuid, uuid, text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.list_fam_guardians(uuid, uuid, text, text, integer, integer) to service_role;

-- 2. Communication preferences, read side of set_fam_comm_prefs: the same people may read as may write (staff, or the guardian's own login). A guardian with no row yet gets the defaults.
create function public.get_fam_comm_prefs(p_tenant_id uuid, p_actor_user_id uuid, p_guardian_id uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare g public.guardians%rowtype; p public.fam_comm_prefs%rowtype;
begin
  select * into g from public.guardians where tenant_id = p_tenant_id and id = p_guardian_id and status = 'active';
  if not found then raise exception 'guardian not found' using errcode = 'P0404'; end if;
  if private.fam_actor_kind(p_tenant_id, p_actor_user_id, g.user_id) is null then raise exception 'not permitted' using errcode = '42501'; end if;
  select * into p from public.fam_comm_prefs where tenant_id = p_tenant_id and guardian_id = p_guardian_id;
  if not found then
    return jsonb_build_object('guardian_id', p_guardian_id, 'channels', jsonb_build_array('sms','email','in_app'), 'language', 'en', 'quiet_start', null, 'quiet_end', null,
                              'category_optouts', '[]'::jsonb, 'version', 0, 'is_default', true, 'updated_at', null);
  end if;
  return jsonb_build_object('guardian_id', p_guardian_id, 'channels', to_jsonb(p.channels), 'language', p.language, 'quiet_start', p.quiet_start, 'quiet_end', p.quiet_end,
                            'category_optouts', to_jsonb(p.category_optouts), 'version', p.version, 'is_default', false, 'updated_at', p.updated_at);
end $$;
revoke all on function public.get_fam_comm_prefs(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.get_fam_comm_prefs(uuid, uuid, uuid) to service_role;

-- 3. Guardian profile update. Only name, phone, email and occupation can change here; the login binding, status, merges, links and custody are untouched and keep their own checked workflows.
--    Safeguards: staff only and never their own record; a guardian that is merged or inactive is not editable; a guardian under a protective hold keeps their contact details frozen;
--    a phone or email of a guardian who has a login (their verified channel) changes only with a principal, not front office; phones stay unique in the school; an optional
--    expected_updated_at turns a lost update into a conflict.
create function public.update_fam_guardian(p_tenant_id uuid, p_actor_user_id uuid, p_guardian_id uuid, p_patch jsonb, p_expected_updated_at timestamptz default null) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare g public.guardians%rowtype; k text; v_name text; v_phone text; v_email text; v_occ text; v_changed text[] := '{}'; v_contact boolean := false; v_is_lead boolean;
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal','admin_staff']);
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' or p_patch = '{}'::jsonb then raise exception 'nothing to change' using errcode = '22023'; end if;
  for k in select jsonb_object_keys(p_patch) loop
    if k not in ('full_name','phone','email','occupation') then raise exception 'field % cannot be changed here', k using errcode = '22023'; end if;
  end loop;
  select * into g from public.guardians where tenant_id = p_tenant_id and id = p_guardian_id for update;
  if not found then raise exception 'guardian not found' using errcode = 'P0404'; end if;
  if g.status <> 'active' then raise exception 'the guardian record is %, not active', g.status using errcode = 'P0409'; end if;
  if g.user_id is not null and g.user_id = p_actor_user_id then raise exception 'not permitted' using errcode = '42501'; end if;
  if p_expected_updated_at is not null and g.updated_at is distinct from p_expected_updated_at then raise exception 'the guardian was changed by someone else; reload and try again' using errcode = 'P0409'; end if;

  v_name := g.full_name; v_phone := g.phone; v_email := g.email; v_occ := g.occupation;
  if p_patch ? 'full_name' then
    if jsonb_typeof(p_patch->'full_name') <> 'string' or not private.fam_safe_text(p_patch->>'full_name', 2, 120) then raise exception 'invalid name' using errcode = '22023'; end if;
    v_name := btrim(p_patch->>'full_name');
  end if;
  if p_patch ? 'occupation' then
    if jsonb_typeof(p_patch->'occupation') = 'null' then v_occ := null;
    elsif jsonb_typeof(p_patch->'occupation') <> 'string' or not private.fam_safe_text(p_patch->>'occupation', 2, 80) then raise exception 'invalid occupation' using errcode = '22023';
    else v_occ := btrim(p_patch->>'occupation'); end if;
  end if;
  if p_patch ? 'phone' then
    if jsonb_typeof(p_patch->'phone') = 'null' then v_phone := null;
    elsif jsonb_typeof(p_patch->'phone') <> 'string' or (p_patch->>'phone') !~ '^\+91[6-9][0-9]{9}$' then raise exception 'invalid phone' using errcode = '22023';
    else v_phone := p_patch->>'phone'; end if;
  end if;
  if p_patch ? 'email' then
    if jsonb_typeof(p_patch->'email') = 'null' then v_email := null;
    elsif jsonb_typeof(p_patch->'email') <> 'string' or length(p_patch->>'email') > 254 or (p_patch->>'email') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'invalid email' using errcode = '22023';
    else v_email := lower(btrim(p_patch->>'email')); end if;
  end if;
  if v_phone is null and v_email is null then raise exception 'a phone or an email is required' using errcode = '22023'; end if;

  if v_name is distinct from g.full_name then v_changed := array_append(v_changed, 'full_name'::text); end if;
  if v_occ is distinct from g.occupation then v_changed := array_append(v_changed, 'occupation'::text); end if;
  if v_phone is distinct from g.phone then v_changed := array_append(v_changed, 'phone'::text); v_contact := true; end if;
  if v_email is distinct from g.email then v_changed := array_append(v_changed, 'email'::text); v_contact := true; end if;
  if cardinality(v_changed) = 0 then return jsonb_build_object('status', 'unchanged', 'guardian_id', g.id, 'changed', '[]'::jsonb); end if;

  if v_contact then
    if exists (select 1 from public.fam_cases c where c.tenant_id = p_tenant_id and c.guardian_id = g.id and c.protective_hold and c.status <> 'resolved') then
      raise exception 'contact details are frozen while a protective hold is open' using errcode = 'P0414';
    end if;
    v_is_lead := private.fam_has_role(p_tenant_id, p_actor_user_id, array['super_admin','principal']);
    if g.user_id is not null and not v_is_lead then raise exception 'not permitted' using errcode = '42501'; end if;
    if v_phone is not null and v_phone is distinct from g.phone and exists (select 1 from public.guardians o where o.tenant_id = p_tenant_id and o.phone = v_phone and o.id <> g.id) then
      raise exception 'another guardian already has this phone number' using errcode = 'P0409';
    end if;
  end if;

  update public.guardians set full_name = v_name, phone = v_phone, email = v_email, occupation = v_occ, updated_at = now() where id = g.id;
  perform private.audit(p_tenant_id, 'family.guardian.updated', 'guardian', g.id::text, jsonb_build_object('fields', to_jsonb(v_changed)), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'applied', 'guardian_id', g.id, 'changed', to_jsonb(v_changed));
end $$;
revoke all on function public.update_fam_guardian(uuid, uuid, uuid, jsonb, timestamptz) from public, anon, authenticated;
grant execute on function public.update_fam_guardian(uuid, uuid, uuid, jsonb, timestamptz) to service_role;

-- 4. Case notes read side of add_fam_case_note: principals only (the people who may write notes), every read is audited because the notes are safeguarding material.
create function public.list_fam_case_notes(p_tenant_id uuid, p_actor_user_id uuid, p_case_id uuid, p_kind text, p_limit integer, p_offset integer) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare c public.fam_cases%rowtype; v_total integer; v_rows jsonb;
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal']);
  if p_limit is null or p_limit < 1 or p_limit > 200 then raise exception 'limit must be 1-200' using errcode = '22003'; end if;
  if p_offset is null or p_offset < 0 or p_offset > 100000 then raise exception 'offset out of range' using errcode = '22003'; end if;
  if p_kind is not null and p_kind not in ('opened','note','escalated','hold_changed','resolved') then raise exception 'invalid kind' using errcode = '22023'; end if;
  select * into c from public.fam_cases where tenant_id = p_tenant_id and id = p_case_id;
  if not found then raise exception 'case not found' using errcode = 'P0404'; end if;
  select count(*)::integer into v_total from public.fam_case_events e where e.tenant_id = p_tenant_id and e.case_id = c.id and e.kind not in ('handoff_claimed','handoff_acknowledged') and (p_kind is null or e.kind = p_kind);
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at, x.id), '[]'::jsonb) into v_rows from (
    select e.id, e.kind, e.actor_user_id, e.note, e.created_at from public.fam_case_events e
     where e.tenant_id = p_tenant_id and e.case_id = c.id and e.kind not in ('handoff_claimed','handoff_acknowledged') and (p_kind is null or e.kind = p_kind)
     order by e.created_at, e.id limit p_limit offset p_offset) x;
  perform private.audit(p_tenant_id, 'family.case.notes_read', 'fam_case', c.id::text, '{}'::jsonb, p_actor_user_id, 'staff');
  return jsonb_build_object('case', jsonb_build_object('id', c.id, 'code', c.code, 'kind', c.kind, 'status', c.status, 'protective_hold', c.protective_hold),
                            'items', v_rows, 'total', v_total, 'limit', p_limit, 'offset', p_offset);
end $$;
revoke all on function public.list_fam_case_notes(uuid, uuid, uuid, text, integer, integer) from public, anon, authenticated;
grant execute on function public.list_fam_case_notes(uuid, uuid, uuid, text, integer, integer) to service_role;
