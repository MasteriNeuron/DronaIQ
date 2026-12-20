-- Module 18, part 2: platform default templates, scheduled and bulk campaigns, and the library reservation consumer.
-- Additive. Nothing here changes a table from 20261219018001 except by create or replace of two functions.

-- ---------------------------------------------------------------------------
-- Platform default templates. A school's own approved version of a key always wins; the default is used only when the school has none.
-- Versions start at 1000 so a default can never be mistaken for a school's version 1, 2, 3.
-- ---------------------------------------------------------------------------
create table public.comms_system_templates (
  template_key  text not null check (template_key ~ '^[a-z][a-z0-9_.]{1,63}$'),
  channel       text not null check (channel in ('in_app','email','sms','whatsapp','push')),
  locale        text not null check (locale ~ '^[a-z]{2}(-[A-Z]{2})?$'),
  version       integer not null default 1000 check (version >= 1000),
  category      text not null check (category in ('critical','transactional','service','promotional','authentication')),
  subject       text check (subject is null or char_length(subject) <= 200),
  body          text not null check (char_length(btrim(body)) between 1 and 5000),
  variable_keys text[] not null default '{}',
  created_at    timestamptz not null default now(),
  primary key (template_key, channel, locale, version),
  constraint comms_system_templates_vars check (array_position(variable_keys, null) is null)
);
alter table public.comms_system_templates enable row level security;
alter table public.comms_system_templates force row level security;
revoke all on public.comms_system_templates from public, anon, authenticated, service_role;
grant select on public.comms_system_templates to service_role;

create function private.comms_sys_tpl_guard() returns trigger language plpgsql as $$
begin raise exception 'platform default templates are changed by a migration, not at runtime' using errcode = '42501'; end $$;
revoke all on function private.comms_sys_tpl_guard() from public, anon, authenticated;
create trigger comms_system_templates_immutable before update or delete on public.comms_system_templates for each row execute function private.comms_sys_tpl_guard();

