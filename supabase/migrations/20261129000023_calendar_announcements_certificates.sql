-- DronaIQ MVP Parallel Backend Track / 023
-- Enterprise Academic Calendar Engine, Bilingual Circulars & Acknowledgement Hub,
-- and Tamper-Evident Maker-Checker Certificates with Public QR Verification.
--
-- Security & Multi-Tenancy Invariants:
--  * Every tenant-scoped table has tenant_id uuid not null references public.tenants(id) on delete cascade
--    and composite indexes leading with (tenant_id, ...).
--  * Both ENABLE ROW LEVEL SECURITY and FORCE ROW LEVEL SECURITY on every new table.
--  * auth.uid() is always wrapped as (select auth.uid()) inside RLS policies.
--  * Clients (authenticated) are SELECT-only at the table grant level; all writes go through
--    service_role or SECURITY DEFINER RPCs with SET search_path = '' and REVOKE ALL FROM PUBLIC, anon, authenticated.

-- ---------------------------------------------------------------------------
-- RLS helpers shared by 023, 025 and 026 (definer, so policies never recurse)
-- ---------------------------------------------------------------------------
create function private.my_role(p_tenant_id uuid)
returns text
language sql stable security definer set search_path = ''
as $$
  select m.role::text from public.tenant_memberships m
   where m.tenant_id = p_tenant_id and m.user_id = (select auth.uid()) and m.status = 'active';
$$;

-- Announcements: audience_roles holds 'all' or role names.
create function private.announcement_visible(p_tenant_id uuid, p_audience_roles text[])
returns boolean
language sql stable security definer set search_path = ''
as $$
  select 'all' = any (p_audience_roles) or coalesce(private.my_role(p_tenant_id) = any (p_audience_roles), false);
$$;

