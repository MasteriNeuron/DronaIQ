-- Platform hardening: M36 (IT assets and classroom devices) <-> M38 (campus helpdesk) linkage.
--
-- Found: M36 has its own device-fault tickets (itm_tickets) and no contract with M38, so a fault reported in M36 could not be tracked on the school helpdesk and an M38 ticket
-- could point at an M36 ticket with nothing on the M36 side.
--
-- Ownership is unchanged: M36 owns the device fault and its repair history; M38 owns the service ticket. The two statuses are never equated: verifying or closing the device
-- fault does not close the helpdesk ticket, and resolving the ticket does not mark the device repaired.
--
-- The ticket made on the helpdesk carries only the M36 ticket number, its kind and its priority. It never carries the asset tag, serial number, model, assignee, room or
-- the free-text title and description (those can name a student, a login or a serial); anyone who needs them opens M36 under M36's own access rules.
-- Recovery: drop the two public functions, the trigger and its guard, then the column.

alter table public.itm_tickets add column desk_ticket_id uuid;
create index itm_tickets_desk_idx on public.itm_tickets (tenant_id, desk_ticket_id) where desk_ticket_id is not null;

create function private.itm_tickets_desk_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.desk_ticket_id is null then
    if tg_op = 'UPDATE' and old.desk_ticket_id is not null then raise exception 'the linked helpdesk ticket cannot be removed' using errcode = 'P0409'; end if;
    return new;
  end if;
  if tg_op = 'UPDATE' and old.desk_ticket_id is not distinct from new.desk_ticket_id then return new; end if;
  if tg_op = 'UPDATE' and old.desk_ticket_id is not null then raise exception 'the linked helpdesk ticket cannot be changed' using errcode = 'P0409'; end if;
  if not exists (select 1 from public.hdk_tickets h where h.tenant_id = new.tenant_id and h.id = new.desk_ticket_id and h.campus_id = new.campus_id and h.status <> 'cancelled') then
    raise exception 'helpdesk ticket not found for this school and campus' using errcode = 'P0404'; end if;
  if exists (select 1 from public.itm_tickets o where o.tenant_id = new.tenant_id and o.desk_ticket_id = new.desk_ticket_id and o.id <> new.id and o.status <> 'cancelled') then
    raise exception 'that helpdesk ticket is already linked to another IT ticket' using errcode = 'P0409'; end if;
  return new;
end $$;
create trigger itm_tickets_desk_guard before insert or update of desk_ticket_id on public.itm_tickets for each row execute function private.itm_tickets_desk_guard();

