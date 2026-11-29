-- DronaIQ Phase 4 / 013 — Fee Recovery Intelligence: structures, invoices, payments (FIFO), UPI QR / Smart Collect, AutoPay.
-- All money is integer paise. Every RPC checks the fee_recovery entitlement and writes a DPDP audit row.

create type public.convenience_fee_bearer as enum ('school', 'payer');
create type public.invoice_status   as enum ('open', 'partial', 'paid', 'void');
create type public.payment_method   as enum ('upi_qr', 'upi_autopay', 'cash', 'cheque', 'bank_transfer', 'other');
create type public.payment_status   as enum ('succeeded', 'reversed');
create type public.mandate_status   as enum ('pending', 'active', 'paused', 'revoked');
create type public.collect_status   as enum ('open', 'paid', 'expired', 'cancelled');

create table public.fee_structures (
  id                     uuid primary key default gen_random_uuid(),
  tenant_id              uuid not null references public.tenants(id) on delete cascade,
  name                   text not null,
  academic_year          text not null,
  class_label            text,
  components             jsonb not null,
  total_paise            bigint not null,
  -- {"type":"none"} | {"type":"flat","amount_paise":n,"grace_days":d} | {"type":"per_day","amount_paise":n,"grace_days":d,"cap_paise":n}
  late_fee_rule          jsonb not null default '{"type":"none"}'::jsonb,
  -- {"second_child_bps":500,"third_plus_bps":1000}  (basis points of the gross invoice)
  sibling_discount_rule  jsonb not null default '{}'::jsonb,
  convenience_fee_bearer public.convenience_fee_bearer not null default 'school',
  -- Days relative to the due date on which a fee.overdue event fires.
  reminder_offsets       integer[] not null default '{-3,1,7,15}',
  created_at             timestamptz not null default now(),
  constraint fee_structures_unique unique (tenant_id, name, academic_year),
  constraint fee_structures_total_positive check (total_paise > 0),
  constraint fee_structures_components_array check (jsonb_typeof(components) = 'array'),
  constraint fee_structures_late_rule_type check (late_fee_rule->>'type' in ('none', 'flat', 'per_day')),
  constraint fee_structures_offsets_sane check (cardinality(reminder_offsets) between 1 and 8)
);

create table public.student_invoices (
  id                     uuid primary key default gen_random_uuid(),
  tenant_id              uuid not null references public.tenants(id) on delete cascade,
  student_id             uuid not null,
  fee_structure_id       uuid references public.fee_structures(id),
  invoice_no             text not null,
  period_label           text not null,
  due_date               date not null,
  gross_paise            bigint not null,
  sibling_discount_paise bigint not null default 0,
  late_fee_paise         bigint not null default 0,
  paid_paise             bigint not null default 0,
  balance_paise          bigint generated always as (gross_paise - sibling_discount_paise + late_fee_paise - paid_paise) stored,
  status                 public.invoice_status not null default 'open',
  -- "Baki agle hafte": a promised date suppresses reminders until it passes.
  promise_date           date,
  promise_note           text,
  created_at             timestamptz not null default now(),
  constraint student_invoices_invoice_no_unique unique (tenant_id, invoice_no),
  constraint student_invoices_period_unique unique (tenant_id, student_id, fee_structure_id, period_label),
  constraint student_invoices_amounts check (gross_paise > 0 and sibling_discount_paise >= 0 and sibling_discount_paise <= gross_paise
                                             and late_fee_paise >= 0 and paid_paise >= 0),
  constraint student_invoices_not_overpaid check (paid_paise <= gross_paise - sibling_discount_paise + late_fee_paise),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id)
);
create index student_invoices_tenant_student_due_idx on public.student_invoices (tenant_id, student_id, due_date);
create index student_invoices_tenant_open_idx on public.student_invoices (tenant_id, due_date) where status in ('open', 'partial');