insert into public.comms_system_templates (template_key, channel, locale, category, subject, body, variable_keys) values
  ('procurement.indent_pending', 'in_app', 'en', 'transactional', 'Indent {{indent_no}} is waiting for your approval', 'A purchase indent {{indent_no}} from {{department}} for {{amount_paise}} needs a decision. Open Procurement, then Indents.', array['indent_no','department','amount_paise']),
  ('procurement.indent_pending', 'email', 'en', 'transactional', 'Indent {{indent_no}} is waiting for your approval', 'A purchase indent {{indent_no}} from {{department}} for {{amount_paise}} needs a decision. Open Procurement, then Indents.', array['indent_no','department','amount_paise']),
  ('procurement.indent_decided', 'in_app', 'en', 'transactional', 'Indent {{indent_no}}: {{decision}}', 'Your purchase indent {{indent_no}} was marked {{decision}}.', array['indent_no','decision']),
  ('procurement.indent_decided', 'email', 'en', 'transactional', 'Indent {{indent_no}}: {{decision}}', 'Your purchase indent {{indent_no}} was marked {{decision}}.', array['indent_no','decision']),
  ('procurement.po_pending', 'in_app', 'en', 'transactional', 'Purchase order {{po_no}} needs approval', 'Purchase order {{po_no}} to {{vendor}} for {{amount_paise}} is waiting for a principal to approve it.', array['po_no','vendor','amount_paise']),
  ('procurement.po_pending', 'email', 'en', 'transactional', 'Purchase order {{po_no}} needs approval', 'Purchase order {{po_no}} to {{vendor}} for {{amount_paise}} is waiting for a principal to approve it.', array['po_no','vendor','amount_paise']),
  ('procurement.po_approved', 'in_app', 'en', 'transactional', 'Purchase order {{po_no}} approved', 'Purchase order {{po_no}} was approved. Goods can now be received against it.', array['po_no']),
  ('procurement.po_approved', 'email', 'en', 'transactional', 'Purchase order {{po_no}} approved', 'Purchase order {{po_no}} was approved. Goods can now be received against it.', array['po_no']),
  ('procurement.grn_rejection', 'in_app', 'en', 'transactional', 'Goods rejected on receipt {{grn_no}}', 'Receipt {{grn_no}} rejected {{rejected_qty}} unit(s). The order stays open until a replacement is accepted.', array['grn_no','rejected_qty']),
  ('procurement.grn_rejection', 'email', 'en', 'transactional', 'Goods rejected on receipt {{grn_no}}', 'Receipt {{grn_no}} rejected {{rejected_qty}} unit(s). The order stays open until a replacement is accepted.', array['grn_no','rejected_qty']),
  ('procurement.invoice_discrepancy', 'in_app', 'en', 'transactional', 'Invoice {{invoice_no}} does not match', 'Invoice {{invoice_no}} against order {{po_no}} differs by {{variance_paise}}. It is not posted until it is resolved.', array['invoice_no','po_no','variance_paise']),
  ('procurement.invoice_discrepancy', 'email', 'en', 'transactional', 'Invoice {{invoice_no}} does not match', 'Invoice {{invoice_no}} against order {{po_no}} differs by {{variance_paise}}. It is not posted until it is resolved.', array['invoice_no','po_no','variance_paise']),
  ('procurement.exception_pending', 'in_app', 'en', 'transactional', 'A quotation exception needs a decision', 'A request to buy without the usual quotations is waiting. Reason given: {{reason}}', array['reason']),
  ('procurement.exception_pending', 'email', 'en', 'transactional', 'A quotation exception needs a decision', 'A request to buy without the usual quotations is waiting. Reason given: {{reason}}', array['reason']),
  ('inventory.adjustment_pending', 'in_app', 'en', 'transactional', 'A stock adjustment needs approval', 'A stock adjustment ({{txn_type}}, quantity {{quantity}}) is waiting for a different principal to decide.', array['txn_type','quantity']),
  ('inventory.adjustment_pending', 'email', 'en', 'transactional', 'A stock adjustment needs approval', 'A stock adjustment ({{txn_type}}, quantity {{quantity}}) is waiting for a different principal to decide.', array['txn_type','quantity']),
  ('inventory.adjustment_decided', 'in_app', 'en', 'transactional', 'Your stock adjustment was {{decision}}', 'Your stock adjustment request was {{decision}}.', array['decision']),
  ('inventory.adjustment_decided', 'email', 'en', 'transactional', 'Your stock adjustment was {{decision}}', 'Your stock adjustment request was {{decision}}.', array['decision']),
  ('library.reservation_ready', 'in_app', 'en', 'service', 'Your reserved book is ready', '{{book_title}} is ready for pickup in the library.', array['book_title']),
  ('library.reservation_ready', 'email', 'en', 'service', 'Your reserved book is ready', '{{book_title}} is ready for pickup in the library.', array['book_title']),
  ('library.reservation_expired', 'in_app', 'en', 'service', 'Your book reservation expired', 'The reservation for {{book_title}} has expired.', array['book_title']),
  ('library.reservation_expired', 'email', 'en', 'service', 'Your book reservation expired', 'The reservation for {{book_title}} has expired.', array['book_title'])
;

-- The default as a template row for one school, so callers can treat both kinds alike. id is null: a default has no per-school row.
create function private.comms_system_tpl_row(p_tenant_id uuid, p_key text, p_channel text, p_locale text, p_version integer default null)
returns public.comms_template_versions language sql stable security definer set search_path = '' as $$
  select md5(s.template_key || s.channel || s.locale || s.version::text)::uuid, p_tenant_id, s.template_key, s.channel, s.locale, s.version, s.category, s.subject, s.body, s.variable_keys, 'approved'::text, null::uuid, null::uuid, s.created_at, s.created_at
    from public.comms_system_templates s
   where s.template_key = p_key and s.channel = p_channel and s.locale in (coalesce(p_locale, 'en'), 'en') and (p_version is null or s.version = p_version)
   order by (s.locale = coalesce(p_locale, 'en')) desc, s.version desc limit 1
$$;
revoke all on function private.comms_system_tpl_row(uuid, text, text, text, integer) from public, anon, authenticated;
grant execute on function private.comms_system_tpl_row(uuid, text, text, text, integer) to service_role;

