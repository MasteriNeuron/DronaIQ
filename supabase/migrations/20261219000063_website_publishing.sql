-- DronaIQ 063 / Module 1 (Website & Digital Presence): publishing workflow, revisions, redirects and durable enquiry receipts.
-- Additive only. Existing tables (site_pages, site_blocks) stay the read path for the public renderer; a published revision is
-- projected into them inside one transaction, so a visitor sees either the previous or the new complete page.
-- Recovery: every object here is new; `drop` the objects listed at the end of this file to undo. No existing row is changed
-- except the optional backfill-free triggers, which only act for tenants whose workflow_enforced flag is set.

-- ---------------------------------------------------------------------------------------------------------------------
-- Settings (one row per tenant, created on first use)
-- ---------------------------------------------------------------------------------------------------------------------
create table public.site_publication_settings (
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  workflow_enforced boolean not null default false,          -- true: direct block writes are refused, all edits go through revisions
  default_locale   text not null default 'en',
  approval_block_types text[] not null default array['cbse_disclosure']::text[],
  approval_slugs   text[] not null default array['fees','circulars','disclosures']::text[],
  updated_at       timestamptz not null default now(),
  primary key (tenant_id),
  constraint site_pub_settings_locale check (default_locale ~ '^[a-z]{2}(-[A-Z]{2})?$')
);

create type public.site_revision_state as enum
  ('draft','submitted','in_review','changes_requested','rejected','approved','scheduled','published','superseded','unpublished','archived');

create table public.site_page_revisions (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants(id) on delete cascade,
  page_id       uuid not null,
  locale        text not null default 'en',
  revision_no   integer not null,
  state         public.site_revision_state not null default 'draft',
  title         text not null,
  seo           jsonb not null default '{}'::jsonb,
  blocks        jsonb not null default '[]'::jsonb,
  schema_version smallint not null default 1,
  base_revision_id uuid,
  created_by    uuid not null,
  created_at    timestamptz not null default now(),
  submitted_by  uuid, submitted_at timestamptz,
  assigned_reviewer uuid,
  reviewed_by   uuid, reviewed_at timestamptz, review_note text, self_approved boolean not null default false,
  scheduled_by  uuid,
  scheduled_publish_at timestamptz, scheduled_unpublish_at timestamptz,
  published_by  uuid, published_at timestamptz, emergency boolean not null default false,
  correlation_id uuid not null default gen_random_uuid(),
  updated_at    timestamptz not null default now(),
  constraint site_rev_page_fk foreign key (tenant_id, page_id) references public.site_pages (tenant_id, id) on delete cascade,
  constraint site_rev_tenant_id_unique unique (tenant_id, id),
  constraint site_rev_no_unique unique (page_id, locale, revision_no),
  constraint site_rev_locale check (locale ~ '^[a-z]{2}(-[A-Z]{2})?$'),
  constraint site_rev_seo_object check (jsonb_typeof(seo) = 'object'),
  constraint site_rev_blocks_array check (jsonb_typeof(blocks) = 'array'),
  constraint site_rev_size check (pg_column_size(blocks) <= 400000),
  constraint site_rev_schedule_order check (scheduled_unpublish_at is null or scheduled_publish_at is null or scheduled_unpublish_at > scheduled_publish_at),
  constraint site_rev_scheduled_needs_time check (state <> 'scheduled' or scheduled_publish_at is not null),
  constraint site_rev_published_needs_stamp check (state not in ('published') or (published_at is not null and published_by is not null))
);
create unique index site_rev_one_published on public.site_page_revisions (page_id, locale) where state = 'published';
create index site_rev_page_idx on public.site_page_revisions (tenant_id, page_id, locale, revision_no desc);
create index site_rev_due_idx on public.site_page_revisions (scheduled_publish_at) where state = 'scheduled';
create index site_rev_expiry_idx on public.site_page_revisions (scheduled_unpublish_at) where state = 'published' and scheduled_unpublish_at is not null;

-- A published revision is immutable: only its lifecycle columns may change afterwards.
create function private.site_rev_immutable() returns trigger language plpgsql set search_path = '' as $$
begin
  if old.state in ('published','superseded','unpublished') and (
       new.title is distinct from old.title or new.seo is distinct from old.seo or new.blocks is distinct from old.blocks
    or new.locale is distinct from old.locale or new.page_id is distinct from old.page_id or new.revision_no is distinct from old.revision_no
    or new.tenant_id is distinct from old.tenant_id) then
    raise exception 'published revisions are immutable' using errcode = '55000';
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger site_rev_immutable before update on public.site_page_revisions for each row execute function private.site_rev_immutable();
create function private.site_rev_no_delete() returns trigger language plpgsql set search_path = '' as $$
begin
  if old.state in ('published','superseded','unpublished') then raise exception 'published revisions cannot be deleted' using errcode = '55000'; end if;
  return old;
end $$;
create trigger site_rev_no_delete before delete on public.site_page_revisions for each row execute function private.site_rev_no_delete();

create table public.site_publication_history (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  page_id uuid not null,
  revision_id uuid,
  action text not null,
  from_state public.site_revision_state, to_state public.site_revision_state,
  actor uuid, actor_role text,
  reason text,
  correlation_id uuid,
  created_at timestamptz not null default now()
);
create index site_pub_hist_idx on public.site_publication_history (tenant_id, page_id, created_at desc);
create trigger site_pub_hist_append_only before update or delete on public.site_publication_history for each row execute function private.append_only();