-- Calendar events: audience is all | staff | students | parents.
create function private.calendar_audience_visible(p_tenant_id uuid, p_audience text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select p_audience = 'all' or case private.my_role(p_tenant_id)
    when 'student' then p_audience = 'students'
    when 'parent' then p_audience = 'parents'
    else p_audience = 'staff' end;
$$;

-- True when the caller is a student enrolled in, or a parent of a student enrolled in, the section.
create function private.family_in_section(p_tenant_id uuid, p_section_id uuid, p_session_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.student_enrollments e
     where e.tenant_id = p_tenant_id and e.section_id = p_section_id and e.academic_session_id = p_session_id
       and e.enrollment_status not in ('transferred', 'withdrawn')
       and (private.is_guardian_of(e.tenant_id, e.student_id)
            or (private.member_role_in(e.tenant_id, array['student'])
                and exists (select 1 from public.students s where s.tenant_id = e.tenant_id and s.id = e.student_id and s.user_id = (select auth.uid())))));
$$;
revoke all on function private.my_role(uuid) from public, anon;
revoke all on function private.announcement_visible(uuid, text[]) from public, anon;
revoke all on function private.calendar_audience_visible(uuid, text) from public, anon;
revoke all on function private.family_in_section(uuid, uuid, uuid) from public, anon;
grant execute on function private.my_role(uuid) to authenticated, service_role;
grant execute on function private.announcement_visible(uuid, text[]) to authenticated, service_role;
grant execute on function private.calendar_audience_visible(uuid, text) to authenticated, service_role;
grant execute on function private.family_in_section(uuid, uuid, uuid) to authenticated, service_role;

-- ===========================================================================
-- A. Enterprise Academic Calendar & Working-Day Engine
-- ===========================================================================

create table public.school_calendar_policies (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  academic_year_label text not null,
  weekly_off_days     smallint[] not null default array[0]::smallint[],
  off_saturdays       smallint[] not null default array[2,4]::smallint[],
  default_start_time  time not null default '08:00',
  default_end_time    time not null default '14:00',
  ics_feed_token_hash text unique,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint school_calendar_policies_tenant_year_unique unique (tenant_id, academic_year_label),
  constraint school_calendar_policies_year_not_blank check (length(btrim(academic_year_label)) > 0),
  constraint school_calendar_policies_time_order check (default_end_time > default_start_time)
);

create index school_calendar_policies_tenant_year_idx
  on public.school_calendar_policies (tenant_id, academic_year_label);

alter table public.school_calendar_policies enable row level security;
alter table public.school_calendar_policies force  row level security;

revoke all on public.school_calendar_policies from public, anon, authenticated, service_role;
grant select (id, tenant_id, academic_year_label, weekly_off_days, off_saturdays, default_start_time, default_end_time, created_at, updated_at)
  on public.school_calendar_policies to authenticated;
grant select, insert, update, delete on public.school_calendar_policies to service_role;

create policy school_calendar_policies_select_member on public.school_calendar_policies
  for select to authenticated
  using (private.is_tenant_member(tenant_id));

-- ---------------------------------------------------------------------------

create table public.school_calendar_events (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  academic_year_label text not null,
  title               text not null,
  title_hi            text,
  description         text,
  event_type          text not null check (event_type in (
    'holiday', 'restricted_holiday', 'exam', 'ptm', 'event', 'vacation', 'working_saturday', 'half_day'
  )),
  starts_on           date not null,
  ends_on             date not null check (ends_on >= starts_on),
  is_school_closed    boolean not null default false,
  audience            text not null default 'all' check (audience in ('all', 'staff', 'students', 'parents')),
  target_tags         text[] not null default array[]::text[],
  created_by          uuid,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint school_calendar_events_title_not_blank check (length(btrim(title)) > 0)
);

create index school_calendar_events_tenant_year_dates_idx
  on public.school_calendar_events (tenant_id, academic_year_label, starts_on, ends_on);

alter table public.school_calendar_events enable row level security;
alter table public.school_calendar_events force  row level security;

revoke all on public.school_calendar_events from public, anon, authenticated, service_role;
grant select on public.school_calendar_events to authenticated;
grant select, insert, update, delete on public.school_calendar_events to service_role;

create policy school_calendar_events_select_member on public.school_calendar_events
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff'])
         or (private.is_tenant_member(tenant_id) and private.calendar_audience_visible(tenant_id, audience)));

-- ===========================================================================
-- B. Bilingual Circulars, Attachments & Mandatory Acknowledgement Hub
-- ===========================================================================

create table public.school_announcements (
  id                       uuid primary key default gen_random_uuid(),
  tenant_id                uuid not null references public.tenants(id) on delete cascade,
  circular_no              text,
  title                    text not null,
  title_hi                 text,
  body                     text not null,
  body_hi                  text,
  category                 text not null default 'general' check (category in (
    'general', 'academic', 'exam', 'fee', 'transport', 'holiday', 'emergency'
  )),
  priority                 text not null default 'normal' check (priority in ('normal', 'important', 'urgent')),
  audience_roles           text[] not null default array['all']::text[],
  target_tags              text[] not null default array[]::text[],
  attachments_json         jsonb not null default '[]'::jsonb,
  requires_acknowledgement boolean not null default false,
  is_pinned                boolean not null default false,
  publish_at               timestamptz not null default now(),
  expires_at               timestamptz,
  status                   text not null default 'draft' check (status in ('draft', 'scheduled', 'published', 'archived')),
  created_by               uuid,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  constraint school_announcements_title_not_blank check (length(btrim(title)) > 0),
  constraint school_announcements_attachments_array check (jsonb_typeof(attachments_json) = 'array'),
  constraint school_announcements_tenant_id_id unique (tenant_id, id)
);

create index school_announcements_tenant_feed_idx
  on public.school_announcements (tenant_id, status, is_pinned desc, publish_at desc);

alter table public.school_announcements enable row level security;
alter table public.school_announcements force  row level security;

