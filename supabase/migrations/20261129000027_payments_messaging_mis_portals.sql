-- DronaIQ MVP Final Sprint / 027 — payment gateway orders and maker-checker refunds, parent-teacher messaging, in-app notifications,
-- school MIS aggregates and role-portal bootstraps.
--
-- Same conventions as 021-026: tenant-scoped composite foreign keys, tenant-leading indexes, ENABLE + FORCE RLS, (select auth.uid()),
-- clients are SELECT-only (writes are service_role RPCs, so "users update their own notification" is the mark_read RPC), every
-- SECURITY DEFINER function pins search_path = '' and is executable by service_role only.
--
-- SQLSTATEs: P0404 not found, P0409 wrong state, P0402 refund exceeds the payment, P0429 rate limited, 22023 invalid, 42501 not allowed.
-- Time: stored UTC; quiet hours and "today" are IST.
--
-- Money: a captured gateway payment is credited through the existing fee ledger (fee_apply_payment) so receipts and FIFO allocation stay
-- in one place. A processed refund is recorded in payment_refunds and on the order; it does NOT re-open invoices (that is a finance
-- decision made in the fee module), and the MIS report shows refunds as their own line.

alter table public.fee_payments add constraint fee_payments_tenant_id_id unique (tenant_id, id);

-- ---------------------------------------------------------------------------
-- A. Gateway orders and refunds
-- ---------------------------------------------------------------------------
create table public.payment_gateway_orders (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  student_id          uuid not null,
  provider            text not null,
  provider_order_id   text not null,
  provider_payment_id text,
  idempotency_key     text not null,
  amount_paise        integer not null,
  currency            text not null default 'INR',
  status              text not null default 'created',
  fee_payment_id      uuid,
  metadata_json       jsonb not null default '{}'::jsonb,
  captured_at         timestamptz,
  created_by          uuid,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint payment_gateway_orders_provider check (provider in ('razorpay', 'cashfree', 'payu', 'upi_direct')),
  constraint payment_gateway_orders_amount check (amount_paise > 0),
  constraint payment_gateway_orders_currency check (currency = 'INR'),
  constraint payment_gateway_orders_status check (status in ('created', 'attempted', 'captured', 'failed', 'refunded', 'partially_refunded')),
  constraint payment_gateway_orders_metadata_object check (jsonb_typeof(metadata_json) = 'object'),
  constraint payment_gateway_orders_order_unique unique (tenant_id, provider, provider_order_id),
  constraint payment_gateway_orders_idem_unique unique (tenant_id, idempotency_key),
  constraint payment_gateway_orders_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, student_id)     references public.students (tenant_id, id) on delete restrict,
  foreign key (tenant_id, fee_payment_id) references public.fee_payments (tenant_id, id) on delete set null (fee_payment_id)
);
-- A provider's order and payment ids are globally unique, which is how a webhook (which carries no tenant) is routed to its school.
create unique index payment_gateway_orders_provider_order_key on public.payment_gateway_orders (provider, provider_order_id);
create unique index payment_gateway_orders_provider_payment_key on public.payment_gateway_orders (provider, provider_payment_id) where provider_payment_id is not null;
create index payment_gateway_orders_student_idx on public.payment_gateway_orders (tenant_id, student_id, status, created_at desc);

create table public.payment_refunds (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references public.tenants(id) on delete cascade,
  gateway_order_id   uuid,
  student_id         uuid not null,
  amount_paise       integer not null,
  reason             text not null,
  provider_refund_id text,
  status             text not null default 'pending_approval',
  requested_by       uuid not null,
  approved_by        uuid,
  self_approved      boolean not null default false,
  rejection_reason   text,
  processed_at       timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint payment_refunds_amount check (amount_paise > 0),
  constraint payment_refunds_reason check (length(btrim(reason)) between 3 and 500),
  constraint payment_refunds_status check (status in ('pending_approval', 'approved', 'processed', 'rejected', 'failed')),
  -- Maker-checker: the approver is never the requester, except a sole principal explicitly flagged self_approved (set only by the RPC,
  -- and only when the school has no other principal/super_admin who could approve).
  constraint payment_refunds_maker_checker check (approved_by is null or approved_by <> requested_by or self_approved),
  constraint payment_refunds_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, gateway_order_id) references public.payment_gateway_orders (tenant_id, id) on delete restrict,
  foreign key (tenant_id, student_id)       references public.students (tenant_id, id) on delete restrict
);
create unique index payment_refunds_provider_refund_key on public.payment_refunds (tenant_id, provider_refund_id) where provider_refund_id is not null;
create index payment_refunds_order_idx on public.payment_refunds (tenant_id, gateway_order_id, status);
create index payment_refunds_status_idx on public.payment_refunds (tenant_id, status, created_at desc);

-- ---------------------------------------------------------------------------
-- B. Parent-teacher messaging and notifications
-- ---------------------------------------------------------------------------
create table public.pt_conversations (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references public.tenants(id) on delete cascade,
  student_id      uuid not null,
  guardian_id     uuid not null,
  staff_id        uuid not null,
  subject         text not null,
  status          text not null default 'open',
  last_message_at timestamptz not null default now(),
  created_at      timestamptz not null default now(),
  constraint pt_conversations_subject check (length(btrim(subject)) between 1 and 200),
  constraint pt_conversations_status check (status in ('open', 'closed', 'muted')),
  constraint pt_conversations_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, student_id)  references public.students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, guardian_id) references public.guardians (tenant_id, id) on delete cascade,
  foreign key (tenant_id, staff_id)    references public.staff_profiles (tenant_id, id) on delete cascade
);
create index pt_conversations_staff_idx on public.pt_conversations (tenant_id, staff_id, last_message_at desc);
create index pt_conversations_guardian_idx on public.pt_conversations (tenant_id, guardian_id, last_message_at desc);
create index pt_conversations_student_idx on public.pt_conversations (tenant_id, student_id);

create table public.pt_messages (
  id                   uuid primary key default gen_random_uuid(),
  tenant_id            uuid not null references public.tenants(id) on delete cascade,
  conversation_id      uuid not null,
  sender_user_id       uuid not null,
  sender_role          text not null,
  body                 text not null,
  attachments_json     jsonb not null default '[]'::jsonb,
  queued_for_morning   boolean not null default false,
  notified_at          timestamptz,
  read_at              timestamptz,
  created_at           timestamptz not null default now(),
  constraint pt_messages_sender_role check (sender_role in ('parent', 'teacher', 'principal', 'admin_staff')),
  constraint pt_messages_body check (char_length(body) between 1 and 2000),
  constraint pt_messages_attachments_array check (jsonb_typeof(attachments_json) = 'array'),
  foreign key (tenant_id, conversation_id) references public.pt_conversations (tenant_id, id) on delete cascade
);
create index pt_messages_conversation_idx on public.pt_messages (tenant_id, conversation_id, created_at desc);
create index pt_messages_sender_idx on public.pt_messages (tenant_id, sender_user_id, created_at desc);
create index pt_messages_queued_idx on public.pt_messages (tenant_id, created_at) where queued_for_morning and notified_at is null;

-- Attachments are internal storage keys only: no URL, no absolute path, no traversal.
create function private.pt_message_guard()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare a jsonb;
begin
  for a in select * from jsonb_array_elements(new.attachments_json) loop
    if jsonb_typeof(a) <> 'object' or coalesce(a->>'storage_key', '') = ''
       or (a->>'storage_key') ~ '^[a-zA-Z][a-zA-Z0-9+.-]*:' or (a->>'storage_key') ~ '^[/\\]'
       or (a->>'storage_key') like '%..%' or (a->>'storage_key') ~ '[\\\x00-\x1f]' or length(a->>'storage_key') > 500 then
      raise exception 'attachment storage_key must be an internal object key' using errcode = '22023';
    end if;
  end loop;
  if jsonb_array_length(new.attachments_json) > 5 then raise exception 'at most 5 attachments' using errcode = '22023'; end if;
  return new;
end $$;
revoke all on function private.pt_message_guard() from public, anon, authenticated;
create trigger pt_messages_guard before insert or update on public.pt_messages for each row execute function private.pt_message_guard();