create table public.fee_collect_requests (
  id                   uuid primary key default gen_random_uuid(),
  tenant_id            uuid not null references public.tenants(id) on delete cascade,
  student_id           uuid not null,
  -- Public correlation id carried in the UPI "tr" field; globally unique so a webhook can be routed to its tenant.
  reference            text not null default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 16)),
  amount_paise         bigint not null,
  convenience_fee_paise bigint not null default 0,
  convenience_fee_bearer public.convenience_fee_bearer not null default 'school',
  payable_paise        bigint not null,
  status               public.collect_status not null default 'open',
  expires_at           timestamptz not null,
  created_at           timestamptz not null default now(),
  constraint fee_collect_requests_ref_unique unique (reference),
  constraint fee_collect_requests_tenant_ref unique (tenant_id, reference),
  constraint fee_collect_requests_amounts check (amount_paise > 0 and convenience_fee_paise >= 0 and payable_paise >= amount_paise),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id)
);

create table public.upi_mandates (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  student_id          uuid not null,
  provider            text not null,
  provider_mandate_id text not null,
  max_amount_paise    bigint not null,
  frequency           text not null default 'monthly',
  status              public.mandate_status not null default 'pending',
  created_at          timestamptz not null default now(),
  constraint upi_mandates_provider_unique unique (provider, provider_mandate_id),
  constraint upi_mandates_tenant_provider unique (tenant_id, provider, provider_mandate_id),
  constraint upi_mandates_max_positive check (max_amount_paise > 0),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id)
);

create table public.fee_payments (
  id                     uuid primary key default gen_random_uuid(),
  tenant_id              uuid not null references public.tenants(id) on delete cascade,
  student_id             uuid not null,
  amount_paise           bigint not null,
  allocated_paise        bigint not null default 0,
  -- Money received beyond what was owed: held as advance credit and swept onto the next invoice.
  unallocated_paise      bigint not null default 0,
  method                 public.payment_method not null,
  provider               text,
  provider_txn_id        text,
  idempotency_key        text not null,
  convenience_fee_paise  bigint not null default 0,
  convenience_fee_bearer public.convenience_fee_bearer not null default 'school',
  status                 public.payment_status not null default 'succeeded',
  received_at            timestamptz not null default now(),
  created_at             timestamptz not null default now(),
  constraint fee_payments_idem_unique unique (tenant_id, idempotency_key),
  constraint fee_payments_amounts check (amount_paise > 0 and allocated_paise >= 0 and unallocated_paise >= 0
                                         and allocated_paise + unallocated_paise = amount_paise and convenience_fee_paise >= 0),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id)
);
create unique index fee_payments_provider_txn_key on public.fee_payments (tenant_id, provider, provider_txn_id) where provider_txn_id is not null;
create index fee_payments_tenant_received_idx on public.fee_payments (tenant_id, received_at desc);

create table public.fee_payment_allocations (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants(id) on delete cascade,
  payment_id   uuid not null references public.fee_payments(id),
  invoice_id   uuid not null references public.student_invoices(id),
  amount_paise bigint not null,
  created_at   timestamptz not null default now(),
  constraint fee_payment_allocations_positive check (amount_paise > 0)
);
create index fee_payment_allocations_tenant_payment_idx on public.fee_payment_allocations (tenant_id, payment_id);
create index fee_payment_allocations_tenant_invoice_idx on public.fee_payment_allocations (tenant_id, invoice_id);

