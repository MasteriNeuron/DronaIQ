-- DronaIQ 059: a school's own helpdesk with the DronaIQ team. Staff with the console's support.use right raise a
-- ticket and follow one conversation per ticket; the DronaIQ team answers from Founder HQ. Separate from Eklavya's
-- visitor tickets (no school there). Server-only: RLS on, no client policies; every query is filtered by school.

create sequence public.school_support_ticket_seq;
grant usage on sequence public.school_support_ticket_seq to service_role;

create table public.school_support_tickets (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  number           text not null unique default ('S' || lpad(nextval('public.school_support_ticket_seq')::text, 5, '0')),
  raised_by        uuid not null,
  category         text not null check (category in ('technical', 'login', 'billing', 'setup', 'data', 'website', 'feature', 'other')),
  priority         text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  subject          text not null check (length(subject) between 3 and 160),
  status           text not null default 'open' check (status in ('open', 'in_progress', 'waiting_on_school', 'resolved', 'closed')),
  last_side        text not null default 'school' check (last_side in ('school', 'dronaiq')),
  last_activity_at timestamptz not null default now(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint school_support_tickets_tenant_id_id unique (tenant_id, id)
);
create index school_support_tickets_school_idx on public.school_support_tickets (tenant_id, last_activity_at desc);
create index school_support_tickets_queue_idx on public.school_support_tickets (status, last_activity_at desc);

create table public.school_support_messages (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null,
  ticket_id  uuid not null,
  author_id  uuid not null,
  side       text not null check (side in ('school', 'dronaiq')),
  body       text not null check (length(body) between 1 and 5000),
  created_at timestamptz not null default now(),
  foreign key (tenant_id, ticket_id) references public.school_support_tickets (tenant_id, id) on delete cascade
);
create index school_support_messages_ticket_idx on public.school_support_messages (ticket_id, created_at);

alter table public.school_support_tickets enable row level security;
alter table public.school_support_tickets force row level security;
alter table public.school_support_messages enable row level security;
alter table public.school_support_messages force row level security;
revoke all on public.school_support_tickets, public.school_support_messages from anon, authenticated;
grant select, insert, update, delete on public.school_support_tickets, public.school_support_messages to service_role;