create table public.in_app_notifications (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references public.tenants(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  category   text not null,
  title      text not null,
  body       text not null,
  action_url text,
  is_read    boolean not null default false,
  read_at    timestamptz,
  created_at timestamptz not null default now(),
  constraint in_app_notifications_category check (category in ('attendance', 'fee', 'homework', 'exam', 'announcement', 'message', 'certificate', 'compliance', 'system')),
  constraint in_app_notifications_title check (length(btrim(title)) between 1 and 200),
  constraint in_app_notifications_body check (length(body) <= 1000),
  -- Relative in-app paths only: never an external redirect ("//host", "/\host", "https://...").
  constraint in_app_notifications_action_url check (action_url is null or action_url ~ '^/([^/\\:]|$)'),
  constraint in_app_notifications_read_pair check (is_read = (read_at is not null))
);
create index in_app_notifications_user_idx on public.in_app_notifications (tenant_id, user_id, is_read, created_at desc);

-- ---------------------------------------------------------------------------
-- RLS helpers and policies
-- ---------------------------------------------------------------------------
create function private.can_read_conversation(p_tenant_id uuid, p_conversation_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.pt_conversations c
     where c.tenant_id = p_tenant_id and c.id = p_conversation_id
       and (private.member_role_in(p_tenant_id, array['super_admin', 'principal', 'admin_staff'])
            or (private.member_role_in(p_tenant_id, array['teacher']) and private.is_own_staff(p_tenant_id, c.staff_id))
            or (private.member_role_in(p_tenant_id, array['parent'])
                and exists (select 1 from public.guardians g where g.tenant_id = c.tenant_id and g.id = c.guardian_id and g.user_id = (select auth.uid()))
                and private.is_guardian_of(c.tenant_id, c.student_id))));
$$;
revoke all on function private.can_read_conversation(uuid, uuid) from public, anon;
grant execute on function private.can_read_conversation(uuid, uuid) to authenticated, service_role;

alter table public.payment_gateway_orders enable row level security;
alter table public.payment_gateway_orders force  row level security;
alter table public.payment_refunds        enable row level security;
alter table public.payment_refunds        force  row level security;
alter table public.pt_conversations       enable row level security;
alter table public.pt_conversations       force  row level security;
alter table public.pt_messages            enable row level security;
alter table public.pt_messages            force  row level security;
alter table public.in_app_notifications  enable row level security;
alter table public.in_app_notifications  force  row level security;

revoke all on public.payment_gateway_orders, public.payment_refunds, public.pt_conversations, public.pt_messages, public.in_app_notifications
  from public, anon, authenticated;
grant select on public.payment_refunds, public.pt_conversations, public.pt_messages, public.in_app_notifications to authenticated;
-- Provider payment ids are not for clients.
grant select (id, tenant_id, student_id, provider, amount_paise, currency, status, captured_at, created_at, updated_at)
  on public.payment_gateway_orders to authenticated;
grant select, insert, update, delete on public.payment_gateway_orders, public.payment_refunds, public.pt_conversations, public.pt_messages, public.in_app_notifications to service_role;

create policy payment_orders_select_office on public.payment_gateway_orders for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff', 'accountant']));
create policy payment_orders_select_parent on public.payment_gateway_orders for select to authenticated
  using (private.is_guardian_of(tenant_id, student_id));
create policy payment_refunds_select_office on public.payment_refunds for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff', 'accountant']));

create policy pt_conversations_select on public.pt_conversations for select to authenticated
  using (private.can_read_conversation(tenant_id, id));
create policy pt_messages_select on public.pt_messages for select to authenticated
  using (private.can_read_conversation(tenant_id, conversation_id));
-- Students have no policy on either messaging table: zero access.

create policy in_app_notifications_select_own on public.in_app_notifications for select to authenticated
  using (user_id = (select auth.uid()) and private.is_tenant_member(tenant_id));

-- ---------------------------------------------------------------------------
-- Notification helper + service RPCs
-- ---------------------------------------------------------------------------
create function private.notify(p_tenant_id uuid, p_user_id uuid, p_category text, p_title text, p_body text, p_url text default null)
returns void
language sql security definer set search_path = ''
as $$
  insert into public.in_app_notifications (tenant_id, user_id, category, title, body, action_url)
  select p_tenant_id, p_user_id, p_category, left(p_title, 200), left(coalesce(p_body, ''), 1000), p_url where p_user_id is not null;
$$;
revoke all on function private.notify(uuid, uuid, text, text, text, text) from public, anon, authenticated;

create function public.notifications_create(p_tenant_id uuid, p_user_id uuid, p_category text, p_title text, p_body text, p_url text)
returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.tenant_memberships m where m.tenant_id = p_tenant_id and m.user_id = p_user_id and m.status = 'active') then
    raise exception 'user is not a member of this school' using errcode = 'P0404';
  end if;
  perform private.notify(p_tenant_id, p_user_id, p_category, p_title, p_body, p_url);
  return true;
end $$;

create function public.notifications_list(p_tenant_id uuid, p_user_id uuid, p_unread_only boolean, p_limit integer, p_offset integer)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'unread_count', (select count(*) from public.in_app_notifications n where n.tenant_id = p_tenant_id and n.user_id = p_user_id and not n.is_read),
    'total', (select count(*) from public.in_app_notifications n where n.tenant_id = p_tenant_id and n.user_id = p_user_id and (not p_unread_only or not n.is_read)),
    'items', coalesce((select jsonb_agg(to_jsonb(x)) from (
       select n.id, n.category, n.title, n.body, n.action_url, n.is_read, n.read_at, n.created_at
         from public.in_app_notifications n
        where n.tenant_id = p_tenant_id and n.user_id = p_user_id and (not p_unread_only or not n.is_read)
        order by n.created_at desc, n.id limit greatest(least(coalesce(p_limit, 20), 100), 1) offset greatest(coalesce(p_offset, 0), 0)) x), '[]'::jsonb));
$$;

create function public.notifications_mark_read(p_tenant_id uuid, p_user_id uuid, p_id uuid)
returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  update public.in_app_notifications set is_read = true, read_at = coalesce(read_at, now())
   where id = p_id and tenant_id = p_tenant_id and user_id = p_user_id;
  if not found then raise exception 'notification not found' using errcode = 'P0404'; end if;
  return true;
end $$;

create function public.notifications_mark_all_read(p_tenant_id uuid, p_user_id uuid)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare v_n integer;
begin
  update public.in_app_notifications set is_read = true, read_at = now() where tenant_id = p_tenant_id and user_id = p_user_id and not is_read;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- ---------------------------------------------------------------------------
