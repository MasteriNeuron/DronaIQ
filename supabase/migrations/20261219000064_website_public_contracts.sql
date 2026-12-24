-- DronaIQ 064 / Module 1 slice 2A: public discovery contracts (sitemap, circulars, disclosures) and the certificate disclosure policy.
-- Additive. Nothing here changes Module 25 (certificates), Module 37 (compliance) or any existing row. The source records stay where
-- they are (school_announcements, cbse_disclosures); Module 1 only records WHICH of them an authorised person has made public.
-- Undo: drop the two tables, the functions named site_* created below, and the column site_publication_settings.public_certificate_details.

alter table public.site_publication_settings add column public_certificate_details boolean not null default false;

-- ---------------------------------------------------------------------------------------------------------------------
-- Circulars: a private announcement never becomes public by itself. A principal authorises it, and can withdraw it.
-- ---------------------------------------------------------------------------------------------------------------------
create table public.site_circular_publications (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references public.tenants(id) on delete cascade,
  announcement_id uuid not null,
  public_slug     text not null,
  authorised_by   uuid not null,
  authorised_at   timestamptz not null default now(),
  public_until    timestamptz,
  withdrawn_at    timestamptz,
  withdrawn_by    uuid,
  withdrawal_reason text,
  notified_gone_at timestamptz,
  constraint site_circ_pub_fk foreign key (tenant_id, announcement_id) references public.school_announcements (tenant_id, id) on delete cascade,
  constraint site_circ_pub_slug check (public_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(public_slug) <= 90),
  constraint site_circ_pub_slug_unique unique (tenant_id, public_slug),
  constraint site_circ_pub_withdrawn check ((withdrawn_at is null) = (withdrawn_by is null))
);
create unique index site_circ_pub_one_active on public.site_circular_publications (announcement_id) where withdrawn_at is null;
create index site_circ_pub_tenant_idx on public.site_circular_publications (tenant_id, authorised_at desc) where withdrawn_at is null;

-- ---------------------------------------------------------------------------------------------------------------------
-- Disclosures: approval is bound to the exact content that was approved; any later edit needs a new approval.
-- ---------------------------------------------------------------------------------------------------------------------
create table public.site_disclosure_publications (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references public.tenants(id) on delete cascade,
  disclosure_id   uuid not null references public.cbse_disclosures(id) on delete cascade,
  state           text not null default 'approved',
  source_hash     text not null,
  document_public boolean not null default false,
  approved_by     uuid not null,
  approved_at     timestamptz not null default now(),
  withdrawn_at    timestamptz,
  withdrawn_by    uuid,
  withdrawal_reason text,
  notified_gone_at timestamptz,
  constraint site_disc_pub_state check (state in ('approved', 'withdrawn')),
  constraint site_disc_pub_withdrawn check ((state = 'withdrawn') = (withdrawn_at is not null)),
  constraint site_disc_pub_unique unique (disclosure_id)
);
create index site_disc_pub_tenant_idx on public.site_disclosure_publications (tenant_id, state);

create function private.site_disc_pub_tenant_match() returns trigger language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from public.cbse_disclosures d where d.id = new.disclosure_id and d.tenant_id = new.tenant_id) then
    raise exception 'disclosure belongs to another school' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger site_disc_pub_tenant_match before insert or update of tenant_id, disclosure_id on public.site_disclosure_publications
  for each row execute function private.site_disc_pub_tenant_match();

alter table public.site_circular_publications enable row level security;
alter table public.site_circular_publications force  row level security;
revoke all on public.site_circular_publications from public, anon, authenticated;
grant select on public.site_circular_publications to authenticated;
grant select, insert, update, delete on public.site_circular_publications to service_role;
create policy site_circular_publications_select_editors on public.site_circular_publications for select to authenticated using (private.is_site_editor(tenant_id));

alter table public.site_disclosure_publications enable row level security;
alter table public.site_disclosure_publications force  row level security;
revoke all on public.site_disclosure_publications from public, anon, authenticated;
grant select on public.site_disclosure_publications to authenticated;
grant select, insert, update, delete on public.site_disclosure_publications to service_role;
create policy site_disclosure_publications_select_editors on public.site_disclosure_publications for select to authenticated using (private.is_site_editor(tenant_id));

-- Content fingerprint of a disclosure: approval only holds while this stays the same.
create function private.site_disclosure_hash(p_id uuid) returns text language sql stable security definer set search_path = '' as $$
  select md5(concat_ws('|', d.label, coalesce(d.value, ''), coalesce(d.document_url, ''), coalesce(d.issued_on::text, ''), coalesce(d.expiry_date::text, ''), d.section::text, d.item_key))
    from public.cbse_disclosures d where d.id = p_id
