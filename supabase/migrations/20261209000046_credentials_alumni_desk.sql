-- DronaIQ / 20261209000046  (LOCAL ONLY until tested: not applied to the live project)
-- A. Campus credentials: one scannable code for ID cards and admit cards (Code 128 + QR), with a scan log.
-- B. Alumni directory with social profiles.
-- C. Feedback and complaints desk.
-- D. Lost and found.
-- E. Google Classroom links per class or section.
-- F. Web push subscriptions (free parent notifications).
--
-- Same invariants as migration 031: tenant_id everywhere, composite FKs, RLS enabled and forced,
-- clients read only, every write goes through service_role, auth.uid() wrapped in (select ...).

-- ===========================================================================
-- A. Credentials and scans
-- ===========================================================================
create table public.campus_credentials (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants(id) on delete cascade,
  kind         text not null check (kind in ('student','staff','guardian','visitor','admit_card')),
  serial       integer not null check (serial between 1 and 9999999),
  code         text not null check (code ~ '^[STGVA][0-9]{7}[0-9A-Z]$'),
  subject_type text not null check (subject_type in ('student','staff','guardian','visitor','exam_seat')),
  subject_id   uuid not null,
  valid_from   date,
  valid_to     date,
  photo_storage_key text check (photo_storage_key is null or (photo_storage_key !~* '^(https?://|data:|/)' and photo_storage_key !~ '\.\.')),
  status       text not null default 'active' check (status in ('active','revoked','lost','expired')),
  issued_by    uuid,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint campus_credentials_serial_unique unique (tenant_id, kind, serial),
  constraint campus_credentials_code_unique unique (tenant_id, code),
  constraint campus_credentials_tenant_id_id unique (tenant_id, id),
  constraint campus_credentials_dates check (valid_to is null or valid_from is null or valid_to >= valid_from)
);
-- one live card per person and kind; a reissue revokes the old one first
create unique index campus_credentials_one_active
  on public.campus_credentials (tenant_id, subject_type, subject_id, kind) where status = 'active';
create index campus_credentials_subject_idx on public.campus_credentials (tenant_id, subject_type, subject_id);

create table public.credential_scans (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants(id) on delete cascade,
  credential_id uuid,
  code_scanned  text not null,
  verdict       text not null check (verdict in ('valid','expired','revoked','lost','not_yet_valid','unknown')),
  direction     text check (direction in ('in','out')),
  source        text not null check (source in ('usb_scanner','punch_machine','phone_camera','gate_app','public_verify')),
  device_label  text,
  scanned_by    uuid,
  scanned_at    timestamptz not null default now(),
  foreign key (tenant_id, credential_id) references public.campus_credentials (tenant_id, id) on delete set null (credential_id)
);
create index credential_scans_cred_idx on public.credential_scans (tenant_id, credential_id, scanned_at desc);
create index credential_scans_time_idx on public.credential_scans (tenant_id, scanned_at desc);

-- ===========================================================================
-- B. Alumni
-- ===========================================================================
create table public.alumni_profiles (
  id                uuid primary key default gen_random_uuid(),
  tenant_id         uuid not null references public.tenants(id) on delete cascade,
  student_id        uuid,
  user_id           uuid references auth.users(id) on delete set null,
  full_name         text not null,
  passing_year      integer not null check (passing_year between 1950 and 2100),
  last_class        text,
  email             text,
  phone             text,
  city              text,
  country           text,
  occupation        text check (occupation is null or occupation in ('student','employed','self_employed','entrepreneur','civil_services','defence','research_academia','homemaker','seeking','other')),
  organisation      text,
  designation       text,
  institution       text,
  field_or_course   text,
  achievements      text check (achievements is null or char_length(achievements) <= 1000),
  photo_storage_key text check (photo_storage_key is null or (photo_storage_key !~* '^(https?://|data:|/)' and photo_storage_key !~ '\.\.')),
  linkedin_url      text check (linkedin_url is null or linkedin_url ~ '^https://www\.linkedin\.com/in/[A-Za-z0-9._-]{2,100}$'),
  instagram_url     text check (instagram_url is null or instagram_url ~ '^https://www\.instagram\.com/[A-Za-z0-9._-]{2,100}/$'),
  scholar_url       text check (scholar_url is null or scholar_url ~ '^https://scholar\.google\.com/citations\?user=[A-Za-z0-9_-]{8,20}$'),
  website_url       text check (website_url is null or website_url ~ '^https?://[^\s]+$'),
  willing_to_mentor boolean not null default false,
  directory_consent boolean not null default false,
  status            text not null default 'pending' check (status in ('pending','verified','rejected')),
  verified_by       uuid,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint alumni_name_not_blank check (length(btrim(full_name)) > 0),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete set null (student_id)
);
create index alumni_profiles_year_idx on public.alumni_profiles (tenant_id, passing_year desc, status);
create unique index alumni_profiles_one_per_user on public.alumni_profiles (tenant_id, user_id) where user_id is not null;