-- Payments RPCs
-- ---------------------------------------------------------------------------
create function public.payment_create_order(p_tenant_id uuid, p_actor uuid, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_row public.payment_gateway_orders%rowtype; v_existing public.payment_gateway_orders%rowtype;
begin
  perform 1 from public.students where id = (p_data->>'student_id')::uuid and tenant_id = p_tenant_id and erased_at is null;
  if not found then raise exception 'student not found' using errcode = 'P0404'; end if;
  select * into v_existing from public.payment_gateway_orders where tenant_id = p_tenant_id and idempotency_key = p_data->>'idempotency_key';
  if found then
    if v_existing.student_id <> (p_data->>'student_id')::uuid or v_existing.amount_paise <> (p_data->>'amount_paise')::int then
      raise exception 'idempotency key already used for a different order' using errcode = 'P0409';
    end if;
    return to_jsonb(v_existing) || jsonb_build_object('replayed', true);
  end if;
  insert into public.payment_gateway_orders (tenant_id, student_id, provider, provider_order_id, idempotency_key, amount_paise, metadata_json, created_by)
  values (p_tenant_id, (p_data->>'student_id')::uuid, p_data->>'provider', p_data->>'provider_order_id', p_data->>'idempotency_key',
          (p_data->>'amount_paise')::int, coalesce(p_data->'metadata_json', '{}'::jsonb), p_actor)
  returning * into v_row;
  perform private.audit(p_tenant_id, 'payment.order_created', 'payment_gateway_order', v_row.id::text,
    jsonb_build_object('provider', v_row.provider, 'amount_paise', v_row.amount_paise, 'student_id', v_row.student_id), p_actor, 'staff');
  return to_jsonb(v_row) || jsonb_build_object('replayed', false);
end $$;

-- Idempotent capture: safe to call for every webhook retry. The order is located by the provider's (globally unique) order id; the
-- amount must match; the fee ledger is credited exactly once (idempotency key 'gw:<order id>'), and a replay changes nothing.
create function public.record_gateway_capture(
  p_provider text, p_provider_order_id text, p_provider_payment_id text, p_amount_paise bigint, p_event_id text, p_payload jsonb
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  o public.payment_gateway_orders%rowtype;
  v_credit record; v_credited boolean := false; v_payment uuid; v_method public.payment_method;
begin
  select * into o from public.payment_gateway_orders where provider = p_provider and provider_order_id = p_provider_order_id for update;
  if not found then raise exception 'order not found' using errcode = 'P0404'; end if;

  if o.status in ('captured', 'partially_refunded', 'refunded') then
    return jsonb_build_object('order_id', o.id, 'tenant_id', o.tenant_id, 'status', o.status, 'replayed', true, 'credited', o.fee_payment_id is not null, 'payment_id', o.fee_payment_id);
  end if;
  if p_amount_paise is distinct from o.amount_paise::bigint then
    update public.payment_gateway_orders set status = 'failed', provider_payment_id = coalesce(provider_payment_id, p_provider_payment_id),
           metadata_json = metadata_json || jsonb_build_object('failure', 'amount_mismatch', 'received_paise', p_amount_paise), updated_at = now() where id = o.id;
    perform private.audit(o.tenant_id, 'payment.capture_amount_mismatch', 'payment_gateway_order', o.id::text,
      jsonb_build_object('expected_paise', o.amount_paise, 'received_paise', p_amount_paise, 'event_id', p_event_id), null, 'system');
    return jsonb_build_object('order_id', o.id, 'tenant_id', o.tenant_id, 'status', 'failed', 'replayed', false, 'credited', false, 'mismatch', true);
  end if;

  v_method := case when p_provider = 'upi_direct' then 'upi_qr'::public.payment_method else 'other'::public.payment_method end;
  begin
    select * into v_credit from public.fee_apply_payment(o.tenant_id, o.student_id, o.amount_paise, v_method, p_provider,
             coalesce(p_provider_payment_id, p_provider_order_id), 'gw:' || o.id::text);
    v_payment := v_credit.payment_id;
    v_credited := true;
  exception when sqlstate 'P0403' then
    -- The school has not licensed the fee ledger: the money is still recorded as captured, just not allocated to invoices.
    v_credited := false;
  end;

  update public.payment_gateway_orders set status = 'captured', captured_at = now(), provider_payment_id = coalesce(p_provider_payment_id, provider_payment_id),
         fee_payment_id = v_payment, updated_at = now(),
         metadata_json = metadata_json || jsonb_build_object('ledger_credit', case when v_credited then 'applied' else 'skipped_no_fee_ledger' end)
   where id = o.id;
  perform private.audit(o.tenant_id, 'payment.captured', 'payment_gateway_order', o.id::text,
    jsonb_build_object('provider', p_provider, 'amount_paise', o.amount_paise, 'credited', v_credited, 'event_id', p_event_id), null, 'system');
  perform public.emit_domain_event(o.tenant_id, 'payment.captured',
    jsonb_build_object('order_id', o.id, 'student_id', o.student_id, 'amount_paise', o.amount_paise), 'payment.captured:' || o.id::text);
  perform private.notify(o.tenant_id, g.user_id, 'fee', 'Fee payment received', 'We received your payment of Rs ' || (o.amount_paise / 100.0)::numeric(12,2)::text || '. Thank you.', '/fees')
     from public.student_guardians sg join public.guardians g on g.tenant_id = sg.tenant_id and g.id = sg.guardian_id
    where sg.tenant_id = o.tenant_id and sg.student_id = o.student_id and g.user_id is not null;
  return jsonb_build_object('order_id', o.id, 'tenant_id', o.tenant_id, 'status', 'captured', 'replayed', false, 'credited', v_credited, 'payment_id', v_payment);
end $$;

create function public.payment_refund_request(p_tenant_id uuid, p_actor uuid, p_order_id uuid, p_amount_paise integer, p_reason text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare o public.payment_gateway_orders%rowtype; v_committed bigint; v_row public.payment_refunds%rowtype;
begin
  select * into o from public.payment_gateway_orders where id = p_order_id and tenant_id = p_tenant_id for update;
  if not found then raise exception 'order not found' using errcode = 'P0404'; end if;
  if o.status not in ('captured', 'partially_refunded') then raise exception 'only a captured payment can be refunded (status is %)', o.status using errcode = 'P0409'; end if;
  select coalesce(sum(amount_paise), 0) into v_committed from public.payment_refunds
   where tenant_id = p_tenant_id and gateway_order_id = o.id and status in ('pending_approval', 'approved', 'processed');
  if v_committed + p_amount_paise > o.amount_paise then
    raise exception 'refund of % would exceed the captured % (already committed %)', p_amount_paise, o.amount_paise, v_committed using errcode = 'P0402';
  end if;
  insert into public.payment_refunds (tenant_id, gateway_order_id, student_id, amount_paise, reason, requested_by)
  values (p_tenant_id, o.id, o.student_id, p_amount_paise, btrim(p_reason), p_actor) returning * into v_row;
  perform private.audit(p_tenant_id, 'payment.refund_requested', 'payment_refund', v_row.id::text,
    jsonb_build_object('order_id', o.id, 'amount_paise', p_amount_paise), p_actor, 'staff');
  perform private.notify(p_tenant_id, m.user_id, 'fee', 'Refund awaiting approval', 'A refund of Rs ' || (p_amount_paise / 100.0)::numeric(12,2)::text || ' needs your decision.', '/payments/refunds')
     from public.tenant_memberships m where m.tenant_id = p_tenant_id and m.status = 'active' and m.role::text in ('principal', 'super_admin') and m.user_id <> p_actor;
  return to_jsonb(v_row);
end $$;

create function public.payment_refund_decide(p_tenant_id uuid, p_actor uuid, p_actor_role text, p_refund_id uuid, p_decision text, p_reason text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare r public.payment_refunds%rowtype; v_self boolean := false; v_row public.payment_refunds%rowtype;
begin
  if p_actor_role not in ('principal', 'super_admin') then raise exception 'only a principal can decide refunds' using errcode = '42501'; end if;
  if p_decision not in ('approve', 'reject') then raise exception 'decision must be approve or reject' using errcode = '22023'; end if;
  select * into r from public.payment_refunds where id = p_refund_id and tenant_id = p_tenant_id for update;
  if not found then raise exception 'refund not found' using errcode = 'P0404'; end if;
  if r.status <> 'pending_approval' then raise exception 'refund is already %', r.status using errcode = 'P0409'; end if;

  if p_decision = 'reject' then
    if length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'a rejection reason is required' using errcode = '22023'; end if;
    update public.payment_refunds set status = 'rejected', rejection_reason = btrim(p_reason), approved_by = null, updated_at = now() where id = r.id returning * into v_row;
    perform private.audit(p_tenant_id, 'payment.refund_rejected', 'payment_refund', r.id::text, jsonb_build_object('reason', btrim(p_reason)), p_actor, p_actor_role);
  else
    if r.requested_by = p_actor then
      -- A sole principal may approve their own request; as soon as a second principal/super_admin exists the check applies.
      if exists (select 1 from public.tenant_memberships m where m.tenant_id = p_tenant_id and m.status = 'active'
                    and m.role::text in ('principal', 'super_admin') and m.user_id <> p_actor) then
        raise exception 'maker-checker: another principal must approve a refund you requested' using errcode = '42501';
      end if;
      v_self := true;
    end if;
    update public.payment_refunds set status = 'approved', approved_by = p_actor, self_approved = v_self, updated_at = now() where id = r.id returning * into v_row;
    perform private.audit(p_tenant_id, 'payment.refund_approved', 'payment_refund', r.id::text, jsonb_build_object('self_approved', v_self), p_actor, p_actor_role);
  end if;
  perform private.notify(p_tenant_id, r.requested_by, 'fee', 'Refund ' || v_row.status, 'The refund you requested was ' || case p_decision when 'approve' then 'approved' else 'rejected' end || '.', '/payments/refunds')
    where r.requested_by <> p_actor;
  return to_jsonb(v_row);
end $$;

-- Provider says an approved refund was paid out.
create function public.payment_refund_processed(p_provider text, p_provider_payment_id text, p_provider_refund_id text, p_amount_paise bigint, p_event_id text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare o public.payment_gateway_orders%rowtype; r public.payment_refunds%rowtype; v_total bigint;
begin
  select * into o from public.payment_gateway_orders where provider = p_provider and provider_payment_id = p_provider_payment_id for update;
  if not found then raise exception 'order not found' using errcode = 'P0404'; end if;
  select * into r from public.payment_refunds where tenant_id = o.tenant_id and provider_refund_id = p_provider_refund_id;
  if found then return jsonb_build_object('refund_id', r.id, 'tenant_id', o.tenant_id, 'replayed', true, 'order_status', o.status); end if;
  select * into r from public.payment_refunds where tenant_id = o.tenant_id and gateway_order_id = o.id and status = 'approved'
     and provider_refund_id is null and amount_paise = p_amount_paise order by created_at limit 1 for update;
  if not found then raise exception 'no approved refund of this amount for the order' using errcode = 'P0404'; end if;
  update public.payment_refunds set status = 'processed', provider_refund_id = p_provider_refund_id, processed_at = now(), updated_at = now() where id = r.id;
  select coalesce(sum(amount_paise), 0) into v_total from public.payment_refunds where tenant_id = o.tenant_id and gateway_order_id = o.id and status = 'processed';
  update public.payment_gateway_orders set status = case when v_total >= amount_paise then 'refunded' else 'partially_refunded' end, updated_at = now() where id = o.id
    returning status into o.status;
  perform private.audit(o.tenant_id, 'payment.refund_processed', 'payment_refund', r.id::text, jsonb_build_object('amount_paise', p_amount_paise, 'event_id', p_event_id), null, 'system');
  return jsonb_build_object('refund_id', r.id, 'tenant_id', o.tenant_id, 'replayed', false, 'order_status', o.status);
end $$;

create function public.payment_list_orders(p_tenant_id uuid, p_student_ids uuid[], p_limit integer, p_offset integer)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'total', (select count(*) from public.payment_gateway_orders o where o.tenant_id = p_tenant_id and (p_student_ids is null or o.student_id = any (p_student_ids))),
    'items', coalesce((select jsonb_agg(to_jsonb(x)) from (
      select o.id, o.student_id, o.provider, o.provider_order_id, o.amount_paise, o.currency, o.status, o.captured_at, o.created_at
        from public.payment_gateway_orders o where o.tenant_id = p_tenant_id and (p_student_ids is null or o.student_id = any (p_student_ids))
       order by o.created_at desc, o.id limit greatest(least(coalesce(p_limit, 50), 200), 1) offset greatest(coalesce(p_offset, 0), 0)) x), '[]'::jsonb));
$$;

create function public.payment_list_refunds(p_tenant_id uuid, p_status text, p_limit integer, p_offset integer)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'total', (select count(*) from public.payment_refunds r where r.tenant_id = p_tenant_id and (p_status is null or r.status = p_status)),
    'items', coalesce((select jsonb_agg(to_jsonb(x)) from (
      select r.* from public.payment_refunds r where r.tenant_id = p_tenant_id and (p_status is null or r.status = p_status)
       order by r.created_at desc, r.id limit greatest(least(coalesce(p_limit, 50), 200), 1) offset greatest(coalesce(p_offset, 0), 0)) x), '[]'::jsonb));
$$;

-- ---------------------------------------------------------------------------
-- Messaging RPCs
-- ---------------------------------------------------------------------------
create function private.in_quiet_hours(p_at timestamptz, p_start integer, p_end integer)
returns boolean
language sql immutable set search_path = ''
as $$
  select case when p_start < p_end
    then extract(hour from (p_at at time zone 'Asia/Kolkata')) >= p_start and extract(hour from (p_at at time zone 'Asia/Kolkata')) < p_end
    else extract(hour from (p_at at time zone 'Asia/Kolkata')) >= p_start or extract(hour from (p_at at time zone 'Asia/Kolkata')) < p_end end;
$$;
revoke all on function private.in_quiet_hours(timestamptz, integer, integer) from public, anon;
grant execute on function private.in_quiet_hours(timestamptz, integer, integer) to service_role;

create function private.pt_insert_message(
  p_tenant_id uuid, p_conv public.pt_conversations, p_actor uuid, p_role text, p_body text, p_attachments jsonb, p_now timestamptz, p_quiet_start integer, p_quiet_end integer
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_recent integer; v_queued boolean := false; v_msg public.pt_messages%rowtype; v_to uuid; v_name text;
begin
  select count(*) into v_recent from public.pt_messages m where m.tenant_id = p_tenant_id and m.sender_user_id = p_actor and m.created_at > p_now - interval '1 hour' and m.created_at <= p_now;
  if v_recent >= 20 then raise exception 'message rate limit reached (20 per hour)' using errcode = 'P0429'; end if;

  v_queued := p_role = 'parent' and private.in_quiet_hours(p_now, p_quiet_start, p_quiet_end);
  insert into public.pt_messages (tenant_id, conversation_id, sender_user_id, sender_role, body, attachments_json, queued_for_morning, created_at)
  values (p_tenant_id, p_conv.id, p_actor, p_role, p_body, coalesce(p_attachments, '[]'::jsonb), v_queued, p_now) returning * into v_msg;
  update public.pt_conversations set last_message_at = p_now where id = p_conv.id;

  if p_conv.status <> 'muted' and not v_queued then
    if p_role = 'parent' then select sp.user_id into v_to from public.staff_profiles sp where sp.tenant_id = p_tenant_id and sp.id = p_conv.staff_id;
    else select g.user_id into v_to from public.guardians g where g.tenant_id = p_tenant_id and g.id = p_conv.guardian_id; end if;
    perform private.notify(p_tenant_id, v_to, 'message', 'New message: ' || p_conv.subject, left(p_body, 140), '/messages/' || p_conv.id::text);
    update public.pt_messages set notified_at = p_now where id = v_msg.id;
  end if;
  return jsonb_build_object('message', to_jsonb(v_msg), 'queued_for_morning', v_queued);
end $$;
revoke all on function private.pt_insert_message(uuid, public.pt_conversations, uuid, text, text, jsonb, timestamptz, integer, integer) from public, anon, authenticated;

create function public.messaging_create_conversation(p_tenant_id uuid, p_actor uuid, p_role text, p_data jsonb, p_now timestamptz, p_quiet_start integer, p_quiet_end integer)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_student uuid := (p_data->>'student_id')::uuid; v_staff uuid; v_guardian uuid; v_conv public.pt_conversations%rowtype; v_now timestamptz := coalesce(p_now, now());
begin
  if p_role = 'parent' then
    select g.id into v_guardian from public.guardians g where g.tenant_id = p_tenant_id and g.user_id = p_actor;
    if v_guardian is null or not exists (select 1 from public.student_guardians sg where sg.tenant_id = p_tenant_id and sg.student_id = v_student and sg.guardian_id = v_guardian) then
      raise exception 'not a guardian of this student' using errcode = '42501';
    end if;
    v_staff := (p_data->>'staff_id')::uuid;
    if v_staff is null then raise exception 'staff_id is required' using errcode = '22023'; end if;
  elsif p_role = 'teacher' then
    select sp.id into v_staff from public.staff_profiles sp where sp.tenant_id = p_tenant_id and sp.user_id = p_actor and sp.status = 'active';
    if v_staff is null then raise exception 'no staff profile' using errcode = '42501'; end if;
    v_guardian := (p_data->>'guardian_id')::uuid;
    if v_guardian is null then
      select sg.guardian_id into v_guardian from public.student_guardians sg where sg.tenant_id = p_tenant_id and sg.student_id = v_student and sg.is_primary;
    end if;
    if v_guardian is null or not exists (select 1 from public.student_guardians sg where sg.tenant_id = p_tenant_id and sg.student_id = v_student and sg.guardian_id = v_guardian) then
      raise exception 'guardian is not linked to this student' using errcode = '42501';
    end if;
  else
    raise exception 'role cannot start a conversation (principals and office staff moderate read-only)' using errcode = '42501';
  end if;

  -- The teacher must teach the student's section this year.
  if not exists (
    select 1 from public.student_enrollments e
      join public.academic_sessions a on a.tenant_id = e.tenant_id and a.id = e.academic_session_id and a.is_active
      join public.teacher_assignments ta on ta.tenant_id = e.tenant_id and ta.section_id = e.section_id and ta.academic_session_id = e.academic_session_id
      join public.staff_profiles sp on sp.tenant_id = ta.tenant_id and sp.id = ta.staff_id and sp.status = 'active'
     where e.tenant_id = p_tenant_id and e.student_id = v_student and ta.staff_id = v_staff and e.enrollment_status not in ('transferred', 'withdrawn')) then
    raise exception 'that teacher does not teach this student' using errcode = '42501';
  end if;

  insert into public.pt_conversations (tenant_id, student_id, guardian_id, staff_id, subject, last_message_at)
  values (p_tenant_id, v_student, v_guardian, v_staff, btrim(p_data->>'subject'), v_now) returning * into v_conv;
  return jsonb_build_object('conversation', to_jsonb(v_conv)) || private.pt_insert_message(p_tenant_id, v_conv, p_actor, p_role, p_data->>'body', p_data->'attachments_json', v_now, p_quiet_start, p_quiet_end);
end $$;

create function public.messaging_post_message(p_tenant_id uuid, p_actor uuid, p_role text, p_conversation_id uuid, p_body text, p_attachments jsonb, p_now timestamptz, p_quiet_start integer, p_quiet_end integer)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare c public.pt_conversations%rowtype; v_party boolean;
begin
  select * into c from public.pt_conversations where id = p_conversation_id and tenant_id = p_tenant_id for update;
  if not found then raise exception 'conversation not found' using errcode = 'P0404'; end if;
  v_party := (p_role = 'parent' and exists (select 1 from public.guardians g where g.tenant_id = p_tenant_id and g.id = c.guardian_id and g.user_id = p_actor))
          or (p_role = 'teacher' and exists (select 1 from public.staff_profiles sp where sp.tenant_id = p_tenant_id and sp.id = c.staff_id and sp.user_id = p_actor));
  if not v_party then raise exception 'not part of this conversation' using errcode = '42501'; end if;
  if c.status = 'closed' then raise exception 'conversation is closed' using errcode = 'P0409'; end if;
  return private.pt_insert_message(p_tenant_id, c, p_actor, p_role, p_body, p_attachments, coalesce(p_now, now()), p_quiet_start, p_quiet_end);
end $$;

create function public.messaging_close_conversation(p_tenant_id uuid, p_actor uuid, p_role text, p_conversation_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare c public.pt_conversations%rowtype; v_ok boolean;
begin
  select * into c from public.pt_conversations where id = p_conversation_id and tenant_id = p_tenant_id for update;
  if not found then raise exception 'conversation not found' using errcode = 'P0404'; end if;
  v_ok := p_role in ('principal', 'admin_staff', 'super_admin')
       or (p_role = 'parent' and exists (select 1 from public.guardians g where g.tenant_id = p_tenant_id and g.id = c.guardian_id and g.user_id = p_actor))
       or (p_role = 'teacher' and exists (select 1 from public.staff_profiles sp where sp.tenant_id = p_tenant_id and sp.id = c.staff_id and sp.user_id = p_actor));
  if not v_ok then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.pt_conversations set status = 'closed' where id = c.id returning * into c;
  perform private.audit(p_tenant_id, 'messaging.conversation_closed', 'pt_conversation', c.id::text, '{}'::jsonb, p_actor, p_role);
  return to_jsonb(c);
end $$;

create function public.messaging_list_conversations(p_tenant_id uuid, p_actor uuid, p_role text, p_limit integer, p_offset integer)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare v_guardians uuid[]; v_staff uuid[]; v_all boolean := p_role in ('principal', 'admin_staff', 'super_admin');
begin
  if p_role = 'parent' then select array_agg(g.id) into v_guardians from public.guardians g where g.tenant_id = p_tenant_id and g.user_id = p_actor;
  elsif p_role = 'teacher' then select array_agg(sp.id) into v_staff from public.staff_profiles sp where sp.tenant_id = p_tenant_id and sp.user_id = p_actor;
  elsif not v_all then raise exception 'role has no conversations' using errcode = '42501'; end if;
  return jsonb_build_object('items', coalesce((select jsonb_agg(to_jsonb(x) order by x.last_message_at desc) from (
    select c.id, c.student_id, st.full_name as student_name, c.guardian_id, c.staff_id, c.subject, c.status, c.last_message_at,
           (select count(*) from public.pt_messages m where m.tenant_id = c.tenant_id and m.conversation_id = c.id and m.read_at is null and m.sender_user_id <> p_actor and not v_all
               and not (m.queued_for_morning and p_role = 'teacher' and private.in_quiet_hours(now(), 20, 7))) as unread
      from public.pt_conversations c join public.students st on st.tenant_id = c.tenant_id and st.id = c.student_id
     where c.tenant_id = p_tenant_id and (v_all or c.guardian_id = any (coalesce(v_guardians, '{}')) or c.staff_id = any (coalesce(v_staff, '{}')))
     order by c.last_message_at desc limit greatest(least(coalesce(p_limit, 30), 100), 1) offset greatest(coalesce(p_offset, 0), 0)) x), '[]'::jsonb));
end $$;

create function public.messaging_get_conversation(p_tenant_id uuid, p_actor uuid, p_role text, p_conversation_id uuid, p_limit integer)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare c public.pt_conversations%rowtype; v_party boolean; v_mod boolean := p_role in ('principal', 'admin_staff', 'super_admin');
begin
  select * into c from public.pt_conversations where id = p_conversation_id and tenant_id = p_tenant_id;
  if not found then raise exception 'conversation not found' using errcode = 'P0404'; end if;
  v_party := (p_role = 'parent' and exists (select 1 from public.guardians g where g.tenant_id = p_tenant_id and g.id = c.guardian_id and g.user_id = p_actor))
          or (p_role = 'teacher' and exists (select 1 from public.staff_profiles sp where sp.tenant_id = p_tenant_id and sp.id = c.staff_id and sp.user_id = p_actor));
  if not v_party and not v_mod then raise exception 'not allowed' using errcode = '42501'; end if;
  if v_party then
    update public.pt_messages set read_at = now() where tenant_id = p_tenant_id and conversation_id = c.id and sender_user_id <> p_actor and read_at is null
       and not (queued_for_morning and p_role = 'teacher' and notified_at is null and private.in_quiet_hours(now(), 20, 7));
  end if;
  if v_mod then perform private.audit(p_tenant_id, 'messaging.moderator_read', 'pt_conversation', c.id::text, '{}'::jsonb, p_actor, p_role); end if;
  return jsonb_build_object('conversation', to_jsonb(c), 'messages', coalesce((select jsonb_agg(to_jsonb(m) order by m.created_at) from (
    select id, sender_user_id, sender_role, body, attachments_json, queued_for_morning, read_at, created_at from public.pt_messages
     where tenant_id = p_tenant_id and conversation_id = c.id order by created_at desc limit greatest(least(coalesce(p_limit, 100), 200), 1)) m), '[]'::jsonb));
end $$;

-- Run each morning: tells teachers about parent messages that arrived during quiet hours.
create function public.messaging_release_queued(p_tenant_id uuid, p_now timestamptz, p_quiet_start integer, p_quiet_end integer)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare v_now timestamptz := coalesce(p_now, now()); v_n integer := 0; r record;
begin
  if private.in_quiet_hours(v_now, p_quiet_start, p_quiet_end) then return 0; end if;
  for r in select m.id, c.subject, c.id as conv, sp.user_id, c.status from public.pt_messages m
             join public.pt_conversations c on c.tenant_id = m.tenant_id and c.id = m.conversation_id
             join public.staff_profiles sp on sp.tenant_id = c.tenant_id and sp.id = c.staff_id
            where m.tenant_id = p_tenant_id and m.queued_for_morning and m.notified_at is null loop
    if r.status <> 'muted' then perform private.notify(p_tenant_id, r.user_id, 'message', 'New message: ' || r.subject, 'You have a message from a parent.', '/messages/' || r.conv::text); end if;
    update public.pt_messages set notified_at = v_now where id = r.id;
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- ---------------------------------------------------------------------------
-- MIS aggregates (read-only)
-- ---------------------------------------------------------------------------
create function public.mis_financial_summary(p_tenant_id uuid, p_from date, p_to date, p_as_of date)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  with inv as (
    select i.*, (i.gross_paise - i.sibling_discount_paise + i.late_fee_paise) as net_paise
      from public.student_invoices i where i.tenant_id = p_tenant_id and i.status <> 'void' and i.due_date between p_from and p_to),
  open_all as (
    select i.*, (p_as_of - i.due_date) as days_over from public.student_invoices i
     where i.tenant_id = p_tenant_id and i.status in ('open', 'partial') and i.balance_paise > 0 and i.due_date < p_as_of)
  select jsonb_build_object(
    'from', p_from, 'to', p_to, 'as_of', p_as_of,
    'billed_paise', coalesce((select sum(net_paise) from inv), 0),
    'collected_paise', coalesce((select sum(paid_paise) from inv), 0),
    'pending_paise', coalesce((select sum(balance_paise) from inv where status in ('open', 'partial')), 0),
    'refunded_paise', coalesce((select sum(r.amount_paise) from public.payment_refunds r where r.tenant_id = p_tenant_id and r.status = 'processed'
                                  and (r.processed_at at time zone 'Asia/Kolkata')::date between p_from and p_to), 0),
    'by_payment_mode', coalesce((select jsonb_agg(jsonb_build_object('method', method, 'payments', n, 'amount_paise', amt) order by method)
        from (select method::text as method, count(*) as n, sum(amount_paise) as amt from public.fee_payments
               where tenant_id = p_tenant_id and status = 'succeeded' and (received_at at time zone 'Asia/Kolkata')::date between p_from and p_to group by method) x), '[]'::jsonb),
    'by_class', coalesce((select jsonb_agg(jsonb_build_object('class', cls, 'billed_paise', billed, 'collected_paise', coll, 'pending_paise', pend) order by cls)
        from (select s.class_label as cls, sum(inv.net_paise) as billed, sum(inv.paid_paise) as coll,
                     sum(inv.balance_paise) filter (where inv.status in ('open', 'partial')) as pend
                from inv join public.students s on s.tenant_id = inv.tenant_id and s.id = inv.student_id group by s.class_label) y), '[]'::jsonb),
    'defaulter_aging', jsonb_build_array(
      (select jsonb_build_object('bucket', '0-30', 'invoices', count(*), 'students', count(distinct student_id), 'balance_paise', coalesce(sum(balance_paise), 0)) from open_all where days_over between 0 and 30),
      (select jsonb_build_object('bucket', '31-60', 'invoices', count(*), 'students', count(distinct student_id), 'balance_paise', coalesce(sum(balance_paise), 0)) from open_all where days_over between 31 and 60),
      (select jsonb_build_object('bucket', '61-90', 'invoices', count(*), 'students', count(distinct student_id), 'balance_paise', coalesce(sum(balance_paise), 0)) from open_all where days_over between 61 and 90),
      (select jsonb_build_object('bucket', '90+', 'invoices', count(*), 'students', count(distinct student_id), 'balance_paise', coalesce(sum(balance_paise), 0)) from open_all where days_over > 90)));
$$;

create function public.mis_attendance_summary(p_tenant_id uuid, p_session_id uuid, p_from date, p_to date)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  with rec as (
    select c.id as class_id, c.name as class_name, c.sort_order, r.status
      from public.attendance_sessions s
      join public.sections sec on sec.tenant_id = s.tenant_id and sec.id = s.section_id
      join public.classes c on c.tenant_id = sec.tenant_id and c.id = sec.class_id
      join public.student_attendance_records r on r.tenant_id = s.tenant_id and r.attendance_session_id = s.id
     where s.tenant_id = p_tenant_id and s.academic_session_id = p_session_id and s.mode = 'daily' and s.status in ('submitted', 'locked')
       and s.attendance_date between p_from and p_to),
  per_class as (
    select class_id, class_name, sort_order, count(*) filter (where status <> 'excused') as days,
           sum(case status when 'present' then 1 when 'late' then 1 when 'half_day' then 0.5 else 0 end) as attended
      from rec group by class_id, class_name, sort_order)
  select jsonb_build_object(
    'from', p_from, 'to', p_to,
    'school_attendance_pct', (select case when sum(days) > 0 then round(100.0 * sum(attended) / sum(days), 1) end from per_class),
    'by_class', coalesce((select jsonb_agg(jsonb_build_object('class', class_name, 'attendance_pct', case when days > 0 then round(100.0 * attended / days, 1) end) order by sort_order, class_name) from per_class), '[]'::jsonb),
    'chronic_absentees', jsonb_array_length(public.attendance_chronic_absentees(p_tenant_id, p_session_id, 75, p_to, 3, 5)));
$$;

create function public.mis_admissions_funnel(p_tenant_id uuid, p_session_id uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  with c as (select status, count(*) as n from public.admission_applications where tenant_id = p_tenant_id and academic_session_id = p_session_id group by status)
  select jsonb_build_object(
    'stages', jsonb_build_object(
      'submitted', coalesce((select n from c where status = 'submitted'), 0), 'under_review', coalesce((select n from c where status = 'under_review'), 0),
      'shortlisted', coalesce((select n from c where status = 'shortlisted'), 0), 'seat_offered', coalesce((select n from c where status = 'seat_offered'), 0),
      'enrolled', coalesce((select n from c where status = 'enrolled'), 0), 'rejected', coalesce((select n from c where status = 'rejected'), 0),
      'withdrawn', coalesce((select n from c where status = 'withdrawn'), 0), 'draft', coalesce((select n from c where status = 'draft'), 0)),
    'total_applications', coalesce((select sum(n) from c where status <> 'draft'), 0),
    'conversion_rate_pct', (select case when sum(n) filter (where status <> 'draft') > 0
        then round(100.0 * coalesce(sum(n) filter (where status = 'enrolled'), 0) / sum(n) filter (where status <> 'draft'), 1) end from c));
$$;

create function public.mis_academics_summary(p_tenant_id uuid, p_term_id uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  with rc as (
    select r.*, c.id as class_id, c.name as class_name, c.sort_order, sec.name as section_name
      from public.report_cards r
      join public.sections sec on sec.tenant_id = r.tenant_id and sec.id = r.section_id
      join public.classes c on c.tenant_id = sec.tenant_id and c.id = sec.class_id
     where r.tenant_id = p_tenant_id and r.exam_term_id = p_term_id and r.status <> 'revoked'),
  per_section as (
    select class_name, section_name, sort_order, count(*) as students,
           count(*) filter (where result_status in ('pass', 'promoted')) as passed,
           count(*) filter (where result_status = 'compartment') as compartments, round(avg(overall_pct), 1) as avg_pct
      from rc group by class_name, section_name, sort_order)
  select jsonb_build_object(
    'exam_term_id', p_term_id,
    'students', coalesce((select sum(students) from per_section), 0),
    'pass_rate_pct', (select case when sum(students) > 0 then round(100.0 * sum(passed) / sum(students), 1) end from per_section),
    'compartments', coalesce((select sum(compartments) from per_section), 0),
    'average_pct', (select round(avg(overall_pct), 1) from rc),
    'by_section', coalesce((select jsonb_agg(jsonb_build_object('class', class_name, 'section', section_name, 'students', students, 'pass_rate_pct', case when students > 0 then round(100.0 * passed / students, 1) end,
                  'compartments', compartments, 'average_pct', avg_pct) order by sort_order, class_name, section_name) from per_section), '[]'::jsonb));
$$;

-- ---------------------------------------------------------------------------
-- Role portal bootstraps (one call per dashboard)
-- ---------------------------------------------------------------------------
create function public.portal_principal(p_tenant_id uuid, p_user_id uuid, p_now timestamptz)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'attendance_pulse', public.attendance_pulse(p_tenant_id, (coalesce(p_now, now()) at time zone 'Asia/Kolkata')::date, 85),
    'pending_certificate_approvals', (select jsonb_build_object('count', count(*), 'items', coalesce(jsonb_agg(jsonb_build_object('id', id, 'certificate_type', certificate_type, 'created_at', created_at)) filter (where rn <= 5), '[]'::jsonb))
        from (select c.*, row_number() over (order by created_at desc) as rn from public.issued_certificates c where c.tenant_id = p_tenant_id and c.status = 'pending_approval') x),
    'pending_refund_approvals', (select jsonb_build_object('count', count(*), 'amount_paise', coalesce(sum(amount_paise), 0)) from public.payment_refunds where tenant_id = p_tenant_id and status = 'pending_approval'),
    'recent_applications', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'application_no', application_no, 'applicant', applicant_json->>'full_name', 'status', status, 'created_at', created_at))
        from (select * from public.admission_applications where tenant_id = p_tenant_id order by created_at desc limit 5) a), '[]'::jsonb),
    'financial_snapshot', (select jsonb_build_object('billed_paise', coalesce(sum(gross_paise - sibling_discount_paise + late_fee_paise), 0), 'collected_paise', coalesce(sum(paid_paise), 0),
        'pending_paise', coalesce(sum(balance_paise) filter (where status in ('open', 'partial')), 0))
        from public.student_invoices where tenant_id = p_tenant_id and status <> 'void'
         and date_trunc('month', due_date) = date_trunc('month', (coalesce(p_now, now()) at time zone 'Asia/Kolkata')::date)),
    'unread_notifications', (select count(*) from public.in_app_notifications where tenant_id = p_tenant_id and user_id = p_user_id and not is_read));
$$;

create function public.portal_teacher(p_tenant_id uuid, p_user_id uuid, p_now timestamptz)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_staff uuid; v_session uuid := (select id from public.academic_sessions where tenant_id = p_tenant_id and is_active);
  v_today date := (coalesce(p_now, now()) at time zone 'Asia/Kolkata')::date; v_dow integer := extract(isodow from (coalesce(p_now, now()) at time zone 'Asia/Kolkata'))::int;
begin
  select id into v_staff from public.staff_profiles where tenant_id = p_tenant_id and user_id = p_user_id;
  if v_staff is null then raise exception 'no staff profile linked to this login' using errcode = 'P0404'; end if;
  return jsonb_build_object(
    'assigned_sections', coalesce((select jsonb_agg(jsonb_build_object('section_id', y.section_id, 'label', y.label, 'is_class_teacher', y.is_ct) order by y.label) from (
        select sec.id as section_id, c.name || ' ' || sec.name as label, bool_or(ta.is_class_teacher) as is_ct
          from public.teacher_assignments ta join public.sections sec on sec.tenant_id = ta.tenant_id and sec.id = ta.section_id
          join public.classes c on c.tenant_id = sec.tenant_id and c.id = sec.class_id
         where ta.tenant_id = p_tenant_id and ta.staff_id = v_staff and ta.academic_session_id = v_session group by sec.id, c.name, sec.name) y), '[]'::jsonb),
    'timetable_today', coalesce((select jsonb_agg(jsonb_build_object('period_no', t.period_no, 'section', c.name || ' ' || sec.name, 'subject', sub.name, 'room', t.room_label) order by t.period_no)
        from public.timetable_slots t join public.sections sec on sec.tenant_id = t.tenant_id and sec.id = t.section_id
        join public.classes c on c.tenant_id = sec.tenant_id and c.id = sec.class_id join public.subjects sub on sub.tenant_id = t.tenant_id and sub.id = t.subject_id
       where t.tenant_id = p_tenant_id and t.academic_session_id = v_session and t.staff_id = v_staff and t.day_of_week = v_dow and t.is_active
         and not exists (select 1 from public.teacher_substitutions s where s.tenant_id = t.tenant_id and s.timetable_slot_id = t.id and s.substitution_date = v_today and s.status <> 'cancelled' and s.absent_staff_id = v_staff)), '[]'::jsonb),
    'substitutions_today', coalesce((select jsonb_agg(jsonb_build_object('period_no', t.period_no, 'section', c.name || ' ' || sec.name, 'subject', sub.name) order by t.period_no)
        from public.teacher_substitutions s join public.timetable_slots t on t.tenant_id = s.tenant_id and t.id = s.timetable_slot_id
        join public.sections sec on sec.tenant_id = t.tenant_id and sec.id = t.section_id join public.classes c on c.tenant_id = sec.tenant_id and c.id = sec.class_id
        join public.subjects sub on sub.tenant_id = t.tenant_id and sub.id = t.subject_id
       where s.tenant_id = p_tenant_id and s.substitute_staff_id = v_staff and s.substitution_date = v_today and s.status <> 'cancelled'), '[]'::jsonb),
    'unmarked_attendance_sections', coalesce((select jsonb_agg(jsonb_build_object('section_id', sec.id, 'label', c.name || ' ' || sec.name))
        from public.teacher_assignments ta join public.sections sec on sec.tenant_id = ta.tenant_id and sec.id = ta.section_id
        join public.classes c on c.tenant_id = sec.tenant_id and c.id = sec.class_id
       where ta.tenant_id = p_tenant_id and ta.staff_id = v_staff and ta.academic_session_id = v_session and ta.is_class_teacher
         and not exists (select 1 from public.attendance_sessions s where s.tenant_id = ta.tenant_id and s.section_id = ta.section_id and s.attendance_date = v_today
                            and s.mode = 'daily' and s.status in ('submitted', 'locked'))), '[]'::jsonb),
    'homework_awaiting_grading', (select count(*) from public.homework_submissions hs join public.homework_assignments ha on ha.tenant_id = hs.tenant_id and ha.id = hs.assignment_id
        where hs.tenant_id = p_tenant_id and hs.status in ('submitted', 'resubmitted')
          and exists (select 1 from public.teacher_assignments ta where ta.tenant_id = ha.tenant_id and ta.staff_id = v_staff and ta.section_id = ha.section_id and ta.academic_session_id = ha.academic_session_id)),
    'unread_parent_messages', (select count(*) from public.pt_messages m join public.pt_conversations cv on cv.tenant_id = m.tenant_id and cv.id = m.conversation_id
        where m.tenant_id = p_tenant_id and cv.staff_id = v_staff and m.sender_role = 'parent' and m.read_at is null and (not m.queued_for_morning or m.notified_at is not null)),
    'unread_notifications', (select count(*) from public.in_app_notifications where tenant_id = p_tenant_id and user_id = p_user_id and not is_read));
end $$;

create function public.portal_parent(p_tenant_id uuid, p_user_id uuid, p_now timestamptz)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare v_children uuid[]; v_guardians uuid[]; v_now timestamptz := coalesce(p_now, now()); v_session uuid := (select id from public.academic_sessions where tenant_id = p_tenant_id and is_active);
begin
  select array_agg(distinct sg.student_id), array_agg(distinct g.id) into v_children, v_guardians from public.guardians g
    join public.student_guardians sg on sg.tenant_id = g.tenant_id and sg.guardian_id = g.id where g.tenant_id = p_tenant_id and g.user_id = p_user_id;
  return jsonb_build_object(
    'children', coalesce((select jsonb_agg(jsonb_build_object(
        'student_id', st.id, 'full_name', st.full_name, 'class', st.class_label, 'section', st.section,
        'latest_attendance', (select jsonb_build_object('date', s.attendance_date, 'status', r.status) from public.student_attendance_records r
              join public.attendance_sessions s on s.tenant_id = r.tenant_id and s.id = r.attendance_session_id and s.mode = 'daily' and s.status in ('submitted', 'locked')
             where r.tenant_id = st.tenant_id and r.student_id = st.id order by s.attendance_date desc limit 1),
        'pending_homework', (select count(*) from public.homework_assignments ha join public.student_enrollments e on e.tenant_id = ha.tenant_id and e.section_id = ha.section_id
               and e.academic_session_id = ha.academic_session_id and e.student_id = st.id and e.enrollment_status not in ('transferred', 'withdrawn')
             where ha.tenant_id = st.tenant_id and ha.status = 'published' and ha.due_at > v_now
               and not exists (select 1 from public.homework_submissions hs where hs.tenant_id = ha.tenant_id and hs.assignment_id = ha.id and hs.student_id = st.id)),
        'latest_report_card', (select jsonb_build_object('id', rc.id, 'exam_term_id', rc.exam_term_id, 'overall_pct', rc.overall_pct, 'overall_grade', rc.overall_grade, 'result_status', rc.result_status, 'published_at', rc.published_at)
             from public.report_cards rc where rc.tenant_id = st.tenant_id and rc.student_id = st.id and rc.status = 'published' order by rc.published_at desc nulls last limit 1)
      ) order by st.full_name) from public.students st where st.tenant_id = p_tenant_id and st.id = any (coalesce(v_children, '{}')) and st.erased_at is null), '[]'::jsonb),
    'recent_announcements', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'title', a.title, 'priority', a.priority, 'requires_acknowledgement', a.requires_acknowledgement, 'publish_at', a.publish_at,
              'acknowledged', exists (select 1 from public.announcement_receipts r where r.tenant_id = a.tenant_id and r.announcement_id = a.id and r.user_id = p_user_id and r.acknowledged_at is not null)))
        from (select * from public.school_announcements where tenant_id = p_tenant_id and status = 'published' and publish_at <= now() and (expires_at is null or expires_at > now())
                 and ('all' = any (audience_roles) or 'parent' = any (audience_roles)) order by is_pinned desc, publish_at desc limit 5) a), '[]'::jsonb),
    'unacknowledged_announcements', (select count(*) from public.school_announcements a where a.tenant_id = p_tenant_id and a.status = 'published' and a.publish_at <= now()
        and (a.expires_at is null or a.expires_at > now()) and a.requires_acknowledgement and ('all' = any (a.audience_roles) or 'parent' = any (a.audience_roles))
        and not exists (select 1 from public.announcement_receipts r where r.tenant_id = a.tenant_id and r.announcement_id = a.id and r.user_id = p_user_id and r.acknowledged_at is not null)),
    'unread_messages', (select count(*) from public.pt_messages m join public.pt_conversations cv on cv.tenant_id = m.tenant_id and cv.id = m.conversation_id
        where m.tenant_id = p_tenant_id and cv.guardian_id = any (coalesce(v_guardians, '{}')) and m.sender_role <> 'parent' and m.read_at is null),
    'unread_notifications', (select count(*) from public.in_app_notifications where tenant_id = p_tenant_id and user_id = p_user_id and not is_read));
