-- Module 17 completion: supporting documents for procurement and assets.
-- Module 25 (Documents) has no code, table or contract in this repository, so this module stores only an OPAQUE REFERENCE
-- (a storage key or a document id that Module 25 can resolve later). No file bytes, no call to another service. Linking is audited and tenant-scoped.

create table public.procurement_document_links (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants(id) on delete cascade,
  entity_type   text not null,
  entity_id     uuid not null,
  doc_kind      text not null,
  label         text not null,
  document_ref  text not null,
  created_by    uuid not null,
  created_at    timestamptz not null default now(),
  removed_at    timestamptz,
  removed_by    uuid,
  constraint procurement_document_links_entity check (entity_type in ('indent', 'quotation', 'purchase_order', 'grn', 'invoice', 'asset')),
  constraint procurement_document_links_kind check (doc_kind in ('quotation', 'purchase_order', 'delivery_challan', 'invoice', 'inspection_report', 'warranty', 'photo', 'other')),
  constraint procurement_document_links_label check (char_length(btrim(label)) between 1 and 160),
  constraint procurement_document_links_ref check (char_length(btrim(document_ref)) between 3 and 500),
  constraint procurement_document_links_removed check ((removed_at is null) = (removed_by is null)),
  constraint procurement_document_links_tenant_id_id unique (tenant_id, id)
);
create unique index procurement_document_links_live_uniq on public.procurement_document_links (tenant_id, entity_type, entity_id, document_ref) where removed_at is null;
create index procurement_document_links_entity_idx on public.procurement_document_links (tenant_id, entity_type, entity_id) where removed_at is null;

alter table public.procurement_document_links enable row level security;
alter table public.procurement_document_links force row level security;
revoke all on public.procurement_document_links from public, anon, authenticated, service_role;
grant select on public.procurement_document_links to authenticated;
grant select, insert, update on public.procurement_document_links to service_role;
create policy procurement_document_links_select_staff on public.procurement_document_links for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'accountant', 'admin_staff']));

create function public.proc_document_link_add_v1(p_tenant_id uuid, p_actor uuid, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_type text := p_data->>'entity_type'; v_id uuid := nullif(p_data->>'entity_id', '')::uuid; v_ok boolean; v_row public.procurement_document_links%rowtype; v_role text;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal', 'accountant', 'admin_staff']);
  v_role := private.fin_actor_role(p_tenant_id, p_actor);
  v_ok := case v_type
    when 'indent' then exists (select 1 from public.purchase_indents where tenant_id = p_tenant_id and id = v_id)
    when 'quotation' then exists (select 1 from public.vendor_quotations where tenant_id = p_tenant_id and id = v_id)
    when 'purchase_order' then exists (select 1 from public.purchase_orders where tenant_id = p_tenant_id and id = v_id)
    when 'grn' then exists (select 1 from public.goods_receipt_notes where tenant_id = p_tenant_id and id = v_id)
    when 'invoice' then exists (select 1 from public.vendor_invoices where tenant_id = p_tenant_id and id = v_id)
    when 'asset' then exists (select 1 from public.fixed_assets where tenant_id = p_tenant_id and id = v_id)
    else null end;
  if v_ok is null then raise exception 'unknown entity type' using errcode = '22023'; end if;
  if not v_ok then raise exception 'that record was not found in this school' using errcode = 'P0404'; end if;
  insert into public.procurement_document_links (tenant_id, entity_type, entity_id, doc_kind, label, document_ref, created_by)
  values (p_tenant_id, v_type, v_id, coalesce(nullif(p_data->>'doc_kind', ''), 'other'), btrim(coalesce(p_data->>'label', '')), btrim(coalesce(p_data->>'document_ref', '')), p_actor)
  on conflict (tenant_id, entity_type, entity_id, document_ref) where removed_at is null do nothing
  returning * into v_row;
  if not found then
    select * into v_row from public.procurement_document_links where tenant_id = p_tenant_id and entity_type = v_type and entity_id = v_id and document_ref = btrim(p_data->>'document_ref') and removed_at is null;
    return to_jsonb(v_row) || jsonb_build_object('replayed', true);
  end if;
  perform private.audit(p_tenant_id, 'procurement.document_linked', v_type, v_id::text, jsonb_build_object('link_id', v_row.id, 'doc_kind', v_row.doc_kind, 'label', v_row.label), p_actor, v_role);
  return to_jsonb(v_row);
end $$;

create function public.proc_document_link_remove_v1(p_tenant_id uuid, p_actor uuid, p_link_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_row public.procurement_document_links%rowtype;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal', 'accountant', 'admin_staff']);
  select * into v_row from public.procurement_document_links where tenant_id = p_tenant_id and id = p_link_id for update;
  if not found then raise exception 'document link not found' using errcode = 'P0404'; end if;
  if v_row.removed_at is not null then return to_jsonb(v_row) || jsonb_build_object('replayed', true); end if;
  update public.procurement_document_links set removed_at = now(), removed_by = p_actor where id = v_row.id returning * into v_row;
  perform private.audit(p_tenant_id, 'procurement.document_unlinked', v_row.entity_type, v_row.entity_id::text, jsonb_build_object('link_id', v_row.id, 'label', v_row.label), p_actor, private.fin_actor_role(p_tenant_id, p_actor));
  return to_jsonb(v_row);
end $$;

create function public.proc_document_links_list_v1(p_tenant_id uuid, p_entity_type text, p_entity_id uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('items', coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc, x.id) from (
    select d.id, d.entity_type, d.entity_id, d.doc_kind, d.label, d.document_ref, d.created_by, d.created_at
      from public.procurement_document_links d
     where d.tenant_id = p_tenant_id and d.removed_at is null and d.entity_type = p_entity_type and d.entity_id = p_entity_id
     order by d.created_at desc, d.id limit 100) x), '[]'::jsonb));
$$;

revoke all on function public.proc_document_link_add_v1(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.proc_document_link_remove_v1(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.proc_document_links_list_v1(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.proc_document_link_add_v1(uuid, uuid, jsonb) to service_role;
grant execute on function public.proc_document_link_remove_v1(uuid, uuid, uuid) to service_role;
grant execute on function public.proc_document_links_list_v1(uuid, text, uuid) to service_role;