create table public.site_redirects (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  from_path text not null, to_path text not null,
  status_code smallint not null default 301,
  active boolean not null default true,
  reason text, created_by uuid, created_at timestamptz not null default now(),
  constraint site_redirect_from check (from_path ~ '^/[a-z0-9/_-]*$' and length(from_path) <= 200),
  constraint site_redirect_to check ((to_path ~ '^/[a-z0-9/_-]*$' or to_path ~ '^https://[A-Za-z0-9.-]+(/[A-Za-z0-9/_.-]*)?$') and length(to_path) <= 300),
  constraint site_redirect_status check (status_code in (301, 302, 307, 308)),
  constraint site_redirect_not_self check (from_path <> to_path),
  constraint site_redirect_unique unique (tenant_id, from_path)
);

create function private.site_redirect_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.active then
    if exists (select 1 from public.site_redirects r where r.tenant_id = new.tenant_id and r.active and r.from_path = new.to_path and r.id <> new.id)
      then raise exception 'redirect chain: % is itself redirected', new.to_path using errcode = '23514'; end if;
    if exists (select 1 from public.site_redirects r where r.tenant_id = new.tenant_id and r.active and r.to_path = new.from_path and r.id <> new.id)
      then raise exception 'redirect chain: something already redirects to %', new.from_path using errcode = '23514'; end if;
    if exists (select 1 from public.site_pages p where p.tenant_id = new.tenant_id and p.status = 'published' and '/' || p.slug = new.from_path and p.slug <> '')
      then raise exception 'a published page already uses %', new.from_path using errcode = '23514'; end if;
  end if;
  return new;
end $$;
create trigger site_redirect_guard before insert or update on public.site_redirects for each row execute function private.site_redirect_guard();

-- Durable enquiry receipt: the visitor is told "received" only after this row (and its outbox event) are committed together.
create table public.site_form_submissions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  form_key text not null default 'admission_enquiry', form_version smallint not null default 1,
  idempotency_key text not null,
  status text not null default 'queued',
  attempts integer not null default 0, last_error text,
  page_slug text, utm jsonb not null default '{}'::jsonb, referrer_host text,
  consent boolean not null default false, consent_text_version text,
  payload_hash text not null,
  ip_hash text,
  correlation_id uuid not null default gen_random_uuid(),
  event_id uuid,
  lead_id uuid,
  created_at timestamptz not null default now(), delivered_at timestamptz,
  constraint site_sub_status check (status in ('queued','delivered','failed','rejected')),
  constraint site_sub_utm_object check (jsonb_typeof(utm) = 'object' and pg_column_size(utm) <= 2000),
  constraint site_sub_idem_unique unique (tenant_id, idempotency_key)
);
create index site_sub_status_idx on public.site_form_submissions (tenant_id, status, created_at desc);

-- ---------------------------------------------------------------------------------------------------------------------
-- RLS: nothing here is readable by anon; editors read through RLS, every write goes through a function below.
-- ---------------------------------------------------------------------------------------------------------------------
alter table public.site_publication_settings enable row level security;
alter table public.site_publication_settings force  row level security;
revoke all on public.site_publication_settings from public, anon, authenticated;
grant select on public.site_publication_settings to authenticated;
grant select, insert, update, delete on public.site_publication_settings to service_role;
create policy site_publication_settings_select_editors on public.site_publication_settings for select to authenticated using (private.is_site_editor(tenant_id));
alter table public.site_page_revisions enable row level security;
alter table public.site_page_revisions force  row level security;
revoke all on public.site_page_revisions from public, anon, authenticated;
grant select on public.site_page_revisions to authenticated;
grant select, insert, update, delete on public.site_page_revisions to service_role;
create policy site_page_revisions_select_editors on public.site_page_revisions for select to authenticated using (private.is_site_editor(tenant_id));
alter table public.site_publication_history enable row level security;
alter table public.site_publication_history force  row level security;
revoke all on public.site_publication_history from public, anon, authenticated;
grant select on public.site_publication_history to authenticated;
grant select, insert, update, delete on public.site_publication_history to service_role;
create policy site_publication_history_select_editors on public.site_publication_history for select to authenticated using (private.is_site_editor(tenant_id));
alter table public.site_redirects enable row level security;
alter table public.site_redirects force  row level security;
revoke all on public.site_redirects from public, anon, authenticated;
grant select on public.site_redirects to authenticated;
grant select, insert, update, delete on public.site_redirects to service_role;
create policy site_redirects_select_editors on public.site_redirects for select to authenticated using (private.is_site_editor(tenant_id));
alter table public.site_form_submissions enable row level security;
alter table public.site_form_submissions force  row level security;
revoke all on public.site_form_submissions from public, anon, authenticated;
grant select on public.site_form_submissions to authenticated;
grant select, insert, update, delete on public.site_form_submissions to service_role;
create policy site_form_submissions_select_editors on public.site_form_submissions for select to authenticated using (private.is_site_editor(tenant_id));

-- ---------------------------------------------------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------------------------------------------------
create function private.site_role(p_tenant uuid, p_actor uuid) returns text language sql stable security definer set search_path = '' as $$
  select m.role::text from public.tenant_memberships m where m.tenant_id = p_tenant and m.user_id = p_actor and m.status = 'active'