create or replace function private.comms_tpl_resolve(p_tenant_id uuid, p_key text, p_channel text, p_locale text) returns public.comms_template_versions
language plpgsql stable security definer set search_path = '' as $$
declare t public.comms_template_versions%rowtype;
begin
  select * into t from public.comms_template_versions x
   where x.tenant_id = p_tenant_id and x.template_key = p_key and x.channel = p_channel and x.status = 'approved' and x.locale in (coalesce(p_locale, 'en'), 'en')
   order by (x.locale = coalesce(p_locale, 'en')) desc, x.version desc limit 1;
  if t.template_key is not null then return t; end if;
  select * into t from private.comms_system_tpl_row(p_tenant_id, p_key, p_channel, p_locale);
  return t;
end $$;

-- A claimed message must find its template again. Defaults have no row id, so the check is on the key.
create or replace function public.comms_outbox_claim_v1(p_limit integer default 25, p_lease_seconds integer default 120, p_channels text[] default null, p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.comms_outbox%rowtype; v_pol jsonb; v_out jsonb := '[]'::jsonb; v_tok uuid; v_tpl public.comms_template_versions%rowtype; v_addr text; v_user uuid; v_contact public.comms_contact_points%rowtype;
begin
  for r in
    select * from public.comms_outbox o
     where ((o.status = 'queued' and o.next_attempt_at <= p_now) or (o.status = 'claimed' and o.lease_expires_at < p_now)) and (p_channels is null or o.channel = any (p_channels))
     order by case o.category when 'critical' then 0 when 'authentication' then 1 else 2 end, o.next_attempt_at, o.created_at
     limit greatest(1, least(coalesce(p_limit, 25), 100)) for update skip locked
  loop
    if r.status = 'claimed' and r.attempts >= r.max_attempts then
      update public.comms_outbox set status = 'dead_letter', error_code = 'lease_expired', claim_token = null, lease_expires_at = null, payload = '{}'::jsonb, updated_at = now() where id = r.id;
      perform private.comms_audit(r.tenant_id, null, 'system', 'message.dead_letter', 'comms_outbox', r.id::text, jsonb_build_object('reason', 'lease_expired', 'channel', r.channel));
      continue;
    end if;
    v_pol := private.comms_delivery_policy(r.tenant_id, r.channel, r.category, r.recipient_kind, r.recipient_id, r.contact_point_id, r.emergency_id is not null, p_now);
    if not (v_pol->>'allow')::boolean then
      if v_pol->>'reason' = 'quiet_hours' then
        update public.comms_outbox set status = 'queued', claim_token = null, lease_expires_at = null, next_attempt_at = (v_pol->>'defer_until')::timestamptz, updated_at = now() where id = r.id;
      else
        update public.comms_outbox set status = 'suppressed', suppress_reason = v_pol->>'reason', claim_token = null, lease_expires_at = null, payload = '{}'::jsonb, updated_at = now() where id = r.id;
      end if;
      continue;
    end if;
    -- address: a verified contact point, else (critical only) the guardian's on-file number or email
    v_addr := null; v_user := null;
    if r.channel in ('email','sms','whatsapp') then
      if r.contact_point_id is not null then select * into v_contact from public.comms_contact_points where tenant_id = r.tenant_id and id = r.contact_point_id; v_addr := v_contact.value;
      elsif r.recipient_kind = 'guardian' then select case when r.channel = 'email' then g.email else g.phone end into v_addr from public.guardians g where g.tenant_id = r.tenant_id and g.id = r.recipient_id; end if;
      if v_addr is null then
        update public.comms_outbox set status = 'failed', error_code = 'no_address', claim_token = null, lease_expires_at = null, payload = '{}'::jsonb, updated_at = now() where id = r.id; continue;
      end if;
    else
      v_user := case when r.recipient_kind = 'user' then r.recipient_id else (select g.user_id from public.guardians g where g.tenant_id = r.tenant_id and g.id = r.recipient_id) end;
      if v_user is null then
        update public.comms_outbox set status = 'failed', error_code = 'no_user_account', claim_token = null, lease_expires_at = null, payload = '{}'::jsonb, updated_at = now() where id = r.id; continue;
      end if;
    end if;
    v_tpl := null;
    if r.template_key is not null then
      select * into v_tpl from public.comms_template_versions t where t.tenant_id = r.tenant_id and t.template_key = r.template_key and t.channel = r.channel and t.locale = r.locale and t.version = r.template_version;
      if v_tpl.id is null then select * into v_tpl from private.comms_system_tpl_row(r.tenant_id, r.template_key, r.channel, r.locale, r.template_version); end if;
    end if;
    v_tok := gen_random_uuid();
    update public.comms_outbox set status = 'claimed', attempts = attempts + 1, claim_token = v_tok, claimed_at = p_now, lease_expires_at = p_now + make_interval(secs => greatest(10, least(coalesce(p_lease_seconds, 120), 900))), updated_at = now() where id = r.id;
    v_out := v_out || jsonb_build_array(jsonb_build_object('id', r.id, 'tenant_id', r.tenant_id, 'claim_token', v_tok, 'channel', r.channel, 'category', r.category, 'attempt', r.attempts + 1,
      'recipient_kind', r.recipient_kind, 'recipient_id', r.recipient_id, 'address', v_addr, 'user_id', v_user, 'payload', r.payload, 'locale', r.locale, 'emergency_id', r.emergency_id,
      'emergency', (select jsonb_build_object('title', x.title, 'body', x.body, 'severity', x.severity) from public.comms_emergencies x where x.tenant_id = r.tenant_id and x.id = r.emergency_id),
      'template', case when v_tpl.id is null then null else jsonb_build_object('key', v_tpl.template_key, 'version', v_tpl.version, 'subject', v_tpl.subject, 'body', v_tpl.body, 'variable_keys', v_tpl.variable_keys) end));
  end loop;
  return v_out;
end $$;

-- Enqueue now finds the verified contact itself (see the comment inside).
create or replace function public.comms_outbox_enqueue_v1(p_tenant_id uuid, p_channel text, p_category text, p_recipient_kind text, p_recipient_id uuid, p_contact_point_id uuid,
  p_template_key text, p_locale text, p_payload jsonb, p_dedupe_key text, p_source_type text default null, p_source_event_id uuid default null, p_emergency_id uuid default null,
  p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_tpl public.comms_template_versions%rowtype; v_pol jsonb; v_status text := 'queued'; v_reason text; v_next timestamptz := p_now; v_limit integer;
  v_used integer; v_exempt boolean := p_category in ('critical','authentication') or p_emergency_id is not null; v_existing record; v_locale text := coalesce(p_locale, 'en');
begin
  if p_channel not in ('in_app','email','sms','whatsapp','push') or p_category not in ('critical','transactional','service','promotional','authentication')
     or p_recipient_kind not in ('user','guardian') or p_dedupe_key is null or char_length(p_dedupe_key) not between 1 and 200
     or (p_template_key is null and p_emergency_id is null) or jsonb_typeof(coalesce(p_payload, '{}'::jsonb)) <> 'object' then
    raise exception 'invalid message' using errcode = '22023';
  end if;
  if not exists (select 1 from public.tenants where id = p_tenant_id) then raise exception 'school not found' using errcode = 'P0404'; end if;
  if p_recipient_kind = 'guardian' and not exists (select 1 from public.guardians g where g.tenant_id = p_tenant_id and g.id = p_recipient_id) then raise exception 'recipient not found' using errcode = 'P0404'; end if;
  if p_recipient_kind = 'user' and not exists (select 1 from public.tenant_memberships m where m.tenant_id = p_tenant_id and m.user_id = p_recipient_id and m.status = 'active') then raise exception 'recipient not found' using errcode = 'P0404'; end if;
  if p_contact_point_id is not null and not exists (select 1 from public.comms_contact_points c where c.tenant_id = p_tenant_id and c.id = p_contact_point_id) then raise exception 'contact not found' using errcode = 'P0404'; end if;

  -- Concurrent duplicates of one key queue up here, so only the first one runs the policy and counts against the quota.
  perform pg_advisory_xact_lock(hashtextextended('comms-enq:' || p_tenant_id::text || ':' || p_dedupe_key, 18));
  select o.id, o.status into v_existing from public.comms_outbox o where o.tenant_id = p_tenant_id and o.dedupe_key = p_dedupe_key;
  if found then return jsonb_build_object('id', v_existing.id, 'status', v_existing.status, 'replayed', true); end if;

  -- A caller (an event, a campaign) knows who to tell, not which contact: use the recipient's verified contact for this channel, if there is one.
  -- With none, the delivery policy refuses the message, so nothing is ever sent to an unverified address.
  if p_contact_point_id is null and p_channel <> 'in_app' then
    select c.id into p_contact_point_id from public.comms_contact_points c
     where c.tenant_id = p_tenant_id and c.owner_kind = p_recipient_kind and c.owner_id = p_recipient_id and c.channel = p_channel and c.status = 'verified'
     order by c.verified_at desc nulls last, c.created_at desc limit 1;
  end if;
  if p_template_key is not null then
    select * into v_tpl from private.comms_tpl_resolve(p_tenant_id, p_template_key, p_channel, v_locale);
    if v_tpl.id is null then v_status := 'suppressed'; v_reason := 'template_missing'; end if;
  end if;
  if v_status = 'queued' then
    v_pol := private.comms_delivery_policy(p_tenant_id, p_channel, p_category, p_recipient_kind, p_recipient_id, p_contact_point_id, p_emergency_id is not null, p_now);
    if not (v_pol->>'allow')::boolean then
      if v_pol->>'reason' = 'quiet_hours' then v_next := (v_pol->>'defer_until')::timestamptz; else v_status := 'suppressed'; v_reason := v_pol->>'reason'; end if;
    end if;
  end if;
  if v_status = 'queued' then
    select coalesce((select q.daily_limit from public.comms_quotas q where q.tenant_id = p_tenant_id and q.channel = p_channel),
      case p_channel when 'sms' then 2000 when 'whatsapp' then 2000 when 'email' then 5000 when 'push' then 20000 else 100000 end) into v_limit;
    insert into public.comms_usage_daily as u (tenant_id, day, channel, used) values (p_tenant_id, (p_now at time zone 'Asia/Kolkata')::date, p_channel, 1)
    on conflict (tenant_id, day, channel) do update set used = u.used + 1 where v_exempt or u.used < v_limit returning used into v_used;
    if v_used is null then v_status := 'suppressed'; v_reason := 'quota_exceeded'; end if;
  end if;

  insert into public.comms_outbox (tenant_id, channel, category, recipient_kind, recipient_id, contact_point_id, template_key, template_version, locale, payload, dedupe_key, source_type, source_event_id,
    emergency_id, status, suppress_reason, next_attempt_at)
  values (p_tenant_id, p_channel, p_category, p_recipient_kind, p_recipient_id, p_contact_point_id, p_template_key, v_tpl.version, coalesce(v_tpl.locale, v_locale),
    case when v_status = 'suppressed' then '{}'::jsonb else coalesce(p_payload, '{}'::jsonb) end, p_dedupe_key, p_source_type, p_source_event_id, p_emergency_id, v_status, v_reason, v_next)
  on conflict (tenant_id, dedupe_key) do nothing returning id into v_id;
  if v_id is null then
    select o.id, o.status into v_existing from public.comms_outbox o where o.tenant_id = p_tenant_id and o.dedupe_key = p_dedupe_key;
    return jsonb_build_object('id', v_existing.id, 'status', v_existing.status, 'replayed', true);
  end if;
  return jsonb_build_object('id', v_id, 'status', v_status, 'reason', v_reason, 'replayed', false);
end $$;

-- The template catalogue for a school: its own versions and the defaults it falls back to.
create function public.comms_templates_catalog_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.fin_require_role(p_tenant_id, p_actor_id, array['super_admin','principal','admin_staff']);
  return jsonb_build_object(
    'versions', coalesce((select jsonb_agg(to_jsonb(v) - 'tenant_id' order by v.template_key, v.channel, v.version desc) from (select id, template_key, channel, locale, version, category, subject, body, variable_keys, status, created_by, approved_by, created_at, approved_at
        from public.comms_template_versions where tenant_id = p_tenant_id order by template_key, version desc limit 500) v), '[]'::jsonb),
    'defaults', coalesce((select jsonb_agg(to_jsonb(s) order by s.template_key, s.channel) from public.comms_system_templates s), '[]'::jsonb));
end $$;
revoke all on function public.comms_templates_catalog_v1(uuid, uuid) from public, anon, authenticated;
grant execute on function public.comms_templates_catalog_v1(uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Scheduled and bulk campaigns
-- ---------------------------------------------------------------------------
create table public.comms_campaigns (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references public.tenants(id) on delete cascade,
  name            text not null check (char_length(btrim(name)) between 1 and 120),
  template_key    text not null check (template_key ~ '^[a-z][a-z0-9_.]{1,63}$'),
  category        text not null check (category in ('transactional','service','promotional')),
  channels        text[] not null check (cardinality(channels) between 1 and 5 and channels <@ array['in_app','email','sms','whatsapp','push']),
  locale          text not null default 'en' check (locale ~ '^[a-z]{2}(-[A-Z]{2})?$'),
  variables       jsonb not null default '{}'::jsonb check (jsonb_typeof(variables) = 'object'),
  audience_type   text not null check (audience_type in ('all_guardians','class_guardians','all_staff','staff_role')),
  audience_filter jsonb not null default '{}'::jsonb check (jsonb_typeof(audience_filter) = 'object'),
  send_at         timestamptz not null,
  status          text not null default 'scheduled' check (status in ('scheduled','cancelled')),
  recipients      integer not null default 0 check (recipients >= 0),
  created_by      uuid not null,
  created_at      timestamptz not null default now(),
  cancelled_by    uuid,
  cancelled_at    timestamptz,
  constraint comms_campaigns_tenant_id_id unique (tenant_id, id)
);
create index comms_campaigns_tenant_idx on public.comms_campaigns (tenant_id, created_at desc);
alter table public.comms_campaigns enable row level security;
alter table public.comms_campaigns force row level security;
revoke all on public.comms_campaigns from public, anon, authenticated, service_role;
grant select, insert, update on public.comms_campaigns to service_role;
create policy comms_campaigns_staff_read on public.comms_campaigns for select to authenticated
  using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));
grant select on public.comms_campaigns to authenticated;

create function public.comms_campaign_create_v1(p_tenant_id uuid, p_actor_id uuid, p_name text, p_template_key text, p_category text, p_channels text[], p_locale text,
  p_variables jsonb, p_audience_type text, p_audience_filter jsonb, p_send_at timestamptz, p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text; v_id uuid := gen_random_uuid(); v_at timestamptz; v_n integer := 0; v_total integer := 0; r record; ch text; v_res jsonb; v_flt jsonb := coalesce(p_audience_filter, '{}'::jsonb);
begin
  v_role := private.fin_require_role(p_tenant_id, p_actor_id, array['super_admin','principal','admin_staff']);
  if p_category not in ('transactional','service','promotional') then raise exception 'a campaign cannot be critical; use an emergency broadcast' using errcode = '22023'; end if;
  if p_channels is null or cardinality(p_channels) not between 1 and 5 or not (p_channels <@ array['in_app','email','sms','whatsapp','push']) then raise exception 'invalid channels' using errcode = '22023'; end if;
  v_at := greatest(coalesce(p_send_at, p_now), p_now);
  if v_at > p_now + interval '90 days' then raise exception 'a campaign can be scheduled at most 90 days ahead' using errcode = '22023'; end if;
  if not exists (select 1 from public.comms_system_templates s where s.template_key = p_template_key and s.channel = any (p_channels))
     and not exists (select 1 from public.comms_template_versions t where t.tenant_id = p_tenant_id and t.template_key = p_template_key and t.status = 'approved' and t.channel = any (p_channels)) then
    raise exception 'no approved template for that key and channel' using errcode = '22023';
  end if;
  create temporary table if not exists pg_temp.comms_cmp_rcpt (kind text, id uuid) on commit drop;
  delete from pg_temp.comms_cmp_rcpt;
  if p_audience_type = 'all_guardians' then
    insert into pg_temp.comms_cmp_rcpt select distinct 'guardian', g.id from public.guardians g join public.student_guardians sg on sg.tenant_id = g.tenant_id and sg.guardian_id = g.id
      join public.students s on s.tenant_id = sg.tenant_id and s.id = sg.student_id and s.status = 'active' where g.tenant_id = p_tenant_id;
  elsif p_audience_type = 'class_guardians' then
    if coalesce(v_flt->>'class_label', '') = '' then raise exception 'class_label is required' using errcode = '22023'; end if;
    insert into pg_temp.comms_cmp_rcpt select distinct 'guardian', g.id from public.guardians g join public.student_guardians sg on sg.tenant_id = g.tenant_id and sg.guardian_id = g.id
      join public.students s on s.tenant_id = sg.tenant_id and s.id = sg.student_id and s.status = 'active'
     where g.tenant_id = p_tenant_id and s.class_label = v_flt->>'class_label' and (coalesce(v_flt->>'section', '') = '' or s.section = v_flt->>'section');
  elsif p_audience_type = 'all_staff' then
    insert into pg_temp.comms_cmp_rcpt select distinct 'user', m.user_id from public.tenant_memberships m where m.tenant_id = p_tenant_id and m.status = 'active' and m.role::text not in ('parent','student');
  elsif p_audience_type = 'staff_role' then
    if coalesce(v_flt->>'role', '') in ('', 'parent', 'student') then raise exception 'a staff role is required' using errcode = '22023'; end if;
    insert into pg_temp.comms_cmp_rcpt select distinct 'user', m.user_id from public.tenant_memberships m where m.tenant_id = p_tenant_id and m.status = 'active' and m.role::text = v_flt->>'role';
  else raise exception 'invalid audience' using errcode = '22023'; end if;
  select count(*) into v_n from pg_temp.comms_cmp_rcpt;
  if v_n = 0 then raise exception 'the audience has no recipients' using errcode = '22023'; end if;
  if v_n * cardinality(p_channels) > 10000 then raise exception 'too many messages for one campaign (limit 10000); narrow the audience' using errcode = '22023'; end if;
  insert into public.comms_campaigns (id, tenant_id, name, template_key, category, channels, locale, variables, audience_type, audience_filter, send_at, recipients, created_by)
  values (v_id, p_tenant_id, p_name, p_template_key, p_category, p_channels, coalesce(p_locale, 'en'), coalesce(p_variables, '{}'::jsonb), p_audience_type, v_flt, v_at, v_n, p_actor_id);
  for r in select * from pg_temp.comms_cmp_rcpt loop
    foreach ch in array p_channels loop
      v_res := public.comms_outbox_enqueue_v1(p_tenant_id, ch, p_category, r.kind, r.id, null, p_template_key, coalesce(p_locale, 'en'), coalesce(p_variables, '{}'::jsonb),
        'campaign:' || v_id::text || ':' || ch || ':' || r.id::text, 'campaign', null, null, v_at);
      v_total := v_total + 1;
    end loop;
  end loop;
  perform private.comms_audit(p_tenant_id, p_actor_id, v_role, 'campaign.created', 'comms_campaigns', v_id::text, jsonb_build_object('audience', p_audience_type, 'recipients', v_n, 'channels', p_channels, 'send_at', v_at, 'template', p_template_key));
  return jsonb_build_object('id', v_id, 'recipients', v_n, 'messages', v_total, 'send_at', v_at);
end $$;
revoke all on function public.comms_campaign_create_v1(uuid, uuid, text, text, text, text[], text, jsonb, text, jsonb, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.comms_campaign_create_v1(uuid, uuid, text, text, text, text[], text, jsonb, text, jsonb, timestamptz, timestamptz) to service_role;

create function public.comms_campaign_cancel_v1(p_tenant_id uuid, p_actor_id uuid, p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text; c public.comms_campaigns%rowtype; v_n integer;
begin
  v_role := private.fin_require_role(p_tenant_id, p_actor_id, array['super_admin','principal','admin_staff']);
  select * into c from public.comms_campaigns where tenant_id = p_tenant_id and id = p_id for update;
  if not found then raise exception 'campaign not found' using errcode = 'P0404'; end if;
  if c.status = 'cancelled' then return jsonb_build_object('id', p_id, 'status', 'cancelled', 'replayed', true); end if;
  update public.comms_campaigns set status = 'cancelled', cancelled_by = p_actor_id, cancelled_at = now() where id = p_id;
  update public.comms_outbox set status = 'cancelled', claim_token = null, lease_expires_at = null, payload = '{}'::jsonb, updated_at = now()
   where tenant_id = p_tenant_id and status = 'queued' and source_type = 'campaign' and dedupe_key like 'campaign:' || p_id::text || ':%';
  get diagnostics v_n = row_count;
  perform private.comms_audit(p_tenant_id, p_actor_id, v_role, 'campaign.cancelled', 'comms_campaigns', p_id::text, jsonb_build_object('unsent_cancelled', v_n));
  return jsonb_build_object('id', p_id, 'status', 'cancelled', 'unsent_cancelled', v_n, 'replayed', false);
end $$;
revoke all on function public.comms_campaign_cancel_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.comms_campaign_cancel_v1(uuid, uuid, uuid) to service_role;

create function public.comms_campaigns_list_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.fin_require_role(p_tenant_id, p_actor_id, array['super_admin','principal','admin_staff']);
  return coalesce((select jsonb_agg(x order by (x->>'created_at') desc) from (
    select to_jsonb(c) - 'tenant_id' || jsonb_build_object('progress', coalesce((select jsonb_object_agg(s.status, s.n) from (
        select o.status, count(*) n from public.comms_outbox o where o.tenant_id = c.tenant_id and o.source_type = 'campaign' and o.dedupe_key like 'campaign:' || c.id::text || ':%' group by o.status) s), '{}'::jsonb)) as x
      from public.comms_campaigns c where c.tenant_id = p_tenant_id order by c.created_at desc limit 100) q), '[]'::jsonb);
end $$;
revoke all on function public.comms_campaigns_list_v1(uuid, uuid) from public, anon, authenticated;
grant execute on function public.comms_campaigns_list_v1(uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Library (Module 16) reservations: who should hear about it. Reads Module 16's own table; M16 is not changed.
-- ---------------------------------------------------------------------------
create function public.comms_library_reservation_audience_v1(p_tenant_id uuid, p_reservation_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r public.library_reservations%rowtype; v_title text; v_rcp jsonb := '[]'::jsonb;
begin
  select * into r from public.library_reservations where tenant_id = p_tenant_id and id = p_reservation_id;
  if not found then return jsonb_build_object('found', false, 'recipients', '[]'::jsonb); end if;
  select b.title into v_title from public.library_books b where b.tenant_id = p_tenant_id and b.id = r.book_id;
  if r.borrower_type = 'student' then
    select coalesce(jsonb_agg(jsonb_build_object('kind', 'guardian', 'id', g.id)), '[]'::jsonb) into v_rcp
      from public.student_guardians sg join public.guardians g on g.tenant_id = sg.tenant_id and g.id = sg.guardian_id where sg.tenant_id = p_tenant_id and sg.student_id = r.student_id;
    if exists (select 1 from public.students s where s.tenant_id = p_tenant_id and s.id = r.student_id and s.user_id is not null) then
      v_rcp := v_rcp || (select jsonb_build_array(jsonb_build_object('kind', 'user', 'id', s.user_id)) from public.students s where s.tenant_id = p_tenant_id and s.id = r.student_id);
    end if;
  else
    select coalesce(jsonb_agg(jsonb_build_object('kind', 'user', 'id', sp.user_id)), '[]'::jsonb) into v_rcp from public.staff_profiles sp where sp.tenant_id = p_tenant_id and sp.id = r.staff_id and sp.user_id is not null;
  end if;
  return jsonb_build_object('found', true, 'status', r.status, 'book_title', coalesce(v_title, 'Your book'), 'recipients', v_rcp);
end $$;
revoke all on function public.comms_library_reservation_audience_v1(uuid, uuid) from public, anon, authenticated;
grant execute on function public.comms_library_reservation_audience_v1(uuid, uuid) to service_role;
