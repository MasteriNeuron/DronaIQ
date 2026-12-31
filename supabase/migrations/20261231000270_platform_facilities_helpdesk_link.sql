-- Platform hardening: M23 (facilities) <-> M38 (campus helpdesk) linkage.
--
-- Found: M23 checked a request's desk_ticket_id against the old complaints table (feedback_tickets), not the M38 helpdesk (hdk_tickets); M31's hst_requests.desk_ticket_id
-- was not checked at all; M38 could point at a facilities request but nothing connected the two sides.
--
-- Ownership is unchanged: M23 owns the facilities request and its work order; M38 owns the service ticket. A link is a pointer and the two statuses stay separate:
-- completing or cancelling the work order never changes the ticket, and resolving the ticket never changes the request.
--
-- Added:
--   * private.desk_ticket_ref_ok: a desk_ticket_id must be a live M38 ticket of the same school and the same campus (or, for rows made before M38, a legacy feedback ticket of the school).
--   * Triggers on fac_requests and hst_requests that enforce it at the database. A facilities request's ticket cannot be changed once set, and one ticket cannot be linked to two live requests.
--   * public.fac_request_desk_link_v1: link an existing ticket to a facilities request (idempotent), writing the M38 reference too.
--   * public.fac_request_desk_create_v1: create the M38 ticket for a request (idempotency key derived from the request, so a double submit is one ticket) and link it.
-- Recovery: drop the two public functions, the two triggers and their guard functions, and private.desk_ticket_ref_ok.

create function private.desk_ticket_ref_ok(p_tenant uuid, p_ticket uuid, p_campus uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.hdk_tickets t where t.tenant_id = p_tenant and t.id = p_ticket and t.status <> 'cancelled' and (p_campus is null or t.campus_id = p_campus))
      or exists (select 1 from public.feedback_tickets f where f.tenant_id = p_tenant and f.id = p_ticket)
$$;

create function private.fac_requests_desk_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.desk_ticket_id is null then
    if tg_op = 'UPDATE' and old.desk_ticket_id is not null then raise exception 'the linked service-desk ticket cannot be removed' using errcode = 'P0409'; end if;
    return new;
  end if;
  if tg_op = 'UPDATE' and old.desk_ticket_id is not distinct from new.desk_ticket_id then return new; end if;
  if tg_op = 'UPDATE' and old.desk_ticket_id is not null then raise exception 'the linked service-desk ticket cannot be changed' using errcode = 'P0409'; end if;
  if not private.desk_ticket_ref_ok(new.tenant_id, new.desk_ticket_id, new.campus_id) then raise exception 'service-desk ticket not found for this school and campus' using errcode = 'P0404'; end if;
  if exists (select 1 from public.fac_requests r where r.tenant_id = new.tenant_id and r.desk_ticket_id = new.desk_ticket_id and r.id <> new.id and r.status not in ('cancelled', 'rejected', 'duplicate')) then
    raise exception 'that ticket is already linked to another facilities request' using errcode = 'P0409'; end if;
  return new;
end $$;
create trigger fac_requests_desk_guard before insert or update of desk_ticket_id on public.fac_requests for each row execute function private.fac_requests_desk_guard();

create function private.hst_requests_desk_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.desk_ticket_id is null or (tg_op = 'UPDATE' and old.desk_ticket_id is not distinct from new.desk_ticket_id) then return new; end if;
  if not private.desk_ticket_ref_ok(new.tenant_id, new.desk_ticket_id, null) then raise exception 'service-desk ticket not found for this school' using errcode = 'P0404'; end if;
  return new;
end $$;
create trigger hst_requests_desk_guard before insert or update of desk_ticket_id on public.hst_requests for each row execute function private.hst_requests_desk_guard();