alter table public.fee_structures enable row level security;
alter table public.fee_structures force  row level security;
alter table public.student_invoices enable row level security;
alter table public.student_invoices force  row level security;
alter table public.fee_collect_requests enable row level security;
alter table public.fee_collect_requests force  row level security;
alter table public.upi_mandates enable row level security;
alter table public.upi_mandates force  row level security;
alter table public.fee_payments enable row level security;
alter table public.fee_payments force  row level security;
alter table public.fee_payment_allocations enable row level security;
alter table public.fee_payment_allocations force  row level security;
revoke all on public.fee_structures from public, anon, authenticated;
revoke all on public.student_invoices from public, anon, authenticated;
revoke all on public.fee_collect_requests from public, anon, authenticated;
revoke all on public.upi_mandates from public, anon, authenticated;
revoke all on public.fee_payments from public, anon, authenticated;
revoke all on public.fee_payment_allocations from public, anon, authenticated;
grant select on public.fee_structures, public.student_invoices, public.fee_collect_requests, public.upi_mandates, public.fee_payments, public.fee_payment_allocations to authenticated;
grant select, insert, update, delete on public.fee_structures, public.student_invoices, public.fee_collect_requests, public.upi_mandates to service_role;
grant select, insert, update on public.fee_payments to service_role;
grant select, insert on public.fee_payment_allocations to service_role;

create policy fee_structures_select_finance on public.fee_structures for select to authenticated
  using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));
create policy student_invoices_select_finance on public.student_invoices for select to authenticated
  using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));
create policy fee_collect_requests_select_finance on public.fee_collect_requests for select to authenticated
  using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));
create policy upi_mandates_select_finance on public.upi_mandates for select to authenticated
  using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));
create policy fee_payments_select_finance on public.fee_payments for select to authenticated
  using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));
create policy fee_payment_allocations_select_finance on public.fee_payment_allocations for select to authenticated
  using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));

-- ---------------------------------------------------------------------------
-- FIFO allocation: oldest due date first, late fees included in the balance.
-- ---------------------------------------------------------------------------
create function private.fee_allocate(p_tenant_id uuid, p_payment_id uuid)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  p public.fee_payments%rowtype;
  inv record;
  v_left bigint;
  v_take bigint;
  v_alloc bigint := 0;
begin
  select * into p from public.fee_payments x where x.id = p_payment_id and x.tenant_id = p_tenant_id and x.status = 'succeeded' for update;
  if not found then return 0; end if;
  v_left := p.unallocated_paise;
  for inv in
    select i.id, i.balance_paise from public.student_invoices i
     where i.tenant_id = p_tenant_id and i.student_id = p.student_id and i.status in ('open', 'partial') and i.balance_paise > 0
     order by i.due_date, i.created_at, i.id
     for update
  loop
    exit when v_left <= 0;
    v_take := least(v_left, inv.balance_paise);
    insert into public.fee_payment_allocations (tenant_id, payment_id, invoice_id, amount_paise)
    values (p_tenant_id, p.id, inv.id, v_take);
    update public.student_invoices i
       set paid_paise = i.paid_paise + v_take,
           status = case when i.balance_paise - v_take = 0 then 'paid'::public.invoice_status else 'partial'::public.invoice_status end
     where i.id = inv.id;
    v_left := v_left - v_take;
    v_alloc := v_alloc + v_take;
  end loop;
  update public.fee_payments x set allocated_paise = x.allocated_paise + v_alloc, unallocated_paise = x.unallocated_paise - v_alloc
   where x.id = p.id;
  return v_alloc;
end $$;