$$;

create function public.site_circular_authorise(p_actor uuid, p_tenant uuid, p_announcement uuid, p_public_until timestamptz default null) returns text
language plpgsql security definer set search_path = '' as $$
declare a public.school_announcements; v_slug text; v_try integer := 0;
begin
  if not private.site_can_approve(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into a from public.school_announcements where id = p_announcement and tenant_id = p_tenant;
  if a.id is null then raise exception 'announcement not found' using errcode = 'P0404'; end if;
  if a.status <> 'published' or not ('all' = any (a.audience_roles)) then
    raise exception 'only a published announcement addressed to everyone can be made public' using errcode = '55000'; end if;
  if p_public_until is not null and p_public_until <= now() then raise exception 'public_until must be in the future' using errcode = '22023'; end if;
  if exists (select 1 from public.site_circular_publications where announcement_id = p_announcement and withdrawn_at is null) then
    select public_slug into v_slug from public.site_circular_publications where announcement_id = p_announcement and withdrawn_at is null;
    return v_slug;
  end if;
  loop
    v_slug := left(trim(both '-' from regexp_replace(lower(a.title), '[^a-z0-9]+', '-', 'g')), 60);
    if v_slug = '' then v_slug := 'circular'; end if;
    v_slug := v_slug || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6 + v_try);
    begin
      insert into public.site_circular_publications (tenant_id, announcement_id, public_slug, authorised_by, public_until)
      values (p_tenant, p_announcement, v_slug, p_actor, p_public_until);
      exit;
    exception when unique_violation then
      v_try := v_try + 1;
      if v_try > 2 then raise; end if;
    end;
  end loop;
  perform private.audit(p_tenant, 'site.circular_authorised', 'school_announcement', p_announcement::text, jsonb_build_object('slug', v_slug), p_actor, private.site_role(p_tenant, p_actor));
  perform public.emit_domain_event(p_tenant, 'website.circular.published', jsonb_build_object('slug', 'circulars', 'circular', v_slug), 'website.circular.published:' || p_announcement);
  return v_slug;
end $$;