-- ===========================================================================
-- C. Feedback and complaints
-- ===========================================================================
create table public.feedback_tickets (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references public.tenants(id) on delete cascade,
  ticket_no       text not null,
  kind            text not null check (kind in ('complaint','feedback','suggestion','appreciation')),
  category        text not null check (category in ('academics','teacher_conduct','fees','transport','facilities','food','safety','bullying','administration','other')),
  priority        text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  status          text not null default 'open' check (status in ('open','acknowledged','in_progress','resolved','closed','rejected')),
  confidential    boolean not null default false,
  subject         text not null check (length(btrim(subject)) between 3 and 200),
  body            text not null check (length(btrim(body)) between 5 and 4000),
  student_id      uuid,
  submitted_by    uuid references auth.users(id) on delete set null,
  contact_phone   text,
  assigned_to     uuid,
  due_at          timestamptz not null,
  resolved_at     timestamptz,
  resolution_note text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint feedback_tickets_no_unique unique (tenant_id, ticket_no),
  constraint feedback_tickets_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete set null (student_id)
);
create index feedback_tickets_status_idx on public.feedback_tickets (tenant_id, status, due_at);
create index feedback_tickets_author_idx on public.feedback_tickets (tenant_id, submitted_by, created_at desc);

create table public.feedback_ticket_events (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants(id) on delete cascade,
  ticket_id     uuid not null,
  actor_user_id uuid,
  event         text not null check (event in ('created','status','comment','assigned')),
  from_status   text,
  to_status     text,
  note          text check (note is null or char_length(note) <= 2000),
  internal      boolean not null default false, -- staff-only note, never shown to the parent
  created_at    timestamptz not null default now(),
  foreign key (tenant_id, ticket_id) references public.feedback_tickets (tenant_id, id) on delete cascade
);
create index feedback_ticket_events_idx on public.feedback_ticket_events (tenant_id, ticket_id, created_at);

-- ===========================================================================
-- D. Lost and found
-- ===========================================================================
create table public.lost_found_items (
  id                uuid primary key default gen_random_uuid(),
  tenant_id         uuid not null references public.tenants(id) on delete cascade,
  item_no           text not null,
  kind              text not null check (kind in ('lost','found')),
  category          text not null check (category in ('bottle','lunch_box','bag','uniform','book','stationery','electronics','jewellery','sports','other')),
  title             text not null check (length(btrim(title)) between 2 and 120),
  description       text check (description is null or char_length(description) <= 1000),
  colour            text,
  location          text,
  happened_on       date not null,
  name_tag          text,
  photo_storage_key text check (photo_storage_key is null or (photo_storage_key !~* '^(https?://|data:|/)' and photo_storage_key !~ '\.\.')),
  student_id        uuid,
  reported_by       uuid,
  held_at           text, -- e.g. "Office, shelf B"
  status            text not null default 'open' check (status in ('open','matched','claim_pending','returned','unclaimed','closed')),
  matched_item_id   uuid,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint lost_found_items_no_unique unique (tenant_id, item_no),
  constraint lost_found_items_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete set null (student_id)
);
create index lost_found_items_status_idx on public.lost_found_items (tenant_id, kind, status, happened_on desc);

create table public.lost_found_claims (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  item_id          uuid not null,
  claimant_name    text not null,
  claimant_phone   text,
  claimant_user_id uuid,
  relation         text,
  proof_note       text check (proof_note is null or char_length(proof_note) <= 1000),
  verified_by      uuid,
  handed_over_by   uuid,
  handed_over_at   timestamptz,
  status           text not null default 'pending' check (status in ('pending','verified','handed_over','rejected')),
  created_at       timestamptz not null default now(),
  foreign key (tenant_id, item_id) references public.lost_found_items (tenant_id, id) on delete cascade
);
create index lost_found_claims_item_idx on public.lost_found_claims (tenant_id, item_id, created_at desc);