-- Apply any advance credit sitting on earlier payments to newly issued invoices.
create function private.fee_sweep_advance(p_tenant_id uuid, p_student_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare r record;
begin
  for r in select x.id from public.fee_payments x
            where x.tenant_id = p_tenant_id and x.student_id = p_student_id and x.status = 'succeeded' and x.unallocated_paise > 0
            order by x.received_at, x.id loop
    perform private.fee_allocate(p_tenant_id, r.id);
  end loop;
end $$;

create function public.fee_issue_invoice(
  p_tenant_id uuid, p_student_id uuid, p_structure_id uuid, p_period_label text, p_due_date date, p_invoice_no text default null
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  s public.fee_structures%rowtype;
  st public.students%rowtype;
  v_id uuid;
  v_rank integer := 1;
  v_bps integer := 0;
  v_discount bigint := 0;
begin
  perform private.require_plugin(p_tenant_id, 'fee_recovery');
  select * into s from public.fee_structures x where x.id = p_structure_id and x.tenant_id = p_tenant_id;
  if not found then raise exception 'fee structure not found' using errcode = 'P0404'; end if;
  select * into st from public.students x where x.id = p_student_id and x.tenant_id = p_tenant_id;
  if not found then raise exception 'student not found' using errcode = 'P0404'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_tenant_id::text || p_student_id::text, 0));

  select i.id into v_id from public.student_invoices i
   where i.tenant_id = p_tenant_id and i.student_id = p_student_id and i.fee_structure_id = p_structure_id and i.period_label = p_period_label;
  if found then return v_id; end if;

  -- Sibling rank: earlier admission number = elder child. 2nd child and 3rd+ get their own discount rate.
  if st.sibling_group_id is not null then
    select count(*) + 1 into v_rank from public.students x
     where x.tenant_id = p_tenant_id and x.sibling_group_id = st.sibling_group_id and x.status = 'active' and x.admission_no < st.admission_no;
    v_bps := case when v_rank = 2 then coalesce((s.sibling_discount_rule->>'second_child_bps')::int, 0)
                  when v_rank >= 3 then coalesce((s.sibling_discount_rule->>'third_plus_bps')::int, 0) else 0 end;
    v_discount := (s.total_paise * least(greatest(v_bps, 0), 10000)) / 10000;
  end if;

  insert into public.student_invoices (tenant_id, student_id, fee_structure_id, invoice_no, period_label, due_date, gross_paise, sibling_discount_paise)
  values (p_tenant_id, p_student_id, p_structure_id,
          coalesce(p_invoice_no, 'INV-' || to_char(p_due_date, 'YYMM') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))),
          p_period_label, p_due_date, s.total_paise, v_discount)
  returning id into v_id;

  perform private.fee_sweep_advance(p_tenant_id, p_student_id);
  perform private.audit(p_tenant_id, 'fee.invoice.issued', 'student_invoice', v_id::text, jsonb_build_object('student_id', p_student_id, 'gross_paise', s.total_paise, 'discount_paise', v_discount));
  return v_id;
end $$;

-- Idempotent on idempotency_key AND on (provider, provider_txn_id): a gateway retry can never double-credit.
create function public.fee_apply_payment(
  p_tenant_id uuid, p_student_id uuid, p_amount_paise bigint, p_method public.payment_method,
  p_provider text, p_provider_txn_id text, p_idempotency_key text,
  p_convenience_fee_paise bigint default 0, p_bearer public.convenience_fee_bearer default 'school'
) returns table (payment_id uuid, replayed boolean, allocated_paise bigint, unallocated_paise bigint)
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
  v_alloc bigint;
  v_row public.fee_payments%rowtype;
begin
  perform private.require_plugin(p_tenant_id, 'fee_recovery');
  if p_amount_paise is null or p_amount_paise <= 0 then raise exception 'amount must be positive' using errcode = '22023'; end if;
  if not exists (select 1 from public.students x where x.id = p_student_id and x.tenant_id = p_tenant_id) then
    raise exception 'student not found' using errcode = 'P0404';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_tenant_id::text || p_student_id::text, 0));

  insert into public.fee_payments (tenant_id, student_id, amount_paise, unallocated_paise, method, provider, provider_txn_id,
                                   idempotency_key, convenience_fee_paise, convenience_fee_bearer)
  values (p_tenant_id, p_student_id, p_amount_paise, p_amount_paise, p_method, p_provider, p_provider_txn_id,
          p_idempotency_key, coalesce(p_convenience_fee_paise, 0), p_bearer)
  on conflict do nothing
  returning id into v_id;

  if v_id is null then
    select * into v_row from public.fee_payments x
     where x.tenant_id = p_tenant_id and (x.idempotency_key = p_idempotency_key
        or (p_provider_txn_id is not null and x.provider = p_provider and x.provider_txn_id = p_provider_txn_id));
    return query select v_row.id, true, v_row.allocated_paise, v_row.unallocated_paise;
    return;
  end if;

  v_alloc := private.fee_allocate(p_tenant_id, v_id);
  perform private.audit(p_tenant_id, 'fee.payment.received', 'fee_payment', v_id::text,
                        jsonb_build_object('student_id', p_student_id, 'amount_paise', p_amount_paise, 'method', p_method, 'allocated_paise', v_alloc));
  return query select x.id, false, x.allocated_paise, x.unallocated_paise from public.fee_payments x where x.id = v_id;
