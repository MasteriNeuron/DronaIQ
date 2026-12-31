-- Module 1 final batch 3 (slice 2E): custom-domain registration, ownership verification, DNS and TLS lifecycle, renewal monitoring and
-- canonical host enforcement. Additive. The existing tenants.custom_domain / custom_domain_verified_at columns (which the router and the SEO
-- layer already read) are now DRIVEN by this lifecycle: a school's domain is served and treated as canonical ONLY while it is `active`
-- (ownership proven, traffic pointed at the platform, certificate issued and not expired). Anything else falls back to the platform address.

create table public.site_domains (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  hostname text not null,
  status text not null default 'pending_verification',
  is_primary boolean not null default false,
  verification_token text not null,
  requested_by uuid,
  requested_at timestamptz not null default now(),
  expires_at timestamptz,
  verified_at timestamptz,
  activated_at timestamptz,
  tls_issued_at timestamptz,
  tls_expires_at timestamptz,
  renewal_due boolean not null default false,
  check_count integer not null default 0,
  fail_streak integer not null default 0,
  next_check_at timestamptz not null default now(),
  last_checked_at timestamptz,
  last_error text,
  last_detail jsonb not null default '{}'::jsonb,
  seq integer not null default 0,
  retry_at timestamptz,
  updated_at timestamptz not null default now(),
  removed_at timestamptz,
  constraint site_domains_host_shape check (hostname = lower(hostname) and length(hostname) <= 253 and hostname ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$'),
  constraint site_domains_status check (status in ('pending_verification', 'verified', 'tls_pending', 'active', 'tls_failed', 'suspended', 'expired', 'removed')),
  constraint site_domains_primary_active check (not is_primary or status = 'active'),
  constraint site_domains_detail_small check (pg_column_size(last_detail) <= 2000),
  constraint site_domains_tenant_id_unique unique (tenant_id, id)
);
-- Several schools may CLAIM a name (a claim proves nothing), but only one may hold it once ownership is proven.
create unique index site_domains_one_owner on public.site_domains (hostname) where status in ('verified', 'tls_pending', 'active', 'tls_failed', 'suspended');
create unique index site_domains_one_claim_per_school on public.site_domains (tenant_id, hostname) where status <> 'removed' and status <> 'expired';
create unique index site_domains_one_primary on public.site_domains (tenant_id) where is_primary;
create index site_domains_tenant_idx on public.site_domains (tenant_id, status);
create index site_domains_due_idx on public.site_domains (next_check_at) where status in ('pending_verification', 'verified', 'tls_pending', 'active');
create index site_domains_host_idx on public.site_domains (hostname) where status = 'active';

-- One immutable row per state change.
create table public.site_domain_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  domain_id uuid not null,
  seq integer not null,
  from_status text,
  to_status text not null,
  reason text,
  actor uuid,
  at timestamptz not null default now(),
  constraint site_domain_events_domain_fk foreign key (tenant_id, domain_id) references public.site_domains (tenant_id, id) on delete cascade,
  constraint site_domain_events_unique unique (domain_id, seq)
);
create index site_domain_events_tenant_idx on public.site_domain_events (tenant_id, at desc);
create function private.site_domain_events_append_only() returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'domain history cannot be changed' using errcode = '55000'; end $$;
create trigger site_domain_events_append_only before update or delete on public.site_domain_events for each row execute function private.site_domain_events_append_only();

alter table public.site_domains enable row level security;       alter table public.site_domains force row level security;
alter table public.site_domain_events enable row level security; alter table public.site_domain_events force row level security;
revoke all on public.site_domains, public.site_domain_events from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
-- Internals
-- ---------------------------------------------------------------------------------------------------------------------
-- Keep the columns the router and the SEO layer read in step with the lifecycle. Only for schools that use the lifecycle.
create function private.site_domain_sync(p_tenant uuid) returns void language plpgsql security definer set search_path = '' as $$
declare v_host text;
begin
  if not exists (select 1 from public.site_domains where tenant_id = p_tenant) then return; end if;
  select hostname into v_host from public.site_domains where tenant_id = p_tenant and is_primary and status = 'active';
  if v_host is null then
    update public.tenants set custom_domain_verified_at = null, custom_domain = null where id = p_tenant and (custom_domain is not null or custom_domain_verified_at is not null);
  else
    update public.tenants set custom_domain = v_host, custom_domain_verified_at = case when custom_domain = v_host and custom_domain_verified_at is not null then custom_domain_verified_at else now() end where id = p_tenant;
  end if;