revoke all on public.school_announcements from public, anon, authenticated, service_role;
grant select on public.school_announcements to authenticated;
grant select, insert, update, delete on public.school_announcements to service_role;

create policy school_announcements_select_member on public.school_announcements
  for select to authenticated
  using (
    private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff'])
    or (
      private.is_tenant_member(tenant_id)
      and private.announcement_visible(tenant_id, audience_roles)
      and status = 'published'
      and publish_at <= now()
      and (expires_at is null or expires_at > now())
    )
  );

-- ---------------------------------------------------------------------------

create table public.announcement_receipts (
  id                   uuid primary key default gen_random_uuid(),
  tenant_id            uuid not null references public.tenants(id) on delete cascade,
  announcement_id      uuid not null,
  user_id              uuid not null,
  read_at              timestamptz not null default now(),
  acknowledged_at      timestamptz,
  acknowledgement_note text,
  constraint announcement_receipts_unique unique (tenant_id, announcement_id, user_id),
  foreign key (tenant_id, announcement_id) references public.school_announcements (tenant_id, id) on delete cascade
);

create index announcement_receipts_tenant_ann_ack_idx
  on public.announcement_receipts (tenant_id, announcement_id, acknowledged_at);

alter table public.announcement_receipts enable row level security;
alter table public.announcement_receipts force  row level security;

revoke all on public.announcement_receipts from public, anon, authenticated, service_role;
grant select on public.announcement_receipts to authenticated;
grant select, insert, update, delete on public.announcement_receipts to service_role;

create policy announcement_receipts_select_own_or_admin on public.announcement_receipts
  for select to authenticated
  using (
    (private.is_tenant_member(tenant_id) and user_id = (select auth.uid()))
    or private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff'])
  );

-- ===========================================================================
-- C. CBSE-Grade Tamper-Evident Certificates & QR Verification Engine
-- ===========================================================================

create table public.certificate_sequences (
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  certificate_type    text not null check (certificate_type in (
    'tc', 'bonafide', 'character', 'study', 'achievement', 'migration'
  )),
  academic_year_label text not null,
  prefix              text not null,
  last_number         integer not null default 0,
  primary key (tenant_id, certificate_type, academic_year_label)
);

alter table public.certificate_sequences enable row level security;
alter table public.certificate_sequences force  row level security;

revoke all on public.certificate_sequences from public, anon, authenticated, service_role;
grant select on public.certificate_sequences to authenticated;
grant select, insert, update, delete on public.certificate_sequences to service_role;

create policy certificate_sequences_select_admin on public.certificate_sequences
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff']));

-- Atomic gap-free sequential numbering RPC
create function public.next_certificate_serial(
  p_tenant_id uuid,
  p_type      text,
  p_year      text,
  p_prefix    text
) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_next integer;
  v_prefix text;
begin
  if p_tenant_id is null or length(btrim(coalesce(p_year, ''))) = 0 then
    raise exception 'tenant_id and academic_year_label are required' using errcode = '22023';
  end if;

  v_prefix := upper(btrim(coalesce(p_prefix, p_type)));

  insert into public.certificate_sequences (tenant_id, certificate_type, academic_year_label, prefix, last_number)
  values (p_tenant_id, p_type, p_year, v_prefix, 1)
  on conflict (tenant_id, certificate_type, academic_year_label)
  do update set
    last_number = public.certificate_sequences.last_number + 1,
    prefix      = excluded.prefix
  returning last_number into v_next;

  return v_prefix || '/' || p_year || '/' || lpad(v_next::text, 4, '0');