end $$;

create function public.fee_set_promise(p_tenant_id uuid, p_invoice_id uuid, p_promise_date date, p_note text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.require_plugin(p_tenant_id, 'fee_recovery');
  if p_promise_date < current_date or p_promise_date > current_date + 30 then
    raise exception 'promise date must be within the next 30 days' using errcode = '22023';
  end if;
  update public.student_invoices i set promise_date = p_promise_date, promise_note = left(p_note, 200)
   where i.id = p_invoice_id and i.tenant_id = p_tenant_id and i.status in ('open', 'partial');
  if not found then raise exception 'invoice not found' using errcode = 'P0404'; end if;
  perform private.audit(p_tenant_id, 'fee.promise.set', 'student_invoice', p_invoice_id::text, jsonb_build_object('promise_date', p_promise_date));
end $$;

-- Late fees only ever grow, and are recomputed from the rule (flat once, or per day past grace, optionally capped).
create function public.fee_assess_late_fees(p_tenant_id uuid, p_as_of date default current_date)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare n integer;
begin
  perform private.require_plugin(p_tenant_id, 'fee_recovery');
  with calc as (
    select i.id,
      case s.late_fee_rule->>'type'
        when 'flat' then (s.late_fee_rule->>'amount_paise')::bigint
        when 'per_day' then least(coalesce((s.late_fee_rule->>'cap_paise')::bigint, 9000000000000::bigint),
                                  (s.late_fee_rule->>'amount_paise')::bigint * (p_as_of - i.due_date - coalesce((s.late_fee_rule->>'grace_days')::int, 0)))
        else 0 end as fee
    from public.student_invoices i
    join public.fee_structures s on s.id = i.fee_structure_id and s.tenant_id = i.tenant_id
    where i.tenant_id = p_tenant_id and i.status in ('open', 'partial')
      and i.due_date + coalesce((s.late_fee_rule->>'grace_days')::int, 0) < p_as_of
  ), upd as (
    update public.student_invoices i set late_fee_paise = calc.fee
      from calc where calc.id = i.id and calc.fee > i.late_fee_paise
    returning 1)
  select count(*) into n from upd;
  return n;
end $$;

-- fee.overdue on the configured schedule (default T-3, T+1, T+7, T+15). Emits the latest applicable stage once per invoice.
create function public.fee_emit_overdue_events(p_tenant_id uuid, p_as_of date default current_date)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare n integer;
begin
  perform private.require_plugin(p_tenant_id, 'fee_recovery');
  with cand as (
    select i.id as invoice_id, i.student_id, i.invoice_no, i.due_date, i.balance_paise, st.guardian_phone, st.guardian_name,
           (select max(o) from unnest(coalesce(s.reminder_offsets, array[-3, 1, 7, 15])) o where o <= (p_as_of - i.due_date)) as stage_offset
    from public.student_invoices i
    join public.students st on st.id = i.student_id and st.tenant_id = i.tenant_id
    left join public.fee_structures s on s.id = i.fee_structure_id and s.tenant_id = i.tenant_id
    where i.tenant_id = p_tenant_id and i.status in ('open', 'partial') and i.balance_paise > 0
      and (i.promise_date is null or i.promise_date < p_as_of)
  ), ins as (
    insert into public.domain_events (tenant_id, event_type, payload, idempotency_key)
    select p_tenant_id, 'fee.overdue',
           jsonb_build_object('invoice_id', c.invoice_id, 'student_id', c.student_id, 'invoice_no', c.invoice_no, 'due_date', c.due_date,
                              'balance_paise', c.balance_paise, 'guardian_phone', c.guardian_phone, 'guardian_name', c.guardian_name,
                              'stage_offset', c.stage_offset,
                              'stage', case when c.stage_offset < 0 then 'T' || c.stage_offset::text else 'T+' || c.stage_offset::text end),
           'fee.overdue:' || c.invoice_id::text || ':' || c.stage_offset::text
    from cand c where c.stage_offset is not null
    on conflict (tenant_id, idempotency_key) do nothing
    returning 1)
  select count(*) into n from ins;
  return n;
end $$;

create function public.fee_run_daily(p_as_of date default current_date)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  t record;
  v_late integer := 0;
  v_events integer := 0;
  v_tenants integer := 0;
begin
  for t in select x.id from public.tenants x where private.plugin_active(x.id, 'fee_recovery') loop
    v_tenants := v_tenants + 1;
    v_late := v_late + public.fee_assess_late_fees(t.id, p_as_of);
    v_events := v_events + public.fee_emit_overdue_events(t.id, p_as_of);
  end loop;
  return jsonb_build_object('tenants', v_tenants, 'late_fees_updated', v_late, 'events_emitted', v_events);
end $$;

-- Dynamic Bharat UPI QR / Smart Collect request. The payer-borne convenience fee is added to what the payer must pay;
-- the invoice is only ever credited with the principal.
create function public.fee_create_collect_request(
  p_tenant_id uuid, p_student_id uuid, p_amount_paise bigint,
  p_bearer public.convenience_fee_bearer default 'school', p_convenience_fee_paise bigint default 0, p_ttl_minutes integer default 60
) returns table (request_id uuid, reference text, payable_paise bigint)
language plpgsql security definer set search_path = ''
as $$
declare r public.fee_collect_requests%rowtype;
begin
  perform private.require_plugin(p_tenant_id, 'fee_recovery');
  if p_amount_paise is null or p_amount_paise <= 0 then raise exception 'amount must be positive' using errcode = '22023'; end if;
  insert into public.fee_collect_requests (tenant_id, student_id, amount_paise, convenience_fee_paise, convenience_fee_bearer, payable_paise, expires_at)
  values (p_tenant_id, p_student_id, p_amount_paise, case when p_bearer = 'payer' then coalesce(p_convenience_fee_paise, 0) else 0 end, p_bearer,
          p_amount_paise + case when p_bearer = 'payer' then coalesce(p_convenience_fee_paise, 0) else 0 end,
          now() + make_interval(mins => least(greatest(coalesce(p_ttl_minutes, 60), 5), 10080)))
  returning * into r;
  perform private.audit(p_tenant_id, 'fee.collect.created', 'fee_collect_request', r.id::text, jsonb_build_object('amount_paise', p_amount_paise));
  return query select r.id, r.reference, r.payable_paise;
end $$;

-- Webhook settlement for a QR / Smart Collect payment. The tenant is derived from OUR stored reference, never from the payload.
-- outcome: applied | replayed | amount_mismatch | unknown_reference
create function public.fee_settle_by_reference(
  p_reference text, p_provider text, p_event_id text, p_txn_id text, p_paid_paise bigint, p_payload jsonb
) returns table (tenant_id uuid, payment_id uuid, outcome text)
language plpgsql security definer set search_path = ''
as $$
declare
  r public.fee_collect_requests%rowtype;
  w record;
  pay record;
begin
  select * into r from public.fee_collect_requests x where x.reference = p_reference;
  if not found then return query select null::uuid, null::uuid, 'unknown_reference'; return; end if;
  perform private.require_plugin(r.tenant_id, 'fee_recovery');

  select * into w from public.webhook_record(r.tenant_id, p_provider, p_event_id, p_payload);
  if not w.is_new then return query select r.tenant_id, null::uuid, 'replayed'; return; end if;

  if p_paid_paise <> r.payable_paise then
    perform public.webhook_mark(r.tenant_id, w.event_id, 'failed', 'amount_mismatch');
    perform private.audit(r.tenant_id, 'fee.payment.amount_mismatch', 'fee_collect_request', r.id::text, jsonb_build_object('expected', r.payable_paise, 'got', p_paid_paise));
    return query select r.tenant_id, null::uuid, 'amount_mismatch';
    return;
  end if;

  select * into pay from public.fee_apply_payment(r.tenant_id, r.student_id, r.amount_paise, 'upi_qr', p_provider, p_txn_id,
                                                  'collect:' || p_provider || ':' || p_txn_id, r.convenience_fee_paise, r.convenience_fee_bearer);
  update public.fee_collect_requests x set status = 'paid' where x.id = r.id;
  perform public.webhook_mark(r.tenant_id, w.event_id, 'processed');
  return query select r.tenant_id, pay.payment_id, case when pay.replayed then 'replayed' else 'applied' end;
end $$;

create function public.fee_register_mandate(
  p_tenant_id uuid, p_student_id uuid, p_provider text, p_provider_mandate_id text, p_max_amount_paise bigint, p_frequency text default 'monthly'
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  perform private.require_plugin(p_tenant_id, 'fee_recovery');
  insert into public.upi_mandates (tenant_id, student_id, provider, provider_mandate_id, max_amount_paise, frequency)
  values (p_tenant_id, p_student_id, p_provider, p_provider_mandate_id, p_max_amount_paise, p_frequency)
  on conflict (provider, provider_mandate_id) do nothing returning id into v_id;
  if v_id is null then
    select m.id into v_id from public.upi_mandates m where m.provider = p_provider and m.provider_mandate_id = p_provider_mandate_id and m.tenant_id = p_tenant_id;
  end if;
  perform private.audit(p_tenant_id, 'fee.mandate.registered', 'upi_mandate', v_id::text, '{}'::jsonb);
  return v_id;
end $$;

-- AutoPay debit callback. outcome: applied | replayed | amount_mismatch | unknown_mandate | mandate_inactive
create function public.fee_settle_mandate_debit(
  p_provider text, p_provider_mandate_id text, p_event_id text, p_txn_id text, p_paid_paise bigint, p_payload jsonb
) returns table (tenant_id uuid, payment_id uuid, outcome text)
language plpgsql security definer set search_path = ''
as $$
declare
  m public.upi_mandates%rowtype;
  w record;
  pay record;
begin
  select * into m from public.upi_mandates x where x.provider = p_provider and x.provider_mandate_id = p_provider_mandate_id;
  if not found then return query select null::uuid, null::uuid, 'unknown_mandate'; return; end if;
  perform private.require_plugin(m.tenant_id, 'fee_recovery');
  select * into w from public.webhook_record(m.tenant_id, p_provider, p_event_id, p_payload);
  if not w.is_new then return query select m.tenant_id, null::uuid, 'replayed'; return; end if;
  if m.status <> 'active' then
    perform public.webhook_mark(m.tenant_id, w.event_id, 'failed', 'mandate_inactive');
    return query select m.tenant_id, null::uuid, 'mandate_inactive'; return;
  end if;
  if p_paid_paise <= 0 or p_paid_paise > m.max_amount_paise then
    perform public.webhook_mark(m.tenant_id, w.event_id, 'failed', 'amount_mismatch');
    return query select m.tenant_id, null::uuid, 'amount_mismatch'; return;
  end if;
  select * into pay from public.fee_apply_payment(m.tenant_id, m.student_id, p_paid_paise, 'upi_autopay', p_provider, p_txn_id, 'autopay:' || p_provider || ':' || p_txn_id);
  perform public.webhook_mark(m.tenant_id, w.event_id, 'processed');
  return query select m.tenant_id, pay.payment_id, case when pay.replayed then 'replayed' else 'applied' end;
end $$;

create function public.fee_update_mandate(p_provider text, p_provider_mandate_id text, p_event_id text, p_status public.mandate_status, p_payload jsonb)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  m public.upi_mandates%rowtype;
  w record;
begin
  select * into m from public.upi_mandates x where x.provider = p_provider and x.provider_mandate_id = p_provider_mandate_id;
  if not found then return 'unknown_mandate'; end if;
  perform private.require_plugin(m.tenant_id, 'fee_recovery');
  select * into w from public.webhook_record(m.tenant_id, p_provider, p_event_id, p_payload);
  if not w.is_new then return 'replayed'; end if;
  update public.upi_mandates x set status = p_status where x.id = m.id;
  perform public.webhook_mark(m.tenant_id, w.event_id, 'processed');
  perform private.audit(m.tenant_id, 'fee.mandate.' || p_status::text, 'upi_mandate', m.id::text, '{}'::jsonb);
  return 'applied';
end $$;

-- Privileges: service_role only.
revoke all on function private.fee_allocate(uuid, uuid) from public, anon, authenticated;
grant execute on function private.fee_allocate(uuid, uuid) to service_role;
revoke all on function private.fee_sweep_advance(uuid, uuid) from public, anon, authenticated;
grant execute on function private.fee_sweep_advance(uuid, uuid) to service_role;
revoke all on function public.fee_issue_invoice(uuid, uuid, uuid, text, date, text) from public, anon, authenticated;
grant execute on function public.fee_issue_invoice(uuid, uuid, uuid, text, date, text) to service_role;
revoke all on function public.fee_apply_payment(uuid, uuid, bigint, public.payment_method, text, text, text, bigint, public.convenience_fee_bearer) from public, anon, authenticated;
grant execute on function public.fee_apply_payment(uuid, uuid, bigint, public.payment_method, text, text, text, bigint, public.convenience_fee_bearer) to service_role;
revoke all on function public.fee_set_promise(uuid, uuid, date, text) from public, anon, authenticated;
grant execute on function public.fee_set_promise(uuid, uuid, date, text) to service_role;
revoke all on function public.fee_assess_late_fees(uuid, date) from public, anon, authenticated;
grant execute on function public.fee_assess_late_fees(uuid, date) to service_role;
revoke all on function public.fee_emit_overdue_events(uuid, date) from public, anon, authenticated;
grant execute on function public.fee_emit_overdue_events(uuid, date) to service_role;
revoke all on function public.fee_run_daily(date) from public, anon, authenticated;
grant execute on function public.fee_run_daily(date) to service_role;
revoke all on function public.fee_create_collect_request(uuid, uuid, bigint, public.convenience_fee_bearer, bigint, integer) from public, anon, authenticated;
grant execute on function public.fee_create_collect_request(uuid, uuid, bigint, public.convenience_fee_bearer, bigint, integer) to service_role;
revoke all on function public.fee_settle_by_reference(text, text, text, text, bigint, jsonb) from public, anon, authenticated;
grant execute on function public.fee_settle_by_reference(text, text, text, text, bigint, jsonb) to service_role;
revoke all on function public.fee_register_mandate(uuid, uuid, text, text, bigint, text) from public, anon, authenticated;
grant execute on function public.fee_register_mandate(uuid, uuid, text, text, bigint, text) to service_role;
revoke all on function public.fee_settle_mandate_debit(text, text, text, text, bigint, jsonb) from public, anon, authenticated;
grant execute on function public.fee_settle_mandate_debit(text, text, text, text, bigint, jsonb) to service_role;
revoke all on function public.fee_update_mandate(text, text, text, public.mandate_status, jsonb) from public, anon, authenticated;
grant execute on function public.fee_update_mandate(text, text, text, public.mandate_status, jsonb) to service_role;