end $$;

-- The single place a status changes: history, audit, event for cache and canonical refresh, tenant columns.
create function private.site_domain_move(p_domain uuid, p_to text, p_reason text, p_actor uuid) returns void language plpgsql security definer set search_path = '' as $$
declare d public.site_domains; v_from text; v_primary boolean;
begin
  select * into d from public.site_domains where id = p_domain for update;
  v_from := d.status;
  if v_from = p_to then return; end if;
  v_primary := d.is_primary;
  if p_to = 'active' and not exists (select 1 from public.site_domains where tenant_id = d.tenant_id and is_primary and id <> d.id) then v_primary := true; end if;
  if p_to <> 'active' then v_primary := false; end if;
  update public.site_domains set status = p_to, is_primary = v_primary, seq = seq + 1, updated_at = now(),
         verified_at = case when p_to in ('verified', 'tls_pending', 'active') and verified_at is null then now() else verified_at end,
         activated_at = case when p_to = 'active' then coalesce(activated_at, now()) else activated_at end,
         removed_at = case when p_to = 'removed' then now() else removed_at end,
         renewal_due = case when p_to = 'active' then renewal_due else false end,
         fail_streak = 0
   where id = p_domain;
  insert into public.site_domain_events (tenant_id, domain_id, seq, from_status, to_status, reason, actor) values (d.tenant_id, d.id, d.seq + 1, v_from, p_to, left(p_reason, 200), p_actor);
  -- A primary that stops being active hands the role to another active domain of the same school, if there is one.
  if d.is_primary and p_to <> 'active' then
    update public.site_domains set is_primary = true where id = (select id from public.site_domains where tenant_id = d.tenant_id and status = 'active' and id <> d.id order by activated_at limit 1);
  end if;
  perform private.site_domain_sync(d.tenant_id);
  perform private.audit(d.tenant_id, 'site.domain_' || p_to, 'site_domain', d.id::text, jsonb_build_object('hostname', d.hostname, 'from', v_from, 'reason', left(p_reason, 200)), p_actor, case when p_actor is null then 'system' else private.site_role(d.tenant_id, p_actor) end);
  perform public.emit_domain_event(d.tenant_id, 'website.domain.status_changed', jsonb_build_object('domain_id', d.id, 'hostname', d.hostname, 'from', v_from, 'to', p_to), 'website.domain:' || d.id || ':' || (d.seq + 1));
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Staff
-- ---------------------------------------------------------------------------------------------------------------------
create function public.site_domain_register(p_actor uuid, p_tenant uuid, p_hostname text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare h text := lower(btrim(coalesce(p_hostname, ''), ' .')); d public.site_domains;
begin
  if not private.site_can_approve(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  if h !~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$' or length(h) > 253 then raise exception 'that is not a valid domain name' using errcode = '22023'; end if;
  if h = 'dronaiq.in' or h like '%.dronaiq.in' or h like '%.localhost' or h like '%.local' or h like '%.internal' or h like '%.test' or h like '%.example' or h like '%.invalid' or h like '%.arpa' then
    raise exception 'this name cannot be used as a school domain' using errcode = '22023'; end if;
  select * into d from public.site_domains where tenant_id = p_tenant and hostname = h and status not in ('removed', 'expired');
  if not found then
    if (select count(*) from public.site_domains where tenant_id = p_tenant and status not in ('removed', 'expired')) >= 5 then raise exception 'at most 5 domains per school' using errcode = '54000'; end if;
    if exists (select 1 from public.site_domains where hostname = h and status in ('verified', 'tls_pending', 'active', 'tls_failed', 'suspended') and tenant_id <> p_tenant) then
      raise exception 'domain_in_use' using errcode = '23505'; end if;
    insert into public.site_domains (tenant_id, hostname, verification_token, requested_by, expires_at)
      values (p_tenant, h, substr(replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''), 1, 40), p_actor, now() + interval '14 days') returning * into d;
    insert into public.site_domain_events (tenant_id, domain_id, seq, from_status, to_status, reason, actor) values (p_tenant, d.id, 0, null, 'pending_verification', 'registered', p_actor);
    perform private.audit(p_tenant, 'site.domain_registered', 'site_domain', d.id::text, jsonb_build_object('hostname', h), p_actor, private.site_role(p_tenant, p_actor));
  end if;
  return jsonb_build_object('id', d.id, 'hostname', d.hostname, 'status', d.status, 'txt_name', '_dronaiq-verify.' || d.hostname, 'txt_value', 'dronaiq-site-verification=' || d.verification_token, 'expires_at', d.expires_at);
end $$;

create function public.site_domain_list(p_actor uuid, p_tenant uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.can_edit_school_site(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'hostname', d.hostname, 'status', d.status, 'is_primary', d.is_primary, 'verified_at', d.verified_at, 'activated_at', d.activated_at,
      'tls_expires_at', d.tls_expires_at, 'renewal_due', d.renewal_due, 'last_checked_at', d.last_checked_at, 'last_error', d.last_error, 'expires_at', d.expires_at,
      'txt_name', case when d.status = 'pending_verification' then '_dronaiq-verify.' || d.hostname end,
      'txt_value', case when d.status = 'pending_verification' then 'dronaiq-site-verification=' || d.verification_token end) order by d.requested_at)
    from public.site_domains d where d.tenant_id = p_tenant and d.status <> 'removed'), '[]'::jsonb);
