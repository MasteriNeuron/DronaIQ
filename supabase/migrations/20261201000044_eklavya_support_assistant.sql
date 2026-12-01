-- =============================================================================
-- 044: Eklavya, DronaIQ's platform support assistant (sales, pricing, product help, tickets, live hand-off).
--
-- Platform-level, NOT tenant data: a visitor or school buyer talks to DronaIQ itself, so these tables carry no
-- tenant_id. They are reachable ONLY from server code with the service role. Client roles get nothing: RLS is
-- enabled and forced with no policies, and every privilege is revoked from public, anon and authenticated.
-- A conversation is opened by the secret in an httpOnly cookie; only its SHA-256 hash is stored here.
-- =============================================================================

create table public.eklavya_conversations (
  id           uuid primary key default gen_random_uuid(),
  secret_hash  text not null,
  name         text not null,
  email        text not null,
  phone        text not null,
  school       text,
  role         text not null default 'other',
  topic        text,
  messages     jsonb not null default '[]'::jsonb,
  day_key      date not null default (now() at time zone 'Asia/Kolkata')::date,
  day_count    integer not null default 0,
  strikes      integer not null default 0,
  locked_at    timestamptz,
  live_code    text,
  live_at      timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint eklavya_conversations_hash_len check (char_length(secret_hash) = 64),
  constraint eklavya_conversations_role check (role in ('owner', 'principal', 'teacher', 'parent', 'student', 'other')),
  constraint eklavya_conversations_messages_array check (jsonb_typeof(messages) = 'array')
);
create index eklavya_conversations_updated_idx on public.eklavya_conversations (updated_at desc);

create sequence public.eklavya_ticket_seq;

create table public.eklavya_tickets (
  id               uuid primary key default gen_random_uuid(),
  number           text not null unique,
  conversation_id  uuid not null references public.eklavya_conversations(id) on delete cascade,
  idem_key         text not null unique,
  fingerprint      text not null,
  name             text not null,
  email            text not null,
  phone            text not null,
  school           text,
  category         text not null,
  priority         text not null,
  subject          text not null,
  description      text not null,
  transcript       jsonb not null default '[]'::jsonb,
  status           text not null default 'Open',
  notify           jsonb not null default '{}'::jsonb,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint eklavya_tickets_priority check (priority in ('low', 'normal', 'high', 'urgent')),
  constraint eklavya_tickets_status check (status in ('Open', 'In Progress', 'Awaiting Customer', 'Resolved', 'Closed'))
);
create index eklavya_tickets_conversation_idx on public.eklavya_tickets (conversation_id, created_at desc);
create index eklavya_tickets_status_idx on public.eklavya_tickets (status, created_at desc);

create table public.eklavya_blocklist (
  contact_hash  text primary key,
  reason        text not null,
  created_at    timestamptz not null default now()
);

alter table public.eklavya_conversations enable row level security;
alter table public.eklavya_conversations force  row level security;
alter table public.eklavya_tickets       enable row level security;
alter table public.eklavya_tickets       force  row level security;
alter table public.eklavya_blocklist     enable row level security;
alter table public.eklavya_blocklist     force  row level security;

revoke all on public.eklavya_conversations, public.eklavya_tickets, public.eklavya_blocklist from public, anon, authenticated;
revoke all on sequence public.eklavya_ticket_seq from public, anon, authenticated;
grant select, insert, update, delete on public.eklavya_conversations, public.eklavya_tickets, public.eklavya_blocklist to service_role;
grant usage, select on sequence public.eklavya_ticket_seq to service_role;

-- -----------------------------------------------------------------------------
-- Append one question-and-answer turn atomically, keep the newest 60 messages, and count today's questions.
-- -----------------------------------------------------------------------------
create or replace function public.eklavya_append_turn(p_id uuid, p_messages jsonb, p_day date, p_counts boolean)
returns boolean
language plpgsql security invoker set search_path = ''
as $$
declare
  n integer;
