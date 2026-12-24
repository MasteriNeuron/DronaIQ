-- Bus alerts chose guardians by the bare link and the receives_alerts flag, so a suspended, unverified or no-contact guardian was still sent
-- a child's name and bus stop. This returns only the links the Module 4 contact rule allows for transport.
-- Forward only, adds one function, changes no data. Recovery: drop function public.transport_alert_links_v1(uuid, uuid[]) and revert lib/modules/transport-operations/bus-alerts.ts.

create function public.transport_alert_links_v1(p_tenant_id uuid, p_student_ids uuid[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('student_id', sg.student_id, 'guardian_id', sg.guardian_id)), '[]'::jsonb)
    from public.student_guardians sg
   where sg.tenant_id = p_tenant_id and sg.student_id = any (p_student_ids) and sg.receives_alerts
     and private.fam_access_reason(p_tenant_id, sg.student_id, sg.guardian_id, 'transport', 'contact') = 'allowed';
$$;

revoke all on function public.transport_alert_links_v1(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.transport_alert_links_v1(uuid, uuid[]) to service_role;