$$;
create function private.site_can_approve(p_tenant uuid, p_actor uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.site_role(p_tenant, p_actor) in ('principal','super_admin'), false)
$$;
create function private.site_settings(p_tenant uuid) returns public.site_publication_settings language sql security definer set search_path = '' as $$
  with ins as (insert into public.site_publication_settings (tenant_id) values (p_tenant) on conflict (tenant_id) do nothing returning *)
  select * from ins union all select s.* from public.site_publication_settings s where s.tenant_id = p_tenant limit 1
$$;

-- Server-side content validation: known block types, bounded size, no executable or unsafe markup anywhere in the payload.
create function private.site_blocks_error(p_blocks jsonb) returns text language plpgsql stable set search_path = '' as $$
declare b jsonb; s text;
begin
  if p_blocks is null or jsonb_typeof(p_blocks) <> 'array' then return 'blocks must be a list'; end if;
  if jsonb_array_length(p_blocks) > 60 then return 'too many blocks'; end if;
  for b in select * from jsonb_array_elements(p_blocks) loop
    if jsonb_typeof(b) <> 'object' then return 'each block must be an object'; end if;
    if coalesce(b ->> 'block_type', '') not in ('header','hero','principal_desk','academics','notice_board','cbse_disclosure','admissions','faculty','gallery','footer')
      then return 'unknown block type'; end if;
    if jsonb_typeof(b -> 'content') is distinct from 'object' then return 'block content must be an object'; end if;
    if pg_column_size(b) > 200000 then return 'block too large'; end if;
  end loop;
  for s in select v #>> '{}' from jsonb_path_query(p_blocks, 'strict $.**') as v where jsonb_typeof(v) = 'string' loop
    if s ~* '(<\s*(script|iframe|object|embed|style)\y|javascript\s*:|data\s*:\s*text/html|\yon[a-z]{3,20}\s*=)' then return 'unsafe content rejected'; end if;
  end loop;
  return null;
end $$;

create function private.site_rev_needs_approval(p_tenant uuid, p_rev public.site_page_revisions) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare st public.site_publication_settings; slug text;
begin
  st := private.site_settings(p_tenant);
  if not st.workflow_enforced then return false; end if;
  select p.slug into slug from public.site_pages p where p.id = p_rev.page_id;
  return slug = any (st.approval_slugs)
      or exists (select 1 from jsonb_array_elements(p_rev.blocks) b where b ->> 'block_type' = any (st.approval_block_types));
end $$;

create function private.site_hist(p_rev public.site_page_revisions, p_action text, p_from public.site_revision_state, p_actor uuid, p_reason text) returns void
language sql security definer set search_path = '' as $$
  insert into public.site_publication_history (tenant_id, page_id, revision_id, action, from_state, to_state, actor, actor_role, reason, correlation_id)
  values (p_rev.tenant_id, p_rev.page_id, p_rev.id, p_action, p_from, p_rev.state, p_actor, private.site_role(p_rev.tenant_id, p_actor), p_reason, p_rev.correlation_id)
$$;

-- Direct writers (older RPCs, HQ editor) are refused for tenants that opted into the workflow.
create function private.site_direct_write_guard() returns trigger language plpgsql set search_path = '' as $$
declare t uuid := coalesce(new.tenant_id, old.tenant_id);
begin
  if current_setting('app.site_workflow', true) = 'on' then return coalesce(new, old); end if;
  if exists (select 1 from public.site_publication_settings s where s.tenant_id = t and s.workflow_enforced)
    then raise exception 'this school publishes through reviewed revisions' using errcode = '42501'; end if;
  return coalesce(new, old);
end $$;
create trigger site_blocks_workflow_guard before insert or update or delete on public.site_blocks for each row execute function private.site_direct_write_guard();