begin
  if jsonb_typeof(p_messages) <> 'array' then
    raise exception 'messages must be an array' using errcode = '22023';
  end if;
  update public.eklavya_conversations c
     set messages = (
           select coalesce(jsonb_agg(m order by ord), '[]'::jsonb)
             from (
               select m, ord from jsonb_array_elements(c.messages || p_messages) with ordinality as e(m, ord)
               order by ord desc limit 60
             ) last60
         ),
         day_count = case when not p_counts then c.day_count when c.day_key = p_day then c.day_count + 1 else 1 end,
         day_key = case when p_counts then p_day else c.day_key end,
         updated_at = now()
   where c.id = p_id;
  get diagnostics n = row_count;
  return n = 1;
end $$;

-- -----------------------------------------------------------------------------
-- One abuse strike; returns the new total (a threat locks at once). Null when the conversation does not exist.
-- -----------------------------------------------------------------------------
create or replace function public.eklavya_add_strike(p_id uuid, p_lock_now boolean)
returns integer
language plpgsql security invoker set search_path = ''
as $$
declare
  s integer;
begin
  update public.eklavya_conversations
     set strikes = strikes + 1,
         locked_at = case when p_lock_now or strikes + 1 >= 3 then coalesce(locked_at, now()) else locked_at end,
         updated_at = now()
   where id = p_id
   returning strikes into s;
  return s;
end $$;

-- -----------------------------------------------------------------------------
-- Create a ticket exactly once: the same idempotency key, or the same issue from the same conversation within
-- the window, returns the first ticket instead of a second one. Numbers look like EK-261201-0042.
-- -----------------------------------------------------------------------------
create or replace function public.eklavya_create_ticket(p_ticket jsonb, p_window_seconds integer)
returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  t public.eklavya_tickets%rowtype;
  conv uuid := (p_ticket->>'conversation_id')::uuid;
begin
  select * into t from public.eklavya_tickets where idem_key = p_ticket->>'idem_key';
  if t.id is not null then
    return to_jsonb(t) || jsonb_build_object('duplicate', true);
  end if;
  select * into t from public.eklavya_tickets
   where conversation_id = conv and fingerprint = p_ticket->>'fingerprint'
     and created_at > now() - make_interval(secs => greatest(p_window_seconds, 0))
   order by created_at desc limit 1;
  if t.id is not null then
    return to_jsonb(t) || jsonb_build_object('duplicate', true);
  end if;

  insert into public.eklavya_tickets (number, conversation_id, idem_key, fingerprint, name, email, phone, school, category, priority, subject, description, transcript)
  values (
    'EK-' || to_char(now() at time zone 'Asia/Kolkata', 'YYMMDD') || '-' || lpad((nextval('public.eklavya_ticket_seq') % 10000)::text, 4, '0'),
    conv, p_ticket->>'idem_key', p_ticket->>'fingerprint', p_ticket->>'name', p_ticket->>'email', p_ticket->>'phone',
    nullif(p_ticket->>'school', ''), p_ticket->>'category', p_ticket->>'priority', p_ticket->>'subject', p_ticket->>'description',
    coalesce(p_ticket->'transcript', '[]'::jsonb)
  )
  returning * into t;
  return to_jsonb(t) || jsonb_build_object('duplicate', false);
end $$;

revoke all on function public.eklavya_append_turn(uuid, jsonb, date, boolean) from public, anon, authenticated;
revoke all on function public.eklavya_add_strike(uuid, boolean) from public, anon, authenticated;
revoke all on function public.eklavya_create_ticket(jsonb, integer) from public, anon, authenticated;
grant execute on function public.eklavya_append_turn(uuid, jsonb, date, boolean) to service_role;
grant execute on function public.eklavya_add_strike(uuid, boolean) to service_role;
grant execute on function public.eklavya_create_ticket(jsonb, integer) to service_role;