-- ===========================================================================
-- E. Google Classroom links (no Google sign-in needed)
-- ===========================================================================
create table public.classroom_links (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references public.tenants(id) on delete cascade,
  class_id   uuid not null,
  section_id uuid,
  subject_id uuid,
  label      text not null check (length(btrim(label)) between 2 and 120),
  url        text not null check (url ~ '^https://(classroom\.google\.com|meet\.google\.com|drive\.google\.com|docs\.google\.com|forms\.gle|forms\.google\.com)/'),
  link_kind  text not null check (link_kind in ('classroom','meet','drive','forms')),
  created_by uuid,
  created_at timestamptz not null default now(),
  foreign key (tenant_id, class_id) references public.classes (tenant_id, id) on delete cascade,
  foreign key (tenant_id, section_id) references public.sections (tenant_id, id) on delete cascade
);
create index classroom_links_class_idx on public.classroom_links (tenant_id, class_id, section_id);

-- ===========================================================================
-- F. Web push subscriptions
-- ===========================================================================
create table public.push_subscriptions (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references public.tenants(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  endpoint   text not null check (endpoint ~ '^https://'),
  p256dh     text not null,
  auth       text not null,
  created_at timestamptz not null default now(),
  constraint push_subscriptions_endpoint_unique unique (endpoint)
);
create index push_subscriptions_user_idx on public.push_subscriptions (tenant_id, user_id);

-- ===========================================================================
-- RLS: clients read only; staff see their school's rows; people see their own tickets and profile.
-- ===========================================================================
alter table public.campus_credentials enable row level security;
alter table public.campus_credentials force row level security;
revoke all on public.campus_credentials from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.campus_credentials to service_role;
alter table public.credential_scans enable row level security;
alter table public.credential_scans force row level security;
revoke all on public.credential_scans from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.credential_scans to service_role;
alter table public.alumni_profiles enable row level security;
alter table public.alumni_profiles force row level security;
revoke all on public.alumni_profiles from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.alumni_profiles to service_role;
alter table public.feedback_tickets enable row level security;
alter table public.feedback_tickets force row level security;
revoke all on public.feedback_tickets from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.feedback_tickets to service_role;
alter table public.feedback_ticket_events enable row level security;
alter table public.feedback_ticket_events force row level security;
revoke all on public.feedback_ticket_events from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.feedback_ticket_events to service_role;
alter table public.lost_found_items enable row level security;
alter table public.lost_found_items force row level security;
revoke all on public.lost_found_items from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.lost_found_items to service_role;
alter table public.lost_found_claims enable row level security;
alter table public.lost_found_claims force row level security;
revoke all on public.lost_found_claims from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.lost_found_claims to service_role;
alter table public.classroom_links enable row level security;
alter table public.classroom_links force row level security;
revoke all on public.classroom_links from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.classroom_links to service_role;
alter table public.push_subscriptions enable row level security;
alter table public.push_subscriptions force row level security;
revoke all on public.push_subscriptions from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.push_subscriptions to service_role;

-- push keys are secrets: no client grant at all on push_subscriptions
grant select on public.campus_credentials, public.credential_scans, public.alumni_profiles, public.feedback_tickets,
                public.feedback_ticket_events, public.lost_found_items, public.lost_found_claims, public.classroom_links to authenticated;

create policy campus_credentials_admin on public.campus_credentials for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy credential_scans_admin on public.credential_scans for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy alumni_profiles_admin on public.alumni_profiles for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy alumni_profiles_own on public.alumni_profiles for select to authenticated
  using (user_id = (select auth.uid()));

create policy feedback_tickets_admin on public.feedback_tickets for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','principal'])
         or (not confidential and private.member_role_in(tenant_id, array['admin_staff'])));
create policy feedback_tickets_own on public.feedback_tickets for select to authenticated
  using (submitted_by = (select auth.uid()));
create policy feedback_ticket_events_admin on public.feedback_ticket_events for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','principal']));
create policy feedback_ticket_events_own on public.feedback_ticket_events for select to authenticated
  using (not internal and exists (select 1 from public.feedback_tickets f
          where f.tenant_id = feedback_ticket_events.tenant_id and f.id = feedback_ticket_events.ticket_id
            and f.submitted_by = (select auth.uid())));

create policy lost_found_items_staff on public.lost_found_items for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff','teacher']));
create policy lost_found_claims_admin on public.lost_found_claims for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy classroom_links_members on public.classroom_links for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','trustee','principal','admin_staff','teacher','parent','student']));