create function public.itm_ticket_desk_link_v1(p_tenant_id uuid, p_actor_id uuid, p_ticket_id uuid, p_desk_ticket_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare t public.itm_tickets; h public.hdk_tickets; v_ref uuid;
begin
  t := private.itm_tk_need(p_tenant_id, p_actor_id, p_ticket_id, 'manage');
  h := private.hdk_t_get(p_tenant_id, p_actor_id, p_desk_ticket_id, false);
  if h.campus_id <> t.campus_id then raise exception 'the helpdesk ticket belongs to another campus' using errcode = 'P0409'; end if;
  if t.desk_ticket_id is not null and t.desk_ticket_id <> h.id then raise exception 'this IT ticket is already linked to another helpdesk ticket' using errcode = 'P0409'; end if;
  if t.desk_ticket_id is null then update public.itm_tickets set desk_ticket_id = h.id, updated_at = now() where id = t.id; end if;
  insert into public.hdk_refs (tenant_id, ticket_id, module, ref_type, ref_id, relation, added_by) values (p_tenant_id, h.id, 'M36', 'itm_ticket', t.id, 'routed_to', p_actor_id)
    on conflict (ticket_id, ref_type, ref_id) where ended_at is null do nothing returning id into v_ref;
  if v_ref is not null then perform private.hdk_ev(p_tenant_id, h.id, 'ref_added', p_actor_id, 'internal', null, 'itm_ticket'); perform private.hdk_log(p_tenant_id, p_actor_id, 'ref.linked', h.campus_id, 'hdk_ref', v_ref, jsonb_build_object('module', 'M36', 'source', 'it_assets_link')); end if;
  perform private.itm_log(p_tenant_id, p_actor_id, 'ticket.desk_linked', t.campus_id, t.asset_id, 'itm_ticket', t.id, '{}'::jsonb);
  return jsonb_build_object('it_ticket_id', t.id, 'it_ticket_no', t.ticket_no, 'it_status', t.status, 'desk_ticket_id', h.id, 'desk_ticket_no', h.ticket_no, 'desk_status', h.status, 'existing', v_ref is null);
end $$;

create function public.itm_ticket_desk_create_v1(p_tenant_id uuid, p_actor_id uuid, p_ticket_id uuid, p_service_id uuid default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare t public.itm_tickets; v_service uuid := p_service_id; v_h jsonb;
begin
  t := private.itm_tk_need(p_tenant_id, p_actor_id, p_ticket_id, 'manage');
  if t.desk_ticket_id is not null then return public.itm_ticket_desk_link_v1(p_tenant_id, p_actor_id, t.id, t.desk_ticket_id) || jsonb_build_object('created', false); end if;
  if v_service is null then
    select s.id into v_service from public.hdk_services s join public.hdk_categories c on c.tenant_id = s.tenant_id and c.id = s.category_id
     where s.tenant_id = p_tenant_id and s.status = 'active' and c.family = 'it' and 'staff' = any (s.eligible) order by s.name limit 1;
    if v_service is null then raise exception 'no IT service is set up in the helpdesk' using errcode = 'P0404'; end if;
  end if;
  v_h := public.hdk_ticket_create_v1(p_tenant_id, p_actor_id, jsonb_build_object('campus_id', t.campus_id, 'service_id', v_service,
           'subject', 'IT service request ' || t.ticket_no, 'description', 'Raised from the IT asset service desk (' || t.kind || ', ' || t.priority || '). Open ' || t.ticket_no || ' there for the device details.'),
           'itm-ticket:' || t.id::text);
  return public.itm_ticket_desk_link_v1(p_tenant_id, p_actor_id, t.id, (v_h->>'id')::uuid) || jsonb_build_object('created', true);
end $$;

-- M38 reports the M36 back-reference the way it already does for M23 (matches, not_set or other_ticket).
create or replace function private.hdk_ref_info(p_tenant uuid, p_type text, p_id uuid, p_ticket uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r record;
begin
  if p_type = 'fac_request' then select campus_id, status::text st, desk_ticket_id into r from public.fac_requests where tenant_id = p_tenant and id = p_id;
    if found then return jsonb_build_object('campus_id', r.campus_id, 'owner_status', r.st, 'owner', 'M23', 'back_reference', case when r.desk_ticket_id is null then 'not_set' when r.desk_ticket_id = p_ticket then 'matches' else 'other_ticket' end); end if;
  elsif p_type = 'fac_location' then select campus_id into r from public.fac_locations where tenant_id = p_tenant and id = p_id; if found then return jsonb_build_object('campus_id', r.campus_id, 'owner', 'M23'); end if;
  elsif p_type = 'itm_asset' then select campus_id, op_status::text st into r from public.itm_assets where tenant_id = p_tenant and id = p_id; if found then return jsonb_build_object('campus_id', r.campus_id, 'owner_status', r.st, 'owner', 'M36'); end if;
  elsif p_type = 'itm_ticket' then select campus_id, status::text st, desk_ticket_id into r from public.itm_tickets where tenant_id = p_tenant and id = p_id; if found then return jsonb_build_object('campus_id', r.campus_id, 'owner_status', r.st, 'owner', 'M36', 'back_reference', case when r.desk_ticket_id is null then 'not_set' when r.desk_ticket_id = p_ticket then 'matches' else 'other_ticket' end); end if;
  elsif p_type = 'vendor' then if exists (select 1 from public.vendors where tenant_id = p_tenant and id = p_id) then return jsonb_build_object('campus_id', null, 'owner', 'M17'); end if;
  elsif p_type = 'fixed_asset' then if exists (select 1 from public.fixed_assets where tenant_id = p_tenant and id = p_id) then return jsonb_build_object('campus_id', null, 'owner', 'M17'); end if;
  elsif p_type = 'transport_route' then if exists (select 1 from public.transport_routes where tenant_id = p_tenant and id = p_id) then return jsonb_build_object('campus_id', null, 'owner', 'M15'); end if;
  elsif p_type = 'cmp_obligation' then select campus_id into r from public.cmp_obligations where tenant_id = p_tenant and id = p_id; if found then return jsonb_build_object('campus_id', r.campus_id, 'owner', 'M37'); end if;
  elsif p_type = 'cmp_finding' then select campus_id into r from public.cmp_findings where tenant_id = p_tenant and id = p_id; if found then return jsonb_build_object('campus_id', r.campus_id, 'owner', 'M37'); end if;
  end if;
  return null;
end $$;
revoke all on function private.hdk_ref_info(uuid, text, uuid, uuid) from public, anon, authenticated;
revoke all on function private.itm_tickets_desk_guard() from public, anon, authenticated;
revoke all on function public.itm_ticket_desk_link_v1(uuid, uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.itm_ticket_desk_create_v1(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.itm_ticket_desk_link_v1(uuid, uuid, uuid, uuid) to service_role;
grant execute on function public.itm_ticket_desk_create_v1(uuid, uuid, uuid, uuid) to service_role;