end;
$$;
revoke all on function public.next_certificate_serial(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.next_certificate_serial(uuid, text, text, text) to service_role;

-- ---------------------------------------------------------------------------

create table public.certificate_templates (
  id                         uuid primary key default gen_random_uuid(),
  tenant_id                  uuid not null references public.tenants(id) on delete cascade,
  certificate_type           text not null check (certificate_type in (
    'tc', 'bonafide', 'character', 'study', 'achievement', 'migration'
  )),
  name                       text not null,
  locale                     text not null default 'en' check (locale in ('en', 'hi')),
  body_template              text not null,
  requires_principal_approval boolean not null default true,
  is_default                 boolean not null default false,
  created_at                 timestamptz not null default now(),
  updated_at                 timestamptz not null default now(),
  constraint certificate_templates_name_not_blank check (length(btrim(name)) > 0),
  constraint certificate_templates_tenant_id_id unique (tenant_id, id)
);

create index certificate_templates_tenant_type_default_idx
  on public.certificate_templates (tenant_id, certificate_type, is_default);

alter table public.certificate_templates enable row level security;
alter table public.certificate_templates force  row level security;

revoke all on public.certificate_templates from public, anon, authenticated, service_role;
grant select on public.certificate_templates to authenticated;
grant select, insert, update, delete on public.certificate_templates to service_role;

create policy certificate_templates_select_staff on public.certificate_templates
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff', 'teacher']));

-- ---------------------------------------------------------------------------

create table public.issued_certificates (
  id                      uuid primary key default gen_random_uuid(),
  tenant_id               uuid not null references public.tenants(id) on delete cascade,
  template_id             uuid,
  certificate_type        text not null check (certificate_type in (
    'tc', 'bonafide', 'character', 'study', 'achievement', 'migration'
  )),
  academic_year_label     text not null,
  serial_no               text,
  verification_code       text unique,
  student_ref_id          uuid,
  replaces_certificate_id uuid,
  is_duplicate_copy       boolean not null default false,
  recipient_snapshot_json jsonb not null,
  clearances_json         jsonb not null default '{}'::jsonb,
  rendered_body           text not null,
  payload_sha256          text,
  status                  text not null default 'pending_approval' check (status in (
    'draft', 'pending_approval', 'issued', 'rejected', 'revoked'
  )),
  rejection_reason        text,
  revoked_reason          text,
  drafted_by              uuid,
  approved_by             uuid,
  issued_at               timestamptz,
  revoked_at              timestamptz,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  constraint issued_certificates_snapshot_object check (jsonb_typeof(recipient_snapshot_json) = 'object'),
  constraint issued_certificates_clearances_object check (jsonb_typeof(clearances_json) = 'object'),
  constraint issued_certificates_issued_has_serial check (status not in ('issued', 'revoked') or (serial_no is not null and verification_code is not null and payload_sha256 is not null)),
  constraint issued_certificates_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, template_id) references public.certificate_templates (tenant_id, id) on delete set null (template_id),
  foreign key (tenant_id, replaces_certificate_id) references public.issued_certificates (tenant_id, id) on delete set null (replaces_certificate_id),
  foreign key (tenant_id, student_ref_id) references public.students (tenant_id, id) on delete set null (student_ref_id)
);

create unique index issued_certificates_tenant_serial_unique
  on public.issued_certificates (tenant_id, serial_no)
  where serial_no is not null;

create index issued_certificates_tenant_status_type_idx
  on public.issued_certificates (tenant_id, status, certificate_type, created_at desc);

alter table public.issued_certificates enable row level security;
alter table public.issued_certificates force  row level security;

revoke all on public.issued_certificates from public, anon, authenticated, service_role;
grant select on public.issued_certificates to authenticated;
grant select, insert, update, delete on public.issued_certificates to service_role;

create policy issued_certificates_select_staff on public.issued_certificates
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff']));

-- ---------------------------------------------------------------------------

create table public.certificate_verification_logs (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenants(id) on delete cascade,
  certificate_id uuid not null,
  verified_at    timestamptz not null default now(),
  ip_hash        text,
  user_agent     text,
  hash_valid     boolean not null,
  foreign key (tenant_id, certificate_id) references public.issued_certificates (tenant_id, id) on delete cascade
);