end $$;

create function public.site_domain_history(p_actor uuid, p_tenant uuid, p_domain uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.can_edit_school_site(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('seq', e.seq, 'from', e.from_status, 'to', e.to_status, 'reason', e.reason, 'at', e.at) order by e.seq)
                     from public.site_domain_events e where e.tenant_id = p_tenant and e.domain_id = p_domain), '[]'::jsonb);
end $$;

create function public.site_domain_remove(p_actor uuid, p_tenant uuid, p_domain uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare d public.site_domains;
begin
  if not private.site_can_approve(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into d from public.site_domains where id = p_domain and tenant_id = p_tenant and status <> 'removed' for update;
  if d.id is null then raise exception 'domain not found' using errcode = 'P0404'; end if;
  perform private.site_domain_move(d.id, 'removed', coalesce(nullif(btrim(p_reason), ''), 'removed by school'), p_actor);
end $$;

create function public.site_domain_set_primary(p_actor uuid, p_tenant uuid, p_domain uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare d public.site_domains;
begin
  if not private.site_can_approve(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into d from public.site_domains where id = p_domain and tenant_id = p_tenant for update;
  if d.id is null then raise exception 'domain not found' using errcode = 'P0404'; end if;
  if d.status <> 'active' then raise exception 'only an active domain can be the main address' using errcode = '55000'; end if;
  if d.is_primary then return; end if;
  update public.site_domains set is_primary = false where tenant_id = p_tenant and is_primary;
  update public.site_domains set is_primary = true, seq = seq + 1, updated_at = now() where id = d.id;
  insert into public.site_domain_events (tenant_id, domain_id, seq, from_status, to_status, reason, actor) values (p_tenant, d.id, d.seq + 1, 'active', 'active', 'made main address', p_actor);
  perform private.site_domain_sync(p_tenant);
  perform private.audit(p_tenant, 'site.domain_primary_set', 'site_domain', d.id::text, jsonb_build_object('hostname', d.hostname), p_actor, private.site_role(p_tenant, p_actor));
  perform public.emit_domain_event(p_tenant, 'website.domain.status_changed', jsonb_build_object('domain_id', d.id, 'hostname', d.hostname, 'from', 'active', 'to', 'active', 'primary', true), 'website.domain:' || d.id || ':' || (d.seq + 1));
end $$;

-- Safe recovery. A failed or lapsed domain goes back to the step it failed at, never past it. One manual retry a minute.
create function public.site_domain_retry(p_actor uuid, p_tenant uuid, p_domain uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare d public.site_domains; v_to text;
begin
  if not private.site_can_approve(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into d from public.site_domains where id = p_domain and tenant_id = p_tenant for update;
  if d.id is null then raise exception 'domain not found' using errcode = 'P0404'; end if;
  if d.status not in ('tls_failed', 'suspended', 'expired', 'pending_verification', 'verified', 'tls_pending') then raise exception 'nothing to retry for a % domain', d.status using errcode = '55000'; end if;
  if d.retry_at is not null and d.retry_at > now() - interval '1 minute' then raise exception 'please wait a minute before retrying' using errcode = '55000'; end if;
  if d.status = 'tls_failed' then v_to := 'tls_pending';
  elsif d.status in ('suspended', 'expired') then v_to := 'pending_verification';
  else v_to := d.status; end if;
  if exists (select 1 from public.site_domains o where o.hostname = d.hostname and o.id <> d.id and o.status in ('verified', 'tls_pending', 'active', 'tls_failed', 'suspended') and o.tenant_id <> p_tenant) then
    raise exception 'domain_in_use' using errcode = '23505'; end if;
  update public.site_domains set retry_at = now(), next_check_at = now(), check_count = 0, last_error = null,
         expires_at = case when v_to = 'pending_verification' then now() + interval '14 days' else expires_at end where id = d.id;
  if v_to <> d.status then perform private.site_domain_move(d.id, v_to, 'retried by school', p_actor); end if;
  return v_to;
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- The checker (server only)
-- ---------------------------------------------------------------------------------------------------------------------
-- Claims up to p_limit domains whose check is due and leases them for five minutes, so two workers never check the same domain.
create function public.site_domain_claim_due(p_limit integer default 25) returns table (tenant_id uuid, id uuid, hostname text, status text, verification_token text, tls_expires_at timestamptz)
language sql security definer set search_path = '' as $$
  with c as (select d.id from public.site_domains d where d.status in ('pending_verification', 'verified', 'tls_pending', 'active') and d.next_check_at <= now()
             order by d.next_check_at limit greatest(1, least(p_limit, 100)) for update skip locked),
       u as (update public.site_domains d set next_check_at = now() + interval '5 minutes' from c where d.id = c.id returning d.tenant_id, d.id, d.hostname, d.status, d.verification_token, d.tls_expires_at)
  select * from u
$$;

-- Applies one round of observations. NULL means "not checked this round". Safe to repeat.
--   p_ownership: the verification TXT record was found with this domain's token
--   p_routing:   the name points at the platform
--   p_tls:       'issued' | 'pending' | 'failed' | 'unavailable' | 'expired'
create function public.site_domain_apply_check(p_domain uuid, p_ownership boolean, p_routing boolean, p_tls text, p_tls_expires timestamptz, p_error text, p_detail jsonb default '{}'::jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare d public.site_domains; v_next interval; v_ok boolean;
begin
  if p_tls is not null and p_tls not in ('issued', 'pending', 'failed', 'unavailable', 'expired') then raise exception 'bad tls state' using errcode = '22023'; end if;
  select * into d from public.site_domains where id = p_domain for update;
  if d.id is null then raise exception 'domain not found' using errcode = 'P0404'; end if;
  if d.status in ('removed', 'expired') then return d.status; end if;

  update public.site_domains set check_count = check_count + 1, last_checked_at = now(), last_detail = coalesce(p_detail, '{}'::jsonb) where id = d.id;
  v_next := least(interval '6 hours', interval '1 minute' * power(2, least(d.check_count, 8))::int);

  if d.status = 'pending_verification' then
    if p_ownership is true then
      if not exists (select 1 from public.site_domains o where o.hostname = d.hostname and o.id <> d.id and o.status in ('verified', 'tls_pending', 'active', 'tls_failed', 'suspended')) then
        perform private.site_domain_move(d.id, 'verified', 'ownership proven by DNS record', null);
        d.status := 'verified';
      else
        update public.site_domains set last_error = 'domain_in_use', next_check_at = now() + v_next where id = d.id; return d.status;
      end if;
    else
      update public.site_domains set last_error = coalesce(p_error, 'txt_missing'), next_check_at = now() + v_next where id = d.id; return d.status;
    end if;
  end if;

  if d.status = 'verified' then
    if p_routing is true then perform private.site_domain_move(d.id, 'tls_pending', 'traffic reaches the platform', null); d.status := 'tls_pending';
    else update public.site_domains set last_error = coalesce(p_error, 'routing_wrong'), next_check_at = now() + v_next where id = d.id; return d.status; end if;
  end if;

  if d.status = 'tls_pending' then
    if p_tls = 'issued' and p_routing is not false then
      update public.site_domains set tls_issued_at = now(), tls_expires_at = p_tls_expires, last_error = null, renewal_due = false where id = d.id;
      perform private.site_domain_move(d.id, 'active', 'certificate issued', null);
      update public.site_domains set next_check_at = now() + interval '6 hours', check_count = 0 where id = d.id;
    elsif p_tls = 'failed' or p_tls = 'expired' then
      update public.site_domains set last_error = coalesce(p_error, 'tls_issue_failed') where id = d.id;
      perform private.site_domain_move(d.id, 'tls_failed', coalesce(p_error, 'certificate could not be issued'), null);
    else
      update public.site_domains set last_error = case when p_tls = 'unavailable' then 'tls_provider_unavailable' else coalesce(p_error, 'tls_pending') end, next_check_at = now() + v_next where id = d.id;
    end if;
    return (select status from public.site_domains where id = d.id);
  end if;

  if d.status = 'active' then
    -- Three bad rounds in a row before an active domain is taken out of service (one DNS blip must not take a school offline).
    v_ok := coalesce(p_ownership, true) and coalesce(p_routing, true);
    if not v_ok then
      update public.site_domains set fail_streak = fail_streak + 1, last_error = coalesce(p_error, case when p_ownership is false then 'txt_missing' else 'routing_wrong' end), next_check_at = now() + interval '10 minutes' where id = d.id;
      if d.fail_streak + 1 >= 3 then perform private.site_domain_move(d.id, 'suspended', 'the DNS records no longer match', null); end if;
    else
      update public.site_domains set fail_streak = 0, last_error = null, next_check_at = now() + interval '6 hours' where id = d.id;
      if p_tls = 'issued' and p_tls_expires is not null then update public.site_domains set tls_expires_at = p_tls_expires, tls_issued_at = case when tls_expires_at is distinct from p_tls_expires then now() else tls_issued_at end, renewal_due = false where id = d.id; end if;
      if p_tls = 'expired' or (select tls_expires_at <= now() from public.site_domains where id = d.id) then
        update public.site_domains set last_error = 'tls_expired' where id = d.id;
        perform private.site_domain_move(d.id, 'tls_failed', 'the certificate has expired', null);
      elsif (select tls_expires_at is not null and tls_expires_at <= now() + interval '21 days' from public.site_domains where id = d.id) then
        update public.site_domains set renewal_due = true, next_check_at = now() + interval '1 hour' where id = d.id;
        if p_tls = 'failed' then update public.site_domains set last_error = 'tls_renewal_failed' where id = d.id; end if;
      end if;
    end if;
  end if;
  return (select status from public.site_domains where id = d.id);
end $$;

-- A claim that never proves ownership lapses after 14 days and stops showing in the list.
create function public.site_domain_expire_pending(p_limit integer default 100) returns integer
language plpgsql security definer set search_path = '' as $$
declare r record; n integer := 0;
begin
  for r in select id from public.site_domains where status = 'pending_verification' and expires_at <= now() order by expires_at limit greatest(1, least(p_limit, 500)) for update skip locked loop
    perform private.site_domain_move(r.id, 'expired', 'ownership was not proven in time', null); n := n + 1;
  end loop;
  return n;
end $$;

-- Host decision for the router: serve (this is the main address), redirect (an extra address of the same school; 308 to the main address), or none.
create function public.site_domain_resolve(p_host text) returns table (tenant_id uuid, slug text, hostname text, primary_hostname text, is_primary boolean)
language sql stable security definer set search_path = '' as $$
  select d.tenant_id, t.slug, d.hostname, coalesce(p.hostname, d.hostname), d.is_primary
    from public.site_domains d join public.tenants t on t.id = d.tenant_id and t.status <> 'suspended'
    left join public.site_domains p on p.tenant_id = d.tenant_id and p.is_primary
   where d.hostname = lower(btrim(coalesce(p_host, ''))) and d.status = 'active' limit 1
$$;

-- Health for a school's console: nothing here is secret.
create function public.site_domain_health(p_actor uuid, p_tenant uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.can_edit_school_site(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  return jsonb_build_object(
    'by_status', coalesce((select jsonb_object_agg(status, n) from (select status, count(*) n from public.site_domains where tenant_id = p_tenant and status <> 'removed' group by 1) q), '{}'::jsonb),
    'renewals_due', (select count(*) from public.site_domains where tenant_id = p_tenant and status = 'active' and renewal_due),
    'next_expiry', (select min(tls_expires_at) from public.site_domains where tenant_id = p_tenant and status = 'active'));
end $$;

-- Schools that already had a verified domain keep it: it is adopted as active (certificate state unknown until the first check confirms it).
insert into public.site_domains (tenant_id, hostname, status, is_primary, verification_token, verified_at, activated_at, requested_at, expires_at, next_check_at)
  select t.id, t.custom_domain, 'active', true, substr(replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''), 1, 40), t.custom_domain_verified_at, t.custom_domain_verified_at, now(), null, now()
    from public.tenants t where t.custom_domain is not null and t.custom_domain_verified_at is not null and t.custom_domain ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$'
  on conflict do nothing;
insert into public.site_domain_events (tenant_id, domain_id, seq, from_status, to_status, reason) select tenant_id, id, 0, null, 'active', 'adopted from the existing verified domain' from public.site_domains;
insert into public.site_domains (tenant_id, hostname, status, verification_token, expires_at)
  select t.id, t.custom_domain, 'pending_verification', substr(replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''), 1, 40), now() + interval '14 days'
    from public.tenants t where t.custom_domain is not null and t.custom_domain_verified_at is null and t.custom_domain ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$'
  on conflict do nothing;

insert into public.site_domain_events (tenant_id, domain_id, seq, from_status, to_status, reason) select tenant_id, id, 0, null, 'pending_verification', 'adopted from the existing unverified domain' from public.site_domains d where status = 'pending_verification' and not exists (select 1 from public.site_domain_events e where e.domain_id = d.id);

-- ---------------------------------------------------------------------------------------------------------------------
revoke all on function private.site_domain_events_append_only() from public, anon, authenticated;
revoke all on function private.site_domain_sync(uuid) from public, anon, authenticated;
grant execute on function private.site_domain_sync(uuid) to service_role;
revoke all on function private.site_domain_move(uuid, text, text, uuid) from public, anon, authenticated;
grant execute on function private.site_domain_move(uuid, text, text, uuid) to service_role;
revoke all on function public.site_domain_register(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.site_domain_register(uuid, uuid, text) to service_role;
revoke all on function public.site_domain_list(uuid, uuid) from public, anon, authenticated;
grant execute on function public.site_domain_list(uuid, uuid) to service_role;
revoke all on function public.site_domain_history(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.site_domain_history(uuid, uuid, uuid) to service_role;
revoke all on function public.site_domain_remove(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.site_domain_remove(uuid, uuid, uuid, text) to service_role;
revoke all on function public.site_domain_set_primary(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.site_domain_set_primary(uuid, uuid, uuid) to service_role;
revoke all on function public.site_domain_retry(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.site_domain_retry(uuid, uuid, uuid) to service_role;
revoke all on function public.site_domain_claim_due(integer) from public, anon, authenticated;
grant execute on function public.site_domain_claim_due(integer) to service_role;
revoke all on function public.site_domain_apply_check(uuid, boolean, boolean, text, timestamptz, text, jsonb) from public, anon, authenticated;
grant execute on function public.site_domain_apply_check(uuid, boolean, boolean, text, timestamptz, text, jsonb) to service_role;
revoke all on function public.site_domain_expire_pending(integer) from public, anon, authenticated;
grant execute on function public.site_domain_expire_pending(integer) to service_role;
revoke all on function public.site_domain_resolve(text) from public, anon, authenticated;
grant execute on function public.site_domain_resolve(text) to service_role;
revoke all on function public.site_domain_health(uuid, uuid) from public, anon, authenticated;
grant execute on function public.site_domain_health(uuid, uuid) to service_role;