-- ---------------------------------------------------------------------------------------------------------------------
-- Workflow functions (service_role only; the server passes the verified user id, every function checks it again)
-- ---------------------------------------------------------------------------------------------------------------------
create function public.site_set_workflow(p_actor uuid, p_tenant uuid, p_enforced boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.site_can_approve(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  perform private.site_settings(p_tenant);
  update public.site_publication_settings set workflow_enforced = p_enforced, updated_at = now() where tenant_id = p_tenant;
  perform private.audit(p_tenant, 'site.workflow_enforced', 'site_settings', p_tenant::text, jsonb_build_object('enforced', p_enforced), p_actor, private.site_role(p_tenant, p_actor));
end $$;

create function public.site_revision_create(p_actor uuid, p_tenant uuid, p_page uuid, p_locale text, p_title text, p_seo jsonb, p_blocks jsonb, p_base uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_latest public.site_page_revisions; v_no integer; v_err text; v_id uuid; r public.site_page_revisions;
begin
  if not private.can_edit_school_site(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  if not exists (select 1 from public.site_pages where id = p_page and tenant_id = p_tenant) then raise exception 'page not found' using errcode = 'P0404'; end if;
  if p_title is null or length(btrim(p_title)) = 0 or length(p_title) > 200 then raise exception 'title required' using errcode = '22023'; end if;
  v_err := private.site_blocks_error(p_blocks);
  if v_err is not null then raise exception '%', v_err using errcode = '22023'; end if;
  perform 1 from public.site_pages where id = p_page for update;           -- serialises concurrent creators for this page
  select * into v_latest from public.site_page_revisions where page_id = p_page and locale = coalesce(p_locale, 'en') order by revision_no desc limit 1;
  if p_base is not null and (v_latest.id is distinct from p_base) then raise exception 'stale revision: a newer one exists' using errcode = 'P0409'; end if;
  v_no := coalesce(v_latest.revision_no, 0) + 1;
  insert into public.site_page_revisions (tenant_id, page_id, locale, revision_no, title, seo, blocks, base_revision_id, created_by)
  values (p_tenant, p_page, coalesce(p_locale, 'en'), v_no, btrim(p_title), coalesce(p_seo, '{}'::jsonb), p_blocks, v_latest.id, p_actor) returning * into r;
  perform private.site_hist(r, 'create', null, p_actor, null);
  return r.id;
end $$;

-- Snapshots the page as it is live today into a draft, so existing content can enter the workflow without being retyped.
create function public.site_revision_from_live(p_actor uuid, p_tenant uuid, p_page uuid, p_locale text default 'en') returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_title text; v_seo jsonb; v_blocks jsonb;
begin
  if not private.can_edit_school_site(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  select title, seo into v_title, v_seo from public.site_pages where id = p_page and tenant_id = p_tenant;
  if v_title is null then raise exception 'page not found' using errcode = 'P0404'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('block_type', block_type, 'variant', variant, 'position', position, 'enabled', enabled, 'content', content) order by position), '[]'::jsonb)
    into v_blocks from public.site_blocks where tenant_id = p_tenant and page_id = p_page;
  return public.site_revision_create(p_actor, p_tenant, p_page, p_locale, v_title, v_seo, v_blocks, null);
end $$;

create function public.site_revision_submit(p_actor uuid, p_tenant uuid, p_rev uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.site_page_revisions; old public.site_revision_state;
begin
  if not private.can_edit_school_site(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into r from public.site_page_revisions where id = p_rev and tenant_id = p_tenant for update;
  if r.id is null then raise exception 'revision not found' using errcode = 'P0404'; end if;
  if r.state not in ('draft','changes_requested') then raise exception 'cannot submit from state %', r.state using errcode = '55000'; end if;
  old := r.state;
  update public.site_page_revisions set state = 'submitted', submitted_by = p_actor, submitted_at = now(), review_note = null where id = r.id returning * into r;
  perform private.site_hist(r, 'submit', old, p_actor, null);
  perform public.emit_domain_event(p_tenant, 'website.page.submitted', jsonb_build_object('revision_id', r.id, 'page_id', r.page_id, 'correlation_id', r.correlation_id), 'website.page.submitted:' || r.id);
end $$;

create function public.site_revision_claim(p_actor uuid, p_tenant uuid, p_rev uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.site_page_revisions;
begin
  if not private.site_can_approve(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into r from public.site_page_revisions where id = p_rev and tenant_id = p_tenant for update;
  if r.id is null then raise exception 'revision not found' using errcode = 'P0404'; end if;
  if r.state <> 'submitted' then raise exception 'cannot review from state %', r.state using errcode = '55000'; end if;
  update public.site_page_revisions set state = 'in_review', assigned_reviewer = p_actor where id = r.id returning * into r;
  perform private.site_hist(r, 'claim', 'submitted', p_actor, null);
end $$;

create function public.site_revision_decide(p_actor uuid, p_tenant uuid, p_rev uuid, p_decision text, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.site_page_revisions; v_new public.site_revision_state; v_old public.site_revision_state; v_sole boolean;
begin
  if not private.site_can_approve(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_decision not in ('approve','reject','changes') then raise exception 'unknown decision' using errcode = '22023'; end if;
  if p_decision <> 'approve' and (p_note is null or length(btrim(p_note)) < 3) then raise exception 'a reason is required' using errcode = '22023'; end if;
  select * into r from public.site_page_revisions where id = p_rev and tenant_id = p_tenant for update;
  if r.id is null then raise exception 'revision not found' using errcode = 'P0404'; end if;
  if r.state not in ('submitted','in_review') then raise exception 'cannot decide from state %', r.state using errcode = '55000'; end if;
  v_old := r.state;
  v_sole := false;
  if p_decision = 'approve' and r.submitted_by = p_actor then
    -- separation of duties, with the same sole-approver exception the refund workflow uses
    select count(*) = 1 into v_sole from public.tenant_memberships m where m.tenant_id = p_tenant and m.status = 'active' and m.role::text in ('principal','super_admin');
    if not v_sole then raise exception 'the submitter cannot approve their own revision' using errcode = '42501'; end if;
  end if;
  v_new := case p_decision when 'approve' then 'approved' when 'reject' then 'rejected' else 'changes_requested' end;
  update public.site_page_revisions set state = v_new, reviewed_by = p_actor, reviewed_at = now(), review_note = p_note, self_approved = v_sole where id = r.id returning * into r;
  perform private.site_hist(r, p_decision, v_old, p_actor, p_note);
  if p_decision = 'approve' then
    perform public.emit_domain_event(p_tenant, 'website.page.approved', jsonb_build_object('revision_id', r.id, 'page_id', r.page_id, 'correlation_id', r.correlation_id), 'website.page.approved:' || r.id);
  end if;
end $$;

-- Core publish: shared by immediate publish, rollback and the scheduler. Caller has already checked permissions.
create function private.site_publish_core(p_rev_id uuid, p_actor uuid, p_emergency boolean, p_reason text, p_action text) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.site_page_revisions; v_old public.site_revision_state; st public.site_publication_settings; prev public.site_page_revisions; b jsonb; n integer := 0;
begin
  select * into r from public.site_page_revisions where id = p_rev_id for update;
  perform 1 from public.site_pages where id = r.page_id for update;      -- one publisher at a time per page
  select * into prev from public.site_page_revisions where page_id = r.page_id and locale = r.locale and state = 'published' and id <> r.id for update;
  v_old := r.state;
  if prev.id is not null then
    update public.site_page_revisions set state = 'superseded' where id = prev.id;
  end if;
  update public.site_page_revisions set state = 'published', published_by = p_actor, published_at = now(), emergency = p_emergency,
         scheduled_publish_at = coalesce(scheduled_publish_at, null) where id = r.id returning * into r;
  st := private.site_settings(r.tenant_id);
  if r.locale = st.default_locale then
    perform set_config('app.site_workflow', 'on', true);
    update public.site_pages set title = r.title, seo = r.seo, status = 'published', updated_at = now() where id = r.page_id;
    delete from public.site_blocks where tenant_id = r.tenant_id and page_id = r.page_id;
    for b in select * from jsonb_array_elements(r.blocks) loop
      insert into public.site_blocks (tenant_id, page_id, block_type, variant, position, enabled, content)
      values (r.tenant_id, r.page_id, b ->> 'block_type', b ->> 'variant', coalesce((b ->> 'position')::integer, n), coalesce((b ->> 'enabled')::boolean, true), b -> 'content');
      n := n + 1;
    end loop;
    perform set_config('app.site_workflow', 'off', true);
  end if;
  perform private.site_hist(r, p_action, v_old, p_actor, p_reason);
  perform private.audit(r.tenant_id, 'site.' || p_action, 'site_page', r.page_id::text, jsonb_build_object('revision_id', r.id, 'emergency', p_emergency), p_actor, private.site_role(r.tenant_id, p_actor));
  perform public.emit_domain_event(r.tenant_id, 'website.page.published', jsonb_build_object('revision_id', r.id, 'page_id', r.page_id, 'locale', r.locale, 'slug', (select slug from public.site_pages where id = r.page_id), 'correlation_id', r.correlation_id), 'website.page.published:' || r.id);
end $$;

create function public.site_revision_publish(p_actor uuid, p_tenant uuid, p_rev uuid, p_emergency boolean default false, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.site_page_revisions; v_err text;
begin
  select * into r from public.site_page_revisions where id = p_rev and tenant_id = p_tenant for update;
  if r.id is null then raise exception 'revision not found' using errcode = 'P0404'; end if;
  if p_emergency then
    if not private.site_can_approve(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
    if p_reason is null or length(btrim(p_reason)) < 10 then raise exception 'an emergency reason of at least 10 characters is required' using errcode = '22023'; end if;
  elsif not private.can_edit_school_site(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501';
  end if;
  if r.state in ('published','superseded','unpublished','archived','rejected') then raise exception 'cannot publish from state %', r.state using errcode = '55000'; end if;
  if not p_emergency then
    if private.site_rev_needs_approval(p_tenant, r) then
      if r.state <> 'approved' then raise exception 'this page needs approval before publication' using errcode = '42501'; end if;
    elsif r.state not in ('draft','approved','scheduled','submitted','in_review','changes_requested') then raise exception 'cannot publish from state %', r.state using errcode = '55000';
    end if;
  end if;
  v_err := private.site_blocks_error(r.blocks);
  if v_err is not null then raise exception '%', v_err using errcode = '22023'; end if;
  perform private.site_publish_core(r.id, p_actor, p_emergency, p_reason, case when p_emergency then 'emergency_publish' else 'publish' end);
end $$;

create function public.site_revision_schedule(p_actor uuid, p_tenant uuid, p_rev uuid, p_publish_at timestamptz, p_unpublish_at timestamptz default null) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.site_page_revisions; v_old public.site_revision_state;
begin
  if not private.can_edit_school_site(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into r from public.site_page_revisions where id = p_rev and tenant_id = p_tenant for update;
  if r.id is null then raise exception 'revision not found' using errcode = 'P0404'; end if;
  if p_publish_at is null or p_publish_at <= now() then raise exception 'publish time must be in the future' using errcode = '22023'; end if;
  if p_unpublish_at is not null and p_unpublish_at <= p_publish_at then raise exception 'unpublish time must follow publish time' using errcode = '22023'; end if;
  if private.site_rev_needs_approval(p_tenant, r) then
    if r.state <> 'approved' then raise exception 'this page needs approval before scheduling' using errcode = '42501'; end if;
  elsif r.state not in ('draft','approved') then raise exception 'cannot schedule from state %', r.state using errcode = '55000';
  end if;
  v_old := r.state;
  update public.site_page_revisions set state = 'scheduled', scheduled_by = p_actor, scheduled_publish_at = p_publish_at, scheduled_unpublish_at = p_unpublish_at where id = r.id returning * into r;
  perform private.site_hist(r, 'schedule', v_old, p_actor, null);
end $$;

create function public.site_revision_cancel_schedule(p_actor uuid, p_tenant uuid, p_rev uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.site_page_revisions;
begin
  if not private.can_edit_school_site(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into r from public.site_page_revisions where id = p_rev and tenant_id = p_tenant for update;
  if r.id is null or r.state <> 'scheduled' then raise exception 'no schedule to cancel' using errcode = '55000'; end if;
  update public.site_page_revisions set state = 'approved', scheduled_publish_at = null, scheduled_unpublish_at = null where id = r.id returning * into r;
  perform private.site_hist(r, 'cancel_schedule', 'scheduled', p_actor, null);
end $$;

create function private.site_unpublish_core(p_rev_id uuid, p_actor uuid, p_reason text, p_action text) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.site_page_revisions; st public.site_publication_settings;
begin
  select * into r from public.site_page_revisions where id = p_rev_id for update;
  if r.state <> 'published' then return; end if;                         -- idempotent: a second run finds nothing to do
  update public.site_page_revisions set state = 'unpublished' where id = r.id returning * into r;
  st := private.site_settings(r.tenant_id);
  if r.locale = st.default_locale then
    perform set_config('app.site_workflow', 'on', true);
    update public.site_pages set status = 'draft', updated_at = now() where id = r.page_id;
    perform set_config('app.site_workflow', 'off', true);
  end if;
  perform private.site_hist(r, p_action, 'published', p_actor, p_reason);
  perform private.audit(r.tenant_id, 'site.' || p_action, 'site_page', r.page_id::text, jsonb_build_object('revision_id', r.id), p_actor, private.site_role(r.tenant_id, p_actor));
  perform public.emit_domain_event(r.tenant_id, case when p_action = 'expire' then 'website.page.expired' else 'website.page.unpublished' end,
    jsonb_build_object('revision_id', r.id, 'page_id', r.page_id, 'locale', r.locale, 'slug', (select slug from public.site_pages where id = r.page_id), 'correlation_id', r.correlation_id),
    'website.page.unpublished:' || r.id);
end $$;

create function public.site_page_unpublish(p_actor uuid, p_tenant uuid, p_page uuid, p_locale text default 'en', p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not private.can_edit_school_site(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  select id into v_id from public.site_page_revisions where tenant_id = p_tenant and page_id = p_page and locale = p_locale and state = 'published';
  if v_id is null then raise exception 'page is not published' using errcode = '55000'; end if;
  perform private.site_unpublish_core(v_id, p_actor, p_reason, 'unpublish');
end $$;

-- Rollback never edits history: it copies an earlier published revision into a new one and publishes that.
create function public.site_page_rollback(p_actor uuid, p_tenant uuid, p_page uuid, p_locale text, p_to_revision uuid, p_reason text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare src public.site_page_revisions; v_new uuid;
begin
  if not private.site_can_approve(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_reason is null or length(btrim(p_reason)) < 5 then raise exception 'a reason is required' using errcode = '22023'; end if;
  select * into src from public.site_page_revisions where id = p_to_revision and tenant_id = p_tenant and page_id = p_page and locale = p_locale and published_at is not null;
  if src.id is null then raise exception 'only a previously published revision can be restored' using errcode = '55000'; end if;
  v_new := public.site_revision_create(p_actor, p_tenant, p_page, p_locale, src.title, src.seo, src.blocks, null);
  perform private.site_publish_core(v_new, p_actor, false, p_reason, 'rollback');
  return v_new;
end $$;

-- Scheduler entry point (called by cron; safe to run any number of times, concurrently or after a restart).
create function public.site_run_scheduled(p_limit integer default 50) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; pub integer := 0; exp integer := 0;
begin
  for r in select id, scheduled_by from public.site_page_revisions where state = 'scheduled' and scheduled_publish_at <= now()
           order by scheduled_publish_at limit greatest(1, least(p_limit, 200)) for update skip locked loop
    perform private.site_publish_core(r.id, r.scheduled_by, false, 'scheduled publication', 'scheduled_publish');
    pub := pub + 1;
  end loop;
  for r in select id from public.site_page_revisions where state = 'published' and scheduled_unpublish_at <= now()
           order by scheduled_unpublish_at limit greatest(1, least(p_limit, 200)) for update skip locked loop
    perform private.site_unpublish_core(r.id, null, 'scheduled expiry', 'expire');
    exp := exp + 1;
  end loop;
  return jsonb_build_object('published', pub, 'expired', exp);
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Public read contracts (service_role only; the server resolves the school from the Host header, never from client input)
-- ---------------------------------------------------------------------------------------------------------------------
create function public.site_public_page(p_tenant uuid, p_slug text, p_locale text default 'en') returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('title', v.title, 'seo', v.seo, 'blocks', v.blocks, 'locale', v.locale, 'revision_no', v.revision_no, 'published_at', v.published_at)
    from public.site_page_revisions v join public.site_pages p on p.id = v.page_id
   where v.tenant_id = p_tenant and p.slug = p_slug and v.locale = p_locale and v.state = 'published'
$$;
create function public.site_public_redirect(p_tenant uuid, p_path text) returns table (to_path text, status_code smallint)
language sql stable security definer set search_path = '' as $$
  select r.to_path, r.status_code from public.site_redirects r where r.tenant_id = p_tenant and r.from_path = p_path and r.active
$$;
create function public.site_public_sitemap(p_tenant uuid) returns table (slug text, locale text, lastmod timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.slug, v.locale, v.published_at from public.site_page_revisions v join public.site_pages p on p.id = v.page_id
   where v.tenant_id = p_tenant and v.state = 'published' and coalesce(v.seo ->> 'robots', '') not ilike '%noindex%'
   order by p.sort_order, p.slug limit 5000
$$;

create function public.site_redirect_set(p_actor uuid, p_tenant uuid, p_from text, p_to text, p_status smallint default 301, p_active boolean default true, p_reason text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not private.can_edit_school_site(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into public.site_redirects (tenant_id, from_path, to_path, status_code, active, reason, created_by)
  values (p_tenant, p_from, p_to, p_status, p_active, p_reason, p_actor)
  on conflict (tenant_id, from_path) do update set to_path = excluded.to_path, status_code = excluded.status_code, active = excluded.active, reason = excluded.reason
  returning id into v_id;
  perform private.audit(p_tenant, 'site.redirect_set', 'site_redirect', v_id::text, jsonb_build_object('from', p_from, 'to', p_to), p_actor, private.site_role(p_tenant, p_actor));
  return v_id;
end $$;

create function public.site_page_rename_slug(p_actor uuid, p_tenant uuid, p_page uuid, p_new_slug text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_old text;
begin
  if not private.can_edit_school_site(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  select slug into v_old from public.site_pages where id = p_page and tenant_id = p_tenant for update;
  if v_old is null or v_old = '' then raise exception 'page cannot be renamed' using errcode = '55000'; end if;
  if exists (select 1 from public.site_redirects r where r.tenant_id = p_tenant and r.from_path = '/' || p_new_slug and r.active) then
    update public.site_redirects set active = false where tenant_id = p_tenant and from_path = '/' || p_new_slug;
  end if;
  perform set_config('app.site_workflow', 'on', true);
  update public.site_pages set slug = p_new_slug, updated_at = now() where id = p_page;
  perform set_config('app.site_workflow', 'off', true);
  perform public.site_redirect_set(p_actor, p_tenant, '/' || v_old, '/' || p_new_slug, 301::smallint, true, 'slug changed');
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Enquiry intake: receipt + outbox event in one transaction; delivery state is tracked on the receipt.
-- ---------------------------------------------------------------------------------------------------------------------
create function public.site_enquiry_receive(p_tenant uuid, p_idem text, p_fields jsonb, p_utm jsonb, p_page_slug text, p_referrer_host text, p_consent boolean, p_consent_version text, p_ip_hash text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_status text; v_corr uuid; v_ev uuid; v_hash text; v_utm jsonb := '{}'::jsonb; k text;
begin
  if not exists (select 1 from public.tenants t where t.id = p_tenant and t.status <> 'suspended') then raise exception 'school not found' using errcode = 'P0404'; end if;
  if p_idem is null or length(p_idem) < 8 or length(p_idem) > 120 then raise exception 'idempotency key required' using errcode = '22023'; end if;
  if jsonb_typeof(p_fields) <> 'object' or p_fields ->> 'phone' is null or p_fields ->> 'parent_name' is null or p_fields ->> 'child_name' is null or p_fields ->> 'class_applying' is null
    then raise exception 'missing required fields' using errcode = '22023'; end if;
  foreach k in array array['source','medium','campaign','term','content'] loop
    if p_utm ? k and jsonb_typeof(p_utm -> k) = 'string' then v_utm := v_utm || jsonb_build_object(k, left(p_utm ->> k, 100)); end if;
  end loop;
  v_hash := encode(sha256(convert_to(p_fields::text, 'UTF8')), 'hex');
  insert into public.site_form_submissions (tenant_id, idempotency_key, page_slug, utm, referrer_host, consent, consent_text_version, payload_hash, ip_hash)
  values (p_tenant, p_idem, left(p_page_slug, 120), v_utm, left(p_referrer_host, 120), coalesce(p_consent, false), p_consent_version, v_hash, p_ip_hash)
  on conflict (tenant_id, idempotency_key) do nothing returning id, correlation_id into v_id, v_corr;
  if v_id is null then
    select id, status into v_id, v_status from public.site_form_submissions where tenant_id = p_tenant and idempotency_key = p_idem;
    return jsonb_build_object('submission_id', v_id, 'status', v_status, 'replayed', true);
  end if;
  v_ev := public.emit_domain_event(p_tenant, 'admission.lead.created', p_fields || jsonb_build_object('source', 'website', 'submission_id', v_id, 'utm', v_utm, 'correlation_id', v_corr), 'admission.lead:' || p_idem);
  update public.site_form_submissions set event_id = v_ev where id = v_id;
  return jsonb_build_object('submission_id', v_id, 'status', 'queued', 'replayed', false);
end $$;

create function public.site_enquiry_mark(p_submission uuid, p_ok boolean, p_error text default null, p_lead uuid default null) returns void
language sql security definer set search_path = '' as $$
  update public.site_form_submissions
     set status = case when p_ok then 'delivered' else 'failed' end, attempts = attempts + 1,
         last_error = case when p_ok then null else left(p_error, 300) end,
         delivered_at = case when p_ok then now() else delivered_at end, lead_id = coalesce(p_lead, lead_id)
   where id = p_submission and status <> 'delivered'
$$;

-- Operators recover receipts whose event dead-lettered: re-arms the event, keeps the same idempotency key (no duplicate lead).
create function public.site_enquiry_requeue_failed(p_actor uuid, p_tenant uuid, p_limit integer default 50) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if not private.can_edit_school_site(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  with s as (select id, event_id from public.site_form_submissions where tenant_id = p_tenant and status = 'failed' order by created_at limit greatest(1, least(p_limit, 200)) for update skip locked),
       e as (update public.domain_events d set status = 'pending', attempts = 0, last_error = null from s where d.id = s.event_id and d.status = 'dead_letter' returning s.id)
  update public.site_form_submissions f set status = 'queued' from e where f.id = e.id;
  get diagnostics n = row_count;
  return n;
end $$;

-- Privileges: every function above is callable by the server only.
revoke all on function private.site_rev_immutable() from public, anon, authenticated;
grant execute on function private.site_rev_immutable() to service_role;
revoke all on function private.site_rev_no_delete() from public, anon, authenticated;
grant execute on function private.site_rev_no_delete() to service_role;
revoke all on function private.site_redirect_guard() from public, anon, authenticated;
grant execute on function private.site_redirect_guard() to service_role;
revoke all on function private.site_role(uuid, uuid) from public, anon, authenticated;
grant execute on function private.site_role(uuid, uuid) to service_role;
revoke all on function private.site_can_approve(uuid, uuid) from public, anon, authenticated;
grant execute on function private.site_can_approve(uuid, uuid) to service_role;
revoke all on function private.site_settings(uuid) from public, anon, authenticated;
grant execute on function private.site_settings(uuid) to service_role;
revoke all on function private.site_blocks_error(jsonb) from public, anon, authenticated;
grant execute on function private.site_blocks_error(jsonb) to service_role;
revoke all on function private.site_rev_needs_approval(uuid, site_page_revisions) from public, anon, authenticated;
grant execute on function private.site_rev_needs_approval(uuid, site_page_revisions) to service_role;
revoke all on function private.site_hist(site_page_revisions, text, site_revision_state, uuid, text) from public, anon, authenticated;
grant execute on function private.site_hist(site_page_revisions, text, site_revision_state, uuid, text) to service_role;
revoke all on function private.site_direct_write_guard() from public, anon, authenticated;
grant execute on function private.site_direct_write_guard() to service_role;
revoke all on function public.site_set_workflow(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.site_set_workflow(uuid, uuid, boolean) to service_role;
revoke all on function public.site_revision_create(uuid, uuid, uuid, text, text, jsonb, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.site_revision_create(uuid, uuid, uuid, text, text, jsonb, jsonb, uuid) to service_role;
revoke all on function public.site_revision_from_live(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.site_revision_from_live(uuid, uuid, uuid, text) to service_role;
revoke all on function public.site_revision_submit(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.site_revision_submit(uuid, uuid, uuid) to service_role;
revoke all on function public.site_revision_claim(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.site_revision_claim(uuid, uuid, uuid) to service_role;
revoke all on function public.site_revision_decide(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.site_revision_decide(uuid, uuid, uuid, text, text) to service_role;
revoke all on function private.site_publish_core(uuid, uuid, boolean, text, text) from public, anon, authenticated;
grant execute on function private.site_publish_core(uuid, uuid, boolean, text, text) to service_role;
revoke all on function public.site_revision_publish(uuid, uuid, uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.site_revision_publish(uuid, uuid, uuid, boolean, text) to service_role;
revoke all on function public.site_revision_schedule(uuid, uuid, uuid, timestamp with time zone, timestamp with time zone) from public, anon, authenticated;
grant execute on function public.site_revision_schedule(uuid, uuid, uuid, timestamp with time zone, timestamp with time zone) to service_role;
revoke all on function public.site_revision_cancel_schedule(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.site_revision_cancel_schedule(uuid, uuid, uuid) to service_role;
revoke all on function private.site_unpublish_core(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function private.site_unpublish_core(uuid, uuid, text, text) to service_role;
revoke all on function public.site_page_unpublish(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.site_page_unpublish(uuid, uuid, uuid, text, text) to service_role;
revoke all on function public.site_page_rollback(uuid, uuid, uuid, text, uuid, text) from public, anon, authenticated;
grant execute on function public.site_page_rollback(uuid, uuid, uuid, text, uuid, text) to service_role;
revoke all on function public.site_run_scheduled(integer) from public, anon, authenticated;
grant execute on function public.site_run_scheduled(integer) to service_role;
revoke all on function public.site_public_page(uuid, text, text) from public, anon, authenticated;
grant execute on function public.site_public_page(uuid, text, text) to service_role;
revoke all on function public.site_public_redirect(uuid, text) from public, anon, authenticated;
grant execute on function public.site_public_redirect(uuid, text) to service_role;
revoke all on function public.site_public_sitemap(uuid) from public, anon, authenticated;
grant execute on function public.site_public_sitemap(uuid) to service_role;
revoke all on function public.site_redirect_set(uuid, uuid, text, text, smallint, boolean, text) from public, anon, authenticated;
grant execute on function public.site_redirect_set(uuid, uuid, text, text, smallint, boolean, text) to service_role;
revoke all on function public.site_page_rename_slug(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.site_page_rename_slug(uuid, uuid, uuid, text) to service_role;
revoke all on function public.site_enquiry_receive(uuid, text, jsonb, jsonb, text, text, boolean, text, text) from public, anon, authenticated;
grant execute on function public.site_enquiry_receive(uuid, text, jsonb, jsonb, text, text, boolean, text, text) to service_role;
revoke all on function public.site_enquiry_mark(uuid, boolean, text, uuid) from public, anon, authenticated;
grant execute on function public.site_enquiry_mark(uuid, boolean, text, uuid) to service_role;
revoke all on function public.site_enquiry_requeue_failed(uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.site_enquiry_requeue_failed(uuid, uuid, integer) to service_role;

-- Undo: drop trigger site_blocks_workflow_guard on public.site_blocks; drop the five tables and public.site_revision_state; drop
-- functions named site_* created above (public and private). Existing site_pages / site_blocks rows are untouched by this file.