end $$;

create function public.portal_student(p_tenant_id uuid, p_user_id uuid, p_now timestamptz)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  st public.students%rowtype; e public.student_enrollments%rowtype; v_session uuid := (select id from public.academic_sessions where tenant_id = p_tenant_id and is_active);
  v_now timestamptz := coalesce(p_now, now()); v_dow integer := extract(isodow from (coalesce(p_now, now()) at time zone 'Asia/Kolkata'))::int;
begin
  select * into st from public.students where tenant_id = p_tenant_id and user_id = p_user_id and erased_at is null;
  if not found then raise exception 'no student record linked to this login' using errcode = 'P0404'; end if;
  select * into e from public.student_enrollments where tenant_id = p_tenant_id and student_id = st.id and academic_session_id = v_session;
  return jsonb_build_object(
    'student', jsonb_build_object('student_id', st.id, 'full_name', st.full_name, 'admission_no', st.admission_no, 'class', st.class_label, 'section', st.section, 'roll_no', e.roll_no),
    'timetable_today', coalesce((select jsonb_agg(jsonb_build_object('period_no', t.period_no, 'subject', sub.name, 'room', t.room_label) order by t.period_no)
        from public.timetable_slots t join public.subjects sub on sub.tenant_id = t.tenant_id and sub.id = t.subject_id
       where t.tenant_id = p_tenant_id and t.academic_session_id = v_session and t.section_id = e.section_id and t.day_of_week = v_dow and t.is_active), '[]'::jsonb),
    'upcoming_homework', coalesce((select jsonb_agg(jsonb_build_object('id', ha.id, 'title', ha.title, 'subject', sub.name, 'due_at', ha.due_at,
              'submitted', exists (select 1 from public.homework_submissions hs where hs.tenant_id = ha.tenant_id and hs.assignment_id = ha.id and hs.student_id = st.id)) order by ha.due_at)
        from public.homework_assignments ha join public.subjects sub on sub.tenant_id = ha.tenant_id and sub.id = ha.subject_id
       where ha.tenant_id = p_tenant_id and ha.section_id = e.section_id and ha.academic_session_id = v_session and ha.status = 'published'
         and ha.due_at between v_now and v_now + interval '7 days'), '[]'::jsonb),
    'latest_report_card', (select jsonb_build_object('id', rc.id, 'exam_term_id', rc.exam_term_id, 'overall_pct', rc.overall_pct, 'overall_grade', rc.overall_grade, 'result_status', rc.result_status, 'published_at', rc.published_at)
        from public.report_cards rc where rc.tenant_id = p_tenant_id and rc.student_id = st.id and rc.status = 'published' order by rc.published_at desc nulls last limit 1),
    'recent_announcements', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'title', a.title, 'priority', a.priority, 'publish_at', a.publish_at))
        from (select * from public.school_announcements where tenant_id = p_tenant_id and status = 'published' and publish_at <= now() and (expires_at is null or expires_at > now())
                 and ('all' = any (audience_roles) or 'student' = any (audience_roles)) order by is_pinned desc, publish_at desc limit 5) a), '[]'::jsonb),
    'unread_notifications', (select count(*) from public.in_app_notifications where tenant_id = p_tenant_id and user_id = p_user_id and not is_read));