create index certificate_verification_logs_tenant_cert_idx
  on public.certificate_verification_logs (tenant_id, certificate_id, verified_at desc);

alter table public.certificate_verification_logs enable row level security;
alter table public.certificate_verification_logs force  row level security;

revoke all on public.certificate_verification_logs from public, anon, authenticated, service_role;
grant select on public.certificate_verification_logs to authenticated;
grant select, insert, update, delete on public.certificate_verification_logs to service_role;

create policy certificate_verification_logs_select_admin on public.certificate_verification_logs
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff']));

-- ---------------------------------------------------------------------------
-- Idempotent, per-certificate serial reservation. The serial is written onto the certificate row in the SAME transaction as the
-- counter increment, so a retry returns the same serial (no gaps, no duplicates) and a certificate can never get two serials.
-- ---------------------------------------------------------------------------
create function public.assign_certificate_serial(p_tenant_id uuid, p_certificate_id uuid, p_prefix text)
returns text
language plpgsql security definer set search_path = ''
as $$
declare c public.issued_certificates%rowtype; v_serial text;
begin
  select * into c from public.issued_certificates where id = p_certificate_id and tenant_id = p_tenant_id for update;
  if not found then raise exception 'certificate not found' using errcode = 'P0404'; end if;
  if c.serial_no is not null then return c.serial_no; end if;
  if c.status not in ('pending_approval', 'draft') then raise exception 'certificate is %', c.status using errcode = 'P0409'; end if;
  v_serial := public.next_certificate_serial(p_tenant_id, c.certificate_type, c.academic_year_label, p_prefix);
  update public.issued_certificates set serial_no = v_serial, updated_at = now() where id = c.id;
  return v_serial;
end $$;

-- ---------------------------------------------------------------------------
-- Public verification (service_role only). Read-only; the caller recomputes the hash and then records the visit.
-- ---------------------------------------------------------------------------
create function public.verify_certificate_by_code(p_code text)
returns table (
  certificate_id          uuid,
  tenant_id               uuid,
  school_name             text,
  school_slug             text,
  certificate_type        text,
  serial_no               text,
  academic_year_label     text,
  is_duplicate_copy       boolean,
  status                  text,
  issued_at               timestamptz,
  revoked_at              timestamptz,
  revoked_reason          text,
  payload_sha256          text,
  recipient_snapshot_json jsonb
)
language sql stable security definer set search_path = ''
as $$
  select c.id, c.tenant_id, t.name, t.slug, c.certificate_type, c.serial_no, c.academic_year_label, c.is_duplicate_copy, c.status,
         c.issued_at, c.revoked_at, c.revoked_reason, c.payload_sha256, c.recipient_snapshot_json
    from public.issued_certificates c join public.tenants t on t.id = c.tenant_id
   where c.verification_code = p_code and c.status in ('issued', 'revoked')
   limit 1;
$$;

create function public.record_certificate_verification(p_certificate_id uuid, p_ip_hash text, p_user_agent text, p_hash_valid boolean)
returns void
language sql security definer set search_path = ''
as $$
  insert into public.certificate_verification_logs (tenant_id, certificate_id, ip_hash, user_agent, hash_valid)
  select c.tenant_id, c.id, p_ip_hash, left(coalesce(p_user_agent, ''), 256), p_hash_valid
    from public.issued_certificates c where c.id = p_certificate_id;
$$;

revoke all on function public.assign_certificate_serial(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.verify_certificate_by_code(text) from public, anon, authenticated;
revoke all on function public.record_certificate_verification(uuid, text, text, boolean) from public, anon, authenticated;
grant execute on function public.assign_certificate_serial(uuid, uuid, text) to service_role;
grant execute on function public.verify_certificate_by_code(text) to service_role;
grant execute on function public.record_certificate_verification(uuid, text, text, boolean) to service_role;