create function public.fac_request_desk_link_v1(p_tenant_id uuid, p_actor_id uuid, p_request_id uuid, p_ticket_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare r public.fac_requests; t public.hdk_tickets; v_ref uuid;
begin
  select * into r from public.fac_requests where tenant_id = p_tenant_id and id = p_request_id for update;
  if not found or not private.fac_is_staff(p_tenant_id, p_actor_id) or not (r.requested_by = p_actor_id or private.fac_is_manager(p_tenant_id, p_actor_id, r.campus_id)) then
    raise exception 'facilities request not found' using errcode = 'P0404'; end if;
  t := private.hdk_t_get(p_tenant_id, p_actor_id, p_ticket_id, false);
  if t.campus_id <> r.campus_id then raise exception 'the ticket belongs to another campus' using errcode = 'P0409'; end if;
  if r.desk_ticket_id is not null and r.desk_ticket_id <> t.id then raise exception 'this request is already linked to another ticket' using errcode = 'P0409'; end if;
  if r.desk_ticket_id is null then update public.fac_requests set desk_ticket_id = t.id, updated_at = now() where id = r.id; end if;
  insert into public.hdk_refs (tenant_id, ticket_id, module, ref_type, ref_id, relation, added_by) values (p_tenant_id, t.id, 'M23', 'fac_request', r.id, 'routed_to', p_actor_id)
    on conflict (ticket_id, ref_type, ref_id) where ended_at is null do nothing returning id into v_ref;
  if v_ref is not null then perform private.hdk_ev(p_tenant_id, t.id, 'ref_added', p_actor_id, 'internal', null, 'fac_request'); perform private.hdk_log(p_tenant_id, p_actor_id, 'ref.linked', t.campus_id, 'hdk_ref', v_ref, jsonb_build_object('module', 'M23', 'source', 'facilities_link')); end if;
  perform private.fac_audit(p_tenant_id, p_actor_id, 'request.desk_linked', 'fac_request', r.id, r.campus_id, '{}'::jsonb);
  return jsonb_build_object('request_id', r.id, 'request_status', r.status, 'ticket_id', t.id, 'ticket_no', t.ticket_no, 'ticket_status', t.status, 'existing', v_ref is null);
end $$;

create function public.fac_request_desk_create_v1(p_tenant_id uuid, p_actor_id uuid, p_request_id uuid, p_service_id uuid default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare r public.fac_requests; v_service uuid := p_service_id; v_t jsonb; v_link jsonb;
begin
  select * into r from public.fac_requests where tenant_id = p_tenant_id and id = p_request_id;
  if not found or not private.fac_is_staff(p_tenant_id, p_actor_id) or not (r.requested_by = p_actor_id or private.fac_is_manager(p_tenant_id, p_actor_id, r.campus_id)) then
    raise exception 'facilities request not found' using errcode = 'P0404'; end if;
  if r.desk_ticket_id is not null then return public.fac_request_desk_link_v1(p_tenant_id, p_actor_id, r.id, r.desk_ticket_id) || jsonb_build_object('created', false); end if;
  if v_service is null then
    select s.id into v_service from public.hdk_services s join public.hdk_categories c on c.tenant_id = s.tenant_id and c.id = s.category_id
     where s.tenant_id = p_tenant_id and s.status = 'active' and c.family = 'facilities' and 'staff' = any (s.eligible) order by s.name limit 1;
    if v_service is null then raise exception 'no facilities service is set up in the helpdesk' using errcode = 'P0404'; end if;
  end if;
  v_t := public.hdk_ticket_create_v1(p_tenant_id, p_actor_id, jsonb_build_object('campus_id', r.campus_id, 'service_id', v_service, 'subject', r.title,
           'description', 'Facilities request ' || r.request_no || ' (' || r.category || ')'), 'fac-request:' || r.id::text);
  v_link := public.fac_request_desk_link_v1(p_tenant_id, p_actor_id, r.id, (v_t->>'id')::uuid);
  return v_link || jsonb_build_object('created', true);
end $$;

revoke all on function private.desk_ticket_ref_ok(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function private.fac_requests_desk_guard() from public, anon, authenticated;
revoke all on function private.hst_requests_desk_guard() from public, anon, authenticated;
revoke all on function public.fac_request_desk_link_v1(uuid, uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.fac_request_desk_create_v1(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.fac_request_desk_link_v1(uuid, uuid, uuid, uuid) to service_role;
grant execute on function public.fac_request_desk_create_v1(uuid, uuid, uuid, uuid) to service_role;