end $$;

-- ---------------------------------------------------------------------------
-- Privileges: service_role only
-- ---------------------------------------------------------------------------
revoke all on function public.notifications_create(uuid, uuid, text, text, text, text) from public, anon, authenticated;
revoke all on function public.notifications_list(uuid, uuid, boolean, integer, integer) from public, anon, authenticated;
revoke all on function public.notifications_mark_read(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.notifications_mark_all_read(uuid, uuid) from public, anon, authenticated;
revoke all on function public.payment_create_order(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.record_gateway_capture(text, text, text, bigint, text, jsonb) from public, anon, authenticated;
revoke all on function public.payment_refund_request(uuid, uuid, uuid, integer, text) from public, anon, authenticated;
revoke all on function public.payment_refund_decide(uuid, uuid, text, uuid, text, text) from public, anon, authenticated;
revoke all on function public.payment_refund_processed(text, text, text, bigint, text) from public, anon, authenticated;
revoke all on function public.payment_list_orders(uuid, uuid[], integer, integer) from public, anon, authenticated;
revoke all on function public.payment_list_refunds(uuid, text, integer, integer) from public, anon, authenticated;
revoke all on function public.messaging_create_conversation(uuid, uuid, text, jsonb, timestamptz, integer, integer) from public, anon, authenticated;
revoke all on function public.messaging_post_message(uuid, uuid, text, uuid, text, jsonb, timestamptz, integer, integer) from public, anon, authenticated;
revoke all on function public.messaging_close_conversation(uuid, uuid, text, uuid) from public, anon, authenticated;
revoke all on function public.messaging_list_conversations(uuid, uuid, text, integer, integer) from public, anon, authenticated;
revoke all on function public.messaging_get_conversation(uuid, uuid, text, uuid, integer) from public, anon, authenticated;
revoke all on function public.messaging_release_queued(uuid, timestamptz, integer, integer) from public, anon, authenticated;
revoke all on function public.mis_financial_summary(uuid, date, date, date) from public, anon, authenticated;
revoke all on function public.mis_attendance_summary(uuid, uuid, date, date) from public, anon, authenticated;
revoke all on function public.mis_admissions_funnel(uuid, uuid) from public, anon, authenticated;
revoke all on function public.mis_academics_summary(uuid, uuid) from public, anon, authenticated;
revoke all on function public.portal_principal(uuid, uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.portal_teacher(uuid, uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.portal_parent(uuid, uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.portal_student(uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.notifications_create(uuid, uuid, text, text, text, text) to service_role;
grant execute on function public.notifications_list(uuid, uuid, boolean, integer, integer) to service_role;
grant execute on function public.notifications_mark_read(uuid, uuid, uuid) to service_role;
grant execute on function public.notifications_mark_all_read(uuid, uuid) to service_role;
grant execute on function public.payment_create_order(uuid, uuid, jsonb) to service_role;
grant execute on function public.record_gateway_capture(text, text, text, bigint, text, jsonb) to service_role;
grant execute on function public.payment_refund_request(uuid, uuid, uuid, integer, text) to service_role;
grant execute on function public.payment_refund_decide(uuid, uuid, text, uuid, text, text) to service_role;
grant execute on function public.payment_refund_processed(text, text, text, bigint, text) to service_role;
grant execute on function public.payment_list_orders(uuid, uuid[], integer, integer) to service_role;
grant execute on function public.payment_list_refunds(uuid, text, integer, integer) to service_role;
grant execute on function public.messaging_create_conversation(uuid, uuid, text, jsonb, timestamptz, integer, integer) to service_role;
grant execute on function public.messaging_post_message(uuid, uuid, text, uuid, text, jsonb, timestamptz, integer, integer) to service_role;
grant execute on function public.messaging_close_conversation(uuid, uuid, text, uuid) to service_role;
grant execute on function public.messaging_list_conversations(uuid, uuid, text, integer, integer) to service_role;
grant execute on function public.messaging_get_conversation(uuid, uuid, text, uuid, integer) to service_role;
grant execute on function public.messaging_release_queued(uuid, timestamptz, integer, integer) to service_role;
grant execute on function public.mis_financial_summary(uuid, date, date, date) to service_role;
grant execute on function public.mis_attendance_summary(uuid, uuid, date, date) to service_role;
grant execute on function public.mis_admissions_funnel(uuid, uuid) to service_role;
grant execute on function public.mis_academics_summary(uuid, uuid) to service_role;
grant execute on function public.portal_principal(uuid, uuid, timestamptz) to service_role;
grant execute on function public.portal_teacher(uuid, uuid, timestamptz) to service_role;
grant execute on function public.portal_parent(uuid, uuid, timestamptz) to service_role;
grant execute on function public.portal_student(uuid, uuid, timestamptz) to service_role;
