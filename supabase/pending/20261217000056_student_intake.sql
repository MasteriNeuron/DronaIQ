-- Student details from families, checked twice before they reach the student register.
--   1. The class teacher (or the office) creates a form link for a section and shares it with families.
--   2. A family fills the form; it lands here as `submitted` (never straight into `students`).
--   3. The class teacher checks it against what they know and marks it `verified` (they may correct fields).
--   4. The principal or office approves it with the admission number: the student, guardians and enrollment are
--      created, and the row becomes `approved`. The approver must be a different person from the verifier.
-- Server-only tables: RLS on, no client policies; all access goes through the server after a role check.

create table public.student_intake_links (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  section_id          uuid not null,
  academic_session_id uuid not null,
  token_hash          text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_by          uuid not null,
  expires_at          timestamptz not null,
  closed_at           timestamptz,
  created_at          timestamptz not null default now(),
  foreign key (tenant_id, section_id) references public.sections (tenant_id, id) on delete cascade,
  foreign key (tenant_id, academic_session_id) references public.academic_sessions (tenant_id, id) on delete cascade,
  constraint student_intake_links_tenant_id_id unique (tenant_id, id)
);
create index student_intake_links_section_idx on public.student_intake_links (tenant_id, section_id, created_at desc);

create type public.student_intake_status as enum ('submitted', 'verified', 'approved', 'rejected');

create table public.student_intake_submissions (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants(id) on delete cascade,
  link_id       uuid not null,
  section_id    uuid not null,
  data          jsonb not null check (jsonb_typeof(data) = 'object' and pg_column_size(data) < 16384),
  status        public.student_intake_status not null default 'submitted',
  ip_hash       text,
  verified_by   uuid,
  verified_at   timestamptz,
  decided_by    uuid,
  decided_at    timestamptz,
  reject_reason text check (reject_reason is null or length(reject_reason) between 1 and 300),
  student_id    uuid,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  foreign key (tenant_id, link_id) references public.student_intake_links (tenant_id, id) on delete cascade,
  foreign key (tenant_id, section_id) references public.sections (tenant_id, id) on delete cascade,
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete set null (student_id),
  constraint student_intake_verified_has_who check (status = 'submitted' or status = 'rejected' or verified_by is not null),
  constraint student_intake_two_people check (decided_by is null or verified_by is null or decided_by <> verified_by or status = 'rejected'),
  constraint student_intake_approved_has_student check (status <> 'approved' or student_id is not null)
);
create index student_intake_submissions_queue_idx on public.student_intake_submissions (tenant_id, status, section_id, created_at);

alter table public.student_intake_links enable row level security;
alter table public.student_intake_links force row level security;
alter table public.student_intake_submissions enable row level security;
alter table public.student_intake_submissions force row level security;
revoke all on public.student_intake_links, public.student_intake_submissions from anon, authenticated;
grant select, insert, update, delete on public.student_intake_links, public.student_intake_submissions to service_role;