create function public.site_circular_withdraw(p_actor uuid, p_tenant uuid, p_announcement uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.site_circular_publications;
begin
  if not private.site_can_approve(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_reason is null or length(btrim(p_reason)) < 3 then raise exception 'a reason is required' using errcode = '22023'; end if;
  select * into r from public.site_circular_publications where tenant_id = p_tenant and announcement_id = p_announcement and withdrawn_at is null for update;
  if r.id is null then return; end if;                                 -- idempotent
  update public.site_circular_publications set withdrawn_at = now(), withdrawn_by = p_actor, withdrawal_reason = p_reason, notified_gone_at = now() where id = r.id;
  perform private.audit(p_tenant, 'site.circular_withdrawn', 'school_announcement', p_announcement::text, jsonb_build_object('slug', r.public_slug), p_actor, private.site_role(p_tenant, p_actor));
  perform public.emit_domain_event(p_tenant, 'website.circular.withdrawn', jsonb_build_object('slug', 'circulars', 'circular', r.public_slug), 'website.circular.withdrawn:' || r.id);
end $$;

create function public.site_disclosure_approve(p_actor uuid, p_tenant uuid, p_disclosure uuid, p_document_public boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare d public.cbse_disclosures; v_hash text;
begin
  if not private.site_can_approve(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into d from public.cbse_disclosures where id = p_disclosure and tenant_id = p_tenant;
  if d.id is null then raise exception 'disclosure not found' using errcode = 'P0404'; end if;
  if p_document_public and (d.document_url is null or d.document_url !~ '^https://') then
    raise exception 'only a document with a public https address can be published; stored evidence files stay private' using errcode = '22023'; end if;
  v_hash := private.site_disclosure_hash(d.id);
  insert into public.site_disclosure_publications (tenant_id, disclosure_id, state, source_hash, document_public, approved_by, approved_at, notified_gone_at)
  values (p_tenant, d.id, 'approved', v_hash, p_document_public, p_actor, now(), null)
  on conflict (disclosure_id) do update set state = 'approved', source_hash = excluded.source_hash, document_public = excluded.document_public,
    approved_by = excluded.approved_by, approved_at = now(), withdrawn_at = null, withdrawn_by = null, withdrawal_reason = null, notified_gone_at = null;
  perform private.audit(p_tenant, 'site.disclosure_approved', 'cbse_disclosure', d.id::text, jsonb_build_object('item', d.item_key, 'document_public', p_document_public), p_actor, private.site_role(p_tenant, p_actor));
  perform public.emit_domain_event(p_tenant, 'website.disclosure.published', jsonb_build_object('slug', 'mandatory-public-disclosure', 'item', d.item_key),
    'website.disclosure.published:' || d.id || ':' || v_hash);
end $$;

create function public.site_disclosure_withdraw(p_actor uuid, p_tenant uuid, p_disclosure uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.site_disclosure_publications;
begin
  if not private.site_can_approve(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_reason is null or length(btrim(p_reason)) < 3 then raise exception 'a reason is required' using errcode = '22023'; end if;
  select * into r from public.site_disclosure_publications where tenant_id = p_tenant and disclosure_id = p_disclosure and state = 'approved' for update;
  if r.id is null then return; end if;
  update public.site_disclosure_publications set state = 'withdrawn', withdrawn_at = now(), withdrawn_by = p_actor, withdrawal_reason = p_reason, notified_gone_at = now() where id = r.id;
  perform private.audit(p_tenant, 'site.disclosure_withdrawn', 'cbse_disclosure', p_disclosure::text, '{}'::jsonb, p_actor, private.site_role(p_tenant, p_actor));
  perform public.emit_domain_event(p_tenant, 'website.disclosure.withdrawn', jsonb_build_object('slug', 'mandatory-public-disclosure'), 'website.disclosure.withdrawn:' || r.id || ':' || extract(epoch from now())::bigint);
end $$;

-- Expiry sweep: when an approved item or a circular passes its end date it stops being served at once (the read functions check
-- the date), and this sweep tells the cache layer exactly once so the cached copies are refreshed. Safe to repeat.
create function public.site_run_publication_expiry(p_limit integer default 100) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; d integer := 0; c integer := 0; lim integer := greatest(1, least(p_limit, 500));
begin
  for r in select p.id, p.tenant_id from public.site_disclosure_publications p join public.cbse_disclosures x on x.id = p.disclosure_id
            where p.state = 'approved' and p.notified_gone_at is null and x.expiry_date is not null and x.expiry_date <= now() limit lim for update of p skip locked loop
    update public.site_disclosure_publications set notified_gone_at = now() where id = r.id;
    perform public.emit_domain_event(r.tenant_id, 'website.disclosure.withdrawn', jsonb_build_object('slug', 'mandatory-public-disclosure'), 'website.disclosure.expired:' || r.id);
    d := d + 1;
  end loop;
  for r in select p.id, p.tenant_id from public.site_circular_publications p join public.school_announcements a on a.id = p.announcement_id
            where p.withdrawn_at is null and p.notified_gone_at is null
              and ((p.public_until is not null and p.public_until <= now()) or (a.expires_at is not null and a.expires_at <= now()) or a.status <> 'published')
            limit lim for update of p skip locked loop
    update public.site_circular_publications set notified_gone_at = now() where id = r.id;
    perform public.emit_domain_event(r.tenant_id, 'website.circular.withdrawn', jsonb_build_object('slug', 'circulars'), 'website.circular.expired:' || r.id);
    c := c + 1;
  end loop;
  return jsonb_build_object('disclosures', d, 'circulars', c);
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Public read contracts. Every one returns an explicit, narrow column list; none returns an internal id.
-- ---------------------------------------------------------------------------------------------------------------------
create function public.site_public_circulars(p_tenant uuid, p_limit integer default 20, p_offset integer default 0)
returns table (slug text, title text, title_hi text, body text, body_hi text, category text, published_at timestamptz, updated_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.public_slug, a.title, a.title_hi, a.body, a.body_hi, a.category, a.publish_at, a.updated_at
    from public.site_circular_publications p join public.school_announcements a on a.id = p.announcement_id and a.tenant_id = p.tenant_id
   where p.tenant_id = p_tenant and p.withdrawn_at is null and (p.public_until is null or p.public_until > now())
     and a.status = 'published' and a.publish_at <= now() and (a.expires_at is null or a.expires_at > now()) and 'all' = any (a.audience_roles)
   order by a.publish_at desc limit greatest(1, least(p_limit, 100)) offset greatest(0, p_offset)
$$;

create function public.site_public_disclosures(p_tenant uuid)
returns table (section text, item_key text, label text, value text, issued_on date, expiry_date timestamptz, display_order integer, document_url text, updated_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select d.section::text, d.item_key, d.label, d.value, d.issued_on, d.expiry_date, d.display_order,
         case when p.document_public and d.document_url ~ '^https://' then d.document_url end, d.updated_at
    from public.site_disclosure_publications p join public.cbse_disclosures d on d.id = p.disclosure_id and d.tenant_id = p.tenant_id
   where p.tenant_id = p_tenant and p.state = 'approved' and d.is_public
     and p.source_hash = private.site_disclosure_hash(d.id)
     and (d.expiry_date is null or d.expiry_date > now())
   order by d.section, d.display_order, d.item_key limit 500
$$;

-- What the school has, what is live and what is waiting. Module 37 owns the list of REQUIRED items; this reports on what exists only.
create function public.site_disclosure_status(p_actor uuid, p_tenant uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.can_edit_school_site(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  return (select jsonb_build_object(
    'owner_of_required_list', 'module_37 (not provided yet)',
    'items', count(*),
    'live', count(*) filter (where p.state = 'approved' and p.source_hash = private.site_disclosure_hash(d.id) and (d.expiry_date is null or d.expiry_date > now())),
    'awaiting_approval', count(*) filter (where p.id is null or (p.state = 'approved' and p.source_hash <> private.site_disclosure_hash(d.id))),
    'expired', count(*) filter (where d.expiry_date is not null and d.expiry_date <= now()),
    'withdrawn', count(*) filter (where p.state = 'withdrawn'))
    from public.cbse_disclosures d left join public.site_disclosure_publications p on p.disclosure_id = d.id where d.tenant_id = p_tenant);
end $$;

create function public.site_public_domain(p_tenant uuid) returns table (slug text, custom_domain text, verified boolean)
language sql stable security definer set search_path = '' as $$
  select t.slug, t.custom_domain, (t.custom_domain is not null and t.custom_domain_verified_at is not null) from public.tenants t where t.id = p_tenant and t.status <> 'suspended'
$$;

-- Sitemap rows: published pages that allow indexing, minus any path that now redirects elsewhere, plus authorised circulars.
-- The service decides which kinds the running site can actually render (a route that does not exist is never listed).
create function public.site_public_sitemap_entries(p_tenant uuid, p_limit integer default 5000) returns table (kind text, path text, lastmod timestamptz)
language sql stable security definer set search_path = '' as $$
  select * from (
    select 'page'::text as kind, case when p.slug = '' then '/' else '/' || p.slug end as path, p.updated_at as lastmod
      from public.site_pages p
     where p.tenant_id = p_tenant and p.status = 'published'
       and coalesce(p.seo ->> 'robots', '') !~* 'noindex' and coalesce(p.seo ->> 'noindex', 'false') <> 'true'
       and not exists (select 1 from public.site_redirects r where r.tenant_id = p.tenant_id and r.active and r.from_path = case when p.slug = '' then '/' else '/' || p.slug end)
    union all
    select 'circular', '/circulars/' || c.slug, c.updated_at from public.site_public_circulars(p_tenant, 100, 0) c
    union all
    select 'disclosures', '/mandatory-public-disclosure', max(x.updated_at) from public.site_public_disclosures(p_tenant) x having count(*) > 0
  ) e order by 1, 2 limit greatest(1, least(p_limit, 5000))
$$;

-- Privileges: server only.
revoke all on function private.site_disclosure_hash(uuid) from public, anon, authenticated;
grant execute on function private.site_disclosure_hash(uuid) to service_role;
revoke all on function public.site_circular_authorise(uuid, uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.site_circular_authorise(uuid, uuid, uuid, timestamptz) to service_role;
revoke all on function public.site_circular_withdraw(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.site_circular_withdraw(uuid, uuid, uuid, text) to service_role;
revoke all on function public.site_disclosure_approve(uuid, uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.site_disclosure_approve(uuid, uuid, uuid, boolean) to service_role;
revoke all on function public.site_disclosure_withdraw(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.site_disclosure_withdraw(uuid, uuid, uuid, text) to service_role;
revoke all on function public.site_run_publication_expiry(integer) from public, anon, authenticated;
grant execute on function public.site_run_publication_expiry(integer) to service_role;
revoke all on function public.site_public_circulars(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.site_public_circulars(uuid, integer, integer) to service_role;
revoke all on function public.site_public_disclosures(uuid) from public, anon, authenticated;
grant execute on function public.site_public_disclosures(uuid) to service_role;
revoke all on function public.site_disclosure_status(uuid, uuid) from public, anon, authenticated;
grant execute on function public.site_disclosure_status(uuid, uuid) to service_role;
revoke all on function public.site_public_domain(uuid) from public, anon, authenticated;
grant execute on function public.site_public_domain(uuid) to service_role;
revoke all on function public.site_public_sitemap_entries(uuid, integer) from public, anon, authenticated;
grant execute on function public.site_public_sitemap_entries(uuid, integer) to service_role;
revoke all on function private.site_disc_pub_tenant_match() from public, anon, authenticated;
