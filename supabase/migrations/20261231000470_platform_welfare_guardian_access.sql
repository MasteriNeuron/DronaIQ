-- Welfare records (health, infirmary, discipline, scholarships): which children may a signed-in guardian be shown?
-- The welfare routes used the bare guardian link, so a suspended, unverified, disputed or custody-restricted guardian still read the child's records.
-- This answers from the Module 4 rule (private.family_ok), per category: 'health' for health and infirmary records, 'basic' for the others.
-- Forward only, adds one function, changes no data. Recovery: drop function public.welfare_family_student_ids_v1(uuid, uuid, text) and revert lib/modules/welfare/service.ts.

create function public.welfare_family_student_ids_v1(p_tenant_id uuid, p_actor_id uuid, p_category text) returns uuid[]
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_category is null or p_category not in ('basic', 'health') then raise exception 'unknown category' using errcode = '22023'; end if;
  return coalesce((select array_agg(distinct sg.student_id) from public.guardians g
      join public.student_guardians sg on sg.tenant_id = g.tenant_id and sg.guardian_id = g.id
     where g.tenant_id = p_tenant_id and g.user_id = p_actor_id and private.family_ok(p_tenant_id, p_actor_id, sg.student_id, p_category)), '{}'::uuid[]);
end $$;

revoke all on function public.welfare_family_student_ids_v1(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.welfare_family_student_ids_v1(uuid, uuid, text) to service_role;
